using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;

namespace RehabWall.SRD.Editor
{
    /// <summary>
    /// Añade el indicador de ritmo a la escena abierta.
    ///
    /// Va en su propio comando y no dentro de "4 - Añadir conexion SRD" porque ese
    /// monta la conexión entera y pide la configuración con URL y clave; esto es un
    /// componente suelto que sólo necesita el emisor y el protocolo, ya presentes.
    /// </summary>
    public static class SRDRitmoSetup
    {
        [MenuItem("Rehabilitacion VR/10 - Añadir indicador de ritmo a escena abierta")]
        public static void Install()
        {
            if (Application.isPlaying)
            {
                EditorUtility.DisplayDialog("SRD", "Sal de Play antes de añadir componentes.", "Aceptar");
                return;
            }
            Scene scene = SceneManager.GetActiveScene();
            SRDPostureSender emisor = Buscar(scene);
            if (emisor == null)
            {
                EditorUtility.DisplayDialog("Abre la escena de pared",
                    "No encontré un SRDPostureSender en la escena activa. Abre MR_WallExercise y, si hace falta, " +
                    "pasa antes por \"4 - Añadir conexion SRD a escena abierta\".", "Aceptar");
                return;
            }
            // No se comprueba que exista SRDSessionProtocol: lo añade SRDPostureSender
            // en su OnEnable, así que en modo edición nunca está en la escena. Exigirlo
            // aquí bloqueaba la instalación por algo que aparece solo al dar a Play.
            var hud = emisor.GetComponent<SRDRitmoHUD>();
            if (hud != null)
            {
                EditorUtility.DisplayDialog("Ya estaba",
                    "El objeto " + emisor.gameObject.name + " ya tiene el indicador de ritmo. No toqué nada.", "Aceptar");
                Selection.activeGameObject = emisor.gameObject;
                return;
            }

            hud = Undo.AddComponent<SRDRitmoHUD>(emisor.gameObject);
            Undo.RecordObject(hud, "Configurar indicador de ritmo");
            hud.sender = emisor;
            EditorUtility.SetDirty(hud);
            EditorSceneManager.MarkSceneDirty(scene);
            Selection.activeGameObject = emisor.gameObject;

            EditorUtility.DisplayDialog("Listo",
                "Indicador de ritmo añadido a " + emisor.gameObject.name + ".\n\n" +
                "Se ancla sobre los círculos cuando la pared está fijada; mientras tanto sigue la mirada.\n" +
                "Guarda la escena para conservarlo.", "Aceptar");
        }

        private static SRDPostureSender Buscar(Scene scene)
        {
            foreach (GameObject raiz in scene.GetRootGameObjects())
            {
                var encontrado = raiz.GetComponentInChildren<SRDPostureSender>(true);
                if (encontrado != null) return encontrado;
            }
            return null;
        }
    }
}
