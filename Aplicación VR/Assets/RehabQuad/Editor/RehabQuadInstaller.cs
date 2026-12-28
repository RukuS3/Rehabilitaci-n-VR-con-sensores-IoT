using System;
using System.IO;
using RehabWall;
using TMPro;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.Rendering.Universal;
using UnityEngine.SceneManagement;
using UnityEngine.UI;

namespace RehabQuad.Editor
{
    /// <summary>
    /// Crea la escena del prototipo de cuadrupedia. No modifica el ejercicio de pared,
    /// su escena, la lista de escenas de Build ni la configuración de Meta del proyecto.
    /// </summary>
    public static class RehabQuadInstaller
    {
        private const string Root = "Assets/RehabQuad/Generated";
        public const string ScenePath = Root + "/MR_Cuadrupedia.unity";

        [MenuItem("Rehabilitacion VR/Cuadrupedia/Crear escena prototipo")]
        public static void CreateSceneMenu() { CreateScene(true); }

        public static string CreateScene(bool interactive)
        {
            if (Application.isPlaying) throw new InvalidOperationException("Sal de Play antes de crear la escena.");
            GameObject rigPrefab = FindPrefab("com.meta.xr.sdk.core", "OVRCameraRig");
            Shader shader = Shader.Find("RehabWall/UnlitVertexColor");
            if (rigPrefab == null || shader == null)
                throw new InvalidOperationException("No se encontró OVRCameraRig o el shader RehabWall/UnlitVertexColor.");
            if (interactive && !EditorSceneManager.SaveCurrentModifiedScenesIfUserWantsTo()) return null;
            Directory.CreateDirectory(Root);
            AssetDatabase.Refresh();

            Scene scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
            var rigObject = (GameObject)PrefabUtility.InstantiatePrefab(rigPrefab, scene);
            rigObject.name = "OVRCameraRig_RehabQuad";
            rigObject.transform.SetPositionAndRotation(Vector3.zero, Quaternion.identity);
            var rig = rigObject.GetComponent<OVRCameraRig>();
            Transform trackingSpace = rig != null && rig.trackingSpace != null ? rig.trackingSpace : rigObject.transform.Find("TrackingSpace");
            Transform eye = rig != null && rig.centerEyeAnchor != null ? rig.centerEyeAnchor :
                trackingSpace != null ? trackingSpace.Find("CenterEyeAnchor") : null;
            if (eye == null || trackingSpace == null)
                throw new InvalidOperationException("El prefab de OVRCameraRig no contiene TrackingSpace / CenterEyeAnchor.");
            Camera camera = eye.GetComponent<Camera>();
            camera.tag = "MainCamera";
            camera.clearFlags = CameraClearFlags.SolidColor;
            camera.backgroundColor = new Color(0f, 0f, 0f, 0f);
            camera.nearClipPlane = 0.03f; // la cabeza queda cerca del suelo
            camera.farClipPlane = 50f;
            camera.allowHDR = false;
            var cameraData = camera.GetComponent<UniversalAdditionalCameraData>();
            if (cameraData == null) cameraData = camera.gameObject.AddComponent<UniversalAdditionalCameraData>();
            cameraData.renderPostProcessing = false;
            if (eye.GetComponent<AudioListener>() == null) eye.gameObject.AddComponent<AudioListener>();
            foreach (var listener in rigObject.GetComponentsInChildren<AudioListener>(true)) listener.enabled = listener.transform == eye;

            var manager = rigObject.GetComponent<OVRManager>();
            if (manager == null) manager = rigObject.AddComponent<OVRManager>();
            manager.trackingOriginType = OVRManager.TrackingOrigin.FloorLevel;
            manager.isInsightPassthroughEnabled = true;
            // Passthrough siempre: el paciente debe ver el suelo real al bajar a cuatro patas.
            var passthrough = new GameObject("Passthrough_RehabQuad").AddComponent<OVRPassthroughLayer>();
            passthrough.textureOpacity = 1f;

            var system = new GameObject("RehabQuad_System");
            var exercise = system.AddComponent<RehabQuadExercise>();
            var left = NewChild(system.transform, "LeftHandProbe").gameObject.AddComponent<RehabTrackedHand>();
            var right = NewChild(system.transform, "RightHandProbe").gameObject.AddComponent<RehabTrackedHand>();
            left.side = RehabTrackedHand.Side.Left;
            right.side = RehabTrackedHand.Side.Right;
            left.trackingSpace = right.trackingSpace = trackingSpace;
            exercise.head = eye;
            exercise.trackingSpace = trackingSpace;
            exercise.leftHand = left;
            exercise.rightHand = right;

            string materialPath = Root + "/QuadLines.mat";
            Material material = AssetDatabase.LoadAssetAtPath<Material>(materialPath);
            if (material == null) { material = new Material(shader); AssetDatabase.CreateAsset(material, materialPath); }
            exercise.lineMaterial = material;
            exercise.debugText = CreateHud(eye, camera);

            PrefabUtility.RecordPrefabInstancePropertyModifications(manager);
            PrefabUtility.RecordPrefabInstancePropertyModifications(camera);
            if (!EditorSceneManager.SaveScene(scene, ScenePath)) throw new IOException("No se pudo guardar la escena.");
            AssetDatabase.SaveAssets();
            Selection.activeGameObject = system;
            Debug.Log("RehabQuad: escena creada en " + ScenePath + ". La lista de Build y el ejercicio de pared no se tocaron.");
            return ScenePath;
        }

        internal static TextMeshProUGUI CreateHud(Transform eye, Camera camera)
        {
            // Panel de operador pegado a la vista, arriba, para no tapar el dial del suelo.
            var canvasObject = new GameObject("RehabQuad_HUD", typeof(RectTransform), typeof(Canvas));
            canvasObject.transform.SetParent(eye, false);
            var rect = canvasObject.GetComponent<RectTransform>();
            rect.sizeDelta = new Vector2(820f, 220f);
            rect.localScale = Vector3.one * 0.0008f;
            rect.localPosition = new Vector3(0f, 0.22f, 0.9f);
            var canvas = canvasObject.GetComponent<Canvas>();
            canvas.renderMode = RenderMode.WorldSpace;
            canvas.worldCamera = camera;
            var background = new GameObject("Panel", typeof(RectTransform), typeof(Image));
            background.transform.SetParent(rect, false);
            var bg = background.GetComponent<RectTransform>();
            bg.anchorMin = Vector2.zero; bg.anchorMax = Vector2.one; bg.offsetMin = bg.offsetMax = Vector2.zero;
            background.GetComponent<Image>().color = new Color(0.02f, 0.03f, 0.04f, 0.6f);
            background.GetComponent<Image>().raycastTarget = false;
            var go = new GameObject("Detalle", typeof(RectTransform), typeof(TextMeshProUGUI));
            go.transform.SetParent(background.transform, false);
            var tr = go.GetComponent<RectTransform>();
            tr.anchorMin = Vector2.zero; tr.anchorMax = Vector2.one;
            tr.offsetMin = new Vector2(16f, 8f); tr.offsetMax = new Vector2(-16f, -8f);
            var text = go.GetComponent<TextMeshProUGUI>();
            if (TMP_Settings.defaultFontAsset != null) text.font = TMP_Settings.defaultFontAsset;
            text.fontSize = 24f;
            text.alignment = TextAlignmentOptions.TopLeft;
            text.color = Color.white;
            text.raycastTarget = false;
            text.text = "RehabQuad — cuadrupedia (prototipo)";
            return text;
        }

        private static GameObject FindPrefab(string packageName, string prefabName)
        {
            foreach (string guid in AssetDatabase.FindAssets(prefabName + " t:Prefab", new[] { "Packages/" + packageName }))
            {
                string path = AssetDatabase.GUIDToAssetPath(guid);
                if (Path.GetFileNameWithoutExtension(path) == prefabName) return AssetDatabase.LoadAssetAtPath<GameObject>(path);
            }
            return null;
        }

        private static Transform NewChild(Transform parent, string name)
        {
            var child = new GameObject(name).transform;
            child.SetParent(parent, false);
            return child;
        }
    }
}
