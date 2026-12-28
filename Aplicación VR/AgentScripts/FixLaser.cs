using System.Text;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.XR.Interaction.Toolkit.Interactors.Visuals;

public static class FixLaser
{
    public static string Run()
    {
        Scene scene = SceneManager.GetActiveScene();
        var log = new StringBuilder();
        var visuales = Object.FindObjectsByType<XRInteractorLineVisual>(FindObjectsInactive.Include, FindObjectsSortMode.None);
        foreach (var v in visuales)
        {
            // Antes dibujaba 5 m rectos pasara lo que pasara, asi que el laser
            // atravesaba el panel. Ahora se corta justo donde apunta.
            v.stopLineAtFirstRaycastHit = true;
            v.overrideInteractorLineLength = true;
            v.lineLength = 3f;
            v.lineWidth = 0.004f;
            log.Append(v.name).Append(" corta en el impacto; ");
        }
        if (visuales.Length == 0) log.Append("no habia visuales de rayo");
        EditorSceneManager.MarkSceneDirty(scene);
        EditorSceneManager.SaveScene(scene);
        return log.ToString();
    }
}
