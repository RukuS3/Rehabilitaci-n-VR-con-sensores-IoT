using System;
using System.Collections;
using System.Reflection;
using UnityEditor;
using UnityEngine;

namespace RehabWall.SRD.Editor
{
    // Ejecuta el código real de carga con respuestas controladas. No usa red,
    // credenciales reales, escenas del paciente ni el framework de tests de Unity.
    public static class SRDResumeSessionTests
    {
        private const BindingFlags Flags = BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic;
        [MenuItem("Rehabilitacion VR/9 - Verificar recuperacion del panel SRD")]
        public static void Run()
        {
            if (EditorApplication.isPlaying)
                throw new InvalidOperationException("Ejecuta esta comprobación fuera de Play Mode.");
            var go = new GameObject("SRD_Resume_Test_Offline");
            go.SetActive(false);
            try
            {
                var sender = go.AddComponent<SRDPostureSender>();
                const string user = "00000000-0000-4000-8000-000000000001";
                var session = new SRDSession {
                    id = "00000000-0000-4000-8000-000000000002",
                    exercise_id = "00000000-0000-4000-8000-000000000003",
                    patient_id = user, status = "en_progreso"
                };
                var sensor = new SRDSensor { id = "00000000-0000-4000-8000-000000000004" };
                Field(sender, "_accessToken", "offline-test-only");
                Field(sender, "_userId", user);
                Field(sender, "_profile", new SRDProfile { id = user, active = true, role = "paciente" });
                Property(sender, "SelectedSession", session);
                Property(sender, "SelectedSensor", sensor);
                Property(sender, "HasPendingPose", true);
                Property(sender, "HasUnconfirmedSend", true);

                Invoke(sender, "OnApplicationFocus", false);
                Check((bool)ReadField(sender, "_resumeRefreshPending"), "Perder foco agenda la consulta");
                Check(!sender.CanContinueExercise, "No continuar sin foco");
                Invoke(sender, "OnApplicationFocus", true);

                // Una respuesta válida repuebla el panel sin seleccionar ni reenviar.
                Reply(sender, true, "[" + JsonUtility.ToJson(session) + "]", 200);
                Check(sender.Sessions.Count == 1 && sender.Sessions[0].id == session.id, "Recuperar lista del mismo UUID");
                Check(ReferenceEquals(sender.SelectedSession, session), "Conservar selección");
                Check(ReferenceEquals(sender.SelectedSensor, sensor), "Conservar sensor");
                Check(sender.HasPendingPose && sender.HasUnconfirmedSend, "Conservar lectura incierta");
                Check(!sender.IsArmed, "Recargar no rearma ni reenvía");
                Check(!(bool)ReadField(sender, "_resumeRefreshPending"), "Terminar recarga al confirmar respuesta");

                // Fallo HTTP y JSON inválido no vacían la última lista confirmada.
                Invoke(sender, "OnApplicationPause", true);
                Invoke(sender, "OnApplicationPause", false);
                Reply(sender, false, "{}", 503);
                Check(sender.Sessions.Count == 1, "Conservar lista ante fallo de red");
                Check((bool)ReadField(sender, "_resumeRefreshPending"), "Permitir reintento de consulta");
                Reply(sender, true, "no-es-json", 200);
                Check(sender.Sessions.Count == 1, "Conservar lista ante JSON inválido");

                // No mostrar sesiones finalizadas ni de otro paciente.
                var ended = new SRDSession { id = session.id, exercise_id = session.exercise_id, patient_id = user, status = "completada" };
                var other = new SRDSession { id = session.id, exercise_id = session.exercise_id, patient_id = "otro", status = "en_progreso" };
                Reply(sender, true, "[" + JsonUtility.ToJson(ended) + "," + JsonUtility.ToJson(other) + "]", 200);
                Check(sender.Sessions.Count == 0, "Respetar estado y cuenta del servidor");
                Check(ReferenceEquals(sender.SelectedSession, session) && sender.HasUnconfirmedSend, "No perder pendiente al recibir lista vacía");
                Check(sender.Status.Contains("no crees otra"), "No recomendar duplicar una sesión abierta");

                // Un logro ya guardado tampoco bloquea continuar la sesión.
                Property(sender, "HasPendingPose", false);
                Property(sender, "HasUnconfirmedSend", false);
                Property(sender, "WasSaved", true);
                Reply(sender, true, "[" + JsonUtility.ToJson(session) + "]", 200);
                Check(sender.CanContinueExercise && !sender.CanArm, "Continuar sin duplicar logro guardado");
                // Una lista vacía puede recuperar el UUID activo mediante consulta exacta.
                Reply(sender, true, "[]", 200, "[" + JsonUtility.ToJson(session) + "]");
                Check(sender.Sessions.Count == 1 && sender.Sessions[0].id == session.id, "Recuperar sesión activa por UUID");

                // Perder el último pulso no impide reconocer el cierre desde sessions.
                var exercise = go.AddComponent<RehabWallExercise>();
                sender.exercise = exercise;
                var completed = new SRDSession { id = session.id, exercise_id = session.exercise_id, patient_id = user, status = "completada" };
                Reply(sender, true, "[]", 200, "[" + JsonUtility.ToJson(completed) + "]");
                Check(sender.SelectedSessionEnded && !sender.CanContinueExercise && !sender.CanArm, "Bloquear ejercicio completado");
                Check((string)ReadField(exercise, "_sessionOutcome") == "Sesión completada.", "Avisar al ejercicio del cierre");
                Invoke(sender, "ConfirmSessionEnd", "uuid-distinto", "cancelada");
                Check(sender.SelectedSession.status == "completada", "Ignorar cierre de otra sesión");
                Invoke(sender, "ClearSelection");
                Check(ReadField(exercise, "_sessionOutcome") == null, "Liberar bloqueo al cambiar selección");
                SensorlessSelection();
                SensorPresenceGate();
                Debug.Log("PASS SRD: recarga al volver, lista/selección/pendientes, errores HTTP/JSON, filtro, logro previo, " +
                          "sesión sin sensores (ejercicio 3) y ultrasónico antes de comenzar (ejercicio 2). Sin acceso a red.");
            }
            finally { UnityEngine.Object.DestroyImmediate(go); }
        }

        /// <summary>
        /// Elegir una sesión: un ejercicio sin sensores (elevación frontal) se acepta sin
        /// "Postura correcta VR" y permite continuar; la pared sin su sensor sigue bloqueada.
        /// </summary>
        private static void SensorlessSelection()
        {
            var go = new GameObject("SRD_Sensorless_Test_Offline");
            go.SetActive(false);
            var config = ScriptableObject.CreateInstance<SRDConnectionConfig>();
            try
            {
                var sender = go.AddComponent<SRDPostureSender>();
                sender.config = config;
                const string user = "00000000-0000-4000-8000-000000000011";
                var session = new SRDSession {
                    id = "00000000-0000-4000-8000-000000000012",
                    exercise_id = "00000000-0000-4000-8000-000000000013",
                    patient_id = user, status = "en_progreso"
                };
                Field(sender, "_accessToken", "offline-test-only");
                Field(sender, "_userId", user);
                Field(sender, "_profile", new SRDProfile { id = user, active = true, role = "paciente" });
                string row = "[" + JsonUtility.ToJson(session) + "]";

                var front = go.AddComponent<global::RehabScaption.RehabScaptionExercise>();
                Check(!front.UsesSrdSensors, "El ejercicio 3 no usa sensores de SRD por defecto");
                sender.exercise = front;
                var select = (IEnumerator)Invoke(sender, "SelectRoutine", session.id);
                Check(select.MoveNext() && select.Current is IEnumerator, "Consultar la sesión elegida");
                InjectResponse(select.Current, true, row, 200);
                Check(!select.MoveNext(), "Sin sensores no se consultan sensores ni lecturas");
                Check(sender.SelectedSession != null && sender.SelectedSession.id == session.id, "Aceptar la sesión sin sensor");
                Check(sender.SelectedSensor == null && sender.SessionWithoutSensors, "Marcar la sesión como sin sensores");
                Check(sender.CanContinueExercise && !sender.CanArm, "Continuar sin logro puntual que guardar");
                Invoke(sender, "ClearSelection");
                Check(!sender.SessionWithoutSensors && !sender.CanContinueExercise, "Limpiar la marca al cambiar de sesión");

                var wall = go.AddComponent<RehabWallExercise>();
                Check(wall.UsesSrdSensors, "La pared sigue usando sensores");
                sender.exercise = wall;
                select = (IEnumerator)Invoke(sender, "SelectRoutine", session.id);
                Check(select.MoveNext(), "Pared: consultar la sesión");
                InjectResponse(select.Current, true, row, 200);
                Check(select.MoveNext() && select.Current is IEnumerator, "Pared: consultar sus sensores");
                InjectResponse(select.Current, true, "[]", 200);
                Check(!select.MoveNext(), "Pared: terminar sin sensor");
                Check(sender.SelectedSession == null && !sender.CanContinueExercise, "Pared sin sensor sigue bloqueada");
                Check(sender.Status.Contains("Falta un sensor"), "Pared sin sensor lo avisa");
            }
            finally
            {
                UnityEngine.Object.DestroyImmediate(go);
                UnityEngine.Object.DestroyImmediate(config);
            }
        }

        /// <summary>
        /// Ejercicio 2: sin ultrasónico presente no se publica el permiso VR de inicio; una
        /// serie ya habilitada no vuelve a exigirlo; la pared y el ejercicio 3 no lo piden.
        /// </summary>
        private static void SensorPresenceGate()
        {
            var go = new GameObject("SRD_Presence_Test_Offline");
            go.SetActive(false);
            try
            {
                var sender = go.AddComponent<SRDPostureSender>();
                var protocol = go.AddComponent<SRDSessionProtocol>();
                var quad = go.AddComponent<global::RehabQuad.RehabQuadExercise>();
                var wall = go.AddComponent<RehabWallExercise>();
                var front = go.AddComponent<global::RehabScaption.RehabScaptionExercise>();
                Check(quad.RequiresSensorPresence && !wall.RequiresSensorPresence && !front.RequiresSensorPresence,
                      "Solo la cuadrupedia exige el ultrasónico");
                var session = new SRDSession { id = "00000000-0000-4000-8000-000000000022",
                    exercise_id = "00000000-0000-4000-8000-000000000023", status = "en_progreso" };
                Property(sender, "SelectedSession", session);
                Field(protocol, "_sender", sender);
                sender.exercise = quad;
                Check(protocol.WaitingForSensor, "Sin SRDSensorPresence no se habilita el inicio");

                var presence = go.AddComponent<SRDSensorPresence>();
                presence.sender = sender;
                Field(protocol, "_presence", presence);
                Check(presence.Required && !presence.Ready, "Con la cuadrupedia se consulta; sin respuesta no está listo");
                Check(protocol.WaitingForSensor, "Sin ultrasónico presente se espera");

                var state = new SRDSessionProtocol.State { session_id = session.id, phase = "trabajo", current_series = 1, capture_allowed = true };
                Property(protocol, "Current", state);
                Field(protocol, "_received", Time.realtimeSinceStartup);
                Field(protocol, "_startedSeries", session.id + "|1");
                Check(!protocol.WaitingForSensor, "Una serie ya habilitada no se detiene si el sensor cae");
                state.current_series = 2;
                Check(protocol.WaitingForSensor, "Una serie nueva vuelve a exigir el ultrasónico");
                Invoke(protocol, "Invalidate");
                Check(Field<string>(protocol, "_startedSeries") == null, "Una interrupción vuelve a exigirlo");

                sender.exercise = wall;
                Check(!presence.Required && !protocol.WaitingForSensor, "Con la pared no se consulta ni se espera");
                sender.exercise = front;
                Check(!presence.Required && !protocol.WaitingForSensor, "Con el ejercicio 3 no se consulta ni se espera");

                var failure = typeof(SRDSensorPresence).GetMethod("Failure", BindingFlags.Static | BindingFlags.NonPublic);
                string missing = (string)failure.Invoke(null, new object[] { "x", 404L, "{\"code\":\"PGRST202\"}" });
                Check(missing.Contains("falta el RPC sensor_presence_status"), "Avisar si falta el RPC");
                string offline = (string)failure.Invoke(null, new object[] { "x", 0L, "" });
                Check(offline.Contains("sin conexión"), "Avisar si falla la conexión");

                // El ultrasónico es el del ejercicio de la sesión, no uno fijo de otro ejercicio.
                string ex2 = Guid.NewGuid().ToString(), ex1 = Guid.NewGuid().ToString();
                string us2 = Guid.NewGuid().ToString(), us1 = Guid.NewGuid().ToString();
                var rows = new[] {
                    new SRDSensorPresence.SensorRow { id = Guid.NewGuid().ToString(), exercise_id = ex2, unit = "estado" },
                    new SRDSensorPresence.SensorRow { id = Guid.NewGuid().ToString(), exercise_id = ex2, unit = "grados" },
                    new SRDSensorPresence.SensorRow { id = us2, exercise_id = ex2, unit = "cm" },
                    new SRDSensorPresence.SensorRow { id = us1, exercise_id = ex1, unit = "cm" } };
                Check(SRDSensorPresence.Pick(rows, ex2, "", out _) == us2, "Usar el sensor en cm del ejercicio de la sesión");
                Check(SRDSensorPresence.Pick(rows, ex2, us1, out string other) == null && other.Contains("no pertenece"),
                    "Rechazar un sensor fijado de otro ejercicio");
                Check(SRDSensorPresence.Pick(rows, ex2, us2, out _) == us2, "Aceptar el sensor fijado del ejercicio");
                Check(SRDSensorPresence.Pick(rows, Guid.NewGuid().ToString(), "", out string none) == null &&
                    none.Contains("no tiene un sensor en cm"), "Avisar si el ejercicio no tiene ultrasónico");
            }
            finally { UnityEngine.Object.DestroyImmediate(go); }
        }
        private static T Field<T>(object o, string name) => (T)ReadField(o, name);

        private static void Reply(SRDPostureSender sender, bool ok, string json, long code, string selectedJson = "[]")
        {
            var load = (IEnumerator)Invoke(sender, "LoadSessions");
            Check(load.MoveNext() && load.Current is IEnumerator, "La carga solicita GET");
            InjectResponse(load.Current, ok, json, code);
            if (load.MoveNext())
            {
                Check(load.Current is IEnumerator, "Consulta exacta del UUID elegido");
                InjectResponse(load.Current, true, selectedJson, 200);
                Check(!load.MoveNext(), "Terminar tras consultar estado exacto");
            }
            (load as IDisposable)?.Dispose();
        }
        private static void InjectResponse(object request, bool ok, string json, long code)
        {
            // El enumerador Get contiene el mismo objeto Response de LoadSessions.
            // Se rellena sin ejecutar Get ni ningún UnityWebRequest.
            object response = null;
            foreach (var field in request.GetType().GetFields(Flags))
                if (field.FieldType.Name == "Response" && field.GetValue(request) != null)
                { response = field.GetValue(request); break; }
            Check(response != null, "Encontrar respuesta de la consulta");
            Field(response, "ok", ok); Field(response, "body", json); Field(response, "code", code);
        }
        private static object Invoke(object o, string name, params object[] args) =>
            o.GetType().GetMethod(name, Flags).Invoke(o, args);
        private static object ReadField(object o, string name) => o.GetType().GetField(name, Flags).GetValue(o);
        private static void Field(object o, string name, object value) => o.GetType().GetField(name, Flags).SetValue(o, value);
        private static void Property(object o, string name, object value) =>
            o.GetType().GetProperty(name, Flags).GetSetMethod(true).Invoke(o, new[] { value });
        private static void Check(bool ok, string name)
        {
            if (!ok) throw new InvalidOperationException("SRD TEST FALLÓ: " + name);
        }
    }
}
