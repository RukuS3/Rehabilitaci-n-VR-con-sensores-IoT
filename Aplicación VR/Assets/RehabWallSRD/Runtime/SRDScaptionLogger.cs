using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using RehabScaption;
using UnityEngine;
using UnityEngine.Networking;
using UnityEngine.Scripting;

namespace RehabWall.SRD
{
    /// <summary>
    /// Registro exclusivo del ejercicio 3; no usa sensor_readings ni sensor_id.
    /// Utiliza la sesión existente. No inicia ni cierra sesiones.
    /// Persiste antes de enviar. Un rechazo de datos se aísla sin perder el resto.
    /// </summary>
    [DefaultExecutionOrder(800), DisallowMultipleComponent]
    public sealed class SRDScaptionLogger : MonoBehaviour
    {
        public SRDPostureSender sender;
        public RehabScaptionExercise exercise;
        [Min(1f)] public float sampleSeconds = 1f;
        [Min(2f)] public float flushSeconds = 5f;
        [Range(1, 100)] public int batchSize = 30;
        // Solo manos reales: una fuente IMU externa detiene la captura.
        [Serializable, Preserve] private sealed class Plan { public string session_id; public string exercise_id; public int repetitions; public int series; }
        private Plan _plan;
        private string _boundSession = "";
        private int _boundSeries;
        private float _nextPlan;
        public string Status => _captureStatus + " | " + _deliveryStatus +
            (string.IsNullOrEmpty(_storageWarning) ? "" : " | " + _storageWarning);
        public int PendingCount => _pending.Count;
        public int SentCount { get; private set; }
        public int RejectedCount { get; private set; }

        [Serializable, Preserve] private sealed class JwtSubject { public string sub; }
        [Serializable, Preserve] private sealed class Profile { public string role; public bool active; }
        [Serializable, Preserve] private sealed class SampleIdentity { public string client_sample_id; }
        [Serializable, Preserve] private sealed class Receipt { public string client_sample_id; public long id; }
        [Serializable, Preserve] private sealed class ApiError { public string code; public string message; }
        private sealed class Response { public long code; public string body = ""; }

        private readonly List<string> _pending = new List<string>();
        private readonly string _run = Guid.NewGuid().ToString();
        private long _sequence;
        private string _owner = "", _folder = "";
        private string _captureStatus = "Registro: inicia sesión como paciente.";
        private string _deliveryStatus = "Sin envíos pendientes.";
        private string _storageWarning = "";
        private float _nextSample, _nextFlush, _nextProfile, _clockAt;
        private int _failures;
        private bool _busy, _paused, _focused = true, _wasDone;
        private Profile _profile;
        private UnityWebRequest _request;
        private RehabScaptionExercise _subscribed;
        private object _clockState;
        private DateTimeOffset _serverTime;

        private void OnEnable()
        {
            if (sender == null) sender = GetComponent<SRDPostureSender>();
            SyncSubscription(); _nextProfile = _nextFlush = 0f;
        }
        private void SyncSubscription()
        {
            if (ReferenceEquals(_subscribed, exercise)) return;
            if (_subscribed != null) _subscribed.onRepetition.RemoveListener(OnRepetition);
            _subscribed = exercise;
            if (_subscribed != null) _subscribed.onRepetition.AddListener(OnRepetition);
        }
        private void OnDisable()
        {
            if (_subscribed != null) _subscribed.onRepetition.RemoveListener(OnRepetition);
            _subscribed = null; Abort();
        }
        private void OnApplicationPause(bool paused) { _paused = paused; if (paused) Abort(); }
        private void OnApplicationFocus(bool focused) { _focused = focused; if (!focused) Abort(); }
        private void Abort()
        {
            if (_request != null) { _request.Abort(); _request.Dispose(); _request = null; }
            StopAllCoroutines(); _busy = false; _clockState = null;
        }
        private void PublishStatus()
        {
            if (exercise != null) exercise.TelemetryStatus = Status + " | pendientes " + PendingCount +
                " | apartadas para revisión " + RejectedCount;
        }
        private void LateUpdate()
        {
            SyncSubscription();
            if (_paused || !_focused) { _captureStatus = "Captura pausada: visor sin foco."; PublishStatus(); return; }
            string owner = sender != null && sender.IsSignedIn ? ReadSubject(sender.AccessTokenForLogger) : "";
            if (owner != _owner) ChangeOwner(owner);
            if (!string.IsNullOrEmpty(_owner) && !_busy && Time.realtimeSinceStartup >= _nextProfile)
                StartCoroutine(CheckProfile());
            UpdateClock();
            string selected = sender != null && sender.SelectedSession != null ? sender.SelectedSession.id : "";
            if (selected != _boundSession) { _boundSession = selected; _boundSeries = 0; _plan = null; _nextPlan = 0f; }
            if (!_busy && _profile != null && _profile.active && _profile.role == "paciente" && _plan == null &&
                !string.IsNullOrEmpty(selected) && exercise != null && ReferenceEquals(sender.exercise, exercise) &&
                Time.realtimeSinceStartup >= _nextPlan) StartCoroutine(LoadPlan(selected));
            var protocolState = sender != null ? sender.GetComponent<SRDSessionProtocol>() : null;
            if (_plan != null && protocolState != null && protocolState.Fresh && protocolState.Current != null &&
                protocolState.Current.session_id == _boundSession && protocolState.Current.current_series != _boundSeries &&
                exercise != null && ReferenceEquals(sender.exercise, exercise)) {
                _boundSeries = protocolState.Current.current_series; exercise.repsTotal = _plan.repetitions; exercise.ResetAll();
            }
            UpdateCompletion(protocolState);
            _captureStatus = CaptureBlockReason();
            if (string.IsNullOrEmpty(_captureStatus))
            {
                _captureStatus = "Captura activa del ejercicio 3.";
                if (Time.realtimeSinceStartup >= _nextSample)
                {
                    _nextSample = Time.realtimeSinceStartup + Mathf.Max(1f, sampleSeconds);
                    Capture("periodic");
                }
            }
            if (!_busy && _profile != null && _profile.active && _profile.role == "paciente" &&
                _pending.Count > 0 && Time.realtimeSinceStartup >= _nextFlush)
                StartCoroutine(Flush());
            PublishStatus();
        }
        /// <summary>
        /// Al terminar las repeticiones: envía ya lo pendiente (sin esperar el próximo lote)
        /// y le dice al paciente si terminó el ejercicio o solo la serie, y si los datos llegaron.
        /// </summary>
        private void UpdateCompletion(SRDSessionProtocol protocol)
        {
            bool done = exercise != null && ReferenceEquals(sender != null ? sender.exercise : null, exercise) &&
                exercise.CurrentPhase == RehabScaptionExercise.Phase.Done;
            if (done && !_wasDone) _nextFlush = 0f;
            _wasDone = done;
            if (!done) return;
            var s = protocol != null && protocol.Fresh ? protocol.Current : null;
            bool moreSeries = s != null && s.series > 1 && s.current_series < s.series;
            string title = moreSeries
                ? "Serie " + s.current_series + " de " + s.series + " completada.\nBaja los brazos y espera la siguiente."
                : "¡Ejercicio completado!";
            string data = PendingCount > 0
                ? (_failures > 0 ? "Sin conexión: los datos quedan en el visor y se enviarán al volver la red."
                                 : "Enviando los datos...")
                : SentCount > 0 ? "Datos enviados." : "";
            exercise.DoneMessage = data.Length > 0 ? title + "\n<size=70%>" + data + "</size>" : title;
        }
        private void OnRepetition()
        {
            if (sender == null || !sender.IsSignedIn) return;
            string owner = ReadSubject(sender.AccessTokenForLogger);
            if (owner != _owner) ChangeOwner(owner);
            UpdateClock();
            var protocol = sender.GetComponent<SRDSessionProtocol>();
            if (protocol != null && protocol.Fresh && protocol.Current != null && protocol.Current.phase == "trabajo")
                Capture("repetition");
            PublishStatus();
        }
        private static string ReadSubject(string token)
        {
            // Identifica la carpeta local. El servidor valida firma y permisos.
            try
            {
                string[] parts = token.Split('.'); if (parts.Length != 3) return "";
                string body = parts[1].Replace('-', '+').Replace('_', '/');
                body = body.PadRight(body.Length + (4 - body.Length % 4) % 4, '=');
                var value = JsonUtility.FromJson<JwtSubject>(Encoding.UTF8.GetString(Convert.FromBase64String(body)));
                return value != null && Guid.TryParse(value.sub, out Guid id) ? id.ToString() : "";
            }
            catch (Exception) { return ""; }
        }
        private void ChangeOwner(string owner)
        {
            Abort(); _plan = null; _boundSession = ""; _boundSeries = 0; _owner = owner; _pending.Clear(); _profile = null; _storageWarning = "";
            SentCount = RejectedCount = _failures = 0;
            _nextSample = _nextFlush = _nextProfile = 0f; _folder = "";
            if (string.IsNullOrEmpty(owner)) { _deliveryStatus = "Los pendientes se conservan en el visor."; return; }
            try
            {
                _folder = Path.Combine(Application.persistentDataPath, "RehabScaptionTelemetry", owner);
                Directory.CreateDirectory(_folder);
                _pending.AddRange(Directory.GetFiles(_folder, "*.json").OrderBy(File.GetCreationTimeUtc));
                string rejected = Path.Combine(_folder, "Rejected");
                RejectedCount = Directory.Exists(rejected) ? Directory.GetFiles(rejected, "*.json").Length : 0;
                _deliveryStatus = _pending.Count > 0 ? "Recuperando pendientes del paciente." : "Sin envíos pendientes.";
            }
            catch (Exception e) when (e is IOException || e is UnauthorizedAccessException)
            { _folder = ""; _deliveryStatus = "No se puede abrir el registro local. Revisa el almacenamiento."; }
        }
        private string CaptureBlockReason()
        {
            if (_paused || !_focused) return "Captura pausada: visor sin foco.";
            if (sender == null) return "No registra: falta conectar SRDPostureSender.";
            if (!sender.IsSignedIn || string.IsNullOrEmpty(_owner)) return "No registra: inicia sesión como paciente.";
            if (!Uri.TryCreate(sender.BaseUrlForLogger, UriKind.Absolute, out Uri endpoint) || endpoint.Scheme != "https")
                return "No registra: configura una URL HTTPS válida en SRD.";
            if (_profile == null) return "No registra: verificando el rol de la cuenta. Revisa conexión si persiste.";
            if (!_profile.active) return "No registra: la cuenta está inactiva.";
            if (_profile.role != "paciente") return "No registra: cuenta " + _profile.role +
                ". El visor debe usar la cuenta del paciente; el kinesiólogo consulta desde la tablet.";
            var session = sender.SelectedSession;
            if (session == null) return "No registra: selecciona una sesión del paciente.";
            if (session.patient_id != _owner) return "No registra: la sesión pertenece a otro paciente. Cambia cuenta o sesión.";
            if (session.status != "en_progreso") return "No registra: la sesión está cerrada.";
            if (string.IsNullOrEmpty(_folder)) return "No registra: almacenamiento local no disponible.";
            if (exercise == null) return "No registra: falta conectar RehabScaptionExercise.";
            if (!ReferenceEquals(sender.exercise, exercise) || !exercise.isActiveAndEnabled)
                return "No registra elevación: el ejercicio activo es otro. Revisa el selector y nombre de sesión.";
            if (exercise.HasExternalSource) return "No registra: ejercicio 3 solo visor. Deja armSource vacío.";
            if (exercise.UsesSrdSensors) return "No registra: desactiva useSrdSensors en el ejercicio 3.";
            if (_plan == null || _plan.session_id != session.id) return "No registra: preparando la pauta del ejercicio 3 (SQL 21).";
            var protocol = sender.GetComponent<SRDSessionProtocol>();
            if (protocol == null) return "No registra: falta SRDSessionProtocol.";
            if (!protocol.Fresh || protocol.Current == null || _clockState == null)
                return "No registra: protocolo/reloj sin actualizar. Revisa la conexión del visor.";
            if (protocol.Current.session_id != session.id) return "No registra: protocolo y sesión seleccionada no coinciden.";
            if (protocol.Current.phase != "trabajo" && protocol.Current.phase != "espera" && protocol.Current.phase != "descanso")
                return "No registra: fase del protocolo no habilitada.";
            var phase = exercise.CurrentPhase;
            if (phase == RehabScaptionExercise.Phase.Done) return "Repeticiones completas: sin muestras hasta la siguiente serie.";
            if (phase != RehabScaptionExercise.Phase.Ready && phase != RehabScaptionExercise.Phase.Lifting &&
                phase != RehabScaptionExercise.Phase.Lowering) return "Esperando colocación/calibración de manos del ejercicio.";
            if (_pending.Count >= 10000) return "No registra: cola llena. Recupera la conexión antes de continuar.";
            return "";
        }
        private IEnumerator LoadPlan(string session)
        {
            _busy = true; string owner = _owner; _nextPlan = Time.realtimeSinceStartup + 15f;
            try {
                var response = new Response();
                yield return Request("POST", "/rest/v1/rpc/preparar_elevacion_vr", "{\"p_session_id\":\"" + session + "\"}", response);
                if (owner != _owner || sender == null || sender.SelectedSession == null || sender.SelectedSession.id != session) yield break;
                Plan plan = null;
                try { if (response.code >= 200 && response.code < 300) plan = JsonUtility.FromJson<Plan>(response.body); } catch (Exception) { }
                if (plan != null && plan.session_id == session && plan.repetitions > 0 && plan.series > 0) {
                    _plan = plan; exercise.repsTotal = plan.repetitions; exercise.ResetAll();
                    _deliveryStatus = "Pauta del paciente cargada. Calibra antes de comenzar.";
                } else _deliveryStatus = "No se pudo preparar la sesión (HTTP " + response.code + "). Revisa SQL 21, asignación y usa una sesión nueva.";
            } finally { _busy = false; }
        }

        private IEnumerator CheckProfile()
        {
            _busy = true; string owner = _owner;
            try
            {
                var response = new Response();
                yield return Request("GET", "/rest/v1/profiles?select=role,active&id=eq." + owner, null, response);
                if (owner != _owner) yield break;
                Profile[] profiles;
                if (response.code >= 200 && response.code < 300 && SRDJson.TryArray(response.body, out profiles) && profiles.Length == 1)
                { _profile = profiles[0]; _nextProfile = Time.realtimeSinceStartup + 60f; }
                else
                { _profile = null; _nextProfile = Time.realtimeSinceStartup + 15f;
                  _deliveryStatus = "No se pudo verificar el rol (HTTP " + response.code + "). Se reintentará automáticamente."; }
            }
            finally { _busy = false; }
        }
        private void UpdateClock()
        {
            var protocol = sender != null ? sender.GetComponent<SRDSessionProtocol>() : null;
            if (protocol == null || !protocol.Fresh || protocol.Current == null) { _clockState = null; return; }
            if (ReferenceEquals(_clockState, protocol.Current)) return;
            if (!DateTimeOffset.TryParse(protocol.Current.server_now, CultureInfo.InvariantCulture,
                DateTimeStyles.AssumeUniversal, out DateTimeOffset serverTime)) { _clockState = null; return; }
            _clockState = protocol.Current; _serverTime = serverTime; _clockAt = Time.realtimeSinceStartup;
        }
        private void Capture(string kind)
        {
            string reason = CaptureBlockReason();
            if (!string.IsNullOrEmpty(reason)) { _captureStatus = reason; return; }
            var protocol = sender.GetComponent<SRDSessionProtocol>();
            string id = Guid.NewGuid().ToString();
            string captured = _serverTime.AddSeconds(Mathf.Max(0f, Time.realtimeSinceStartup - _clockAt))
                .UtcDateTime.ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'", CultureInfo.InvariantCulture);
            string payload = Payload(id, captured, kind, sender.SelectedSession.id, protocol.Current.phase, protocol.Current.current_series);
            string path = Path.Combine(_folder, id + ".json");
            try
            {
                File.WriteAllText(path + ".tmp", payload, new UTF8Encoding(false));
                File.Move(path + ".tmp", path); _pending.Add(path); _sequence++;
                _captureStatus = "Medición guardada en el visor.";
            }
            catch (Exception e) when (e is IOException || e is UnauthorizedAccessException)
            { _captureStatus = "No se pudo guardar esta medición. Revisa el almacenamiento."; }
        }
        private string Payload(string id, string captured, string kind, string sessionId, string protocolPhase, int series)
        {
            var v = exercise.CaptureFrame(kind == "repetition");
            var b = new StringBuilder("{");
            Action<string, string> field = (key, value) => { if (b.Length > 1) b.Append(','); b.Append('"').Append(key).Append("\":").Append(value); };
            Func<string, string> quote = text => "\"" + text + "\"";
            field("session_id", quote(sessionId)); field("client_sample_id", quote(id));
            field("acquisition_run_id", quote(_run)); field("cycle_id", quote(v.cycleId));
            field("sample_sequence", _sequence.ToString(CultureInfo.InvariantCulture)); field("recorded_at", quote(captured));
            field("sample_kind", quote(kind)); field("protocol_phase", quote(protocolPhase));
            field("series_index", Math.Max(1, series).ToString(CultureInfo.InvariantCulture));
            field("exercise_phase", quote(v.phase)); field("left_tracked", Bool(v.left.tracked)); field("right_tracked", Bool(v.right.tracked));
            field("evaluation_valid", Bool(v.evaluated)); field("posture_correct", Bool(v.postureCorrect));
            field("compensating", Bool(v.compensating)); field("head_drift_m", Number(v.headDrift));
            field("reps_completed", v.repetitions.ToString(CultureInfo.InvariantCulture)); field("hold_elapsed_seconds", Number(v.holdElapsed));
            field("left_elevation_deg", Number(v.left.elevation)); field("right_elevation_deg", Number(v.right.elevation));
            field("left_plane_dev_deg", Number(v.left.plane)); field("right_plane_dev_deg", Number(v.right.plane));
            field("left_extension_ratio", Number(v.left.extension)); field("right_extension_ratio", Number(v.right.extension));
            field("left_thumb_dot", Number(v.left.thumb)); field("right_thumb_dot", Number(v.right.thumb));
            field("arm_direction_deg", Number(exercise.armDirectionAngle));
            field("target_elevation_deg", Number(exercise.targetElevation));
            field("target_tolerance_deg", Number(exercise.targetTolerance));
            field("max_plane_dev_deg", Number(exercise.maxPlaneDeviation));
            field("min_extension_ratio", Number(exercise.minExtensionRatio));
            field("max_asymmetry_deg", Number(exercise.maxAsymmetry));
            field("max_head_drift_m", Number(exercise.maxHeadDrift));
            field("min_thumb_up_dot", Number(exercise.minThumbUpDot));
            field("hold_goal_seconds", Number(exercise.holdSeconds));
            field("require_thumb_up", Bool(exercise.requireThumbUp));
            return b.Append('}').ToString();
        }
        private static string Bool(bool? n) => n.HasValue ? (n.Value ? "true" : "false") : "null";
        private static string Number(float? n) => n.HasValue ? Number(n.Value) : "null";
        private static bool Finite(float n) => !float.IsNaN(n) && !float.IsInfinity(n);
        private static string Number(float n) => Finite(n) ? n.ToString("R", CultureInfo.InvariantCulture) : "null";

        // JSON de error de PostgREST: solo los errores de una muestra se apartan.
        // Autenticación, RLS global, función ausente, red y 5xx conservan toda la cola.
        private static ApiError ParseError(string body)
        {
            try { return JsonUtility.FromJson<ApiError>(body) ?? new ApiError(); }
            catch (Exception) { return new ApiError(); }
        }
        private static bool IsSampleRejection(long http, ApiError error)
        {
            if (http != 400 && http != 403 && http != 409 && http != 422) return false;
            string code = error.code ?? "";
            return code.StartsWith("22", StringComparison.Ordinal) || code.StartsWith("23", StringComparison.Ordinal) ||
                (code == "42501" && error.message == "Sesión no disponible para este paciente.");
        }
        private bool Quarantine(string file, long http, string code)
        {
            try
            {
                string directory = Path.Combine(_folder, "Rejected"); Directory.CreateDirectory(directory);
                string destination = Path.Combine(directory, Path.GetFileNameWithoutExtension(file) + "-" + Guid.NewGuid().ToString("N"));
                File.WriteAllText(destination + ".reason.txt", "UTC: " + DateTime.UtcNow.ToString("O") +
                    "\nHTTP: " + http + "\nCódigo: " + code + "\nConservar para revisión; no reenviar sin corregir la causa.");
                File.Move(file, destination + ".json");
                _pending.Remove(file); RejectedCount++;
                _deliveryStatus = "Muestra rechazada apartada para revisión. Las demás siguen enviándose.";
                return true;
            }
            catch (Exception e) when (e is IOException || e is UnauthorizedAccessException)
            { _storageWarning = "No se pudo apartar una muestra. Se conserva el original; revisa almacenamiento."; return false; }
        }
        private void ScheduleRetry(long http)
        {
            _failures = Math.Min(_failures + 1, 5);
            _nextFlush = Time.realtimeSinceStartup + Math.Min(60f, 5f * (1 << (_failures - 1)));
            if (http == 401 || http == 403) { _profile = null; _nextProfile = Time.realtimeSinceStartup + 5f; }
            _deliveryStatus = http == 404 ? "Falta la función SQL 21 o la URL es incorrecta. Pendientes conservados; reintento automático."
                : http == 401 || http == 403 ? "Envío sin autorización (HTTP " + http + "). Revisa cuenta/permisos. Cola conservada; reintento automático."
                : "Sin confirmación (HTTP " + http + "). Cola conservada; reintento automático en hasta 60 s.";
        }
        private IEnumerator Flush()
        {
            _busy = true; string owner = _owner;
            _nextFlush = Time.realtimeSinceStartup + Mathf.Max(2f, flushSeconds);
            var batches = new Queue<string[]>();
            batches.Enqueue(_pending.Take(Mathf.Clamp(batchSize, 1, 100)).ToArray());
            try
            {
                while (batches.Count > 0 && owner == _owner)
                {
                    var files = new List<string>(); var payloads = new List<string>(); var ids = new HashSet<string>();
                    foreach (string path in batches.Dequeue())
                    {
                        string body = null;
                        try { body = File.ReadAllText(path, Encoding.UTF8); }
                        catch (FileNotFoundException) { _pending.Remove(path); _storageWarning = "Falta un archivo local pendiente. Revisa el almacenamiento."; }
                        catch (Exception e) when (e is IOException || e is UnauthorizedAccessException)
                        { _storageWarning = "No se puede leer una muestra local. Se conserva y se continúa con las demás."; }
                        if (body == null) continue;
                        SampleIdentity item = null;
                        try { item = JsonUtility.FromJson<SampleIdentity>(body); } catch (Exception) { }
                        if (item == null || !Guid.TryParse(item.client_sample_id, out _) || !ids.Add(item.client_sample_id))
                        { Quarantine(path, 0, "LOCAL_JSON_O_UUID_INVALIDO"); continue; }
                        files.Add(path); payloads.Add(body);
                    }
                    if (files.Count == 0) continue;
                    var response = new Response();
                    yield return Request("POST", "/rest/v1/rpc/registrar_muestras_elevacion",
                        "{\"p_samples\":[" + string.Join(",", payloads) + "]}", response);
                    if (owner != _owner) yield break;
                    Receipt[] receipts;
                    if (response.code >= 200 && response.code < 300 && SRDJson.TryArray(response.body, out receipts) &&
                        receipts != null && receipts.Length == ids.Count &&
                        receipts.All(r => r != null && r.id > 0 && ids.Contains(r.client_sample_id)) &&
                        receipts.Select(r => r.client_sample_id).Distinct().Count() == ids.Count)
                    {
                        _failures = 0;
                        foreach (string file in files)
                        {
                            try { File.Delete(file); _pending.Remove(file); SentCount++; }
                            catch (Exception e) when (e is IOException || e is UnauthorizedAccessException)
                            { _storageWarning = "Confirmado, pero no se pudo limpiar un archivo. El reenvío es idempotente."; }
                        }
                        _deliveryStatus = "Mediciones confirmadas en la base. Apartadas para revisión: " + RejectedCount + ".";
                        continue;
                    }
                    var error = ParseError(response.body);
                    if (IsSampleRejection(response.code, error))
                    {
                        if (files.Count == 1) Quarantine(files[0], response.code, error.code);
                        else
                        {
                            // El RPC es atómico: si rechazó el lote, ninguna fila nueva se guardó.
                            // Dividirlo localiza la muestra inválida y permite confirmar las válidas.
                            int middle = files.Count / 2;
                            batches.Enqueue(files.Take(middle).ToArray()); batches.Enqueue(files.Skip(middle).ToArray());
                        }
                        continue;
                    }
                    ScheduleRetry(response.code); yield break;
                }
            }
            finally { _busy = false; PublishStatus(); }
        }
        private IEnumerator Request(string method, string path, string body, Response response)
        {
            string url = sender != null ? sender.BaseUrlForLogger : "";
            if (!Uri.TryCreate(url, UriKind.Absolute, out Uri parsed) || parsed.Scheme != "https")
            { response.code = 0; _deliveryStatus = "Configura una URL HTTPS válida en SRD."; yield break; }
            UnityWebRequest request = null; UnityWebRequestAsyncOperation operation = null;
            try
            {
                request = new UnityWebRequest(url.TrimEnd('/') + path, method);
                if (body != null) request.uploadHandler = new UploadHandlerRaw(Encoding.UTF8.GetBytes(body));
                request.downloadHandler = new DownloadHandlerBuffer(); request.timeout = 15;
                request.SetRequestHeader("Content-Type", "application/json");
                request.SetRequestHeader("apikey", sender.PublicKeyForLogger);
                request.SetRequestHeader("Authorization", "Bearer " + sender.AccessTokenForLogger);
                _request = request; operation = request.SendWebRequest();
            }
            catch (Exception)
            { if (request != null) request.Dispose(); _request = null; response.code = 0; }
            if (operation == null) yield break;
            try
            {
                yield return operation;
                response.code = request.responseCode;
                response.body = request.downloadHandler != null ? request.downloadHandler.text : "";
            }
            finally
            {
                if (ReferenceEquals(_request, request)) { request.Dispose(); _request = null; }
            }
        }
        [ContextMenu("Reintentar envio")]
        public void Retry()
        {
            // Atajo de diagnóstico en Editor. La recuperación normal en Quest es automática.
            Abort(); _failures = 0; _nextFlush = _nextProfile = 0f;
            _deliveryStatus = "Reintento solicitado; no se reincorporan muestras apartadas.";
        }
    }
}
