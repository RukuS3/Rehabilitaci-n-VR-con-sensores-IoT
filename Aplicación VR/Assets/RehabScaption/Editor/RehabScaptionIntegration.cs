using System;
using System.Collections.Generic;
using System.IO;
using RehabQuad.Editor;
using RehabWall;
using RehabWall.SRD;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;

namespace RehabScaption.Editor
{
    /// <summary>
    /// Añade la scaption a la escena de pared, junto a la pared y la cuadrupedia, y la
    /// suma al selector. Comparte cámara, manos e inicio de sesión. Idempotente.
    /// </summary>
    public static class RehabScaptionIntegration
    {
        private const string MaterialPath = "Assets/RehabScaption/Generated/ScaptionLines.mat";
        // Ejercicio 3 confirmado por Lucas: elevación frontal de los dos brazos, solo visor.
        // Palabras clave específicas: nunca "rotación externa" ni "estabilización escapular"
        // (son otros ejercicios en Supabase, con su propio historial).
        // En Supabase la sesión llega como "Elevación escapular"; se mantiene "elevacion frontal"
        // por si se renombra al nombre del movimiento.
        public const string Keywords = "elevacion escapular,elevacion frontal";
        // UUID que devuelve el SQL 21 (antes SQL 19) para el ejercicio. Vacío hasta tenerlo: no
        // deducirlo del número "3" ni de una captura cortada.
        public const string ExerciseIds = "";
        public const string ExpectedName = "Elevación escapular";
        private static readonly string[] AlsoExpected = { "Elevación frontal de brazo" };
        private static readonly string[] OtherNames =
            { "Rotación externa - Manguito rotador", "Estabilización escapular", "Protracción y Retracción Escapular" };

        [MenuItem("Rehabilitacion VR/13 - Añadir elevacion frontal (ejercicio 3) a la escena de pared")]
        public static void AddMenu()
        {
            try
            {
                if (!EditorSceneManager.SaveCurrentModifiedScenesIfUserWantsTo()) return;
                EditorUtility.DisplayDialog("Scaption integrada", AddToWallScene(), "Aceptar");
            }
            catch (Exception ex) { EditorUtility.DisplayDialog("No se pudo integrar", ex.Message, "Aceptar"); throw; }
        }

        [MenuItem("Rehabilitacion VR/14 - Comprobar integracion de elevacion frontal (ejercicio 3)")]
        public static void CheckMenu()
        {
            var problems = Check(SceneManager.GetActiveScene());
            if (problems.Count == 0) Debug.Log("PASS elevación frontal integrada: selector, dirección, pulgar, nombres, manos y HUD correctos." +
                (string.IsNullOrEmpty(ExerciseIds) ? " Falta el UUID del SQL 21." : ""));
            else Debug.LogError("Elevación frontal: " + string.Join(" | ", problems));
        }

        /// <summary>Para -executeMethod: integra, guarda y comprueba. Falla con excepción.</summary>
        public static void AddBatch()
        {
            Debug.Log(AddToWallScene());
            var problems = Check(SceneManager.GetActiveScene());
            if (problems.Count > 0) throw new Exception("Comprobación fallida: " + string.Join(" | ", problems));
            Debug.Log("PASS elevación frontal integrada.");
        }

        public static string AddToWallScene()
        {
            if (Application.isPlaying) throw new InvalidOperationException("Sal de Play antes de integrar.");
            string path = RehabQuadIntegration.WallScenePath;
            if (!File.Exists(path)) throw new FileNotFoundException("No está la escena de pared. Créala con el menú 1.", path);
            Scene scene = EditorSceneManager.OpenScene(path, OpenSceneMode.Single);

            var walls = InScene<RehabWallExercise>(scene);
            if (walls.Count != 1) throw new InvalidOperationException("La escena debe tener exactamente un RehabWallExercise.");
            var wall = walls[0];
            var sender = wall.GetComponent<SRDPostureSender>();
            if (sender == null) throw new InvalidOperationException("La escena de pared no tiene la conexión SRD (menú 4).");
            var selector = sender.GetComponent<RehabExerciseSelector>();
            if (selector == null) throw new InvalidOperationException("Falta el selector de ejercicios: ejecuta antes el menú 11 (cuadrupedia).");
            Camera camera = wall.head != null ? wall.head.GetComponent<Camera>() : null;
            if (camera == null || wall.leftHand == null || wall.rightHand == null)
                throw new InvalidOperationException("Al ejercicio de pared le faltan cámara o manos.");

            var existing = InScene<RehabScaptionExercise>(scene);
            if (existing.Count > 1) throw new InvalidOperationException("Hay más de un RehabScaptionExercise en la escena.");
            RehabScaptionExercise ex = existing.Count == 1 ? existing[0] : null;
            if (ex == null)
            {
                var go = new GameObject("RehabScaption_System");
                SceneManager.MoveGameObjectToScene(go, scene);
                ex = go.AddComponent<RehabScaptionExercise>();
                Undo.RegisterCreatedObjectUndo(go, "Añadir scaption");
            }
            ex.head = wall.head;
            ex.leftHand = wall.leftHand;
            ex.rightHand = wall.rightHand;
            ex.sessionKeywords = Keywords;
            if (!string.IsNullOrEmpty(ExerciseIds)) ex.sessionExerciseIds = ExerciseIds;
            ex.armDirectionAngle = 90f; // recto al frente
            ex.requireThumbUp = true;
            ex.useSrdSensors = false; // solo visor: el visor envía el protocolo, sin sensores en SRD
            ex.allowPinchRestart = false; // al terminar queda completado; no se ofrece repetir
            ex.lineMaterial = LoadOrCreateMaterial();
            if (ex.debugText == null)
            {
                ex.debugText = RehabQuadInstaller.CreateHud(wall.head, camera);
                ex.debugText.canvas.gameObject.name = "RehabScaption_HUD";
                ex.debugText.text = "Scaption";
            }
            if (ex.debugText != null && ex.debugText.canvas != null) ex.debugText.canvas.gameObject.SetActive(false);
            ex.gameObject.SetActive(false); // lo activa el selector
            EditorUtility.SetDirty(ex);

            var list = new List<RehabExercise>(selector.exercises ?? new RehabExercise[0]);
            list.RemoveAll(e => e == null);
            if (!list.Contains(wall)) list.Insert(0, wall);
            if (!list.Contains(ex)) list.Add(ex);
            Undo.RecordObject(selector, "Añadir scaption al selector");
            selector.exercises = list.ToArray();
            EditorUtility.SetDirty(selector);

            // Registro del ejercicio 3 (parche v21, SQL 21): mismo objeto que la conexión SRD.
            var telemetry = sender.GetComponent<SRDScaptionLogger>();
            if (telemetry == null) telemetry = Undo.AddComponent<SRDScaptionLogger>(sender.gameObject);
            telemetry.sender = sender;
            telemetry.exercise = ex;
            EditorUtility.SetDirty(telemetry);

            EditorSceneManager.MarkSceneDirty(scene);
            if (!EditorSceneManager.SaveScene(scene)) throw new IOException("No se pudo guardar la escena de pared.");
            AssetDatabase.SaveAssets();
            Selection.activeGameObject = ex.gameObject;
            return "Elevación frontal (ejercicio 3) añadida a " + path + ". Se elige si la sesión trae su UUID" +
                   (string.IsNullOrEmpty(ExerciseIds) ? " (aún sin configurar)" : "") + " o su nombre contiene '" +
                   Keywords.Replace(",", "', '") + "'. Escena guardada.";
        }

        public static List<string> Check(Scene scene)
        {
            var p = new List<string>();
            var selectors = InScene<RehabExerciseSelector>(scene);
            var list = InScene<RehabScaptionExercise>(scene);
            var walls = InScene<RehabWallExercise>(scene);
            if (selectors.Count != 1 || list.Count != 1 || walls.Count != 1)
            {
                p.Add("se esperaba un selector, una scaption y una pared (hay " + selectors.Count + ", " + list.Count + ", " + walls.Count + ")");
                return p;
            }
            var s = selectors[0]; var x = list[0]; var w = walls[0];
            if (s.exercises == null || s.exercises.Length == 0 || s.exercises[0] != w) p.Add("la pared debe ser la primera del selector");
            if (s.exercises == null || Array.IndexOf(s.exercises, x) < 0) p.Add("la scaption no está en el selector");
            if (x.head != w.head || x.leftHand != w.leftHand || x.rightHand != w.rightHand) p.Add("debe compartir cámara y manos con la pared");
            if (x.lineMaterial == null) p.Add("falta el material de las guías");
            if (x.debugText == null) p.Add("falta el HUD de operador");
            if (x.gameObject.activeSelf) p.Add("debe arrancar retirada");
            if (Mathf.Abs(x.armDirectionAngle - 90f) > 0.5f) p.Add("la dirección del brazo debe ser 90° (recto al frente)");
            if (!x.requireThumbUp) p.Add("debe exigir pulgares arriba");
            if (x.UsesSrdSensors) p.Add("el ejercicio 3 no usa sensores de SRD (useSrdSensors debe ser false)");
            if (!w.UsesSrdSensors) p.Add("la pared debe seguir usando sus sensores de SRD");
            if (x.armSource != null) p.Add("el ejercicio 3 es solo visor: armSource debe quedar vacío");
            if (x.allowPinchRestart) p.Add("al terminar, el ejercicio 3 debe quedar completado (allowPinchRestart debe ser false)");
            if (x.IsFinished || w.IsFinished) p.Add("un ejercicio recién cargado no puede estar terminado");
            if (!x.TryGetRepetitions(out _, out _)) p.Add("el ejercicio 3 debe mostrar repeticiones, no tiempo");
            if (w.TryGetRepetitions(out _, out _)) p.Add("la pared debe seguir mostrando la cuenta atrás de tiempo");
            var sender = w.GetComponent<SRDPostureSender>();
            var loggers = InScene<SRDScaptionLogger>(scene);
            if (loggers.Count != 1 || sender == null || loggers[0].gameObject != sender.gameObject ||
                loggers[0].sender != sender || loggers[0].exercise != x)
                p.Add("falta un SRDScaptionLogger en la conexión SRD, conectado al emisor y al ejercicio 3");
            if (!x.MatchesSession(ExpectedName)) p.Add("no reconoce '" + ExpectedName + "'");
            foreach (string also in AlsoExpected)
                if (s.Pick(null, also) != x) p.Add("el selector no abre el ejercicio 3 con '" + also + "'");
            foreach (string other in OtherNames)
                if (x.MatchesSession(other)) p.Add("el ejercicio 3 se activaría con '" + other + "', que es otro ejercicio");
            foreach (var e in s.exercises)
                if (e != null && e != x && e.MatchesSession(ExpectedName)) p.Add(e.name + " también reconoce '" + ExpectedName + "'");
            // Lo que elegiría el selector en el visor con cada nombre real de Supabase.
            if (s.Pick(null, ExpectedName) != x) p.Add("el selector no abre el ejercicio 3 con '" + ExpectedName + "'");
            if (s.Pick(null, "Rotación externa - Manguito rotador") == x) p.Add("el selector abre el ejercicio 3 con 'Rotación externa'");
            if (s.Pick("00000000-0000-4000-8000-000000000000", ExpectedName) != x) p.Add("un UUID desconocido no debe impedir elegir por nombre");
            if (!string.IsNullOrEmpty(ExerciseIds))
            {
                string id = ExerciseIds.Split(',')[0].Trim();
                if (!x.MatchesExerciseId(id)) p.Add("no tiene el UUID del SQL 21 en sessionExerciseIds");
                foreach (var e in s.exercises)
                    if (e != null && e != x && e.MatchesExerciseId(id)) p.Add(e.name + " también tiene el UUID del ejercicio 3");
            }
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

        private static List<T> InScene<T>(Scene scene) where T : Component
        {
            var result = new List<T>();
            foreach (var root in scene.GetRootGameObjects()) result.AddRange(root.GetComponentsInChildren<T>(true));
            return result;
        }
    }
}
