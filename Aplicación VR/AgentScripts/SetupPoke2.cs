using System.Text;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.XR.Interaction.Toolkit.Interactors;

public static class SetupPoke2
{
    public static string Run()
    {
        Scene scene = SceneManager.GetActiveScene();
        var log = new StringBuilder();
        var rig = Object.FindAnyObjectByType<OVRCameraRig>();
        if (rig == null) return "ERROR: sin OVRCameraRig";

        // Con mandos en la mano, XR Hands no rastrea y las sondas de mano no se
        // mueven. Hace falta un interactor de toque tambien en el mando, en su
        // punta, para poder pulsar acercandolo al panel.
        foreach (string anclaje in new[] { "LeftHandAnchor", "RightHandAnchor" })
        {
            Transform t = null;
            foreach (var x in rig.GetComponentsInChildren<Transform>(true))
                if (x.name == anclaje) { t = x; break; }
            if (t == null) { log.Append("FALTA " + anclaje + "; "); continue; }
            if (t.Find("XRI_Poke") != null) { log.Append(anclaje + " ya tenia; "); continue; }

            var go = new GameObject("XRI_Poke");
            go.transform.SetParent(t, false);
            go.transform.localPosition = new Vector3(0f, -0.01f, 0.06f);  // punta del mando
            var poke = go.AddComponent<XRPokeInteractor>();
            poke.enableUIInteraction = true;
            poke.pokeDepth = 0.10f;
            poke.pokeWidth = 0.025f;
            log.Append(anclaje + " con poke; ");
        }
        EditorSceneManager.MarkSceneDirty(scene);
        EditorSceneManager.SaveScene(scene);
        return log.ToString();
    }
}
