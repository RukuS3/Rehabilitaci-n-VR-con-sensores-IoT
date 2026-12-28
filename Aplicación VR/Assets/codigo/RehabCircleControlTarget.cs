using System;
using System.IO;
using UnityEngine;
using TMPro;

public class RehabCircleControlTarget : MonoBehaviour
{
    [Header("Referencias")]
    public Transform handProbe;
    public Transform cameraToFace;

    [Header("Ejercicio")]
    public string exerciseName = "Ejercicio de mano derecha con circulo de control";
    public int targetRepetitions = 10;
    public float requiredHoldTime = 3f;

    [Header("Zona de control")]
    public float targetRadius = 0.18f;
    public float exitRadius = 0.28f;

    [Header("Visual del circulo")]
    public float visualRadius = 0.18f;
    public float ringWidth = 0.015f;
    public int circleSegments = 96;

    [Header("Colores")]
    public Color idleColor = Color.white;
    public Color holdingColor = Color.green;
    public Color completedColor = Color.yellow;
    public Color finishedColor = Color.magenta;

    [Header("UI opcional")]
    public TextMeshProUGUI statusText;
    public TextMeshProUGUI repetitionsText;
    public TextMeshProUGUI timerText;

    [Header("Audio opcional")]
    public AudioSource audioSource;
    public AudioClip repetitionClip;
    public AudioClip finishClip;

    [Header("Debug")]
    public bool drawGizmos = true;

    private LineRenderer outerRing;
    private MeshRenderer innerRenderer;
    private Transform innerCircle;

    private int currentRepetitions;
    private float currentHoldTime;
    private bool waitingForExit;
    private bool sessionFinished;

    private float sessionStartTime;
    private float sessionEndTime;
    private float totalHoldTime;

    void Start()
    {
        CreateVisualCircle();

        currentRepetitions = 0;
        currentHoldTime = 0f;
        waitingForExit = false;
        sessionFinished = false;
        totalHoldTime = 0f;
        sessionStartTime = Time.time;

        SetProgress(0f);
        SetColor(idleColor);
        UpdateTexts("Lleva tu mano derecha al círculo.");
    }

    void Update()
    {
        if (sessionFinished)
            return;

        FaceCamera();

        if (handProbe == null)
        {
            UpdateTexts("Falta asignar RightHandProbe.");
            return;
        }

        float distance = Vector3.Distance(handProbe.position, transform.position);

        bool handInside = distance <= targetRadius;
        bool handExited = distance >= exitRadius;

        if (waitingForExit)
        {
            currentHoldTime = 0f;
            SetProgress(0f);

            if (handExited)
            {
                waitingForExit = false;
                SetColor(idleColor);
                UpdateTexts("Vuelve a llevar la mano al círculo.");
            }
            else
            {
                SetColor(completedColor);
                UpdateTexts("Saca la mano del círculo para continuar.");
            }

            return;
        }

        if (handInside)
        {
            currentHoldTime += Time.deltaTime;

            float progress = Mathf.Clamp01(currentHoldTime / requiredHoldTime);

            SetProgress(progress);
            SetColor(holdingColor);

            UpdateTexts("Mantén la mano dentro del círculo.");

            if (progress >= 1f)
            {
                CompleteRepetition();
            }
        }
        else
        {
            currentHoldTime = 0f;
            SetProgress(0f);
            SetColor(idleColor);
            UpdateTexts("Lleva tu mano derecha al círculo.");
        }
    }

    private void CompleteRepetition()
    {
        currentRepetitions++;
        totalHoldTime += currentHoldTime;

        currentHoldTime = 0f;
        waitingForExit = true;

        PlaySound(repetitionClip);

        if (currentRepetitions >= targetRepetitions)
        {
            FinishSession();
            return;
        }

        SetProgress(1f);
        SetColor(completedColor);

        UpdateTexts("Repetición completada. Saca la mano.");
    }

    private void FinishSession()
    {
        sessionFinished = true;
        sessionEndTime = Time.time;

        SetProgress(1f);
        SetColor(finishedColor);

        PlaySound(finishClip);

        UpdateTexts("Sesión completada.");

        SaveResult();
    }

    private void CreateVisualCircle()
    {
        GameObject ringObject = new GameObject("OuterRing");
        ringObject.transform.SetParent(transform);
        ringObject.transform.localPosition = Vector3.zero;
        ringObject.transform.localRotation = Quaternion.identity;

        outerRing = ringObject.AddComponent<LineRenderer>();
        outerRing.useWorldSpace = false;
        outerRing.loop = true;
        outerRing.positionCount = circleSegments;
        outerRing.widthMultiplier = ringWidth;

        Material ringMat = new Material(Shader.Find("Sprites/Default"));
        outerRing.material = ringMat;

        for (int i = 0; i < circleSegments; i++)
        {
            float angle = ((float)i / circleSegments) * Mathf.PI * 2f;
            float x = Mathf.Cos(angle) * visualRadius;
            float y = Mathf.Sin(angle) * visualRadius;

            outerRing.SetPosition(i, new Vector3(x, y, 0f));
        }

        GameObject innerObject = new GameObject("InnerCircle");
        innerObject.transform.SetParent(transform);
        innerObject.transform.localPosition = Vector3.zero;
        innerObject.transform.localRotation = Quaternion.identity;

        MeshFilter mf = innerObject.AddComponent<MeshFilter>();
        innerRenderer = innerObject.AddComponent<MeshRenderer>();

        mf.mesh = CreateCircleMesh(visualRadius * 0.85f, circleSegments);

        Material innerMat = new Material(Shader.Find("Sprites/Default"));
        innerRenderer.material = innerMat;

        innerCircle = innerObject.transform;
    }

    private Mesh CreateCircleMesh(float radius, int segments)
    {
        Mesh mesh = new Mesh();

        Vector3[] vertices = new Vector3[segments + 1];
        int[] triangles = new int[segments * 3];

        vertices[0] = Vector3.zero;

        for (int i = 0; i < segments; i++)
        {
            float angle = ((float)i / segments) * Mathf.PI * 2f;
            vertices[i + 1] = new Vector3(Mathf.Cos(angle) * radius, Mathf.Sin(angle) * radius, 0f);
        }

        for (int i = 0; i < segments; i++)
        {
            int triangleIndex = i * 3;

            triangles[triangleIndex] = 0;
            triangles[triangleIndex + 1] = i + 1;
            triangles[triangleIndex + 2] = i == segments - 1 ? 1 : i + 2;
        }

        mesh.vertices = vertices;
        mesh.triangles = triangles;
        mesh.RecalculateNormals();

        return mesh;
    }

    private void SetProgress(float progress)
    {
        progress = Mathf.Clamp01(progress);

        if (innerCircle != null)
        {
            float scale = Mathf.Lerp(0.05f, 1f, progress);
            innerCircle.localScale = new Vector3(scale, scale, scale);
        }
    }

    private void SetColor(Color color)
    {
        if (outerRing != null)
        {
            outerRing.startColor = color;
            outerRing.endColor = color;
        }

        if (innerRenderer != null)
        {
            innerRenderer.material.color = color;
        }
    }

    private void FaceCamera()
    {
        if (cameraToFace == null)
            return;

        Vector3 direction = transform.position - cameraToFace.position;

        if (direction.sqrMagnitude > 0.001f)
        {
            transform.rotation = Quaternion.LookRotation(direction);
        }
    }

    private void UpdateTexts(string status)
    {
        if (statusText != null)
            statusText.text = status;

        if (repetitionsText != null)
            repetitionsText.text = "Repeticiones: " + currentRepetitions + " / " + targetRepetitions;

        if (timerText != null)
            timerText.text = "Tiempo: " + currentHoldTime.ToString("0.0") + " / " + requiredHoldTime.ToString("0.0") + " s";
    }

    private void PlaySound(AudioClip clip)
    {
        if (audioSource != null && clip != null)
            audioSource.PlayOneShot(clip);
    }

    private void SaveResult()
    {
        RehabCircleResult result = new RehabCircleResult();

        result.exerciseName = exerciseName;
        result.targetRepetitions = targetRepetitions;
        result.completedRepetitions = currentRepetitions;
        result.requiredHoldTime = requiredHoldTime;
        result.totalSessionTime = sessionEndTime - sessionStartTime;
        result.averageHoldTime = currentRepetitions > 0 ? totalHoldTime / currentRepetitions : 0f;
        result.completed = currentRepetitions >= targetRepetitions;
        result.dateTime = DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss");

        string json = JsonUtility.ToJson(result, true);

        string folderPath = Path.Combine(Application.persistentDataPath, "RehabResults");

        if (!Directory.Exists(folderPath))
            Directory.CreateDirectory(folderPath);

        string fileName = "rehab_circle_result_" + DateTime.Now.ToString("yyyyMMdd_HHmmss") + ".json";
        string filePath = Path.Combine(folderPath, fileName);

        File.WriteAllText(filePath, json);

        Debug.Log("Resultado guardado en: " + filePath);
        Debug.Log(json);
    }

    private void OnDrawGizmos()
    {
        if (!drawGizmos)
            return;

        Gizmos.color = Color.green;
        Gizmos.DrawWireSphere(transform.position, targetRadius);

        Gizmos.color = Color.yellow;
        Gizmos.DrawWireSphere(transform.position, exitRadius);
    }
}

[Serializable]
public class RehabCircleResult
{
    public string exerciseName;
    public int targetRepetitions;
    public int completedRepetitions;
    public float requiredHoldTime;
    public float totalSessionTime;
    public float averageHoldTime;
    public bool completed;
    public string dateTime;
}