using System;
using System.IO;
using UnityEditor;
using UnityEditor.Build;
using UnityEditor.Build.Reporting;
using UnityEngine;

namespace RehabQuad.Editor
{
    /// <summary>
    /// Compila un APK sólo con la escena de cuadrupedia y con un paquete propio, para que se
    /// instale junto a la app de pared y no encima. No modifica la lista de escenas de Build;
    /// el identificador y el nombre se restauran al terminar.
    /// </summary>
    public static class RehabQuadBuild
    {
        public const string ApkPath = "Builds/RehabQuad/RehabCuadrupedia.apk";
        private const string IdSuffix = ".cuadrupedia";

        [MenuItem("Rehabilitacion VR/Cuadrupedia/Compilar APK aparte")]
        public static void BuildMenu() { Debug.Log(Build()); }

        public static string Build()
        {
            if (EditorUserBuildSettings.activeBuildTarget != BuildTarget.Android)
                throw new InvalidOperationException("Cambia la plataforma a Android antes de compilar.");
            if (!File.Exists(RehabQuadInstaller.ScenePath))
                throw new FileNotFoundException("Crea antes la escena de cuadrupedia.", RehabQuadInstaller.ScenePath);

            var android = NamedBuildTarget.Android;
            string originalId = PlayerSettings.GetApplicationIdentifier(android);
            string originalName = PlayerSettings.productName;
            try
            {
                if (!originalId.EndsWith(IdSuffix, StringComparison.Ordinal))
                    PlayerSettings.SetApplicationIdentifier(android, originalId + IdSuffix);
                PlayerSettings.productName = "Rehab Cuadrupedia";
                Directory.CreateDirectory(Path.GetDirectoryName(ApkPath));
                BuildReport report = BuildPipeline.BuildPlayer(new BuildPlayerOptions
                {
                    scenes = new[] { RehabQuadInstaller.ScenePath },
                    locationPathName = ApkPath,
                    target = BuildTarget.Android,
                    options = BuildOptions.Development
                });
                var s = report.summary;
                string result = "RehabQuad build: " + s.result + " | " + s.totalErrors + " errores | " +
                    (s.totalSize / (1024f * 1024f)).ToString("0.0") + " MB | " + s.totalTime.TotalSeconds.ToString("0") + " s | " +
                    PlayerSettings.GetApplicationIdentifier(android) + " | " + Path.GetFullPath(ApkPath);
                if (s.result != BuildResult.Succeeded) throw new Exception(result);
                return result;
            }
            finally
            {
                PlayerSettings.SetApplicationIdentifier(android, originalId);
                PlayerSettings.productName = originalName;
                AssetDatabase.SaveAssets();
            }
        }
    }
}
