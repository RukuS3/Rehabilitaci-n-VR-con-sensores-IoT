using System.Text;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.XR.Interaction.Toolkit.Interactors;

public static class SetupPoke
{
    public static string Run()
    {
        Scene scene = SceneManager.GetActiveScene();
        var log = new StringBuilder();
        // Un interactor de toque por mano, colgado de las sondas que RehabTrackedHand
        // ya mueve a la palma. Permite pulsar los botones acercando la mano, sin mando.
        foreach (string nombre in new[] { "LeftHandProbe", "RightHandProbe" })
        {
            GameObject sonda = GameObject.Find(nombre);
            if (sonda == null) { log.Append("FALTA " + nombre + "; "); continue; }
            string hijo = "XRI_Poke";
            Transform ya = sonda.transform.Find(hijo);
            if (ya != null) { log.Append(nombre + " ya tenia poke; "); continue; }

            var go = new GameObject(hijo);
            go.transform.SetParent(sonda.transform, false);
            // Ligeramente por delante de la palma, hacia donde apuntan los dedos.
            go.transform.localPosition = new Vector3(0f, 0f, 0.04f);
            var poke = go.AddComponent<XRPokeInteractor>();
            poke.enableUIInteraction = true;
            poke.pokeDepth = 0.08f;
            poke.pokeWidth = 0.02f;
            log.Append(nombre + " con poke; ");
        }
        EditorSceneManager.MarkSceneDirty(scene);
        EditorSceneManager.SaveScene(scene);
        return log.ToString();
    }
}
