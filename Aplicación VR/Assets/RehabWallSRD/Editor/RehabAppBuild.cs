using System;
using System.IO;
using UnityEditor;
using UnityEditor.Build.Reporting;
using UnityEngine;

namespace RehabWall.SRD.Editor
{
    /// <summary>
    /// Compila la app principal (pared, cuadrupedia y scaption con la conexión SRD) para
    /// el Quest. Usa la escena de pared integrada y el identificador normal del proyecto.
    /// Antes de compilar comprueba que el selector no esté forzando un ejercicio.
    /// </summary>
    public static class RehabAppBuild
    {
        public const string ScenePath = "Assets/RehabWall/Generated/MR_WallExercise.unity";
        public const string ApkPath = "Builds/Android/RehabVR-ejercicios.apk";

        [MenuItem("Rehabilitacion VR/Compilar APK de la app principal")]
        public static void BuildMenu()
        {
            // Compilar abre la escena principal: ofrecer guardar la escena abierta antes.
            if (!UnityEditor.SceneManagement.EditorSceneManager.SaveCurrentModifiedScenesIfUserWantsTo()) return;
            Debug.Log(Build());
        }

        /// <summary>Para -executeMethod. Falla con excepción si la compilación no sale.</summary>
        public static void BuildBatch() { Debug.Log(Build()); }

        public static string Build()
        {
            if (EditorUserBuildSettings.activeBuildTarget != BuildTarget.Android)
                throw new InvalidOperationException("Cambia la plataforma a Android antes de compilar.");
            if (!File.Exists(ScenePath)) throw new FileNotFoundException("No está la escena principal.", ScenePath);

            // Una APK de prueba no debe salir con un ejercicio forzado sin que se note.
            var scene = UnityEditor.SceneManagement.EditorSceneManager.OpenScene(ScenePath, UnityEditor.SceneManagement.OpenSceneMode.Single);
            foreach (var root in scene.GetRootGameObjects())
                foreach (var selector in root.GetComponentsInChildren<RehabExerciseSelector>(true))
                    if (selector.forceExercise >= 0)
                        Debug.LogWarning("RehabAppBuild: el selector fuerza el ejercicio " + selector.forceExercise +
                                         "; la sesión de SRD no decidirá el ejercicio en esta APK.");

            Directory.CreateDirectory(Path.GetDirectoryName(ApkPath));
            BuildReport report = BuildPipeline.BuildPlayer(new BuildPlayerOptions
            {
                scenes = new[] { ScenePath },
                locationPathName = ApkPath,
                target = BuildTarget.Android,
                options = BuildOptions.Development
            });
            var s = report.summary;
            string result = "RehabVR build: " + s.result + " | " + s.totalErrors + " errores | " +
                (s.totalSize / (1024f * 1024f)).ToString("0.0") + " MB | " + s.totalTime.TotalSeconds.ToString("0") + " s | " +
                PlayerSettings.GetApplicationIdentifier(UnityEditor.Build.NamedBuildTarget.Android) + " | " + Path.GetFullPath(ApkPath);
            if (s.result != BuildResult.Succeeded) throw new Exception(result);
            return result;
        }
    }
}
