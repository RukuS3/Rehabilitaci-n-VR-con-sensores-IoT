using System.Text;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.XR.Interaction.Toolkit.Inputs.Readers;
using UnityEngine.XR.Interaction.Toolkit.Interactors;

public static class FixUIPress
{
    public static string Run()
    {
        Scene scene = SceneManager.GetActiveScene();
        var log = new StringBuilder();
        var rayos = Object.FindObjectsByType<XRRayInteractor>(FindObjectsInactive.Include, FindObjectsSortMode.None);
        foreach (var r in rayos)
        {
            // Entrada separada para pulsar interfaz; sin ponerla en manual, nuestro
            // codigo no puede inyectarle el gatillo y el clic nunca ocurre.
            r.uiPressInput.inputSourceMode = XRInputButtonReader.InputSourceMode.ManualValue;
            log.Append(r.name).Append(" uiPress=").Append(r.uiPressInput.inputSourceMode).Append("; ");
        }
        if (rayos.Length == 0) log.Append("no hay rayos");
        EditorSceneManager.MarkSceneDirty(scene);
        EditorSceneManager.SaveScene(scene);
        return log.ToString();
    }
}
