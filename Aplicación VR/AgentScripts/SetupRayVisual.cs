using System.Text;
using RehabWall.SRD;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.XR.Interaction.Toolkit.Interactors;
using UnityEngine.XR.Interaction.Toolkit.Interactors.Visuals;

public static class SetupRayVisual
{
    public static string Run()
    {
        Scene scene = SceneManager.GetActiveScene();
        var log = new StringBuilder();

        // 1. Laser visible en cada rayo. Sin esto el usuario no sabe a donde apunta.
        var rayos = Object.FindObjectsByType<XRRayInteractor>(FindObjectsInactive.Include, FindObjectsSortMode.None);
        foreach (var rayo in rayos)
        {
            var linea = rayo.GetComponent<LineRenderer>();
            if (linea == null) linea = rayo.gameObject.AddComponent<LineRenderer>();
            linea.widthMultiplier = 0.005f;
            linea.numCornerVertices = 2;
            linea.numCapVertices = 2;
            linea.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            linea.receiveShadows = false;
            linea.sharedMaterial = new Material(Shader.Find("Sprites/Default"));

            var visual = rayo.GetComponent<XRInteractorLineVisual>();
            if (visual == null) visual = rayo.gameObject.AddComponent<XRInteractorLineVisual>();
            visual.lineWidth = 0.005f;
            visual.overrideInteractorLineLength = true;
            visual.lineLength = 5f;
            visual.validColorGradient = Degradado(RehabUIKit.AcentoVivo);
            visual.invalidColorGradient = Degradado(new Color(0.55f, 0.58f, 0.62f));
            log.Append(rayo.name).Append(" con laser; ");
        }

        // 2. El puente que inyecta el gatillo, junto al resto del sistema.
        var sistema = GameObject.Find("RehabWall_System");
        if (sistema == null) return "ERROR: no existe RehabWall_System";
        var entrada = sistema.GetComponent<RehabXRInput>();
        if (entrada == null) { entrada = sistema.AddComponent<RehabXRInput>(); log.Append("RehabXRInput anadido"); }
        else log.Append("RehabXRInput ya estaba");

        EditorSceneManager.MarkSceneDirty(scene);
        EditorSceneManager.SaveScene(scene);
        return log.ToString();
    }

    private static Gradient Degradado(Color color)
    {
        var g = new Gradient();
        g.SetKeys(
            new[] { new GradientColorKey(color, 0f), new GradientColorKey(color, 1f) },
            new[] { new GradientAlphaKey(0.15f, 0f), new GradientAlphaKey(0.95f, 1f) });
        return g;
    }
}
