using System;
using System.IO;
using System.Linq;
using Meta.XR.MRUtilityKit;
using TMPro;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.Rendering.Universal;
using UnityEngine.SceneManagement;
using UnityEngine.UI;

namespace RehabWall.Editor
{
    /// <summary>Se ejecuta dentro de Unity, donde sí están disponibles los prefabs de los paquetes instalados.</summary>
    public static class RehabWallInstaller
    {
        private const string Root = "Assets/RehabWall/Generated";
        private const string ScenePath = Root + "/MR_WallExercise.unity";
        private const string BuildBackup = Root + "/BuildScenesBefore.json";
        [Serializable] private sealed class SceneEntry { public string path; public bool enabled; }
        [Serializable] private sealed class SceneBackup { public SceneEntry[] scenes; }

        [MenuItem("Rehabilitacion VR/1 - Crear escena de pared")]
        public static void CreateScene()
        {
            if (Application.isPlaying) { EditorUtility.DisplayDialog("RehabWall", "Sal de Play antes de crear la escena.", "Aceptar"); return; }
            GameObject rigPrefab = FindPrefab("com.meta.xr.sdk.core", "OVRCameraRig");
            GameObject mrukPrefab = FindPrefab("com.meta.xr.mrutilitykit", "MRUK");
            Shader shader = Shader.Find("RehabWall/UnlitVertexColor");
            if (rigPrefab == null || mrukPrefab == null || shader == null)
            {
                EditorUtility.DisplayDialog("Faltan recursos", "No se encontró OVRCameraRig, MRUK o el shader RehabWall. Revisa errores de importación y que Meta XR Core/MRUK 201.0.0 estén instalados.", "Aceptar");
                return;
            }
            if (!EditorUtility.DisplayDialog("Crear escena separada", "Se crea una escena nueva sin modificar MR_Test ni sus scripts. Se configuran Scene Support/anchors/passthrough del proyecto y se prepara la nueva escena para Build. Se guardan copias de la configuración anterior en Generated. No se actualizan paquetes.", "Crear", "Cancelar")) return;
            if (!EditorSceneManager.SaveCurrentModifiedScenesIfUserWantsTo()) return;
            Directory.CreateDirectory(Root);
            AssetDatabase.Refresh();
            SaveBuildBackup();

            Scene scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
            GameObject rigObject = (GameObject)PrefabUtility.InstantiatePrefab(rigPrefab, scene);
            rigObject.name = "OVRCameraRig_RehabWall";
            rigObject.transform.SetPositionAndRotation(Vector3.zero, Quaternion.identity);
            rigObject.transform.localScale = Vector3.one;
            var rig = rigObject.GetComponent<OVRCameraRig>();
            Transform trackingSpace = rig != null && rig.trackingSpace != null ? rig.trackingSpace : rigObject.transform.Find("TrackingSpace");
            Transform eye = rig != null && rig.centerEyeAnchor != null ? rig.centerEyeAnchor : trackingSpace != null ? trackingSpace.Find("CenterEyeAnchor") : null;
            if (eye == null || trackingSpace == null)
                throw new InvalidOperationException("El prefab de OVRCameraRig no contiene TrackingSpace / CenterEyeAnchor.");
            Camera camera = eye.GetComponent<Camera>();
            if (camera == null) throw new InvalidOperationException("Falta la cámara CenterEyeAnchor.");
            camera.tag = "MainCamera";
            camera.clearFlags = CameraClearFlags.SolidColor;
            camera.backgroundColor = new Color(0f, 0f, 0f, 0f);
            camera.nearClipPlane = 0.05f;
            camera.farClipPlane = 50f;
            camera.allowHDR = false;
            var cameraData = camera.GetComponent<UniversalAdditionalCameraData>();
            if (cameraData == null) cameraData = camera.gameObject.AddComponent<UniversalAdditionalCameraData>();
            cameraData.renderPostProcessing = false;
            if (eye.GetComponent<AudioListener>() == null) eye.gameObject.AddComponent<AudioListener>();
            // Conserva un único listener/cámara central activos.
            foreach (var listener in rigObject.GetComponentsInChildren<AudioListener>(true)) listener.enabled = listener.transform == eye;

            var manager = rigObject.GetComponent<OVRManager>();
            if (manager == null) manager = rigObject.AddComponent<OVRManager>();
            manager.trackingOriginType = OVRManager.TrackingOrigin.FloorLevel;
            manager.isInsightPassthroughEnabled = true;
            // RehabRoomLoader solicita USE_SCENE y espera la respuesta en Android.
            // Estos ajustes de OVRManager no existen como miembros públicos en todos
            // los SDK. Sólo se modifican si el editor los expone como campos serializados.
            var managerSettings = new SerializedObject(manager);
            SetOptionalBool(managerSettings, "requestScenePermissionOnStartup", false);
            SetOptionalBool(managerSettings, "requestPassthroughCameraAccessPermissionOnStartup", false);
            managerSettings.ApplyModifiedPropertiesWithoutUndo();
            var passthrough = new GameObject("Passthrough_RehabWall").AddComponent<OVRPassthroughLayer>();
            // El valor predeterminado de OVRPassthroughLayer es Underlay (API v201).
            passthrough.textureOpacity = 1f;

            GameObject mrukObject = (GameObject)PrefabUtility.InstantiatePrefab(mrukPrefab, scene);
            var mruk = mrukObject.GetComponent<MRUK>();
            if (mruk == null) throw new InvalidOperationException("El prefab MRUK no contiene su componente.");
            mruk.EnableWorldLock = true;
            mruk.SceneSettings.LoadSceneOnStartup = false;
            mruk.SceneSettings.DataSource = MRUK.SceneDataSource.Device;
            var loader = mrukObject.AddComponent<RehabRoomLoader>();
            loader.mruk = mruk;

            var system = new GameObject("RehabWall_System");
            var placement = system.AddComponent<RehabWallPlacement>();
            var exercise = system.AddComponent<RehabWallExercise>();
            placement.roomLoader = loader;
            placement.head = eye;
            placement.targetsRoot = new GameObject("WallTargets").transform;
            placement.leftTarget = NewChild(placement.targetsRoot, "LeftCircleTarget");
            placement.rightTarget = NewChild(placement.targetsRoot, "RightCircleTarget");
            var left = NewChild(system.transform, "LeftHandProbe").gameObject.AddComponent<RehabTrackedHand>();
            var right = NewChild(system.transform, "RightHandProbe").gameObject.AddComponent<RehabTrackedHand>();
            left.side = RehabTrackedHand.Side.Left;
            right.side = RehabTrackedHand.Side.Right;
            left.trackingSpace = right.trackingSpace = trackingSpace;
            exercise.placement = placement; exercise.leftHand = left; exercise.rightHand = right; exercise.head = eye;
            string materialPath = Root + "/WallLines.mat";
            Material material = AssetDatabase.LoadAssetAtPath<Material>(materialPath);
            if (material == null) { material = new Material(shader); AssetDatabase.CreateAsset(material, materialPath); }
            exercise.lineMaterial = material;
            CreateHud(eye, camera, exercise);
            ConfigureMetaProject();

            PrefabUtility.RecordPrefabInstancePropertyModifications(manager);
            PrefabUtility.RecordPrefabInstancePropertyModifications(mruk);
            PrefabUtility.RecordPrefabInstancePropertyModifications(camera);
            string outputPath = AssetDatabase.GenerateUniqueAssetPath(ScenePath);
            if (!EditorSceneManager.SaveScene(scene, outputPath)) throw new IOException("No se pudo guardar la nueva escena.");
            SetBuildScene(outputPath);
            AssetDatabase.SaveAssets();
            Selection.activeGameObject = system;
            Debug.Log("RehabWall: escena creada en " + outputPath + ". Revisa Meta > Tools > Project Setup Tool y actualiza AndroidManifest.xml antes del Build. Las pruebas en Quest siguen siendo necesarias.");
            EditorUtility.DisplayDialog("Escena creada", "Revisa Meta > Tools > Project Setup Tool y Meta > Tools > Update AndroidManifest.xml. En Build Profiles selecciona Android y confirma que esta escena es la primera habilitada; un perfil con lista propia puede ignorar la lista global. Prueba primero en Quest con Space Setup realizado. MR_Test sigue intacta.", "Aceptar");
        }

        private static GameObject FindPrefab(string packageName, string prefabName)
        {
            string packageRoot = "Packages/" + packageName;
            foreach (string guid in AssetDatabase.FindAssets(prefabName + " t:Prefab", new[] { packageRoot }))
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
        private static void CreateHud(Transform eye, Camera camera, RehabWallExercise exercise)
        {
            var canvasObject = new GameObject("RehabWall_HUD", typeof(RectTransform), typeof(Canvas));
            canvasObject.transform.SetParent(eye, false);
            var rect = canvasObject.GetComponent<RectTransform>();
            rect.sizeDelta = new Vector2(960f, 260f);
            rect.localScale = Vector3.one * 0.001f;
            rect.localPosition = new Vector3(0f, -0.36f, 0.90f);
            var canvas = canvasObject.GetComponent<Canvas>();
            canvas.renderMode = RenderMode.WorldSpace;
            canvas.worldCamera = camera;
            var background = new GameObject("Panel", typeof(RectTransform), typeof(Image));
            background.transform.SetParent(rect, false);
            var bgRect = background.GetComponent<RectTransform>();
            bgRect.anchorMin = Vector2.zero; bgRect.anchorMax = Vector2.one; bgRect.offsetMin = bgRect.offsetMax = Vector2.zero;
            background.GetComponent<Image>().color = new Color(0.02f, 0.03f, 0.04f, 0.72f);
            background.GetComponent<Image>().raycastTarget = false;
            exercise.statusText = HudText(rect, "Estado", new Vector2(0f, 73f), new Vector2(910f, 90f), 30f);
            exercise.detailText = HudText(rect, "Detalle", new Vector2(0f, -46f), new Vector2(910f, 150f), 23f);
            exercise.statusText.fontStyle = FontStyles.Bold;
            exercise.statusText.text = "Rehabilitación VR — pared";
            exercise.detailText.text = "Cargando habitación escaneada...";
        }
        private static TextMeshProUGUI HudText(RectTransform parent, string name, Vector2 position, Vector2 size, float fontSize)
        {
            var go = new GameObject(name, typeof(RectTransform), typeof(TextMeshProUGUI));
            go.transform.SetParent(parent, false);
            var rect = go.GetComponent<RectTransform>();
            rect.sizeDelta = size; rect.anchoredPosition = position;
            var text = go.GetComponent<TextMeshProUGUI>();
            if (TMP_Settings.defaultFontAsset != null) text.font = TMP_Settings.defaultFontAsset;
            text.fontSize = fontSize;
            text.alignment = TextAlignmentOptions.Center;
            text.color = Color.white;
            text.raycastTarget = false;
            text.overflowMode = TextOverflowModes.Overflow;
            return text;
        }

        private static void ConfigureMetaProject()
        {
            const string configPath = "Assets/Oculus/OculusProjectConfig.asset";
            UnityEngine.Object config = AssetDatabase.LoadMainAssetAtPath(configPath);
            if (config == null)
            {
                Debug.LogWarning("Configura manualmente Scene Support = Required, Anchor Support y Passthrough Support en Meta Project Setup Tool.");
                return;
            }
            string backup = Root + "/OculusProjectConfig.before.txt";
            if (!File.Exists(backup)) File.Copy(configPath, backup);
            var serialized = new SerializedObject(config);
            SetEnum(serialized, "sceneSupport", "Required");
            SetEnum(serialized, "anchorSupport", "Supported");
            SetEnum(serialized, "_insightPassthroughSupport", "Required");
            serialized.ApplyModifiedPropertiesWithoutUndo();
            EditorUtility.SetDirty(config);
        }
        /// <summary>
        /// Configuración opcional del editor: no requiere que exista un miembro C#
        /// público con este nombre. La solicitud de USE_SCENE sigue en RehabRoomLoader.
        /// </summary>
        private static void SetOptionalBool(SerializedObject target, string propertyName, bool value)
        {
            var property = target.FindProperty(propertyName);
            if (property != null && property.propertyType == SerializedPropertyType.Boolean)
                property.boolValue = value;
        }

        private static void SetEnum(SerializedObject target, string propertyName, string desired)
        {
            var property = target.FindProperty(propertyName);
            if (property != null && property.propertyType == SerializedPropertyType.Enum)
            {
                int index = Array.FindIndex(property.enumNames, x => x.Equals(desired, StringComparison.OrdinalIgnoreCase));
                if (index >= 0) { property.enumValueIndex = index; return; }
            }
            Debug.LogWarning("RehabWall: revisa manualmente " + propertyName + " = " + desired + " en Project Setup Tool.");
        }
        private static void SaveBuildBackup()
        {
            if (File.Exists(BuildBackup)) return;
            var backup = new SceneBackup { scenes = EditorBuildSettings.scenes.Select(s => new SceneEntry { path = s.path, enabled = s.enabled }).ToArray() };
            File.WriteAllText(BuildBackup, JsonUtility.ToJson(backup, true));
        }
        private static void SetBuildScene(string path)
        {
            var previous = EditorBuildSettings.scenes.Where(s => s.path != path).Select(s => new EditorBuildSettingsScene(s.path, false));
            EditorBuildSettings.scenes = new[] { new EditorBuildSettingsScene(path, true) }.Concat(previous).ToArray();
        }
        [MenuItem("Rehabilitacion VR/3 - Restaurar lista de escenas de Build")]
        public static void RestoreBuildScenes()
        {
            if (!File.Exists(BuildBackup)) { Debug.LogWarning("No hay copia de la lista de Build."); return; }
            var backup = JsonUtility.FromJson<SceneBackup>(File.ReadAllText(BuildBackup));
            EditorBuildSettings.scenes = backup.scenes.Select(s => new EditorBuildSettingsScene(s.path, s.enabled)).ToArray();
            Debug.Log("Lista global de escenas restaurada. No se borraron escenas ni se alteró el perfil Android activo.");
        }
    }
}
