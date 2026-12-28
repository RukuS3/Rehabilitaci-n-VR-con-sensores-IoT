using System;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;

namespace RehabWall.SRD.Editor
{
    /// <summary>
    /// Añade el registro por segundo a la escena abierta. Es aditivo: no recrea la
    /// escena, no toca RehabWallExercise ni la lista de escenas de Build.
    /// </summary>
    public static class SRDAlignmentSetup
    {
        [MenuItem("Rehabilitacion VR/7 - Anadir registro 1 Hz de alineacion")]
        public static void Install()
        {
            if (Application.isPlaying)
            {
                EditorUtility.DisplayDialog("Registro 1 Hz", "Sal de Play antes de añadir componentes.", "Aceptar");
                return;
            }
            Scene scene = SceneManager.GetActiveScene();
            SRDPostureSender[] senders = SRDSetupTools.InScene<SRDPostureSender>(scene);
            if (senders.Length != 1)
            {
                EditorUtility.DisplayDialog("Falta la conexión SRD",
                    "La escena activa debe tener exactamente un SRDPostureSender. Ejecuta antes " +
                    "'4 - Añadir conexion SRD a escena abierta' sobre MR_WallExercise.", "Aceptar");
                return;
            }
            SRDPostureSender sender = senders[0];
            var logger = sender.GetComponent<SRDAlignmentLogger>();
            if (logger == null) logger = Undo.AddComponent<SRDAlignmentLogger>(sender.gameObject);
            Undo.RecordObject(logger, "Configurar registro 1 Hz");
            logger.sender = sender;
            EditorUtility.SetDirty(logger);
            PrefabUtility.RecordPrefabInstancePropertyModifications(logger);
            EditorSceneManager.MarkSceneDirty(scene);
            Selection.activeGameObject = sender.gameObject;
            EditorUtility.DisplayDialog("Componente añadido",
                "Se añadió SRDAlignmentLogger junto al enviador existente. Guarda con Ctrl+S.\n\n" +
                "Antes de probar: crea en SRD el sensor '" + logger.alignmentSensorName +
                "' con unidad 'estado' y rango 0-1 para este ejercicio. Recuerda el límite de 3 sensores por ejercicio.",
                "Aceptar");
        }

        /// <summary>
        /// Misma instalación, sin diálogos, para ejecutar Unity en modo consola:
        /// -executeMethod RehabWall.SRD.Editor.SRDAlignmentSetup.InstallHeadless
        /// Abre la escena de pared, añade el componente y guarda. Lanza una
        /// excepción si algo no cuadra, para que el proceso termine con error
        /// en lugar de dejar la escena a medias.
        /// </summary>
        public static void InstallHeadless()
        {
            const string scenePath = "Assets/RehabWall/Generated/MR_WallExercise.unity";
            Scene scene = EditorSceneManager.OpenScene(scenePath, OpenSceneMode.Single);
            if (!scene.IsValid() || !scene.isLoaded)
                throw new InvalidOperationException("No se pudo abrir " + scenePath);

            SRDPostureSender[] senders = SRDSetupTools.InScene<SRDPostureSender>(scene);
            if (senders.Length != 1)
                throw new InvalidOperationException(
                    "La escena debe tener exactamente un SRDPostureSender; se encontraron " + senders.Length +
                    ". Ejecuta antes el menu 4.");

            SRDPostureSender sender = senders[0];
            var logger = sender.GetComponent<SRDAlignmentLogger>();
            bool created = logger == null;
            if (created) logger = sender.gameObject.AddComponent<SRDAlignmentLogger>();
            logger.sender = sender;
            EditorUtility.SetDirty(logger);
            PrefabUtility.RecordPrefabInstancePropertyModifications(logger);

            EditorSceneManager.MarkSceneDirty(scene);
            if (!EditorSceneManager.SaveScene(scene))
                throw new InvalidOperationException("No se pudo guardar la escena.");
            AssetDatabase.SaveAssets();

            Debug.Log("RESULTADO: SRDAlignmentLogger " + (created ? "anadido" : "ya existia, referencia revisada") +
                      " en el objeto '" + sender.gameObject.name + "' de " + scenePath +
                      ". Sensor esperado: '" + logger.alignmentSensorName + "'. Escena guardada.");
        }

        [MenuItem("Rehabilitacion VR/8 - Comprobar registro 1 Hz")]
        public static void Check()
        {
            int count = 0;
            Action<bool, string> require = (ok, text) =>
            {
                if (!ok) throw new InvalidOperationException("Registro 1 Hz: " + text);
                count++;
            };
            try
            {
                var loggers = SRDSetupTools.InScene<SRDAlignmentLogger>(SceneManager.GetActiveScene());
                require(loggers.Length == 1, "La escena debe tener un único SRDAlignmentLogger.");
                var logger = loggers[0];
                require(logger.sender != null, "Falta la referencia a SRDPostureSender.");
                require(logger.sender.exercise != null, "El enviador no apunta al ejercicio.");
                require(logger.sender.exercise.head != null, "Falta la cámara del ejercicio para situar el panel.");
                require(!string.IsNullOrWhiteSpace(logger.alignmentSensorName), "Indica el nombre del sensor de alineación.");
                require(logger.sampleSeconds > 0f && logger.sampleSeconds <= 5f, "El intervalo de muestreo quedó fuera de rango.");
                require(logger.flushSeconds >= logger.sampleSeconds, "El envío no puede ser más frecuente que el muestreo.");
                require(logger.maxRowsPerBatch >= 10, "Un lote demasiado pequeño multiplica las peticiones.");
                require(PlayerSettings.Android.forceInternetPermission, "Activa el permiso de Internet para Android.");
                Debug.Log("Registro 1 Hz: " + count + " comprobaciones locales superadas. No hubo llamadas a Supabase. " +
                          "Falta probar en el visor con una sesión real y el sensor creado.");
                EditorUtility.DisplayDialog("Revisión local",
                    count + " comprobaciones locales superadas.\n\nNo verifica la base real, ni el sensor, ni el seguimiento en el visor.",
                    "Aceptar");
            }
            catch (InvalidOperationException error)
            {
                Debug.LogError(error.Message);
                EditorUtility.DisplayDialog("Revisa el registro 1 Hz", error.Message, "Aceptar");
            }
        }
    }
}
