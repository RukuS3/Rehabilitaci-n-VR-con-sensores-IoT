using System;
using UnityEngine;
using UnityEngine.Scripting;

namespace RehabWall.SRD
{
    // Pulso independiente del registro de alineación a 1 Hz y de su cola histórica.
    [DisallowMultipleComponent, DefaultExecutionOrder(700)]
    public sealed class SRDSessionProtocol : MonoBehaviour
    {
        [Serializable, Preserve]
        public sealed class State
        {
            public string session_id, phase, server_now, rest_until;
            public int series, repetitions, repetition_seconds, rest_seconds, current_series;
            public float work_seconds;
            public bool capture_allowed;
        }
        public State Current { get; private set; }
        public string Status { get; private set; } = "Esperando acceso del paciente en el visor.";
        public bool Fresh => Current != null && Time.realtimeSinceStartup - _received < 3f;
        private SRDPostureSender _sender;
        private SRDSensorPresence _presence;
        private readonly string _deviceId = Guid.NewGuid().ToString();
        private float _next, _received = -100f, _refreshNext;
        private bool _paused, _focused = true, _confirmResume = true;
        private int _generation;
        // "sesión|serie" que el servidor ya habilitó con el sensor presente. Para esa
        // serie el sensor no vuelve a exigirse; una nueva serie o una interrupción sí.
        private string _startedSeries;
        private void Awake() { _sender = GetComponent<SRDPostureSender>(); _presence = GetComponent<SRDSensorPresence>(); }
        private void OnApplicationPause(bool value) { _paused = value; Invalidate(); }
        private void OnApplicationFocus(bool value) { _focused = value; if (!value) Invalidate(); }
        private void OnDisable() { Invalidate(); }
        private void Invalidate()
        {
            Current = null; _received = -100f; _generation++;
            _confirmResume = true; _startedSeries = null;
        }
        private static string SeriesKey(State s) => s.session_id + "|" + s.current_series;

        /// <summary>
        /// El ejercicio activo pide su sensor físico antes de comenzar (cuadrupedia: el
        /// ultrasónico) y esta serie aún no empezó con él presente.
        /// </summary>
        public bool WaitingForSensor
        {
            get
            {
                var e = _sender != null ? _sender.exercise : null;
                if (e == null || !e.RequiresSensorPresence) return false;
                if (_presence == null) _presence = GetComponent<SRDSensorPresence>();
                bool started = Fresh && _sender.SelectedSession != null && Current.session_id == _sender.SelectedSession.id &&
                    _startedSeries == SeriesKey(Current);
                return !started && (_presence == null || !_presence.Ready);
            }
        }
        private string SensorWaitText => _presence == null
            ? "Falta SRDSensorPresence en la conexión SRD: no se habilita el inicio del ejercicio 2."
            : string.IsNullOrEmpty(_presence.Status) ? "Comprobando el ultrasónico antes de comenzar." : _presence.Status;
        private bool HasListedSession(string id)
        {
            foreach (var session in _sender.Sessions)
                if (session.id == id) return true;
            return false;
        }
        private void LateUpdate()
        {
            if (_paused || !_focused || _sender == null || !_sender.isActiveAndEnabled || !_sender.IsSignedIn)
            { Invalidate(); return; }
            if (!Fresh)
            {
                // Tras una interrupción, el primer pulso confirma espera (ready=false).
                // Ni siquiera una salida corta al menú se acredita como trabajo.
                _confirmResume = true;
                Status = "Sin confirmación reciente. Sensor en espera.";
            }
            if (_sender.IsBusy || _sender.IsProtocolBusy || Time.realtimeSinceStartup < _next) return;
            // La lista se actualiza sola; el usuario confirma paciente/ejercicio en el panel SRD.
            bool selectedNeedsStatus = _sender.SelectedSession != null && !_sender.SelectedSessionEnded &&
                (Current == null || Current.session_id != _sender.SelectedSession.id);
            if (Fresh && (selectedNeedsStatus ||
                (!string.IsNullOrEmpty(Current.session_id) && !HasListedSession(Current.session_id))) &&
                Time.realtimeSinceStartup >= _refreshNext)
            {
                _refreshNext = Time.realtimeSinceStartup + 5f;
                _sender.RefreshSessions();
                _next = Time.realtimeSinceStartup + .1f;
                return;
            }
            var e = _sender.exercise;
            // Ejercicio 2: además, el ultrasónico presente antes de comenzar la serie. Esto
            // reemplaza esperar una lectura del sensor: VR publica el permiso y la Raspberry,
            // que ya lo espera, empieza a medir.
            bool waitingForSensor = WaitingForSensor;
            // Ejercicio terminado (todas las repeticiones): se sigue publicando "listo" para que
            // el reloj del servidor termine la serie y cierre la sesión; el visor no puede cerrarla.
            bool finished = e != null && e.isActiveAndEnabled && e.IsFinished;
            bool ready = e != null && e.isActiveAndEnabled && !waitingForSensor &&
                (finished || (e.IsReadyToMeasure && e.PostureCorrect && e.TrackingReliable));
            // Marcar postura solo con manos rastreadas, calibración y ejercicio activo.
            // Preparación, menú, descanso y seguimiento perdido no son errores de postura.
            bool postureLost = !_confirmResume && Fresh && Current.phase == "trabajo" &&
                e != null && e.isActiveAndEnabled && e.IsReadyToMeasure && !e.PostureCorrect && e.TrackingReliable;
            string selected = _sender.SelectedSession != null ? _sender.SelectedSession.id : null;
            postureLost &= !string.IsNullOrEmpty(selected) && Current != null && Current.session_id == selected;
            _next = Time.realtimeSinceStartup + .5f;
            float sent = Time.realtimeSinceStartup;
            int generation = _generation;
            bool sentReady = !_confirmResume && ready && !string.IsNullOrEmpty(selected);
            _sender.PulseProtocol(_deviceId, selected, sentReady, body =>
            {
                if (generation != _generation || !isActiveAndEnabled) return;
                if (_paused || !_focused || !_sender.IsSignedIn || Time.realtimeSinceStartup - sent >= 3f)
                { Invalidate(); return; }
                if (string.IsNullOrEmpty(body)) { Invalidate(); Status = "No se confirmó el control VR. Revisa conexión y migración 11."; return; }
                try { Current = JsonUtility.FromJson<State>(body); }
                catch (ArgumentException) { Invalidate(); return; }
                if (Current == null) return;
                // Antigüedad desde el envío, no desde la llegada, para fallar cerrado ante red lenta.
                _received = sent;
                _confirmResume = false;
                if (sentReady && Current.capture_allowed && Current.phase == "trabajo" && Current.session_id == selected)
                    _startedSeries = SeriesKey(Current);
                if (selected == Current.session_id && (Current.phase == "completada" || Current.phase == "cancelada"))
                    _sender.ConfirmSessionEnd(selected, Current.phase);
                if (_sender.SelectedSessionEnded) Status = _sender.SessionOutcomeText + " Ejercicio detenido.";
                else if (Current.phase == "sin_sesion") Status = "Visor conectado. Inicia el ejercicio en la tablet.";
                else if (Current.phase == "version_anterior") Status = "Sesión anterior al protocolo. Cancélala en la tablet y crea una nueva.";
                else if (Current.phase == "cancelada") Status = "Sesión cancelada. Sensor en espera.";
                else if (Current.phase == "completada") Status = "Sesión completada. Todas las series terminaron.";
                else if (Current.phase == "descanso") Status = "Descanso entre series. Sensor en espera.";
                else if (selected != Current.session_id) Status = "Selecciona la sesión de la tablet en el panel SRD.";
                else if (!Current.capture_allowed && waitingForSensor) Status = SensorWaitText;
                else if (!Current.capture_allowed) Status = "Coloca las manos. Tiempo de trabajo pausado; sensor en espera.";
                else if (e != null && e.TryGetRepetitions(out int done, out int total))
                    Status = "Serie " + Current.current_series + "/" + Current.series + " · repeticiones " +
                        Mathf.Min(done, total) + "/" + total + ".";
                else Status = "Serie " + Current.current_series + "/" + Current.series + " · " +
                    Mathf.CeilToInt(Mathf.Max(0, Current.repetitions * Current.repetition_seconds - Current.work_seconds)) +
                    " s restantes. Repeticiones guiadas por tiempo.";
            }, postureLost);
        }
    }
}
