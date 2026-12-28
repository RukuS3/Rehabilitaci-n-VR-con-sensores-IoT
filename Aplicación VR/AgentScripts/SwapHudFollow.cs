using RehabWall.SRD;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.XR.Interaction.Toolkit.UI;

public static class SwapHudFollow
{
    public static string Run()
    {
        Scene scene = SceneManager.GetActiveScene();
        GameObject hud = GameObject.Find("RehabWall_HUD");
        if (hud == null) return "ERROR: no existe RehabWall_HUD";

        var viejo = hud.GetComponent<LazyFollow>();
        Transform ojo = viejo != null ? viejo.target : null;
        Vector3 desfase = viejo != null ? viejo.targetOffset : new Vector3(0f, -0.36f, 0.90f);
        if (viejo != null) Object.DestroyImmediate(viejo);

        if (ojo == null)
        {
            var rig = Object.FindAnyObjectByType<OVRCameraRig>();
            if (rig != null)
                foreach (var t in rig.GetComponentsInChildren<Transform>(true))
                    if (t.name == "CenterEyeAnchor") { ojo = t; break; }
        }
        if (ojo == null) return "ERROR: no se encontro CenterEyeAnchor";

        var nuevo = hud.GetComponent<RehabPanelFollow>();
        if (nuevo == null) nuevo = hud.AddComponent<RehabPanelFollow>();
        nuevo.head = ojo;
        nuevo.distance = Mathf.Max(0.3f, desfase.z);
        nuevo.height = desfase.y;
        nuevo.deadZoneDegrees = 2f;
        nuevo.speed = 9f;

        EditorSceneManager.MarkSceneDirty(scene);
        EditorSceneManager.SaveScene(scene);
        return "HUD: LazyFollow sustituido por RehabPanelFollow (dist=" + nuevo.distance.ToString("F2") +
               " alto=" + nuevo.height.ToString("F2") + ", objetivo=" + ojo.name + ")";
    }
}
