using System;
using System.Collections.Generic;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;

namespace RehabWall.SRD.Editor
{
    public static class SRDSetupTools
    {
        public const string ConfigPath = "Assets/RehabWallSRD/Config/SRDConnection.asset";

        [MenuItem("Rehabilitacion VR/4 - Añadir conexion SRD a escena abierta")]
        public static void Install()
        {
            if (Application.isPlaying) { EditorUtility.DisplayDialog("SRD", "Sal de Play antes de añadir componentes.", "Aceptar"); return; }
            Scene scene = SceneManager.GetActiveScene();
            RehabWallExercise[] exercises = InScene<RehabWallExercise>(scene);
            if (exercises.Length != 1)
            {
                EditorUtility.DisplayDialog("Abre la escena de pared", "La escena activa debe contener exactamente un RehabWallExercise. Abre MR_WallExercise, no MR_Test. No se recreará ninguna escena.", "Aceptar");
                return;
            }
            var config = AssetDatabase.LoadAssetAtPath<SRDConnectionConfig>(ConfigPath);
            if (config == null || !config.Validate(out _))
            {
                EditorUtility.DisplayDialog("Configuración", "Revisa Assets/RehabWallSRD/Config/SRDConnection.asset: URL base y clave pública.", "Aceptar");
                return;
            }
            RehabWallExercise exercise = exercises[0];
            var sender = exercise.GetComponent<SRDPostureSender>();
            if (sender == null) sender = Undo.AddComponent<SRDPostureSender>(exercise.gameObject);
            Undo.RecordObject(sender, "Configurar SRD");
            sender.config = config; sender.exercise = exercise;
            var panel = exercise.GetComponent<SRDConnectionPanel>();
            if (panel == null) panel = Undo.AddComponent<SRDConnectionPanel>(exercise.gameObject);
            Undo.RecordObject(panel, "Configurar panel SRD");
            panel.sender = sender;
            // Esta propiedad existe en Unity 6.4; no modifica permisos espaciales de Meta.
            PlayerSettings.Android.forceInternetPermission = true;
            EditorUtility.SetDirty(sender); EditorUtility.SetDirty(panel);
            PrefabUtility.RecordPrefabInstancePropertyModifications(sender);
            PrefabUtility.RecordPrefabInstancePropertyModifications(panel);
            EditorSceneManager.MarkSceneDirty(scene);
            Selection.activeGameObject = exercise.gameObject;
            EditorUtility.DisplayDialog("Componente añadido", "Se añadieron SRDPostureSender y SRDConnectionPanel en la escena abierta. Guarda con Ctrl+S. No se cambió RehabWallExercise.cs, la escena original ni la lista de Build. En Play usa el panel del visor o Rehabilitacion VR > 5 - Panel SRD (Play).", "Aceptar");
        }

        public static T[] InScene<T>(Scene scene) where T : Component
        {
            var result = new List<T>();
            if (!scene.IsValid() || !scene.isLoaded) return result.ToArray();
            foreach (var root in scene.GetRootGameObjects()) result.AddRange(root.GetComponentsInChildren<T>(true));
            return result.ToArray();
        }

        [MenuItem("Rehabilitacion VR/6 - Comprobar componente SRD")]
        public static void Check()
        {
            int count = 0;
            Action<bool, string> require = (ok, text) => { if (!ok) throw new InvalidOperationException("SRD: " + text); count++; };
            try
            {
                var items = InScene<SRDPostureSender>(SceneManager.GetActiveScene());
                require(items.Length == 1, "La escena debe tener un único SRDPostureSender.");
                var sender = items[0];
                require(sender.exercise != null, "Falta la referencia al ejercicio.");
                require(sender.config != null && sender.config.Validate(out _), "Configuración pública inválida.");
                require(sender.exercise.head != null, "Falta la cámara del ejercicio.");
                require(sender.exercise.leftHand != null && sender.exercise.rightHand != null, "Faltan las manos.");
                var panel = sender.GetComponent<SRDConnectionPanel>();
                require(panel != null && panel.sender == sender, "Falta el panel o su referencia.");
                require(PlayerSettings.Android.forceInternetPermission, "Activa el permiso de Internet para Android.");
                string fixture = "[{\"id\":\"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa\",\"exercise_id\":\"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb\",\"name\":\"Postura correcta VR\",\"unit\":\"estado\",\"min_value\":1,\"max_value\":1}]";
                require(SRDJson.TryArray(fixture, out SRDSensor[] sensors) && sensors.Length == 1, "Fallo al leer JSON de prueba.");
                require(SRDJson.IsPostureSensor(sensors[0], "Postura correcta VR"), "El sensor de estado válido fue rechazado.");
                sensors[0].unit = "grados";
                require(!SRDJson.IsPostureSensor(sensors[0], "Postura correcta VR"), "No se debe aceptar un sensor de grados.");
                sensors[0].unit = "estado"; sensors[0].min_value = 0f;
                require(!SRDJson.IsPostureSensor(sensors[0], "Postura correcta VR"), "Se esperaba rango exacto 1–1.");
                require(SRDJson.TryArray("[]", out SRDSession[] empty) && empty.Length == 0, "Fallo en lista vacía.");
                require(!SRDJson.TryArray("{\"error\":true}", out SRDSession[] _), "No se debe confundir un error con una lista.");
                Debug.Log("SRD: " + count + " comprobaciones locales superadas. No hubo llamadas a Supabase. Falta probar autenticación, RLS y el visor.");
                EditorUtility.DisplayDialog("Revisión local", count + " comprobaciones locales superadas. No verifica la base real ni el seguimiento en Quest.", "Aceptar");
            }
            catch (Exception error)
            {
                Debug.LogError(error.Message);
                EditorUtility.DisplayDialog("Revisa SRD", error.Message, "Aceptar");
            }
        }
    }

    public sealed class SRDPlayWindow : EditorWindow
    {
        [NonSerialized] private string _email = "", _password = "";
        private Vector2 _scroll;
        [MenuItem("Rehabilitacion VR/5 - Panel SRD (Play)")]
        public static void Open() { GetWindow<SRDPlayWindow>("SRD en Unity").Show(); }
        private void OnDisable() { _email = ""; _password = ""; }
        private void OnInspectorUpdate() { if (Application.isPlaying) Repaint(); }
        private void OnGUI()
        {
            if (!Application.isPlaying)
            {
                _email = ""; _password = "";
                EditorGUILayout.HelpBox("Entra a Play en tu escena de pared para iniciar sesión. Esta ventana es una alternativa al teclado del visor; no guarda contraseñas.", MessageType.Info);
                return;
            }
            var found = SRDSetupTools.InScene<SRDPostureSender>(SceneManager.GetActiveScene());
            if (found.Length != 1) { EditorGUILayout.HelpBox("Primero añade el componente a la escena de pared.", MessageType.Warning); return; }
            var sender = found[0];
            EditorGUILayout.LabelField("SRD · Postura correcta", EditorStyles.boldLabel);
            EditorGUILayout.HelpBox(sender.Status, MessageType.Info);
            _scroll = EditorGUILayout.BeginScrollView(_scroll);
            using (new EditorGUI.DisabledScope(sender.IsBusy))
            {
                if (!sender.IsSignedIn)
                {
                    _email = EditorGUILayout.TextField("Correo SRD", _email);
                    _password = EditorGUILayout.PasswordField("Contraseña", _password);
                    if (GUILayout.Button("Ingresar"))
                    { string password = _password; _password = ""; sender.Login(_email, password); }
                }
                else
                {
                    _password = "";
                    EditorGUILayout.LabelField("Cuenta", sender.SignedInName);
                    bool pending = sender.HasPendingPose || sender.HasUnconfirmedSend;
                    using (new EditorGUI.DisabledScope(pending))
                    {
                        if (GUILayout.Button("Actualizar sesiones en progreso")) sender.RefreshSessions();
                        foreach (SRDSession item in sender.Sessions)
                            if (GUILayout.Button(item.Label)) sender.SelectSession(item.id);
                    }
                    if (sender.SelectedSession != null)
                    {
                        EditorGUILayout.Space();
                        EditorGUILayout.LabelField("Sesión elegida", sender.SelectedSession.Label);
                        EditorGUILayout.LabelField("ID sesión", sender.SelectedSession.id);
                    }
                    if (sender.SelectedSensor != null) EditorGUILayout.LabelField("Sensor", sender.SelectedSensor.name);
                    using (new EditorGUI.DisabledScope(!sender.CanArm))
                    {
                        if (GUILayout.Button("Activar registro y volver al ejercicio"))
                        {
                            if (sender.Arm())
                            { var panel = sender.GetComponent<SRDConnectionPanel>(); if (panel != null) panel.Close(); }
                        }
                    }
                    using (new EditorGUI.DisabledScope(!pending || sender.WasSaved))
                        if (GUILayout.Button(sender.HasUnconfirmedSend ? "Verificar envío (sólo lectura)" : "Reintentar postura pendiente")) sender.RetryPending();
                    using (new EditorGUI.DisabledScope(sender.SelectedSensor == null))
                        if (GUILayout.Button("Consultar si ya está registrado")) sender.VerifyPending();
                    EditorGUILayout.HelpBox("Desconectar borra las credenciales y el pendiente de este proceso. No borra la base. Verifica un envío incierto antes de empezar de nuevo.", MessageType.Warning);
                    if (GUILayout.Button("Desconectar cuenta")) { _email = ""; sender.Logout(); }
                }
                if (GUILayout.Button("Abrir panel en el visor"))
                { var panel = sender.GetComponent<SRDConnectionPanel>(); if (panel != null) panel.Show(); }
                if (GUILayout.Button("Volver al ejercicio sin activar registro"))
                { sender.Disarm(); var panel = sender.GetComponent<SRDConnectionPanel>(); if (panel != null) panel.Close(); }
            }
            EditorGUILayout.EndScrollView();
        }
    }
}
