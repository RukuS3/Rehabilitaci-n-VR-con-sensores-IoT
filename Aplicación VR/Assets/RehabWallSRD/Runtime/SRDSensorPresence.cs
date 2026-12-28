using System;
using System.Collections;
using System.Text;
using UnityEngine;
using UnityEngine.Networking;
using UnityEngine.Scripting;

namespace RehabWall.SRD
{
    /// <summary>
    /// Comprueba que el sensor físico del ejercicio 2 (ultrasónico de la Raspberry, en cm)
    /// esté presente en la sesión elegida, con el RPC sensor_presence_status. Va en el
    /// mismo objeto que SRDPostureSender. SRDSessionProtocol usa Ready para el permiso
    /// VR de inicio de cada serie. No inicia sesiones, no cambia la pauta ni el origen del
    /// ángulo del brazo, y solo consulta mientras el ejercicio activo lo pide.
    /// </summary>
    [DisallowMultipleComponent]
    public sealed class SRDSensorPresence : MonoBehaviour
    {
        public SRDPostureSender sender;
        [Tooltip("Vacío (recomendado): se usa el sensor en cm del ejercicio de la sesión. Con un UUID, " +
                 "solo ese sensor, y debe pertenecer al ejercicio de la sesión.")]
        public string sensorId = "";
        [Min(0.5f)] public float pollSeconds = 1f;

        [Serializable, Preserve] private sealed class State { public string session_id, sensor_id; public bool ready; }
        [Serializable, Preserve] public sealed class SensorRow { public string id, exercise_id, name, unit; }
        [Serializable, Preserve] private sealed class ApiError { public string code, message; }

        private bool _ready, _focused = true;
        private float _checkedAt = -100f, _resolveAgainAt;
        private string _checkedSession, _checkedSensor;
        // Ultrasónico del ejercicio de la sesión, buscado una vez por sesión (y por valor de sensorId).
        private string _resolvedFor, _resolvedSensor;

        public string Status { get; private set; } = "";
        /// <summary>UUID del ultrasónico que se está consultando (el del ejercicio de la sesión).</summary>
        public string ActiveSensorId => _resolvedSensor;

        /// <summary>El ejercicio activo pide el sensor y hay una sesión en curso elegida.</summary>
        public bool Required => sender != null && sender.exercise != null && sender.exercise.RequiresSensorPresence &&
            sender.SelectedSession != null && sender.SelectedSession.status == "en_progreso";

        /// <summary>Presente según el servidor hace menos de 3 s, para esta sesión y su sensor.</summary>
        public bool Ready => isActiveAndEnabled && _focused && Required && sender.IsSignedIn &&
            sender.SelectedSession.id == _checkedSession && _resolvedFor == ResolveKey(_checkedSession) &&
            !string.IsNullOrEmpty(_resolvedSensor) && _resolvedSensor == _checkedSensor &&
            _ready && Time.realtimeSinceStartup - _checkedAt < 3f;

        private string ResolveKey(string session) => session + "|" + (sensorId ?? "").Trim();

        private void OnEnable()
        {
            if (sender == null) sender = GetComponent<SRDPostureSender>();
            StartCoroutine(Poll());
        }
        private void OnDisable() { _ready = false; StopAllCoroutines(); }
        private void OnApplicationPause(bool paused) { if (paused) _ready = false; }
        private void OnApplicationFocus(bool focused) { _focused = focused; if (!focused) _ready = false; }

        private IEnumerator Poll()
        {
            var wait = new WaitForSecondsRealtime(Mathf.Max(0.5f, pollSeconds));
            while (true)
            {
                if (!Required) { _ready = false; Status = ""; }
                else if (!_focused || !sender.IsSignedIn) { _ready = false; Status = "Ultrasónico: inicia sesión en el visor."; }
                else yield return Check(sender.SelectedSession.id, sender.SelectedSession.exercise_id);
                yield return wait;
            }
        }

        private IEnumerator Check(string session, string exerciseId)
        {
            string preferred = (sensorId ?? "").Trim();
            if (!Guid.TryParse(session, out _) || !Guid.TryParse(exerciseId, out _) ||
                (preferred.Length > 0 && !Guid.TryParse(preferred, out _)))
            { _ready = false; Status = "Ultrasónico: UUID de sesión, ejercicio o sensor no válido. Revisa SRDSensorPresence."; yield break; }
            if (!Uri.TryCreate(sender.BaseUrlForLogger, UriKind.Absolute, out Uri uri) || uri.Scheme != "https")
            { _ready = false; Status = "Ultrasónico: configura una URL HTTPS válida en SRD."; yield break; }

            // El sensor es el del ejercicio de esta sesión: se busca una vez por sesión.
            string key = ResolveKey(session);
            if (_resolvedFor != key)
            {
                _ready = false;
                if (Time.realtimeSinceStartup < _resolveAgainAt) yield break;
                _resolveAgainAt = Time.realtimeSinceStartup + 10f;
                long code = 0; string body = "";
                yield return Send("GET", "/rest/v1/sensors?select=id,exercise_id,name,unit&exercise_id=eq." + exerciseId,
                    null, (c, b) => { code = c; body = b; });
                if (!StillSelected(session, preferred)) yield break;
                if (code < 200 || code >= 300) { Status = Failure("leer los sensores del ejercicio", code, body); yield break; }
                if (!SRDJson.TryArray(body, out SensorRow[] rows))
                { Status = "Ultrasónico: no se pudo interpretar la lista de sensores."; yield break; }
                string found = Pick(rows, exerciseId, preferred, out string problem);
                if (found == null) { Status = problem; yield break; }
                _resolvedFor = key; _resolvedSensor = found; _resolveAgainAt = 0f;
            }
            string sensor = _resolvedSensor;

            float started = Time.realtimeSinceStartup;
            long status = 0; string response = "";
            string payload = "{\"p_session_id\":\"" + session + "\",\"p_sensor_id\":\"" + sensor + "\"}";
            yield return Send("POST", "/rest/v1/rpc/sensor_presence_status", payload, (c, b) => { status = c; response = b; });
            if (!StillSelected(session, preferred) || _resolvedSensor != sensor) yield break;
            if (status != 200) { _ready = false; Status = Failure("comprobar su presencia", status, response); yield break; }
            State state = null;
            try { state = JsonUtility.FromJson<State>(response); } catch (Exception) { }
            if (state == null || state.session_id != session || state.sensor_id != sensor)
            { _ready = false; Status = "Ultrasónico: respuesta no reconocida de sensor_presence_status."; yield break; }
            _checkedSession = session; _checkedSensor = sensor; _checkedAt = started; _ready = state.ready;
            Status = state.ready ? "Ultrasónico listo." : "Ultrasónico sin señal: revisa la Raspberry y el sensor. Inicio en espera.";
        }

        private bool StillSelected(string session, string preferred) =>
            isActiveAndEnabled && Required && sender.SelectedSession.id == session && (sensorId ?? "").Trim() == preferred;

        /// <summary>
        /// El ultrasónico (unidad cm) del ejercicio de la sesión. Con un UUID fijo, debe ser
        /// de ese ejercicio. Sin él, tiene que haber exactamente uno en cm.
        /// </summary>
        public static string Pick(SensorRow[] rows, string exerciseId, string preferred, out string problem)
        {
            problem = "";
            int count = 0; string only = null;
            foreach (var r in rows)
            {
                if (r == null || r.exercise_id != exerciseId || !Guid.TryParse(r.id, out _)) continue;
                if (preferred.Length > 0 && string.Equals(r.id, preferred, StringComparison.OrdinalIgnoreCase)) return r.id;
                if (string.Equals((r.unit ?? "").Trim(), "cm", StringComparison.OrdinalIgnoreCase)) { count++; only = r.id; }
            }
            if (preferred.Length > 0)
                problem = "Ultrasónico: el sensor fijado en SRDSensorPresence no pertenece al ejercicio de esta sesión. " +
                          "Déjalo vacío para usar el del ejercicio. Inicio en espera.";
            else if (count == 0)
                problem = "Ultrasónico: el ejercicio de esta sesión no tiene un sensor en cm en SRD. Inicio en espera.";
            else if (count > 1)
                problem = "Ultrasónico: el ejercicio tiene " + count + " sensores en cm; fija el UUID en SRDSensorPresence. Inicio en espera.";
            return count == 1 && preferred.Length == 0 ? only : null;
        }

        private static string Failure(string what, long code, string body)
        {
            if (code == 0) return "Ultrasónico: sin conexión con SRD al " + what + ". Reintentando.";
            ApiError error = null;
            try { error = JsonUtility.FromJson<ApiError>(body); } catch (Exception) { }
            if (code == 404 && error != null && error.code == "PGRST202")
                return "Ultrasónico: falta el RPC sensor_presence_status en Supabase (SQL del ejercicio 2). Inicio en espera.";
            if (code == 401 || code == 403) return "Ultrasónico: sin permiso al " + what + " (HTTP " + code + "). Revisa la cuenta.";
            return "Ultrasónico: no se pudo " + what + " (HTTP " + code + "). Reintentando.";
        }

        private IEnumerator Send(string method, string path, string body, Action<long, string> done)
        {
            using (var request = new UnityWebRequest(sender.BaseUrlForLogger.TrimEnd('/') + path, method))
            {
                if (body != null) request.uploadHandler = new UploadHandlerRaw(Encoding.UTF8.GetBytes(body));
                request.downloadHandler = new DownloadHandlerBuffer();
                request.timeout = 3;
                request.SetRequestHeader("Content-Type", "application/json");
                request.SetRequestHeader("apikey", sender.PublicKeyForLogger);
                request.SetRequestHeader("Authorization", "Bearer " + sender.AccessTokenForLogger);
                yield return request.SendWebRequest();
                bool network = request.result == UnityWebRequest.Result.ConnectionError;
                done(network ? 0 : request.responseCode, request.downloadHandler != null ? request.downloadHandler.text : "");
            }
        }
    }
}
