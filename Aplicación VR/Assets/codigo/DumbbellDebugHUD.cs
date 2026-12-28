using System.Reflection;
using UnityEngine;

public class DumbbellDebugHUD3D : MonoBehaviour
{
    [Header("Referencias")]
    public MonoBehaviour dumbbellDetector;
    public Transform cameraTransform;

    [Header("Posición en visor")]
    public Vector3 localOffset = new Vector3(-0.45f, 0.25f, 1.1f);

    private TextMesh textMesh;
    private float timer;

    private void Start()
    {
        if (cameraTransform == null && Camera.main != null)
            cameraTransform = Camera.main.transform;

        if (cameraTransform == null)
        {
            Debug.LogError("DumbbellDebugHUD3D: No se asignó Main Camera.");
            return;
        }

        GameObject textObj = new GameObject("Runtime Debug Text 3D");
        textObj.transform.SetParent(cameraTransform);
        textObj.transform.localPosition = localOffset;
        textObj.transform.localRotation = Quaternion.identity;
        textObj.transform.localScale = Vector3.one;
        textObj.layer = LayerMask.NameToLayer("Default");

        textMesh = textObj.AddComponent<TextMesh>();
        textMesh.text = "HUD OK";
        textMesh.fontSize = 64;
        textMesh.characterSize = 0.006f;
        textMesh.anchor = TextAnchor.UpperLeft;
        textMesh.alignment = TextAlignment.Left;
        textMesh.color = Color.green;

        MeshRenderer renderer = textObj.GetComponent<MeshRenderer>();
        if (renderer != null)
            renderer.enabled = true;

        Debug.Log("DumbbellDebugHUD3D: HUD creado correctamente.");
    }

    private void Update()
    {
        if (textMesh == null)
            return;

        timer += Time.deltaTime;

        if (timer < 0.15f)
            return;

        timer = 0f;

        if (dumbbellDetector == null)
        {
            textMesh.text = "DumbbellDetector no asignado";
            return;
        }

        textMesh.text =
            "DUMBBELL DEBUG\n" +
            "-----------------\n" +
            "Status: " + ReadValue("lastStatus") + "\n" +
            "Camera Supported: " + ReadValue("cameraSupported") + "\n" +
            "Camera Playing: " + ReadValue("cameraPlaying") + "\n" +
            "Camera Updated: " + ReadValue("cameraUpdatedThisFrame") + "\n" +
            "Texture Ready: " + ReadValue("textureReady") + "\n" +
            "Texture Size: " + ReadValue("textureSize") + "\n" +
            "Model Ready: " + ReadValue("modelReady") + "\n" +
            "Worker Ready: " + ReadValue("workerReady") + "\n" +
            "Model Outputs: " + ReadValue("modelOutputCount") + "\n" +
            "Output Names: " + ReadValue("modelOutputNames") + "\n" +
            "Selected Output: " + ReadValue("selectedOutputName") + "\n" +
            "Output Type: " + ReadValue("outputTensorType") + "\n" +
            "Output Shape: " + ReadValue("outputTensorShape") + "\n" +
            "Output Length: " + ReadValue("rawOutputLength") + "\n" +
            "Max Raw Score: " + ReadValue("maxRawScore") + "\n" +
            "Over Threshold: " + ReadValue("rawCandidatesOverThreshold") + "\n" +
            "Layout: " + ReadValue("outputLayout") + "\n" +
            "Holding: " + ReadValue("isHolding") + "\n" +
            "Stable: " + ReadValue("stableFrames") + "\n" +
            "Hand VP: " + ReadValue("lastHandViewport") + "\n" +
            "Box VP: " + ReadValue("lastBoxCenterViewport") + "\n" +
            "Label: " + ReadValue("lastDetectedLabel") + "\n" +
            "Score: " + ReadValue("lastScore") + "\n" +
            "Count: " + ReadValue("lastDetectionCount") + "\n" +
            "Has Target: " + ReadValue("hasTargetDetection");
    }

    private string ReadValue(string fieldName)
    {
        if (dumbbellDetector == null)
            return "null";

        FieldInfo field = dumbbellDetector.GetType().GetField(
            fieldName,
            BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic
        );

        if (field == null)
            return "no encontrado";

        object value = field.GetValue(dumbbellDetector);

        if (value == null)
            return "null";

        return value.ToString();
    }
}