using System;
using System.Collections.Generic;
using System.IO;
using RehabWall;
using RehabWall.SRD;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;

namespace RehabQuad.Editor
{
    /// <summary>
    /// Lleva la cuadrupedia a la app principal: la añade a la escena de pared, junto
    /// a la conexión SRD, y monta RehabExerciseSelector para que la sesión elegida
    /// decida qué ejercicio corre. Comparte cámara, manos e inicio de sesión con la
    /// pared. Es idempotente: repetirlo no duplica nada.
    ///
    /// No toca la escena aparte de cuadrupedia ni su APK, que siguen sirviendo para
    /// probar el ejercicio sin conexión.
    /// </summary>
    public static class RehabQuadIntegration
    {
        public const string WallScenePath = "Assets/RehabWall/Generated/MR_WallExercise.unity";
        private const string MaterialPath = "Assets/RehabQuad/Generated/QuadLines.mat";
        // Nombres confirmados por Lucas en exercises (26/11/2026).
        public const string QuadName = "Estabilización escapular";
        public const string WallName = "Protracción y Retracción Escapular";
        public const string Keywords = "estabilización escapular,estabilizacion escapular";
        public const string WallKeywords = "protracción y retracción escapular,protraccion y retraccion escapular";

        [MenuItem("Rehabilitacion VR/11 - Añadir cuadrupedia a la escena de pared")]
        public static void AddMenu()
        {
            try
            {
                if (!EditorSceneManager.SaveCurrentModifiedScenesIfUserWantsTo()) return;
                string result = AddToWallScene();
                EditorUtility.DisplayDialog("Cuadrupedia integrada", result, "Aceptar");
            }
            catch (Exception ex) { EditorUtility.DisplayDialog("No se pudo integrar", ex.Message, "Aceptar"); throw; }
        }

        [MenuItem("Rehabilitacion VR/12 - Comprobar integracion de cuadrupedia")]
        public static void CheckMenu()
        {
            var problems = Check(SceneManager.GetActiveScene());
            if (problems.Count == 0) Debug.Log("PASS cuadrupedia integrada: selector, ejercicio, manos, cámara y HUD correctos.");
            else Debug.LogError("Cuadrupedia: " + string.Join(" | ", problems));
        }

        /// <summary>Para -executeMethod: integra, guarda y comprueba. Falla con excepción.</summary>
        public static void AddBatch()
        {
            Debug.Log(AddToWallScene());
            var problems = Check(SceneManager.GetActiveScene());
            if (problems.Count > 0) throw new Exception("Comprobación fallida: " + string.Join(" | ", problems));
            Debug.Log("PASS cuadrupedia integrada.");
        }

        /// <summary>
        /// Para -executeMethod: abre la escena de pared y pasa todas las comprobaciones
        /// del proyecto (menús 2, 6, 8, 9, 12 y 14). Lee el resultado en el log: PASS / error.
        /// </summary>
        public static void VerifyAllBatch()
        {
            EditorSceneManager.OpenScene(WallScenePath, OpenSceneMode.Single);
            global::RehabWall.Editor.RehabWallSelfTests.Run();
            global::RehabWall.SRD.Editor.SRDSetupTools.Check();
            global::RehabWall.SRD.Editor.SRDAlignmentSetup.Check();
            global::RehabWall.SRD.Editor.SRDResumeSessionTests.Run();
            CheckMenu();
            global::RehabScaption.Editor.RehabScaptionIntegration.CheckMenu();
        }

        public static string AddToWallScene()
        {
            if (Application.isPlaying) throw new InvalidOperationException("Sal de Play antes de integrar.");
            if (!File.Exists(WallScenePath)) throw new FileNotFoundException("No está la escena de pared. Créala con el menú 1.", WallScenePath);
            Scene scene = EditorSceneManager.OpenScene(WallScenePath, OpenSceneMode.Single);

            RehabWallExercise wall = Single<RehabWallExercise>(scene, "RehabWallExercise");
            wall.sessionKeywords = WallKeywords;
            EditorUtility.SetDirty(wall);
            SRDPostureSender sender = wall.GetComponent<SRDPostureSender>();
            if (sender == null) throw new InvalidOperationException("La escena de pared no tiene la conexión SRD (menú 4).");
            if (wall.head == null || wall.leftHand == null || wall.rightHand == null)
                throw new InvalidOperationException("Al ejercicio de pared le faltan cámara o manos.");

            Camera camera = wall.head.GetComponent<Camera>();
            var rig = UnityEngine.Object.FindAnyObjectByType<OVRCameraRig>(FindObjectsInactive.Include);
            Transform trackingSpace = rig != null && rig.trackingSpace != null ? rig.trackingSpace : wall.head.parent;
            if (camera == null || trackingSpace == null) throw new InvalidOperationException("No se encontró la cámara o el TrackingSpace del rig.");

            // Reutilizar si ya se integró antes.
            var existing = InScene<RehabQuadExercise>(scene);
            if (existing.Count > 1) throw new InvalidOperationException("Hay más de un RehabQuadExercise en la escena.");
            RehabQuadExercise quad = existing.Count == 1 ? existing[0] : null;
            if (quad == null)
            {
                var go = new GameObject("RehabQuad_System");
                SceneManager.MoveGameObjectToScene(go, scene);
                quad = go.AddComponent<RehabQuadExercise>();
                Undo.RegisterCreatedObjectUndo(go, "Añadir cuadrupedia");
            }

            quad.head = wall.head;
            quad.leftHand = wall.leftHand;      // mismas sondas de mano que la pared
            quad.rightHand = wall.rightHand;
            quad.trackingSpace = trackingSpace;
            quad.sessionKeywords = Keywords;
            quad.lineMaterial = LoadOrCreateMaterial();
            if (quad.debugText == null) quad.debugText = RehabQuadInstaller.CreateHud(wall.head, camera);
            if (quad.debugText != null && quad.debugText.canvas != null) quad.debugText.canvas.gameObject.SetActive(false);
            // Arranca retirado: lo activa el selector cuando la sesión es de cuadrupedia.
            quad.gameObject.SetActive(false);
            EditorUtility.SetDirty(quad);

            // En cuatro apoyos la cabeza queda cerca del suelo y de las cintas.
            if (camera.nearClipPlane > 0.03f)
            {
                Undo.RecordObject(camera, "Plano cercano");
                camera.nearClipPlane = 0.03f;
                PrefabUtility.RecordPrefabInstancePropertyModifications(camera);
            }

            var selector = sender.GetComponent<RehabExerciseSelector>();
            if (selector == null) selector = Undo.AddComponent<RehabExerciseSelector>(sender.gameObject);
            selector.sender = sender;
            // La pared primero (por defecto); se conservan los demás ejercicios ya añadidos.
            var list = new List<RehabExercise>(selector.exercises ?? new RehabExercise[0]);
            list.RemoveAll(e => e == null || e == wall);
            list.Insert(0, wall);
            if (!list.Contains(quad)) list.Insert(1, quad);
            selector.exercises = list.ToArray();
            EditorUtility.SetDirty(selector);

            // Registro del ejercicio 2, compartiendo la cuenta y sesión del emisor.
            var telemetry = sender.GetComponent<SRDQuadLogger>();
            if (telemetry == null) telemetry = Undo.AddComponent<SRDQuadLogger>(sender.gameObject);
            telemetry.sender = sender;
            telemetry.exercise = quad;
            EditorUtility.SetDirty(telemetry);

            // Ultrasónico de la Raspberry: el protocolo lo exige antes de cada serie del ejercicio 2.
            var presence = sender.GetComponent<SRDSensorPresence>();
            if (presence == null) presence = Undo.AddComponent<SRDSensorPresence>(sender.gameObject);
            presence.sender = sender;
            EditorUtility.SetDirty(presence);

            // No anunciar ni guardar una integración si los nombres se cruzan
            // o faltan referencias. El menú 12 permite volver a comprobarla.
            var problems = Check(scene);
            if (problems.Count > 0) throw new InvalidOperationException("Integración incompleta: " + string.Join(" | ", problems));

            EditorSceneManager.MarkSceneDirty(scene);
            if (!EditorSceneManager.SaveScene(scene)) throw new IOException("No se pudo guardar la escena de pared.");
            AssetDatabase.SaveAssets();
            Selection.activeGameObject = quad.gameObject;
            return "Cuadrupedia añadida a " + WallScenePath + ". La sesión de SRD elige el ejercicio: si su nombre contiene '" +
                   Keywords.Replace(",", "', '") + "' corre la cuadrupedia; si no, la pared. Escena guardada.";
        }

        public static List<string> Check(Scene scene)
        {
            var p = new List<string>();
            var selectors = InScene<RehabExerciseSelector>(scene);
            var quads = InScene<RehabQuadExercise>(scene);
            var walls = InScene<RehabWallExercise>(scene);
            if (selectors.Count != 1) { p.Add("debe haber un RehabExerciseSelector (hay " + selectors.Count + ")"); return p; }
            if (quads.Count != 1) { p.Add("debe haber un RehabQuadExercise (hay " + quads.Count + ")"); return p; }
            if (walls.Count != 1) { p.Add("debe haber un RehabWallExercise (hay " + walls.Count + ")"); return p; }
            var s = selectors[0]; var q = quads[0]; var w = walls[0];
            if (s.sender == null || s.sender.exercise != w) p.Add("el emisor SRD debe empezar con la pared");
            if (s.exercises == null || s.exercises.Length == 0 || s.exercises[0] != w || Array.IndexOf(s.exercises, q) < 0)
                p.Add("el selector debe empezar por la pared e incluir la cuadrupedia");
            if (q.head != w.head || q.leftHand != w.leftHand || q.rightHand != w.rightHand) p.Add("la cuadrupedia debe compartir cámara y manos con la pared");
            if (q.trackingSpace == null) p.Add("falta el TrackingSpace de la cuadrupedia");
            if (q.lineMaterial == null) p.Add("falta el material de las cintas");
            if (q.debugText == null) p.Add("falta el HUD de operador de la cuadrupedia");
            if (q.gameObject.activeSelf) p.Add("la cuadrupedia debe arrancar retirada");
            if (!q.MatchesSession(QuadName)) p.Add("la cuadrupedia no reconoce '" + QuadName + "'");
            if (q.MatchesSession(WallName)) p.Add("la cuadrupedia está reconociendo la pared por error");
            if (!w.MatchesSession(WallName)) p.Add("la pared no reconoce '" + WallName + "'");
            if (w.MatchesSession(QuadName)) p.Add("la pared está reconociendo cuadrupedia por error");
            var logger = s.sender != null ? s.sender.GetComponent<SRDQuadLogger>() : null;
            if (logger == null || logger.sender != s.sender || logger.exercise != q) p.Add("falta conectar SRDQuadLogger al emisor y a RehabQuad");
            if (q.MatchesSession("Pared - protracción escapular")) p.Add("las palabras clave reconocen la pared por error");
            var presence = s.sender != null ? s.sender.GetComponent<SRDSensorPresence>() : null;
            if (presence == null || presence.sender != s.sender) p.Add("falta SRDSensorPresence (ultrasónico) en el emisor SRD");
            else if (!string.IsNullOrWhiteSpace(presence.sensorId) && !Guid.TryParse(presence.sensorId.Trim(), out _))
                p.Add("el UUID fijo del ultrasónico no es válido (déjalo vacío para usar el del ejercicio de la sesión)");
            if (!q.RequiresSensorPresence) p.Add("la cuadrupedia debe exigir el ultrasónico antes de comenzar");
            if (!q.timeBasedOnly) p.Add("la cuadrupedia va solo por tiempo (timeBasedOnly debe estar activo)");
            if (q.TryGetRepetitions(out _, out _)) p.Add("la cuadrupedia no debe mostrar repeticiones en el cartel de ritmo");
            if (w.RequiresSensorPresence) p.Add("la pared no usa el ultrasónico");
            foreach (var other in s.exercises ?? new RehabExercise[0])
                if (other != null && other != q && other.RequiresSensorPresence) p.Add(other.name + " no debe exigir el ultrasónico");
            return p;
        }

        private static Material LoadOrCreateMaterial()
        {
            Material material = AssetDatabase.LoadAssetAtPath<Material>(MaterialPath);
            if (material != null) return material;
            Shader shader = Shader.Find("RehabWall/UnlitVertexColor");
            if (shader == null) throw new InvalidOperationException("No se encontró el shader RehabWall/UnlitVertexColor.");
            Directory.CreateDirectory(Path.GetDirectoryName(MaterialPath));
            material = new Material(shader);
            AssetDatabase.CreateAsset(material, MaterialPath);
            return material;
        }

        private static T Single<T>(Scene scene, string label) where T : Component
        {
            var all = InScene<T>(scene);
            if (all.Count != 1) throw new InvalidOperationException("La escena debe tener exactamente un " + label + " (hay " + all.Count + ").");
            return all[0];
        }

        private static List<T> InScene<T>(Scene scene) where T : Component
        {
            var list = new List<T>();
            foreach (var root in scene.GetRootGameObjects()) list.AddRange(root.GetComponentsInChildren<T>(true));
            return list;
        }
    }
}
