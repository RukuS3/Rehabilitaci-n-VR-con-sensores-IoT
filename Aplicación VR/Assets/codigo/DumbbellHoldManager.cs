using System;
using System.Collections.Generic;
using Meta.XR;
using UnityEngine;
using UnityEngine.Events;
using Unity.InferenceEngine;

public class DumbbellHoldManager : MonoBehaviour
{
    [Header("Referencias de escena")]
    [SerializeField] private PassthroughCameraAccess cameraAccess;
    [SerializeField] private Transform handAnchor;

    [Header("Modelo")]
    [SerializeField] private ModelAsset modelAsset;
    [SerializeField] private BackendType backend = BackendType.CPU;

    [Header("Entrada del modelo")]
    [SerializeField] private int inputWidth = 640;
    [SerializeField] private int inputHeight = 640;

    [Header("Filtro de detección")]
    [SerializeField, Range(0.001f, 1f)] private float scoreThreshold = 0.70f;
    [SerializeField, Range(0.01f, 1f)] private float iouThreshold = 0.45f;
    [SerializeField] private int maxDetectionsAfterNms = 5;

    [Header("Filtro de caja")]
    [SerializeField] private bool useBoxAreaFilter = true;
    [SerializeField, Range(0f, 1f)] private float minViewportBoxArea = 0.002f;
    [SerializeField, Range(0f, 1f)] private float maxViewportBoxArea = 0.05f;
    [SerializeField] private bool flipBoxYInViewport = false;

    [Header("Filtro por cercanía a la mano")]
    [SerializeField] private bool useHandProximityFilter = true;
    [SerializeField] private float maxDetectionDistanceFromHand = 0.20f;

    [Header("Anti-parpadeo")]
    [SerializeField] private bool useLastDetectionWhenLost = true;
    [SerializeField] private int lostDetectionGraceFrames = 2;

    [Header("Lógica de agarre")]
    [SerializeField] private float maxViewportDistance = 0.20f;
    [SerializeField] private int framesToConfirm = 4;
    [SerializeField] private string targetLabel = "dumbbell";

    [Header("Debug estado")]
    [SerializeField] private string lastStatus = "";
    [SerializeField] private bool cameraSupported;
    [SerializeField] private bool cameraPlaying;
    [SerializeField] private bool cameraUpdatedThisFrame;
    [SerializeField] private bool textureReady;
    [SerializeField] private string textureSize = "";
    [SerializeField] private bool modelReady;
    [SerializeField] private bool workerReady;
    [SerializeField] private int rawOutputLength;
    [SerializeField] private float maxRawScore;
    [SerializeField] private int rawCandidatesOverThreshold;
    [SerializeField] private string outputLayout = "";

    [Header("Debug letterbox")]
    [SerializeField] private string sourceTextureSize = "";
    [SerializeField] private float letterboxScale = 1f;
    [SerializeField] private float letterboxPadX = 0f;
    [SerializeField] private float letterboxPadY = 0f;

    [Header("Debug outputs modelo")]
    [SerializeField] private int modelOutputCount;
    [SerializeField] private string modelOutputNames = "";
    [SerializeField] private int selectedOutputIndex = -1;
    [SerializeField] private string selectedOutputName = "";
    [SerializeField] private string outputTensorType = "";
    [SerializeField] private string outputTensorShape = "";

    [Header("Debug agarre")]
    [SerializeField] private bool isHolding;
    [SerializeField] private int stableFrames;
    [SerializeField] private Vector2 lastHandViewport;
    [SerializeField] private Vector2 lastBoxCenterViewport;
    [SerializeField] private string lastDetectedLabel = "";
    [SerializeField] private float lastScore = 0f;
    [SerializeField] private int lastDetectionCount = 0;
    [SerializeField] private int framesSinceLastTargetDetection = 999;
    [SerializeField] private float lastDistanceHandToBox = 999f;

    [Header("Detección visual")]
    [SerializeField] private bool hasTargetDetection;
    [SerializeField] private Rect lastBestViewportRect;

    [Header("Debug forzado")]
    [SerializeField] private bool debugForceDetection = false;
    [SerializeField] private Rect debugForcedRect = new Rect(0.4f, 0.4f, 0.2f, 0.2f);

    [Header("Eventos")]
    public UnityEvent onHoldStarted;
    public UnityEvent onHoldEnded;

    private Model runtimeModel;
    private Worker worker;
    private Texture2D cpuTexture;

    private int sourceTextureWidth = 640;
    private int sourceTextureHeight = 480;
    private DetectionResult lastRememberedDetection;

    public bool IsHolding => isHolding;
    public bool HasTargetDetection => hasTargetDetection;
    public Rect LastBestViewportRect => lastBestViewportRect;
    public float LastBestScore => lastScore;

    private void Start()
    {
        lastStatus = "Iniciando DumbbellHoldManager...";

        if (modelAsset == null)
        {
            lastStatus = "Falta asignar ModelAsset.";
            Debug.LogWarning(lastStatus);
            return;
        }

        try
        {
            runtimeModel = ModelLoader.Load(modelAsset);
            CacheModelOutputInfo();

            worker = new Worker(runtimeModel, backend);
            cpuTexture = new Texture2D(inputWidth, inputHeight, TextureFormat.RGB24, false);

            modelReady = true;
            workerReady = true;
            lastStatus = "Modelo cargado correctamente.";
        }
        catch (Exception e)
        {
            modelReady = false;
            workerReady = false;
            lastStatus = "Error cargando modelo: " + e.Message;
            Debug.LogError(lastStatus);
        }
    }

    private void Update()
    {
        cameraSupported = PassthroughCameraAccess.IsSupported;
        cameraPlaying = cameraAccess != null && cameraAccess.IsPlaying;
        cameraUpdatedThisFrame = cameraAccess != null && cameraAccess.IsUpdatedThisFrame;
        modelReady = runtimeModel != null;
        workerReady = worker != null;

        if (cameraAccess == null)
        {
            ResetHolding("cameraAccess no asignado.");
            return;
        }

        if (handAnchor == null)
        {
            ResetHolding("handAnchor no asignado.");
            return;
        }

        if (!cameraSupported)
        {
            ResetHolding("PassthroughCameraAccess no soportado.");
            return;
        }

        if (!cameraPlaying)
        {
            ResetHolding("La cámara passthrough no está reproduciendo.");
            return;
        }

        bool handViewportOk = TryUpdateHandViewport();

        if (!handViewportOk)
        {
            stableFrames = 0;
            SetHolding(false);
            lastStatus = "La mano está fuera del viewport, pero el modelo sigue ejecutando.";
        }

        if (debugForceDetection)
        {
            DetectionResult fakeDetection = new DetectionResult
            {
                label = targetLabel,
                score = 1f,
                viewportRect = debugForcedRect
            };

            lastDetectionCount = 1;
            rawOutputLength = 1;
            maxRawScore = 1f;
            rawCandidatesOverThreshold = 1;
            outputLayout = "DEBUG";

            if (handViewportOk)
            {
                ProcessBestDetection(fakeDetection);
                lastStatus = "Debug Force Detection activo.";
            }
            else
            {
                UpdateDetectionDebugOnly(fakeDetection);
                stableFrames = 0;
                SetHolding(false);
                lastStatus = "Debug activo, pero mano fuera del viewport.";
            }

            return;
        }

        if (modelAsset == null || worker == null)
        {
            ResetHolding("Modelo o worker no disponible.");
            return;
        }

        Texture cameraTexture = cameraAccess.GetTexture();

        if (cameraTexture == null)
        {
            textureReady = false;
            textureSize = "null";
            ResetHolding("La textura de cámara es null.");
            return;
        }

        textureReady = true;
        textureSize = cameraTexture.width + "x" + cameraTexture.height;

        try
        {
            CopyTextureToCPU_Letterbox(cameraTexture, cpuTexture);

            using Tensor<float> inputTensor = new Tensor<float>(
                new TensorShape(1, 3, inputHeight, inputWidth)
            );

            TextureConverter.ToTensor(cpuTexture, inputTensor);

            worker.Schedule(inputTensor);

            List<DetectionResult> detections = ReadDetectionsFromModel();
            lastDetectionCount = detections.Count;

            DetectionResult? best = GetBestTargetDetection(detections, targetLabel, handViewportOk);

            if (best.HasValue)
            {
                framesSinceLastTargetDetection = 0;
                lastRememberedDetection = best.Value;

                if (handViewportOk)
                {
                    ProcessBestDetection(best.Value);
                    lastStatus = "Detección procesada cerca de la mano.";
                }
                else
                {
                    UpdateDetectionDebugOnly(best.Value);
                    stableFrames = 0;
                    SetHolding(false);
                    lastStatus = "Detección encontrada, pero mano fuera del viewport.";
                }
            }
            else
            {
                framesSinceLastTargetDetection++;

                if (useLastDetectionWhenLost &&
                    framesSinceLastTargetDetection <= lostDetectionGraceFrames &&
                    lastRememberedDetection.score > 0f &&
                    handViewportOk)
                {
                    ProcessBestDetection(lastRememberedDetection);
                    lastStatus = "Usando última detección cerca de la mano.";
                    return;
                }

                hasTargetDetection = false;
                lastBestViewportRect = default;
                lastDetectedLabel = "";
                lastScore = 0f;
                lastDistanceHandToBox = 999f;
                stableFrames = 0;
                SetHolding(false);

                if (rawOutputLength <= 0)
                    lastStatus = "Sin salida del modelo.";
                else if (rawCandidatesOverThreshold <= 0)
                    lastStatus = "Modelo ejecuta, pero ningún score supera el threshold.";
                else if (useHandProximityFilter && !handViewportOk)
                    lastStatus = "Hay detecciones, pero la mano está fuera del viewport.";
                else if (useHandProximityFilter)
                    lastStatus = "Hay detecciones, pero ninguna está cerca de la mano.";
                else
                    lastStatus = "Hay candidatos, pero ninguno coincide con targetLabel.";
            }
        }
        catch (Exception e)
        {
            ResetHolding("Error en inferencia: " + e.Message);
        }
    }

    private bool TryUpdateHandViewport()
    {
        if (handAnchor == null || cameraAccess == null)
            return false;

        Vector3 handWorldPosition = handAnchor.position;

        Vector2 pcaViewport = cameraAccess.WorldToViewportPoint(handWorldPosition);

        bool pcaInside =
            pcaViewport.x >= 0f && pcaViewport.x <= 1f &&
            pcaViewport.y >= 0f && pcaViewport.y <= 1f;

        if (pcaInside)
        {
            lastHandViewport = pcaViewport;
            return true;
        }

        Camera mainCamera = Camera.main;

        if (mainCamera != null)
        {
            Vector3 mainViewport = mainCamera.WorldToViewportPoint(handWorldPosition);

            bool mainInside =
                mainViewport.z > 0f &&
                mainViewport.x >= 0f && mainViewport.x <= 1f &&
                mainViewport.y >= 0f && mainViewport.y <= 1f;

            if (mainInside)
            {
                lastHandViewport = new Vector2(mainViewport.x, mainViewport.y);
                return true;
            }
        }

        lastHandViewport = pcaViewport;
        return false;
    }

    private void CacheModelOutputInfo()
    {
        modelOutputCount = 0;
        modelOutputNames = "";

        if (runtimeModel == null || runtimeModel.outputs == null)
        {
            modelOutputNames = "runtimeModel.outputs null";
            return;
        }

        modelOutputCount = runtimeModel.outputs.Count;

        for (int i = 0; i < runtimeModel.outputs.Count; i++)
        {
            modelOutputNames += "[" + i + "] " + runtimeModel.outputs[i].name + " ";
        }

        Debug.Log("Model Outputs: " + modelOutputNames);
    }

    private void ProcessBestDetection(DetectionResult detection)
    {
        UpdateDetectionDebugOnly(detection);

        float distance = Vector2.Distance(lastHandViewport, lastBoxCenterViewport);
        lastDistanceHandToBox = distance;

        bool detectedAsHolding = distance <= maxViewportDistance;

        if (detectedAsHolding)
            stableFrames++;
        else
            stableFrames = 0;

        SetHolding(stableFrames >= framesToConfirm);
    }

    private void UpdateDetectionDebugOnly(DetectionResult detection)
    {
        hasTargetDetection = true;
        lastBestViewportRect = detection.viewportRect;
        lastDetectedLabel = detection.label;
        lastScore = detection.score;
        lastBoxCenterViewport = detection.viewportRect.center;
    }

    private void CopyTextureToCPU_Letterbox(Texture source, Texture2D target)
    {
        sourceTextureWidth = source.width;
        sourceTextureHeight = source.height;
        sourceTextureSize = sourceTextureWidth + "x" + sourceTextureHeight;

        letterboxScale = Mathf.Min(
            (float)inputWidth / sourceTextureWidth,
            (float)inputHeight / sourceTextureHeight
        );

        int resizedWidth = Mathf.RoundToInt(sourceTextureWidth * letterboxScale);
        int resizedHeight = Mathf.RoundToInt(sourceTextureHeight * letterboxScale);

        letterboxPadX = (inputWidth - resizedWidth) * 0.5f;
        letterboxPadY = (inputHeight - resizedHeight) * 0.5f;

        RenderTexture finalRT = RenderTexture.GetTemporary(
            inputWidth,
            inputHeight,
            0,
            RenderTextureFormat.ARGB32
        );

        RenderTexture resizedRT = RenderTexture.GetTemporary(
            resizedWidth,
            resizedHeight,
            0,
            RenderTextureFormat.ARGB32
        );

        Graphics.Blit(source, resizedRT);

        RenderTexture previous = RenderTexture.active;
        RenderTexture.active = finalRT;

        GL.Clear(true, true, Color.black);

        GL.PushMatrix();
        GL.LoadPixelMatrix(0, inputWidth, 0, inputHeight);

        Graphics.DrawTexture(
            new Rect(letterboxPadX, letterboxPadY, resizedWidth, resizedHeight),
            resizedRT
        );

        GL.PopMatrix();

        target.ReadPixels(new Rect(0, 0, inputWidth, inputHeight), 0, 0);
        target.Apply();

        RenderTexture.active = previous;

        RenderTexture.ReleaseTemporary(resizedRT);
        RenderTexture.ReleaseTemporary(finalRT);
    }

    private List<DetectionResult> ReadDetectionsFromModel()
    {
        var detections = new List<DetectionResult>();

        rawOutputLength = 0;
        maxRawScore = 0f;
        rawCandidatesOverThreshold = 0;
        outputLayout = "";
        selectedOutputIndex = -1;
        selectedOutputName = "";
        outputTensorType = "";
        outputTensorShape = "";

        if (runtimeModel == null || runtimeModel.outputs == null || runtimeModel.outputs.Count == 0)
        {
            lastStatus = "El modelo no tiene outputs registrados.";
            return detections;
        }

        Tensor<float> outputTensor = null;

        for (int i = 0; i < runtimeModel.outputs.Count; i++)
        {
            string outputName = runtimeModel.outputs[i].name;

            Tensor tensor = worker.PeekOutput(outputName);

            if (tensor == null)
            {
                outputTensorType += "[" + i + "] " + outputName + ": null ";
                continue;
            }

            outputTensorType += "[" + i + "] " + outputName + ": " + tensor.GetType().Name + " ";

            if (tensor is Tensor<float> floatTensor)
            {
                outputTensor = floatTensor;
                selectedOutputIndex = i;
                selectedOutputName = outputName;
                outputTensorShape = floatTensor.shape.ToString();
                break;
            }
        }

        if (outputTensor == null)
        {
            lastStatus = "No se encontró salida Tensor<float>.";
            return detections;
        }

        using Tensor<float> cpuTensor = outputTensor.ReadbackAndClone();
        float[] data = cpuTensor.DownloadToArray();

        if (data == null || data.Length == 0)
        {
            lastStatus = "Output del modelo vacío.";
            return detections;
        }

        rawOutputLength = data.Length;

        const int channels = 5;

        if (data.Length % channels != 0)
        {
            lastStatus = "Output no divisible por 5. Largo: " + data.Length;
            return detections;
        }

        int candidateCount = data.Length / channels;

        outputLayout = "FORZADO CHW 1x5x8400 + LETTERBOX + HAND FILTER";

        float GetVal(int channel, int index)
        {
            return data[channel * candidateCount + index];
        }

        for (int i = 0; i < candidateCount; i++)
        {
            float x = GetVal(0, i);
            float y = GetVal(1, i);
            float w = GetVal(2, i);
            float h = GetVal(3, i);
            float score = GetVal(4, i);

            if (score > maxRawScore)
                maxRawScore = score;

            if (score < scoreThreshold)
                continue;

            rawCandidatesOverThreshold++;

            bool coordsAreNormalized =
                Mathf.Abs(x) <= 2f &&
                Mathf.Abs(y) <= 2f &&
                Mathf.Abs(w) <= 2f &&
                Mathf.Abs(h) <= 2f;

            float rawX0;
            float rawY0;
            float rawX1;
            float rawY1;

            if (coordsAreNormalized)
            {
                rawX0 = (x - w * 0.5f) * inputWidth;
                rawY0 = (y - h * 0.5f) * inputHeight;
                rawX1 = (x + w * 0.5f) * inputWidth;
                rawY1 = (y + h * 0.5f) * inputHeight;
            }
            else
            {
                rawX0 = x - w * 0.5f;
                rawY0 = y - h * 0.5f;
                rawX1 = x + w * 0.5f;
                rawY1 = y + h * 0.5f;
            }

            rawX0 = (rawX0 - letterboxPadX) / letterboxScale;
            rawY0 = (rawY0 - letterboxPadY) / letterboxScale;
            rawX1 = (rawX1 - letterboxPadX) / letterboxScale;
            rawY1 = (rawY1 - letterboxPadY) / letterboxScale;

            float x0 = rawX0 / sourceTextureWidth;
            float y0 = rawY0 / sourceTextureHeight;
            float x1 = rawX1 / sourceTextureWidth;
            float y1 = rawY1 / sourceTextureHeight;

            if (flipBoxYInViewport)
            {
                float oldY0 = y0;
                float oldY1 = y1;

                y0 = 1f - oldY1;
                y1 = 1f - oldY0;
            }

            x0 = Mathf.Clamp01(x0);
            y0 = Mathf.Clamp01(y0);
            x1 = Mathf.Clamp01(x1);
            y1 = Mathf.Clamp01(y1);

            if (x1 <= x0 || y1 <= y0)
                continue;

            Rect rect = Rect.MinMaxRect(x0, y0, x1, y1);

            if (useBoxAreaFilter)
            {
                float area = rect.width * rect.height;

                if (area < minViewportBoxArea || area > maxViewportBoxArea)
                    continue;
            }

            detections.Add(new DetectionResult
            {
                label = "dumbbell",
                score = score,
                viewportRect = rect
            });
        }

        detections.Sort((a, b) => b.score.CompareTo(a.score));

        List<DetectionResult> finalDetections = new List<DetectionResult>();

        foreach (DetectionResult det in detections)
        {
            bool overlaps = false;

            foreach (DetectionResult kept in finalDetections)
            {
                if (ComputeIoU(det.viewportRect, kept.viewportRect) > iouThreshold)
                {
                    overlaps = true;
                    break;
                }
            }

            if (!overlaps)
                finalDetections.Add(det);

            if (finalDetections.Count >= maxDetectionsAfterNms)
                break;
        }

        return finalDetections;
    }

    private DetectionResult? GetBestTargetDetection(
        List<DetectionResult> detections,
        string label,
        bool handViewportOk)
    {
        DetectionResult? best = null;
        float bestValue = float.MinValue;

        if (useHandProximityFilter && !handViewportOk)
            return null;

        foreach (DetectionResult det in detections)
        {
            if (!string.Equals(det.label, label, StringComparison.OrdinalIgnoreCase))
                continue;

            float area = det.viewportRect.width * det.viewportRect.height;

            if (useBoxAreaFilter)
            {
                if (area < minViewportBoxArea || area > maxViewportBoxArea)
                    continue;
            }

            Vector2 center = det.viewportRect.center;
            float distanceToHand = Vector2.Distance(lastHandViewport, center);

            if (useHandProximityFilter && distanceToHand > maxDetectionDistanceFromHand)
                continue;

            float value = det.score;

            if (useHandProximityFilter)
                value -= distanceToHand;

            if (!best.HasValue || value > bestValue)
            {
                best = det;
                bestValue = value;
            }
        }

        return best;
    }

    private float ComputeIoU(Rect a, Rect b)
    {
        float xMin = Mathf.Max(a.xMin, b.xMin);
        float yMin = Mathf.Max(a.yMin, b.yMin);
        float xMax = Mathf.Min(a.xMax, b.xMax);
        float yMax = Mathf.Min(a.yMax, b.yMax);

        float intersectionWidth = Mathf.Max(0f, xMax - xMin);
        float intersectionHeight = Mathf.Max(0f, yMax - yMin);
        float intersectionArea = intersectionWidth * intersectionHeight;

        float unionArea = (a.width * a.height) + (b.width * b.height) - intersectionArea;

        if (unionArea <= 0f)
            return 0f;

        return intersectionArea / unionArea;
    }

    private void ResetHolding(string reason = "")
    {
        if (!string.IsNullOrEmpty(reason))
            lastStatus = reason;

        stableFrames = 0;
        lastDetectionCount = 0;
        lastDetectedLabel = "";
        lastScore = 0f;
        lastDistanceHandToBox = 999f;
        hasTargetDetection = false;
        lastBestViewportRect = default;
        SetHolding(false);
    }

    private void SetHolding(bool value)
    {
        if (isHolding == value)
            return;

        isHolding = value;

        if (isHolding)
            onHoldStarted?.Invoke();
        else
            onHoldEnded?.Invoke();
    }

    private void OnDestroy()
    {
        if (worker != null)
        {
            worker.Dispose();
            worker = null;
        }
    }

    [Serializable]
    public struct DetectionResult
    {
        public string label;
        public float score;
        public Rect viewportRect;
    }
}