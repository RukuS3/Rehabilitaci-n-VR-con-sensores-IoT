using System;
using System.Collections;
using System.Collections.Generic;
using System.Text;
using UnityEngine;
using UnityEngine.Events;
using UnityEngine.Scripting;
using UnityEngine.Networking;

namespace RehabWall.SRD
{
    /// <summary>
    /// Envía una lectura positiva por sesión/sensor usando el esquema SRD existente.
    /// No crea sesiones, no las completa y no altera la detección ni la calibración.
    /// El esquema original no ofrece una clave idempotente: ante un POST incierto,
    /// sólo permite consultar su resultado, nunca repetirlo automáticamente.
    /// </summary>
    [DefaultExecutionOrder(500)]
    [DisallowMultipleComponent]
    public sealed class SRDPostureSender : MonoBehaviour
    {
        public SRDConnectionConfig config;
        [Tooltip("Ejercicio activo. Con varios ejercicios en la escena lo cambia RehabExerciseSelector.")]
        public RehabExercise exercise;
        public UnityEvent onReadingSaved = new UnityEvent();

        public string Status { get; private set; } = "SRD: inicia sesión y selecciona la sesión de rehabilitación.";
        public int ViewVersion { get; private set; }
        public bool IsBusy { get; private set; }
        internal bool IsProtocolBusy { get; private set; }
        public bool IsSignedIn => !string.IsNullOrEmpty(_accessToken) && _profile != null;
        public bool IsArmed { get; private set; }
        public bool WasSaved { get; private set; }
        public bool HasPendingPose { get; private set; }
        public bool HasUnconfirmedSend { get; private set; }
        public bool SelectedSessionEnded => SelectedSession != null &&
            (SelectedSession.status == "completada" || SelectedSession.status == "cancelada");
        public string SessionOutcomeText => !SelectedSessionEnded ? "" :
            SelectedSession.status == "completada" ? "Sesión completada." : "Sesión cancelada.";
        public bool CanArm => IsSignedIn && !SelectedSessionEnded && !IsBusy && SelectedSession != null && SelectedSensor != null &&
            !WasSaved && !HasPendingPose && !HasUnconfirmedSend;
        // Continuar el ejercicio no exige volver a guardar el logro puntual.
        public bool CanContinueExercise => IsSignedIn && !SelectedSessionEnded && !IsBusy && !_paused && _focused &&
            SelectedSession != null && (SelectedSensor != null || SessionWithoutSensors);
        /// <summary>
        /// La sesión elegida es de un ejercicio sin sensores en SRD (UsesSrdSensors = false):
        /// se acepta sin "Postura correcta VR" y no hay logro puntual que guardar.
        /// </summary>
        public bool SessionWithoutSensors { get; private set; }
        public long SavedReadingId { get; private set; }
        public string SignedInName => _profile != null ? _profile.full_name : "";
        public IReadOnlyList<SRDSession> Sessions => _sessions;
        public SRDSession SelectedSession { get; private set; }
        public SRDSensor SelectedSensor { get; private set; }

        // Acceso de solo lectura para SRDAlignmentLogger, que comparte esta misma
        // cuenta y sesión ya validadas en lugar de pedir credenciales aparte.
        // No expone el refresh token ni permite alterar la autenticación. Si el
        // acceso caduca, aquel recibe 401, conserva sus muestras en disco y espera
        // a que se reabra el panel; nunca renueva por su cuenta para no interferir
        // con una petición en curso de este componente.
        internal string AccessTokenForLogger => _accessToken;
        internal string BaseUrlForLogger => _baseUrl;
        internal string PublicKeyForLogger => _publicKey;

        // Credenciales/tokens únicamente en memoria. Nunca PlayerPrefs, escena ni logs.
        [NonSerialized] private string _accessToken, _refreshToken, _userId;
        private float _expiresAt;
        private SRDProfile _profile;
        private readonly List<SRDSession> _sessions = new List<SRDSession>();
        private UnityWebRequest _activeRequest;
        private RehabExercise _subscribedExercise;
        private bool _poseEvent, _sawIncorrect, _postStarted, _paused, _sendScheduled;
        private string _baseUrl, _publicKey;
        private bool _focused = true;
        private bool _resumeRefreshPending;
        private int _resumeRefreshAttempts;
        private float _resumeRefreshAfter;

        private sealed class Response
        {
            public bool ok;
            public long code;
            public string body;
        }

        private void OnEnable()
        {
            if (GetComponent<SRDSessionProtocol>() == null) gameObject.AddComponent<SRDSessionProtocol>();
            if (exercise == null) exercise = GetComponent<RehabExercise>();
            if (exercise == null) { SetStatus("SRD: falta asignar el ejercicio."); return; }
            Subscribe(exercise);
        }

        private void OnDisable()
        {
            Subscribe(null);
            Interrupt();
        }

        private void Subscribe(RehabExercise target)
        {
            if (_subscribedExercise != null) _subscribedExercise.AchievementEvent.RemoveListener(OnPostureCorrect);
            _subscribedExercise = target;
            if (_subscribedExercise != null) _subscribedExercise.AchievementEvent.AddListener(OnPostureCorrect);
        }

        /// <summary>
        /// Cambia el ejercicio activo. Lo llama RehabExerciseSelector al elegir una
        /// sesión de otro ejercicio. Desarma el registro: un logro del ejercicio
        /// anterior nunca se acredita al nuevo.
        /// </summary>
        public void SetExercise(RehabExercise target)
        {
            if (target == null || target == exercise) return;
            IsArmed = false; _poseEvent = false; _sendScheduled = false;
            exercise = target;
            if (isActiveAndEnabled) Subscribe(target);
            _sawIncorrect = !target.PostureCorrect;
        }
        private void OnDestroy() { ForgetAuthentication(); }
        private void OnApplicationPause(bool paused)
        {
            _paused = paused;
            if (paused) Interrupt();
        }
        private void OnApplicationFocus(bool focused)
        {
            _focused = focused;
            if (!focused) Interrupt();
        }
        private void Interrupt()
        {
            // La recarga no depende de que vr_pulso logre descubrir la sesión.
            // Se procesa al recuperar foco, después de liberar las operaciones.
            if (IsSignedIn)
            {
                _resumeRefreshPending = true;
                _resumeRefreshAttempts = 0;
                _resumeRefreshAfter = 0f;
            }
            bool hadRequest = IsBusy;
            if (_postStarted) HasUnconfirmedSend = true;
            if (_activeRequest != null) _activeRequest.Abort();
            StopAllCoroutines();
            if (_activeRequest != null) { _activeRequest.Dispose(); _activeRequest = null; }
            IsBusy = false;
            IsProtocolBusy = false;
            IsArmed = false;
            _poseEvent = false;
            _postStarted = false;
            _sendScheduled = false;
            if (HasUnconfirmedSend) SetStatus("Envío sin confirmar. Abre SRD y pulsa Verificar; no se reenviará automáticamente.");
            else if (hadRequest || HasPendingPose) SetStatus("Operación interrumpida. Abre SRD para revisar el estado antes de continuar.");
            else if (IsSignedIn && SelectedSession != null && !WasSaved) SetStatus("Registro pausado. Abre SRD y vuelve a activar el registro.");
        }

        private void OnPostureCorrect() { if (IsArmed) _poseEvent = true; }
        private void LateUpdate()
        {
            if (_paused || !_focused) return;
            if (_resumeRefreshPending && _resumeRefreshAttempts < 3 && IsSignedIn &&
                CanStart() && !IsProtocolBusy && Time.realtimeSinceStartup >= _resumeRefreshAfter)
            {
                _resumeRefreshAttempts++;
                Run(LoadSessions());
            }
            if (IsArmed && exercise != null && exercise.isActiveAndEnabled)
            {
                if (!exercise.PostureCorrect) _sawIncorrect = true;
                // El evento de pared se emite ANTES de actualizar BothCorrect. Se lee aquí,
                // después del LateUpdate(200) del ejercicio, no desde el propio callback.
                if (_poseEvent)
                {
                    _poseEvent = false;
                    bool fresh = _sawIncorrect || !exercise.NeedsRepositionBeforeAchievement;
                    if (fresh && exercise.IsReadyToMeasure && exercise.PostureCorrect && exercise.TrackingReliable)
                    {
                        HasPendingPose = true;
                        IsArmed = false;
                        _sendScheduled = true;
                        SetStatus("Postura detectada. Comprobando sesión y guardado...");
                    }
                }
            }
            // Se agenda UNA vez, incluso si otra consulta estaba en curso. Un fallo
            // no genera reintentos de escritura en cada fotograma.
            if (_sendScheduled && !IsBusy)
            {
                _sendScheduled = false;
                if (HasPendingPose && !HasUnconfirmedSend && !WasSaved) Run(SavePending());
            }
        }

        public void Login(string email, string password)
        {
            if (!CanStart()) return;
            if (IsSignedIn) { SetStatus("Desconecta la cuenta actual antes de cambiar de usuario."); return; }
            if (string.IsNullOrWhiteSpace(email) || string.IsNullOrEmpty(password))
            { SetStatus("Escribe correo y contraseña de una cuenta SRD autorizada."); return; }
            if (config == null) { SetStatus("Asigna la configuración SRDConnection al componente."); return; }
            if (!config.Validate(out string problem)) { SetStatus(problem); return; }
            _baseUrl = config.BaseUrl;
            _publicKey = config.publicKey.Trim();
            Run(LoginRoutine(email.Trim(), password));
        }

        public void RefreshSessions()
        {
            if (!CanStart() || !RequireLogin()) return;
            // Consultar la lista no cambia SelectedSession ni el resultado pendiente.
            // SelectSession mantiene su bloqueo para impedir trasladar una lectura.
            _resumeRefreshPending = false;
            IsArmed = false;
            Run(LoadSessions());
        }

        public void SelectSession(string id)
        {
            if (!CanStart() || !RequireLogin()) return;
            if (HasPendingPose || HasUnconfirmedSend)
            { SetStatus("Hay un resultado pendiente; no se trasladará a otra sesión."); return; }
            if (!Guid.TryParse(id, out _) || !_sessions.Exists(s => s.id == id))
            { SetStatus("Selecciona una sesión visible en la lista de esta cuenta."); return; }
            ClearSelection();
            Run(SelectRoutine(id));
        }

        public bool Arm()
        {
            if (!CanArm) { SetStatus("Selecciona una sesión válida sin resultado pendiente o ya guardado."); return false; }
            IsArmed = true;
            _poseEvent = false;
            _sawIncorrect = exercise != null && !exercise.PostureCorrect;
            SetStatus(_sawIncorrect ? "Registro activo: esperando una nueva postura correcta." :
                "Registro activo: retira y vuelve a colocar las manos para obtener una nueva validación.");
            return true;
        }
        public bool ContinueExercise()
        {
            if (!CanStart() || !RequireLogin() || !CanContinueExercise) return false;
            // Nunca limpiar la selección ni volver a enviar una postura guardada.
            // Un envío incierto se verifica con su botón, no se repite al reanudar.
            if (CanArm) return Arm();
            IsArmed = false;
            _poseEvent = false;
            if (SessionWithoutSensors)
            {
                SetStatus("Continúa la sesión. Este ejercicio no usa sensores de SRD: el visor envía el protocolo de la sesión.");
                return true;
            }
            SetStatus(WasSaved
                ? "Continúa la misma sesión. La postura ya está guardada; vuelve a fijar la pared y calibrar si se solicita."
                : "Continúa la misma sesión. El registro pendiente se conserva; usa Verificar para consultar su resultado.");
            return true;
        }
        public void Disarm()
        {
            IsArmed = false;
            _poseEvent = false;
            if (!WasSaved && !HasPendingPose && !HasUnconfirmedSend && SelectedSession != null)
                SetStatus("Registro desactivado. La detección del ejercicio sigue disponible.");
        }

        public void RetryPending()
        {
            if (!CanStart() || !RequireLogin()) return;
            if (HasUnconfirmedSend) { VerifyPending(); return; }
            if (!HasPendingPose || WasSaved) { SetStatus("No hay una postura detectada pendiente de envío."); return; }
            Run(SavePending());
        }
        public void VerifyPending()
        {
            if (!CanStart() || !RequireLogin() || SelectedSession == null || SelectedSensor == null) return;
            Run(VerifyRoutine());
        }

        public void Logout()
        {
            if (!CanStart()) return;
            IsArmed = false;
            Run(LogoutRoutine());
        }

        private bool CanStart() => Application.isPlaying && isActiveAndEnabled && !IsBusy && !_paused && _focused;
        private bool RequireLogin()
        {
            if (IsSignedIn) return true;
            SetStatus("Inicia sesión con una cuenta SRD autorizada."); return false;
        }
        private void Run(IEnumerator operation) { IsBusy = true; ViewVersion++; StartCoroutine(Guard(operation)); }
        private IEnumerator Guard(IEnumerator operation)
        {
            try
            {
                // Una acción del usuario se acepta durante el pulso, pero espera
                // antes de usar la petición/token compartidos. No se pierde el clic.
                while (IsProtocolBusy) yield return null;
                yield return operation;
            }
            finally { IsBusy = false; ViewVersion++; }
        }

        [Serializable, Preserve]
        private sealed class ProtocolPulse { public string p_device_id, p_session_id; public bool p_ready; }
        [Serializable, Preserve]
        private sealed class ProtocolEventPulse { public string p_device_id, p_session_id; public bool p_ready, p_posture_lost; }
        public void PulseProtocol(string deviceId, string sessionId, bool ready, Action<string> done, bool postureLost = false)
        {
            if (!CanStart() || !IsSignedIn || IsProtocolBusy) { done(null); return; }
            IsProtocolBusy = true;
            StartCoroutine(ProtocolGuard(PulseRoutine(deviceId, sessionId, ready, done, postureLost)));
        }
        private IEnumerator ProtocolGuard(IEnumerator operation)
        {
            // No modificar IsBusy ni ViewVersion por el latido de fondo.
            // Guard espera esta bandera; el pulso no arranca con IsBusy activo.
            try { yield return operation; }
            finally { IsProtocolBusy = false; }
        }
        private IEnumerator PulseRoutine(string deviceId, string sessionId, bool ready, Action<string> done, bool postureLost)
        {
            bool authorized = false;
            yield return EnsureToken(ok => authorized = ok);
            if (!authorized) { done(null); yield break; }
            var response = new Response();
            string body = JsonUtility.ToJson(new ProtocolEventPulse {
                p_device_id = deviceId, p_session_id = sessionId, p_ready = ready, p_posture_lost = postureLost });
            // JsonUtility puede convertir null a ""; PostgREST necesita null para un uuid opcional.
            if (string.IsNullOrEmpty(sessionId)) body = body.Replace("\"p_session_id\":\"\"", "\"p_session_id\":null");
            yield return Request("POST", "/rest/v1/rpc/vr_pulso_con_eventos", body, true, response);
            // Compatibilidad solo si el RPC nuevo no está instalado. No ocultar otros errores.
            SRDError error = null;
            if (!response.ok && response.code == 404)
            {
                try { error = JsonUtility.FromJson<SRDError>(response.body); }
                catch (ArgumentException) { }
            }
            if (error != null && error.code == "PGRST202")
            {
                body = JsonUtility.ToJson(new ProtocolPulse {
                    p_device_id = deviceId, p_session_id = sessionId, p_ready = ready });
                if (string.IsNullOrEmpty(sessionId)) body = body.Replace("\"p_session_id\":\"\"", "\"p_session_id\":null");
                yield return Request("POST", "/rest/v1/rpc/vr_pulso", body, true, response);
            }
            done(response.ok ? response.body : null);
        }

        private IEnumerator LoginRoutine(string email, string password)
        {
            SetStatus("Autenticando con Supabase...");
            var response = new Response();
            string json = JsonUtility.ToJson(new SRDPasswordRequest { email = email, password = password });
            email = null; password = null;
            yield return Request("POST", "/auth/v1/token?grant_type=password", json, false, response);
            json = null;
            if (!response.ok) { Report(response, "Inicio de sesión"); yield break; }
            if (!AcceptAuth(response.body, false)) { response.body = null; yield break; }
            response.body = null;
            var profileResponse = new Response();
            yield return Get("profiles?select=id,full_name,role,active&id=eq." + _userId, profileResponse);
            if (!profileResponse.ok) { Report(profileResponse, "Perfil"); ForgetAuthentication(); yield break; }
            if (!SRDJson.TryArray(profileResponse.body, out SRDProfile[] profiles) || profiles.Length != 1 || !profiles[0].active)
            {
                ForgetAuthentication();
                SetStatus("No hay un perfil SRD activo para esta cuenta. Revisa profiles y sus permisos.");
                yield break;
            }
            _profile = profiles[0];
            yield return LoadSessions();
        }

        internal void ConfirmSessionEnd(string id, string status)
        {
            if (SelectedSession == null || SelectedSession.id != id ||
                (status != "completada" && status != "cancelada")) return;
            SelectedSession.status = status;
            IsArmed = false; _poseEvent = false; _sendScheduled = false;
            if (exercise != null) exercise.SetSessionOutcome(SessionOutcomeText);
            SetStatus(SessionOutcomeText + (HasPendingPose || HasUnconfirmedSend
                ? " El registro pendiente se conserva. Usa Consultar registro para verificarlo."
                : " Ejercicio detenido. Puedes seleccionar otra sesión desde el panel."));
        }

        private IEnumerator LoadSessions()
        {
            SetStatus("Consultando sesiones en progreso de esta cuenta...");
            var response = new Response();
            // readings_insert del SQL NO concede escritura administrativa global.
            // Se muestran sólo sesiones donde esta cuenta es paciente o kinesiólogo.
            string query = "sessions?select=id,patient_id,exercise_id,kinesiologo_id,status,assignment_id,started_at," +
                "patient:patient_id(full_name),exercise:exercise_id(name)" +
                "&status=eq.en_progreso&or=(patient_id.eq." + _userId + ",kinesiologo_id.eq." + _userId + ")" +
                "&order=started_at.desc&limit=100";
            yield return Get(query, response);
            // Espaciar los reintentos desde el final de la consulta, no desde su inicio.
            _resumeRefreshAfter = Time.realtimeSinceStartup + 5f;
            if (!response.ok) { Report(response, "Sesiones"); yield break; }
            if (!SRDJson.TryArray(response.body, out SRDSession[] sessions))
            { SetStatus("Respuesta de sesiones no reconocida; no se habilitó el envío."); yield break; }
            // vr_pulso devuelve sin_sesion después del último pulso de cierre.
            // Si el UUID elegido ya no está en la lista activa, consultar su estado
            // exacto: una lista vacía por sí sola NO demuestra que terminó.
            SRDSession recoveredSession = null;
            if (SelectedSession != null && !SelectedSessionEnded &&
                !Array.Exists(sessions, item => item != null && item.id == SelectedSession.id))
            {
                var selectedResult = new Response();
                yield return Get("sessions?select=id,patient_id,exercise_id,kinesiologo_id,status&id=eq." + SelectedSession.id, selectedResult);
                _resumeRefreshAfter = Time.realtimeSinceStartup + 5f;
                if (!selectedResult.ok) { Report(selectedResult, "Estado de la sesión seleccionada"); yield break; }
                if (!SRDJson.TryArray(selectedResult.body, out SRDSession[] selectedRows))
                { SetStatus("No se pudo confirmar el estado de la sesión seleccionada. Pulsa Actualizar lista."); yield break; }
                if (selectedRows.Length == 1 && CanWriteSession(selectedRows[0]) &&
                    selectedRows[0].id == SelectedSession.id)
                {
                    ConfirmSessionEnd(selectedRows[0].id, selectedRows[0].status);
                    if (selectedRows[0].status == "en_progreso")
                    {
                        // Recuperar solo el UUID confirmado por el servidor.
                        recoveredSession = selectedRows[0];
                        recoveredSession.patient = SelectedSession.patient;
                        recoveredSession.exercise = SelectedSession.exercise;
                    }
                }
            }
            _resumeRefreshPending = false;
            _sessions.Clear();
            foreach (var session in sessions)
                if (session != null && session.status == "en_progreso" && CanWriteSession(session)) _sessions.Add(session);
            if (recoveredSession != null && !_sessions.Exists(item => item.id == recoveredSession.id))
                _sessions.Add(recoveredSession);
            if (SelectedSessionEnded)
                ConfirmSessionEnd(SelectedSession.id, SelectedSession.status);
            else if (_sessions.Count == 0)
                SetStatus("No hay sesiones en progreso visibles para esta cuenta. Comprueba la cuenta y pulsa Actualizar lista; si la tablet mantiene una sesión abierta, no crees otra.");
            else if (SelectedSession != null && _sessions.Exists(s => s.id == SelectedSession.id))
                SetStatus(HasPendingPose || HasUnconfirmedSend
                    ? "Lista actualizada. Misma sesión y lectura pendiente conservadas. Consultar registro permite verificar el envío."
                    : "Lista actualizada. La sesión seleccionada se conserva. Pulsa Continuar sesión.");
            else
                SetStatus("Selecciona explícitamente paciente, ejercicio y sesión. No se elige la última automáticamente.");
        }

        private IEnumerator SelectRoutine(string id)
        {
            SetStatus("Comprobando sesión y sensor lógico de postura...");
            var sessionResult = new Response();
            yield return Get("sessions?select=id,patient_id,exercise_id,kinesiologo_id,status,assignment_id,started_at&id=eq." + id, sessionResult);
            if (!sessionResult.ok) { Report(sessionResult, "Sesión"); yield break; }
            if (!SRDJson.TryArray(sessionResult.body, out SRDSession[] rows) || rows.Length != 1 ||
                !CanWriteSession(rows[0]) || rows[0].status != "en_progreso")
            { SetStatus("La sesión ya no está en progreso o esta cuenta no puede enviar lecturas."); yield break; }
            SRDSession listed = _sessions.Find(s => s.id == id);
            SRDSession session = rows[0];
            session.patient = listed != null ? listed.patient : null;
            session.exercise = listed != null ? listed.exercise : null;
            // Ejercicio sin sensores (p. ej. elevación frontal): la sesión basta. No se
            // busca "Postura correcta VR" ni se consultan lecturas previas.
            RehabExercise target = ExerciseFor(session);
            if (target != null && !target.UsesSrdSensors)
            {
                SelectedSession = session;
                SelectedSensor = null;
                SessionWithoutSensors = true;
                SetStatus("Sesión comprobada. Este ejercicio no usa sensores de SRD: el visor envía el protocolo. Pulsa Continuar sesión.");
                yield break;
            }
            var sensorResult = new Response();
            yield return Get("sensors?select=id,exercise_id,name,body_zone,min_value,max_value,unit&exercise_id=eq." +
                session.exercise_id, sensorResult);
            if (!sensorResult.ok) { Report(sensorResult, "Sensores"); yield break; }
            if (!SRDJson.TryArray(sensorResult.body, out SRDSensor[] sensors))
            { SetStatus("No se pudo interpretar la lista de sensores."); yield break; }
            SRDSensor match = null;
            int matches = 0;
            foreach (var sensor in sensors)
            {
                if (sensor.exercise_id != session.exercise_id || !SRDJson.IsPostureSensor(sensor, config.postureSensorName)) continue;
                match = sensor; matches++;
            }
            if (matches != 1)
            {
                SetStatus(matches == 0 ? "Falta un sensor '" + config.postureSensorName +
                    "' con unidad estado y rango 1–1. Configúralo en SRD; no uses un sensor de grados." :
                    "Hay varios sensores de postura coincidentes. El equipo debe dejar una asignación inequívoca.");
                yield break;
            }
            SelectedSession = session;
            SelectedSensor = match;
            var existing = new Response();
            yield return ReadExisting(existing);
            if (!existing.ok) { Report(existing, "Lecturas previas"); SelectedSensor = null; yield break; }
            if (!TryReadExisting(existing.body, out SRDReading reading))
            { SetStatus("Respuesta de lecturas no reconocida."); SelectedSensor = null; yield break; }
            if (reading != null) { MarkSaved(reading.id, true); yield break; }
            SetStatus("Sesión y sensor comprobados. Pulsa Continuar sesión para volver al ejercicio.");
        }

        /// <summary>El ejercicio que abrirá el selector con esta sesión (o el actual si no hay selector).</summary>
        private RehabExercise ExerciseFor(SRDSession session)
        {
            var selector = GetComponent<RehabExerciseSelector>();
            if (selector == null || !selector.isActiveAndEnabled) return exercise;
            return selector.Resolve(session.exercise_id, session.exercise != null ? session.exercise.name : null) ?? exercise;
        }

        private bool CanWriteSession(SRDSession session)
        {
            return session != null && Guid.TryParse(session.id, out _) && Guid.TryParse(session.exercise_id, out _) &&
                (session.patient_id == _userId || session.kinesiologo_id == _userId);
        }

        private IEnumerator SavePending()
        {
            if (!HasPendingPose || HasUnconfirmedSend || WasSaved || SelectedSession == null || SelectedSensor == null) yield break;
            // Las referencias seleccionadas quedan bloqueadas mientras existe un resultado pendiente.
            var old = new Response();
            yield return ReadExisting(old);
            if (!old.ok) { Report(old, "Comprobación previa; postura pendiente"); yield break; }
            if (!TryReadExisting(old.body, out SRDReading previous))
            { SetStatus("No se pudo confirmar si ya existe una lectura. No se envió nada."); yield break; }
            if (previous != null) { MarkSaved(previous.id, true); yield break; }
            var current = new Response();
            yield return Get("sessions?select=id,patient_id,exercise_id,kinesiologo_id,status&id=eq." + SelectedSession.id, current);
            if (!current.ok) { Report(current, "Validación de sesión; postura pendiente"); yield break; }
            if (!SRDJson.TryArray(current.body, out SRDSession[] sessions) || sessions.Length != 1 ||
                sessions[0].status != "en_progreso" || !CanWriteSession(sessions[0]) ||
                sessions[0].exercise_id != SelectedSession.exercise_id)
            { SetStatus("La sesión terminó/cambió o no tienes permiso. No se guardó la postura."); yield break; }
            var sensorResponse = new Response();
            yield return Get("sensors?select=id,exercise_id,name,unit,min_value,max_value&id=eq." + SelectedSensor.id, sensorResponse);
            if (!sensorResponse.ok) { Report(sensorResponse, "Validación de sensor"); yield break; }
            if (!SRDJson.TryArray(sensorResponse.body, out SRDSensor[] sensorRows) || sensorRows.Length != 1 ||
                sensorRows[0].exercise_id != SelectedSession.exercise_id || !SRDJson.IsPostureSensor(sensorRows[0], config.postureSensorName))
            { SetStatus("El sensor cambió. No se enviará un estado a un sensor incompatible."); yield break; }
            // Renueva ANTES del POST. El POST no se reintenta, ni siquiera tras un 401.
            bool authorized = false;
            yield return EnsureToken(ok => authorized = ok);
            if (!authorized) yield break;
            var payload = new SRDReadingInsert {
                session_id = SelectedSession.id, exercise_id = SelectedSession.exercise_id,
                sensor_id = SelectedSensor.id, unit = SelectedSensor.unit
            };
            var result = new Response();
            SetStatus("Enviando postura correcta a sensor_readings...");
            _postStarted = true;
            yield return Request("POST", "/rest/v1/sensor_readings", JsonUtility.ToJson(payload), true, result, "return=representation");
            _postStarted = false;
            if (result.ok && SRDJson.TryArray(result.body, out SRDReading[] inserted) && inserted.Length == 1 && inserted[0].id > 0)
            { MarkSaved(inserted[0].id, false); yield break; }
            // Una respuesta 4xx concluyente permite corregir el problema y reintentar
            // la postura ya detectada. Una desconexión/5xx/2xx malformada es ambigua.
            if (!result.ok && result.code >= 400 && result.code < 500 && result.code != 408)
            { Report(result, "Lectura rechazada; postura pendiente"); yield break; }
            HasUnconfirmedSend = true;
            SetStatus("Envío sin confirmar. Comprobando si Supabase alcanzó a guardarlo...");
            yield return VerifyRoutine();
        }

        private IEnumerator ReadExisting(Response result)
        {
            if (SelectedSession == null || SelectedSensor == null) yield break;
            yield return Get("sensor_readings?select=id,session_id,exercise_id,sensor_id,value,unit,in_range,recorded_at" +
                "&session_id=eq." + SelectedSession.id + "&sensor_id=eq." + SelectedSensor.id +
                "&exercise_id=eq." + SelectedSession.exercise_id + "&value=eq.1&in_range=eq.true&unit=eq." +
                Uri.EscapeDataString(SelectedSensor.unit) + "&order=id.asc&limit=1", result);
        }
        private static bool TryReadExisting(string json, out SRDReading reading)
        {
            reading = null;
            if (!SRDJson.TryArray(json, out SRDReading[] rows)) return false;
            if (rows.Length > 0) { if (rows[0].id <= 0) return false; reading = rows[0]; }
            return true;
        }
        private IEnumerator VerifyRoutine()
        {
            var result = new Response();
            yield return ReadExisting(result);
            if (!result.ok) { Report(result, "Verificación de guardado"); yield break; }
            if (!TryReadExisting(result.body, out SRDReading reading))
            { SetStatus("No se pudo interpretar la confirmación. No se reenviará automáticamente."); yield break; }
            if (reading != null) { MarkSaved(reading.id, true); yield break; }
            SetStatus(HasUnconfirmedSend ? "Todavía no se confirma el registro. Verifica otra vez y revisa SRD; no pulses un envío nuevo a ciegas." :
                "No hay lectura guardada para esta sesión y sensor.");
        }
        private void MarkSaved(long id, bool alreadyExisted)
        {
            SavedReadingId = id;
            WasSaved = true;
            HasPendingPose = false;
            HasUnconfirmedSend = false;
            IsArmed = false;
            SetStatus(alreadyExisted ? "Postura ya guardada. Puedes pulsar Continuar sesión para seguir el ejercicio." :
                "Postura correcta guardada. Puedes continuar esta misma sesión.");
            if (!alreadyExisted) onReadingSaved?.Invoke();
        }
        private void ClearSelection()
        {
            SelectedSession = null; SelectedSensor = null; SessionWithoutSensors = false;
            if (exercise != null) exercise.SetSessionOutcome(null);
            IsArmed = false; WasSaved = false; SavedReadingId = 0;
            HasPendingPose = false; HasUnconfirmedSend = false;
            _poseEvent = false; _sawIncorrect = false; _sendScheduled = false;
        }

        private IEnumerator LogoutRoutine()
        {
            bool hadPending = HasPendingPose || HasUnconfirmedSend;
            var response = new Response();
            if (!string.IsNullOrEmpty(_accessToken))
                yield return Request("POST", "/auth/v1/logout?scope=local", null, true, response);
            ForgetAuthentication();
            ClearSelection(); _sessions.Clear();
            SetStatus((response.ok ? "Cuenta desconectada." : "Acceso borrado de este visor; no se confirmó el cierre remoto.") +
                (hadPending ? " Revisa en SRD el resultado pendiente antes de repetir la sesión." : ""));
        }
        private void ForgetAuthentication()
        {
            _accessToken = null; _refreshToken = null; _userId = null;
            _expiresAt = 0f; _profile = null;
            _resumeRefreshPending = false;
            _resumeRefreshAttempts = 0;
        }

        private bool AcceptAuth(string body, bool refreshing)
        {
            SRDAuthResponse session = null;
            try { session = JsonUtility.FromJson<SRDAuthResponse>(body); }
            catch (ArgumentException) { }
            if (session == null || string.IsNullOrEmpty(session.access_token) || string.IsNullOrEmpty(session.refresh_token) ||
                session.user == null || !Guid.TryParse(session.user.id, out _) ||
                (refreshing && session.user.id != _userId))
            { SetStatus("Respuesta de autenticación no válida. No se habilitó el guardado."); return false; }
            _accessToken = session.access_token; _refreshToken = session.refresh_token;
            _userId = session.user.id;
            _expiresAt = Time.realtimeSinceStartup + Mathf.Max(1, session.expires_in);
            return true;
        }
        private IEnumerator EnsureToken(Action<bool> done, bool force = false)
        {
            if (string.IsNullOrEmpty(_accessToken) || string.IsNullOrEmpty(_refreshToken))
            { SetStatus("Autenticación no disponible. Desconecta y vuelve a ingresar."); done(false); yield break; }
            if (!force && Time.realtimeSinceStartup < _expiresAt - 60f) { done(true); yield break; }
            var response = new Response();
            yield return Request("POST", "/auth/v1/token?grant_type=refresh_token",
                JsonUtility.ToJson(new SRDRefreshRequest { refresh_token = _refreshToken }), false, response);
            if (!response.ok) { Report(response, "Renovación de acceso"); done(false); yield break; }
            bool accepted = AcceptAuth(response.body, true);
            response.body = null;
            done(accepted);
        }
        private IEnumerator Get(string query, Response result)
        {
            bool authorized = false;
            yield return EnsureToken(ok => authorized = ok);
            if (!authorized) { result.code = -1; yield break; }
            yield return Request("GET", "/rest/v1/" + query, null, true, result);
            // Sólo GET puede repetirse tras renovar un token vencido.
            if (result.code == 401)
            {
                authorized = false;
                yield return EnsureToken(ok => authorized = ok, true);
                if (authorized) yield return Request("GET", "/rest/v1/" + query, null, true, result);
            }
        }
        private IEnumerator Request(string method, string path, string body, bool userAuth, Response response, string prefer = null)
        {
            response.ok = false; response.code = 0; response.body = null;
            using (var request = new UnityWebRequest(_baseUrl + path, method))
            {
                _activeRequest = request;
                request.timeout = Mathf.Clamp(config.requestTimeoutSeconds, 5, 60);
                request.redirectLimit = 0;
                request.downloadHandler = new DownloadHandlerBuffer();
                request.SetRequestHeader("apikey", _publicKey);
                request.SetRequestHeader("Accept", "application/json");
                if (userAuth) request.SetRequestHeader("Authorization", "Bearer " + _accessToken);
                if (!string.IsNullOrEmpty(prefer)) request.SetRequestHeader("Prefer", prefer);
                if (body != null)
                {
                    request.uploadHandler = new UploadHandlerRaw(Encoding.UTF8.GetBytes(body));
                    request.SetRequestHeader("Content-Type", "application/json");
                }
                // TLS conserva la validación estándar. No se imprime body ni cabeceras.
                yield return request.SendWebRequest();
                response.code = request.responseCode;
                response.ok = request.result == UnityWebRequest.Result.Success && response.code >= 200 && response.code < 300;
                response.body = request.downloadHandler != null ? request.downloadHandler.text : "";
                _activeRequest = null;
            }
        }
        private void Report(Response result, string operation)
        {
            if (result.code == -1) return; // EnsureToken ya explicó el problema.
            string description;
            if (result.code == 0) description = "sin respuesta de red. Revisa Internet y vuelve a comprobar; no equivale a guardado.";
            else if (result.code == 401) description = "acceso no válido. Revisa la cuenta y la clave pública.";
            else if (result.code == 403) description = "permiso denegado por el servidor/RLS. No uses una clave administrativa.";
            else if (result.code == 404) description = "recurso no encontrado. Confirma URL y tablas del proyecto SRD.";
            else if (result.code == 429) description = "demasiadas solicitudes. Espera antes de repetir.";
            else if (result.code >= 500) description = "error del servidor; no se puede asumir que el guardado falló.";
            else description = "solicitud rechazada. Revisa credenciales, estructura de tablas y configuración del sensor.";
            // Sólo se muestra un código controlado, nunca mensajes SQL/credenciales ni datos de pacientes.
            SRDError error = null;
            try { if (!string.IsNullOrWhiteSpace(result.body)) error = JsonUtility.FromJson<SRDError>(result.body); }
            catch (ArgumentException) { }
            if (error != null && error.error_code == "invalid_credentials") description = "correo o contraseña incorrectos.";
            if (error != null && error.error_code == "email_not_confirmed") description = "confirma el correo de esta cuenta.";
            if (error != null && error.error_code == "captcha_failed") description = "esta configuración exige CAPTCHA; este panel no implementa ese flujo.";
            if (error != null && error.code == "42501") description = "RLS deniega la operación para esta cuenta y sesión.";
            SetStatus(operation + " (HTTP " + result.code + "): " + description);
        }
        private void SetStatus(string text) { if (Status == text) return; Status = text; ViewVersion++; }
    }
}
