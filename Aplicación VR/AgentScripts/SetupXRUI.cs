using System.Text;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.SceneManagement;
using UnityEngine.XR.Interaction.Toolkit;
using UnityEngine.XR.Interaction.Toolkit.Inputs.Readers;
using UnityEngine.XR.Interaction.Toolkit.Interactors;
using UnityEngine.XR.Interaction.Toolkit.UI;

public static class SetupXRUI
{
    public static string Run()
    {
        Scene scene = SceneManager.GetActiveScene();
        var log = new StringBuilder();

        // 1. Gestor de interacciones. Los interactores lo buscan solos al arrancar.
        var manager = Object.FindFirstObjectByType<XRInteractionManager>();
        if (manager == null)
        {
            var go = new GameObject("XR Interaction Manager");
            manager = go.AddComponent<XRInteractionManager>();
            log.Append("creado XRInteractionManager; ");
        }
        else log.Append("XRInteractionManager ya existia; ");

        // 2. EventSystem con el modulo de entrada de XRI, necesario para que un
        //    lienzo world-space reciba eventos de puntero desde un interactor.
        var eventSystem = Object.FindFirstObjectByType<EventSystem>();
        if (eventSystem == null)
        {
            var go = new GameObject("EventSystem");
            eventSystem = go.AddComponent<EventSystem>();
            go.AddComponent<XRUIInputModule>();
            log.Append("creado EventSystem con XRUIInputModule; ");
        }
        else
        {
            if (eventSystem.GetComponent<XRUIInputModule>() == null)
                eventSystem.gameObject.AddComponent<XRUIInputModule>();
            log.Append("EventSystem ya existia; ");
        }

        // 3. Un rayo por mano, colgado del anclaje que ya mueve el rig.
        var rig = Object.FindFirstObjectByType<OVRCameraRig>();
        if (rig == null) return "ERROR: no hay OVRCameraRig en la escena.";
        int rays = 0;
        foreach (string anchorName in new[] { "LeftHandAnchor", "RightHandAnchor" })
        {
            Transform anchor = null;
            foreach (var t in rig.GetComponentsInChildren<Transform>(true))
                if (t.name == anchorName) { anchor = t; break; }
            if (anchor == null) { log.Append("FALTA " + anchorName + "; "); continue; }

            string rayName = "XRI_Ray_" + (anchorName.StartsWith("Left") ? "I" : "D");
            Transform existing = anchor.Find(rayName);
            if (existing != null) { log.Append(rayName + " ya existia; "); continue; }

            var go = new GameObject(rayName);
            go.transform.SetParent(anchor, false);
            var ray = go.AddComponent<XRRayInteractor>();
            // El clic no viene de un asset de acciones: lo inyecta nuestro codigo
            // desde el gatillo o el pellizco, igual que ya hace el resto del proyecto.
            ray.selectInput.inputSourceMode = XRInputButtonReader.InputSourceMode.ManualValue;
            ray.activateInput.inputSourceMode = XRInputButtonReader.InputSourceMode.ManualValue;
            ray.uiPressInput.inputSourceMode = XRInputButtonReader.InputSourceMode.ManualValue;
            rays++;
        }
        log.Append("rayos creados: " + rays);

        EditorSceneManager.MarkSceneDirty(scene);
        EditorSceneManager.SaveScene(scene);
        return log.ToString();
    }
}
