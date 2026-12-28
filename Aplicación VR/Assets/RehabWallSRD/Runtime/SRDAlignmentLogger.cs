using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
using TMPro;
using UnityEngine;
using UnityEngine.Networking;
using UnityEngine.Scripting;
using UnityEngine.UI;

namespace RehabWall.SRD
{
    /// <summary>
    /// Registra una muestra por segundo del estado de alineación de las manos y la
    /// sube a sensor_readings por lotes. Complementa a SRDPostureSender SIN
    /// modificarlo: aquel sigue enviando una única lectura de postura por sesión.
    ///
    /// Diseño deliberado:
    /// - Las muestras se escriben en disco en el momento de capturarlas. Un corte de
    ///   red, una pausa o un cierre de la aplicación no pierden datos.
    /// - El envío es por lotes; nunca una petición por segundo desde el visor.
    /// - Ante un envío de resultado incierto NO se reenvía a ciegas: primero se
    ///   consulta la última marca de tiempo guardada y se descartan las ya escritas.
    /// - No inicia, calibra ni finaliza nada del ejercicio. Solo observa.
    ///
    /// Lo que este componente NO hace: no mide postura, no cuenta repeticiones y no
    /// decide si el ejercicio fue correcto. Guarda un booleano por segundo.
    /// </summary>
    [DefaultExecutionOrder(600)]
    [DisallowMultipleComponent]
    public sealed class SRDAlignmentLogger : MonoBehaviour
    {
        [Header("Referencias")]
        public SRDPostureSender sender;

        [Header("Sensor lógico de destino")]
        [Tooltip("Nombre exacto del sensor en SRD. Debe tener unidad 'estado' y rango que cubra 0 y 1.")]
        public string alignmentSensorName = "Manos alineadas";

        /// <summary>
        /// Sensor del ejercicio activo: cada ejercicio puede pedir el suyo (cuadrupedia:
        /// "Apoyo correcto"). Vacío = alignmentSensorName, como siempre en la pared.
        /// </summary>
        public string SensorName
        {
            get
            {
                string own = sender != null && sender.exercise != null ? sender.exercise.SampleSensorName : null;
                return string.IsNullOrWhiteSpace(own) ? alignmentSensorName : own;
            }
        }

        [Header("Muestreo y envío")]
        [Tooltip("Segundos entre muestras. El equipo acordó 1 muestra por segundo.")]
        [Range(0.2f, 5f)] public float sampleSeconds = 1f;
        [Tooltip("Segundos entre intentos de subida. No afecta a la frecuencia de muestreo.")]
        [Range(2f, 60f)] public float flushSeconds = 10f;
        [Tooltip("Máximo de filas por petición. Un lote grande tarda más en reintentarse.")]
        [Range(10, 200)] public int maxRowsPerBatch = 120;
        [Tooltip("Solo muestrea cuando el ejercicio ya está calibrado. Desactivar registra también la preparación.")]
        public bool requireCalibrated = true;

        [Header("Semántica de in_range")]
        [Tooltip("Activado: in_range = true solo cuando las manos están alineadas, lo que pinta de rojo los segundos malos en el panel web. " +
                 "Desactivar si un trigger de la base exige que in_range coincida con el rango min/max del sensor.")]
        public bool markMisalignedOutOfRange = true;

        [Header("Panel del operador")]
        [Tooltip("Muestra el ID de sesión completo, necesario para arrancar la Raspberry, y el estado de la cola.")]
        public bool showPanel = true;
        [Tooltip("Sólo se usa si no se encuentra la muñeca: entonces el panel vuelve " +
                 "a seguir la mirada a esta distancia.")]
        [Range(0.8f, 3f)] public float panelDistance = 1.6f;
        [Tooltip("Desplazamiento del panel respecto al ancla de la mano izquierda, " +
                 "en metros. Y positivo lo aleja de la muñeca hacia el codo.")]
        public Vector3 desplazamientoMuneca = new Vector3(0f, 0.04f, -0.06f);
        [Tooltip("Inclinación del panel sobre el antebrazo, en grados. 0 lo deja " +
                 "plano sobre el brazo; subirlo lo gira hacia la cara.")]
        [Range(0f, 90f)] public float inclinacionMuneca = 55f;

        public string Status { get; private set; } = "Registro 1 Hz: esperando una sesión seleccionada en el panel SRD.";
        public int PendingCount => _pending.Count;
        public int SentCount { get; private set; }
        public string SessionId => sender != null && sender.SelectedSession != null ? sender.SelectedSession.id : "";
        public string AssignmentSummary => sender != null && sender.GetComponent<SRDSessionProtocol>() != null ? sender.GetComponent<SRDSessionProtocol>().Status : "Control VR no disponible";

        [Serializable, Preserve]
        private sealed class Sample
        {
            public string t;      // ISO8601 UTC, instante de captura
            public int v;         // 1 = ambas manos alineadas, 0 = no
        }

        [Serializable, Preserve]
        private sealed class SampleFile { public List<Sample> items = new List<Sample>(); }

        [Serializable, Preserve]
        private sealed class AlignmentRow
        {
            public string session_id, exercise_id, sensor_id, unit, recorded_at;
            public float value;
            public bool in_range;
        }

        [Serializable, Preserve]
        private sealed class RecordedAtRow { public string recorded_at; }

        private readonly List<Sample> _pending = new List<Sample>();
        private string _sessionId = "", _exerciseId = "", _sensorId = "", _sensorUnit = "";
        private string _queuePath = "";
        private float _nextSample, _nextFlush;
        private bool _busy, _blocked, _uncertain, _paused, _focused = true;
        private bool _resolvingSensor;
        private RectTransform _panel;
        private TextMeshProUGUI _panelText;
        private Transform _head;
        private UnityWebRequest _request;

        private void OnEnable()
        {
            if (sender == null) sender = GetComponent<SRDPostureSender>();
            if (sender == null)
            {
                Status = "Registro 1 Hz: falta la referencia a SRDPostureSender.";
                enabled = false;
                return;
            }
            _nextSample = _nextFlush = 0f;
        }

        private void Start()
        {
            if (sender != null && sender.exercise != null) _head = sender.exercise.head;
            if (showPanel && _head != null) BuildPanel();
        }

        private void OnDisable()
        {
            SaveQueue();
            Abort();
            if (_panel != null) _panel.gameObject.SetActive(false);
        }

        private void OnDestroy()
        {
            SaveQueue();
            if (_panel != null) Destroy(_panel.gameObject);
        }

        private void OnApplicationPause(bool paused)
        {
            _paused = paused;
            if (paused) { SaveQueue(); Abort(); }
        }

        private void OnApplicationFocus(bool focused)
        {
            _focused = focused;
            if (!focused) SaveQueue();
        }

        private void Abort()
        {
            // Solo se aborta: el bloque using de Request() se encarga de liberar.
            if (_request != null) { _request.Abort(); _request = null; }
            StopAllCoroutines();
            _busy = false;
            // Un envío cortado a media petición no demuestra que el lote no llegara.
            if (_uncertain) Status = "Lote sin confirmar. Se comprobará antes de reenviar; no se duplicará.";
        }

        private void LateUpdate()
        {
            if (sender == null || _paused || !_focused) return;
            SRDSession session = sender.SelectedSession;

            // Cambio de sesión: se vacía a disco lo anterior y se empieza limpio.
            string current = session != null ? session.id : "";
            if (current != _sessionId)
            {
                SaveQueue();
                _sessionId = current;
                _exerciseId = session != null ? session.exercise_id : "";
                _sensorId = ""; _sensorUnit = "";
                _blocked = _uncertain = false;
                SentCount = 0;

                _pending.Clear();
                if (!string.IsNullOrEmpty(_sessionId)) LoadQueue();
                else Status = "Registro 1 Hz: esperando una sesión seleccionada en el panel SRD.";
            }
            if (session == null) { UpdatePanel(); return; }
            // Ejercicio sin sensores en SRD: no se guardan muestras que nunca tendrían destino.
            if (sender.exercise != null && !sender.exercise.UsesSrdSensors)
            {
                Status = "Registro 1 Hz: este ejercicio no usa sensores de SRD; no se guardan muestras.";
                UpdatePanel();
                return;
            }

            TakeSample();
            if (!_busy && !_blocked && Time.realtimeSinceStartup >= _nextFlush)
            {
                _nextFlush = Time.realtimeSinceStartup + flushSeconds;
                if (string.IsNullOrEmpty(_sensorId)) { if (!_resolvingSensor) Run(ResolveSensor()); }
                else if (_pending.Count > 0) Run(FlushBatch());
            }
            UpdatePanel();
        }

        /// <summary>Una muestra por segundo mientras el ejercicio está en marcha.</summary>
        private void TakeSample()
        {
            if (Time.realtimeSinceStartup < _nextSample) return;
            var protocol = sender.GetComponent<SRDSessionProtocol>();
            if (protocol == null || !protocol.Fresh || protocol.Current.session_id != _sessionId ||
                protocol.Current.phase == "completada" || protocol.Current.phase == "sin_sesion") return;
            RehabExercise exercise = sender.exercise;
            if (exercise == null || !exercise.isActiveAndEnabled) return;
            if (requireCalibrated && !exercise.IsReadyToMeasure) return;
            if (exercise.IsFinished) return;   // Tramo final sin ejercicio: no es medición.

            _nextSample = Time.realtimeSinceStartup + sampleSeconds;
            var sample = new Sample { t = Now(), v = exercise.PostureCorrect && exercise.TrackingReliable ? 1 : 0 };
            _pending.Add(sample);
            AppendToDisk(sample);
        }

        private static string Now() =>
            DateTime.UtcNow.ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'", CultureInfo.InvariantCulture);

        // ---------------------------------------------------------------- red

        private void Run(IEnumerator operation) { _busy = true; StartCoroutine(Guard(operation)); }

        private IEnumerator Guard(IEnumerator operation)
        {
            try { yield return operation; }
            finally { _busy = false; }
        }

        /// <summary>Localiza el sensor de alineación del ejercicio de esta sesión.</summary>
        private IEnumerator ResolveSensor()
        {
            _resolvingSensor = true;
            string body = null; long code = 0;
            yield return Get("sensors?select=id,exercise_id,name,unit,min_value,max_value&exercise_id=eq." + _exerciseId,
                result => { body = result.body; code = result.code; });
            _resolvingSensor = false;
            if (code < 200 || code >= 300)
            {
                Status = "Registro 1 Hz: no se pudo leer la lista de sensores (HTTP " + code + "). Las muestras siguen guardándose en el visor.";
                yield break;
            }
            if (!SRDJson.TryArray(body, out SRDSensor[] sensors))
            {
                Status = "Registro 1 Hz: respuesta de sensores no reconocida.";
                yield break;
            }
            SRDSensor match = null; int matches = 0;
            foreach (var sensor in sensors)
            {
                if (!IsAlignmentSensor(sensor)) continue;
                match = sensor; matches++;
            }
            if (matches != 1)
            {
                _blocked = true;
                Status = matches == 0
                    ? "Falta el sensor '" + SensorName + "' con unidad estado y rango que cubra 0 y 1. Créalo en SRD; las muestras quedan guardadas en el visor."
                    : "Hay varios sensores '" + SensorName + "'. El equipo debe dejar una sola asignación.";
                yield break;
            }
            _sensorId = match.id;
            _sensorUnit = match.unit;
            Status = "Registro 1 Hz activo.";
        }

        private bool IsAlignmentSensor(SRDSensor sensor)
        {
            // Rango laxo a propósito: basta con que admita 0 y 1. No se exige 0-1 exacto
            // para no romper si el equipo fija el rango de otra forma.
            return sensor != null && Guid.TryParse(sensor.id, out _) &&
                sensor.exercise_id == _exerciseId &&
                string.Equals(sensor.name, SensorName, StringComparison.OrdinalIgnoreCase) &&
                string.Equals(sensor.unit, "estado", StringComparison.OrdinalIgnoreCase) &&
                sensor.min_value <= 0f && sensor.max_value >= 1f;
        }

        /// <summary>
        /// Envía el lote histórico; ante un resultado incierto consulta antes de
        /// reenviar y conserva las muestras pendientes. No controla el pulso VR.
        /// </summary>
        private IEnumerator FlushBatch()
        {
            if (_uncertain) yield return Reconcile();
            if (_pending.Count == 0 || _blocked) yield break;

            int count = Mathf.Min(_pending.Count, maxRowsPerBatch);
            var builder = new StringBuilder("[");
            for (int i = 0; i < count; i++)
            {
                if (i > 0) builder.Append(',');
                builder.Append(JsonUtility.ToJson(new AlignmentRow
                {
                    session_id = _sessionId,
                    exercise_id = _exerciseId,
                    sensor_id = _sensorId,
                    unit = _sensorUnit,
                    recorded_at = _pending[i].t,
                    value = _pending[i].v,
                    in_range = markMisalignedOutOfRange ? _pending[i].v == 1 : true
                }));
            }
            builder.Append(']');

            string lastSent = _pending[count - 1].t;
            _uncertain = true;   // Se asume incierto hasta ver una respuesta concluyente.
            long code = 0; string body = null;
            yield return Request("POST", "/rest/v1/sensor_readings", builder.ToString(),
                result => { code = result.code; body = result.body; }, "return=minimal");

            if (code >= 200 && code < 300)
            {
                _uncertain = false;
                _pending.RemoveRange(0, count);
                SentCount += count;
                SaveQueue();
                Status = "Registro 1 Hz activo. " + SentCount + " muestras enviadas.";
                yield break;
            }
            if (code == 401)
            {
                Status = "Acceso vencido. Abre el panel SRD para renovar la sesión; las muestras no se pierden.";
                yield break;
            }
            if (code >= 400 && code < 500 && code != 408 && code != 429)
            {
                // Un 4xx concluyente significa que el lote NO entró. No hay duda que reconciliar.
                _uncertain = false;
                _blocked = true;
                Status = "Lote rechazado (HTTP " + code + "). Revisa el sensor y los permisos; " +
                         _pending.Count + " muestras quedan guardadas en el visor. Pulsa Reintentar tras corregir.";
                yield break;
            }
            Status = "Sin confirmar el envío (HTTP " + code + "). Se comprobará antes de reenviar. Última muestra: " + lastSent;
        }

        /// <summary>
        /// Pregunta cuál es la última muestra ya guardada y descarta las anteriores.
        /// Evita duplicar sin depender de una clave de idempotencia en el esquema.
        /// </summary>
        private IEnumerator Reconcile()
        {
            long code = 0; string body = null;
            yield return Get("sensor_readings?select=recorded_at&session_id=eq." + _sessionId +
                "&sensor_id=eq." + _sensorId + "&order=recorded_at.desc&limit=1",
                result => { code = result.code; body = result.body; });
            if (code < 200 || code >= 300)
            {
                Status = "No se pudo comprobar lo ya guardado (HTTP " + code + "). No se reenvía a ciegas.";
                yield break;
            }
            if (!SRDJson.TryArray(body, out RecordedAtRow[] rows))
            {
                Status = "Respuesta de comprobación no reconocida. No se reenvía a ciegas.";
                yield break;
            }
            _uncertain = false;
            if (rows.Length == 0) yield break;   // No llegó nada: el lote se reenvía completo.
            if (!DateTime.TryParse(rows[0].recorded_at, CultureInfo.InvariantCulture,
                    DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal, out DateTime stored)) yield break;
            int removed = 0;
            while (_pending.Count > 0 &&
                   DateTime.TryParse(_pending[0].t, CultureInfo.InvariantCulture,
                       DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal, out DateTime local) &&
                   local <= stored)
            {
                _pending.RemoveAt(0); removed++;
            }
            if (removed > 0)
            {
                SentCount += removed;
                SaveQueue();
                Status = "El lote anterior sí se había guardado. " + removed + " muestras descartadas sin duplicar.";
            }
        }

        private sealed class Result { public long code; public string body; }

        private IEnumerator Get(string query, Action<Result> done) =>
            Request("GET", "/rest/v1/" + query, null, done);

        private IEnumerator Request(string method, string path, string body, Action<Result> done, string prefer = null)
        {
            var result = new Result();
            string baseUrl = sender.BaseUrlForLogger;
            string key = sender.PublicKeyForLogger;
            string token = sender.AccessTokenForLogger;
            if (string.IsNullOrEmpty(baseUrl) || string.IsNullOrEmpty(key) || string.IsNullOrEmpty(token))
            {
                result.code = 401;
                Status = "Sin sesión iniciada en SRD. Las muestras se guardan en el visor hasta que ingreses.";
                done(result);
                yield break;
            }
            using (var request = new UnityWebRequest(baseUrl + path, method))
            {
                _request = request;
                request.timeout = sender.config != null ? Mathf.Clamp(sender.config.requestTimeoutSeconds, 5, 60) : 15;
                request.redirectLimit = 0;
                request.downloadHandler = new DownloadHandlerBuffer();
                request.SetRequestHeader("apikey", key);
                request.SetRequestHeader("Accept", "application/json");
                request.SetRequestHeader("Authorization", "Bearer " + token);
                if (!string.IsNullOrEmpty(prefer)) request.SetRequestHeader("Prefer", prefer);
                if (body != null)
                {
                    request.uploadHandler = new UploadHandlerRaw(Encoding.UTF8.GetBytes(body));
                    request.SetRequestHeader("Content-Type", "application/json");
                }
                yield return request.SendWebRequest();
                result.code = request.responseCode;
                result.body = request.downloadHandler != null ? request.downloadHandler.text : "";
                _request = null;
            }
            done(result);
        }

        /// <summary>Reanuda tras corregir en SRD lo que provocó un rechazo concluyente.</summary>
        [ContextMenu("Reintentar envio")]
        public void Retry()
        {
            if (!Application.isPlaying) return;
            _blocked = false;
            _sensorId = "";
            _nextFlush = 0f;
            Status = "Reintentando: se volverá a comprobar el sensor y a subir lo pendiente.";
        }

        // ------------------------------------------------------------- disco

        private string QueuePath()
        {
            if (!string.IsNullOrEmpty(_queuePath)) return _queuePath;
            string folder = Path.Combine(Application.persistentDataPath, "RehabWallSRD");
            Directory.CreateDirectory(folder);
            _queuePath = folder;
            return folder;
        }

        private string QueueFile() =>
            string.IsNullOrEmpty(_sessionId) ? "" : Path.Combine(QueuePath(), "alineacion_" + _sessionId + ".json");

        private void AppendToDisk(Sample sample)
        {
            // Se guarda muestra a muestra: un cierre inesperado pierde como mucho la última.
            string file = QueueFile();
            if (string.IsNullOrEmpty(file)) return;
            try { File.AppendAllText(file + ".log", JsonUtility.ToJson(sample) + "\n", Encoding.UTF8); }
            catch (IOException error) { Debug.LogWarning("Registro 1 Hz: no se pudo escribir la muestra. " + error.Message, this); }
            catch (UnauthorizedAccessException error) { Debug.LogWarning("Registro 1 Hz: sin permiso de escritura. " + error.Message, this); }
        }

        private void SaveQueue()
        {
            string file = QueueFile();
            if (string.IsNullOrEmpty(file)) return;
            try
            {
                var snapshot = new SampleFile { items = new List<Sample>(_pending) };
                File.WriteAllText(file, JsonUtility.ToJson(snapshot), Encoding.UTF8);
                // El apéndice ya está consolidado en el archivo principal.
                if (File.Exists(file + ".log")) File.Delete(file + ".log");
            }
            catch (IOException error) { Debug.LogWarning("Registro 1 Hz: no se pudo guardar la cola. " + error.Message, this); }
            catch (UnauthorizedAccessException error) { Debug.LogWarning("Registro 1 Hz: sin permiso para guardar la cola. " + error.Message, this); }
        }

        private void LoadQueue()
        {
            string file = QueueFile();
            if (string.IsNullOrEmpty(file)) return;
            try
            {
                if (File.Exists(file))
                {
                    var stored = JsonUtility.FromJson<SampleFile>(File.ReadAllText(file, Encoding.UTF8));
                    if (stored != null && stored.items != null) _pending.AddRange(stored.items);
                }
                if (File.Exists(file + ".log"))
                {
                    foreach (string line in File.ReadAllLines(file + ".log", Encoding.UTF8))
                    {
                        if (string.IsNullOrWhiteSpace(line)) continue;
                        var sample = JsonUtility.FromJson<Sample>(line);
                        if (sample != null && !string.IsNullOrEmpty(sample.t)) _pending.Add(sample);
                    }
                }
            }
            catch (IOException error) { Debug.LogWarning("Registro 1 Hz: no se pudo leer la cola. " + error.Message, this); }
            catch (ArgumentException error) { Debug.LogWarning("Registro 1 Hz: cola con formato no válido. " + error.Message, this); }
            if (_pending.Count > 0) Status = "Registro 1 Hz: " + _pending.Count + " muestras pendientes de una ejecución anterior.";
        }

        // -------------------------------------------------------------- panel

        /// <summary>
        /// El ancla de la mano izquierda del OVRCameraRig, hermana de la cámara.
        /// Si no aparece se devuelve null y el panel vuelve a seguir la mirada.
        /// </summary>
        private Transform AnclaMunecaIzquierda()
        {
            for (Transform t = _head; t != null; t = t.parent)
            {
                Transform ancla = t.Find("LeftHandAnchor");
                if (ancla != null) return ancla;
            }
            return null;
        }

        private void BuildPanel()
        {
            var go = new GameObject("SRD_Registro1Hz", typeof(RectTransform), typeof(Canvas));
            _panel = go.GetComponent<RectTransform>();
            // Más alto que antes: ahora recoge también los números por mano, que se
            // dibujaban al frente y no son para el paciente.
            _panel.sizeDelta = new Vector2(900f, 270f);
            // A 25 cm del ojo, no a 1,6 m: el mismo lienzo necesita cinco veces menos
            // escala para ocupar lo mismo. 900 x 0.0002 = 18 cm de ancho.
            _panel.localScale = Vector3.one * 0.0002f;
            var canvas = go.GetComponent<Canvas>();
            canvas.renderMode = RenderMode.WorldSpace;
            canvas.worldCamera = _head.GetComponent<Camera>();
            canvas.sortingOrder = 14;

            var background = new GameObject("Fondo", typeof(RectTransform), typeof(Image));
            background.transform.SetParent(_panel, false);
            var backRect = background.GetComponent<RectTransform>();
            backRect.anchorMin = Vector2.zero; backRect.anchorMax = Vector2.one;
            backRect.offsetMin = backRect.offsetMax = Vector2.zero;
            var image = background.GetComponent<Image>();
            image.color = RehabUIKit.Fondo;   // opaco: sobre passthrough se lee mejor
            image.raycastTarget = false;

            var textObject = new GameObject("Texto", typeof(RectTransform), typeof(TextMeshProUGUI));
            textObject.transform.SetParent(_panel, false);
            var textRect = textObject.GetComponent<RectTransform>();
            textRect.anchorMin = textRect.anchorMax = textRect.pivot = new Vector2(0.5f, 0.5f);
            textRect.sizeDelta = new Vector2(870f, 255f);
            _panelText = textObject.GetComponent<TextMeshProUGUI>();
            if (TMP_Settings.defaultFontAsset != null) _panelText.font = TMP_Settings.defaultFontAsset;
            _panelText.fontSize = RehabUIKit.NotaPt;
            _panelText.richText = false;
            _panelText.alignment = TextAlignmentOptions.TopLeft;
            _panelText.color = RehabUIKit.Texto;
            _panelText.raycastTarget = false;
            _panelText.overflowMode = TextOverflowModes.Overflow;

            // Va en la muñeca izquierda, como un reloj, y no delante de la cara.
            // Este panel es para quien monta el sistema: lleva el UUID, la telemetría
            // y los números por mano. En la vista frontal competía con las
            // instrucciones del paciente y acababa tapándolas, porque quedaba a 14,7°
            // bajo la mirada y el HUD del ejercicio a 21,8°, con el doble de ancho.
            // Aquí sólo se ve cuando giras el brazo para mirarlo, que es justo cuando
            // lo quieres, y no hace falta ningún botón para ocultarlo.
            Transform muneca = AnclaMunecaIzquierda();
            if (muneca != null)
            {
                _panel.SetParent(muneca, false);
                _panel.localPosition = desplazamientoMuneca;
                _panel.localRotation = Quaternion.Euler(inclinacionMuneca, 0f, 0f);
            }
            else
            {
                // Rig sin ancla de mano: mejor seguir la mirada que no verlo nunca.
                Debug.LogWarning("Registro 1 Hz: no encontré LeftHandAnchor; el panel " +
                    "vuelve a seguir la mirada y puede tapar el ejercicio.", this);
                _panel.localScale = Vector3.one * 0.001f;
                RehabUIFollow.AsBadge(_panel.gameObject, _head, panelDistance, -0.42f);
            }
            _panel.gameObject.SetActive(false);
        }

        private void UpdatePanel()
        {
            if (_panel == null || _panelText == null || _head == null) return;
            bool visible = showPanel && sender.SelectedSession != null;
            if (_panel.gameObject.activeSelf != visible) _panel.gameObject.SetActive(visible);
            if (!visible) return;

            // La colocación la lleva LazyFollow, configurado en BuildPanel. Antes se
            // reposicionaba aquí cada fotograma, lo que lo dejaba rígido a la cabeza.

            // UUID visible para comprobar que visor, tablet y Raspberry usan la misma sesión.
            var exercise = sender != null ? sender.exercise : null;
            string manos = exercise != null && !string.IsNullOrEmpty(exercise.HandDetail)
                ? exercise.HandDetail + "\n" : "";
            _panelText.text =
                "SESION ACTUAL\n" + _sessionId + "\n" +
                (string.IsNullOrEmpty(AssignmentSummary) ? "" : "Control VR: " + AssignmentSummary + "\n") +
                "Enviadas: " + SentCount + "   Pendientes: " + _pending.Count + "\n" +
                manos + Status;
        }
    }
}
