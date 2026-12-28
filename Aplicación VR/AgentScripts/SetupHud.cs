using System.Text;
using RehabWall.SRD;
using TMPro;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.UI;
using UnityEngine.XR.Interaction.Toolkit.UI;

public static class SetupHud
{
    public static string Run()
    {
        Scene scene = SceneManager.GetActiveScene();
        var log = new StringBuilder();
        GameObject hud = GameObject.Find("RehabWall_HUD");
        if (hud == null) return "ERROR: no existe RehabWall_HUD";

        Transform ojo = hud.transform.parent;
        if (ojo == null) return "ERROR: el HUD no cuelga de la camara";
        Vector3 desfase = hud.transform.localPosition;
        log.Append("colgaba de ").Append(ojo.name).Append(" en ").Append(desfase.ToString("F2")).Append("; ");

        // Lo saco de la cabeza: pegado a ella se mueve con cada microtemblor del
        // cuello y resulta molesto. Con LazyFollow acompana amortiguado.
        hud.transform.SetParent(null, true);
        var follow = hud.GetComponent<LazyFollow>();
        if (follow == null) follow = hud.AddComponent<LazyFollow>();
        follow.target = ojo;
        follow.targetOffset = desfase;
        follow.applyTargetInLocalSpace = true;
        follow.followInLocalSpace = false;
        follow.positionFollowMode = LazyFollow.PositionFollowMode.Follow;
        follow.rotationFollowMode = LazyFollow.RotationFollowMode.LookAtWithWorldUp;
        follow.minAngleAllowed = 2f; follow.maxAngleAllowed = 12f;
        follow.timeUntilThresholdReachesMaxAngle = 0.4f;
        follow.minDistanceAllowed = 0.02f; follow.maxDistanceAllowed = 0.15f;
        follow.timeUntilThresholdReachesMaxDistance = 0.25f;
        follow.movementSpeed = 11f; follow.movementSpeedVariancePercentage = 25f;
        follow.snapOnEnable = true;
        log.Append("desacoplado con LazyFollow; ");

        // Fondo opaco: el translucido se lee mal sobre passthrough.
        foreach (var img in hud.GetComponentsInChildren<Image>(true))
        {
            img.color = RehabUIKit.Fondo;
            img.raycastTarget = false;
        }
        foreach (var txt in hud.GetComponentsInChildren<TextMeshProUGUI>(true))
        {
            txt.raycastTarget = false;
            if (txt.name == "Estado") { txt.fontSize = RehabUIKit.CuerpoPt + 4f; txt.color = RehabUIKit.Texto; }
            else { txt.fontSize = RehabUIKit.CuerpoPt - 4f; txt.color = RehabUIKit.TextoSuave; }
        }
        log.Append("reestilizado");

        EditorSceneManager.MarkSceneDirty(scene);
        EditorSceneManager.SaveScene(scene);
        return log.ToString();
    }
}
