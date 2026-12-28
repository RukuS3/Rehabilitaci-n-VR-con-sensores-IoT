using UnityEngine;
using TMPro;

public class RehabDualHandManager : MonoBehaviour
{
    [Header("Manos")]
    public Transform leftHandProbe;
    public Transform rightHandProbe;

    [Header("Objetivos")]
    public Transform leftCircleTarget;
    public Transform rightCircleTarget;

    [Header("Ejercicio")]
    public int targetRepetitions = 10;
    public float requiredHoldTime = 3f;

    [Header("Radios de detección")]
    public float targetRadius = 0.18f;
    public float exitRadius = 0.30f;

    [Header("Validación de manos rectas")]
    public float maxHeightDifference = 0.10f;
    public float maxForwardDifference = 0.12f;

    [Header("Visual de círculos")]
    public float circleRadius = 0.18f;
    public float ringWidth = 0.015f;
    public int circleSegments = 96;

    [Header("Colores")]
    public Color idleColor = Color.white;
    public Color correctColor = Color.green;
    public Color warningColor = Color.yellow;
    public Color wrongColor = Color.red;
    public Color finishedColor = Color.magenta;

    [Header("UI opcional")]
    public TextMeshProUGUI statusText;
    public TextMeshProUGUI repetitionsText;
    public TextMeshProUGUI timerText;
    public TextMeshProUGUI alignmentText;

    private LineRenderer leftRing;
    private LineRenderer rightRing;

    private int currentRepetitions = 0;
    private float holdTimer = 0f;
    private bool waitingForExit = false;
    private bool finished = false;

    void Start()
    {
        if (leftCircleTarget != null)
            leftRing = CreateCircle(leftCircleTarget, "LeftCircleVisual");

        if (rightCircleTarget != null)
            rightRing = CreateCircle(rightCircleTarget, "RightCircleVisual");

        SetRingColor(leftRing, idleColor);
        SetRingColor(rightRing, idleColor);

        UpdateUI("Coloca ambas manos sobre los círculos.");
    }

    void Update()
    {
        if (finished)
            return;

        if (leftHandProbe == null || rightHandProbe == null || leftCircleTarget == null || rightCircleTarget == null)
        {
            UpdateUI("Faltan referencias en el Inspector.");
            return;
        }

        bool leftInside = IsInsideCircle(leftHandProbe.position, leftCircleTarget.position, targetRadius);
        bool rightInside = IsInsideCircle(rightHandProbe.position, rightCircleTarget.position, targetRadius);

        bool leftExited = IsOutsideCircle(leftHandProbe.position, leftCircleTarget.position, exitRadius);
        bool rightExited = IsOutsideCircle(rightHandProbe.position, rightCircleTarget.position, exitRadius);

        bool handsAligned = AreHandsAligned();

        if (waitingForExit)
        {
            holdTimer = 0f;

            if (leftExited && rightExited)
            {
                waitingForExit = false;
                SetRingColor(leftRing, idleColor);
                SetRingColor(rightRing, idleColor);
                UpdateUI("Vuelve a poner ambas manos en los círculos.");
            }
            else
            {
                SetRingColor(leftRing, warningColor);
                SetRingColor(rightRing, warningColor);
                UpdateUI("Saca ambas manos de los círculos para continuar.");
            }

            return;
        }

        if (leftInside && rightInside && handsAligned)
        {
            holdTimer += Time.deltaTime;

            SetRingColor(leftRing, correctColor);
            SetRingColor(rightRing, correctColor);

            UpdateUI("Correcto. Mantén ambas manos alineadas.");

            if (holdTimer >= requiredHoldTime)
            {
                CompleteRepetition();
            }
        }
        else
        {
            holdTimer = 0f;

            if (!leftInside || !rightInside)
            {
                SetRingColor(leftRing, warningColor);
                SetRingColor(rightRing, warningColor);
                UpdateUI("Coloca cada mano dentro de su círculo.");
            }
            else if (!handsAligned)
            {
                SetRingColor(leftRing, wrongColor);
                SetRingColor(rightRing, wrongColor);
                UpdateUI("Alinea ambas manos. Deben estar rectas.");
            }
        }
    }

    private bool IsInsideCircle(Vector3 handPosition, Vector3 targetPosition, float radius)
    {
        Vector2 handXZ = new Vector2(handPosition.x, handPosition.z);
        Vector2 targetXZ = new Vector2(targetPosition.x, targetPosition.z);

        float distance = Vector2.Distance(handXZ, targetXZ);

        return distance <= radius;
    }

    private bool IsOutsideCircle(Vector3 handPosition, Vector3 targetPosition, float radius)
    {
        Vector2 handXZ = new Vector2(handPosition.x, handPosition.z);
        Vector2 targetXZ = new Vector2(targetPosition.x, targetPosition.z);

        float distance = Vector2.Distance(handXZ, targetXZ);

        return distance >= radius;
    }

    private bool AreHandsAligned()
    {
        float heightDifference = Mathf.Abs(leftHandProbe.position.y - rightHandProbe.position.y);
        float forwardDifference = Mathf.Abs(leftHandProbe.position.z - rightHandProbe.position.z);

        bool sameHeight = heightDifference <= maxHeightDifference;
        bool sameForward = forwardDifference <= maxForwardDifference;

        if (alignmentText != null)
        {
            alignmentText.text =
                "Diferencia altura: " + heightDifference.ToString("0.00") + " m\n" +
                "Diferencia adelante/atrás: " + forwardDifference.ToString("0.00") + " m";
        }

        return sameHeight && sameForward;
    }

    private void CompleteRepetition()
    {
        currentRepetitions++;
        holdTimer = 0f;
        waitingForExit = true;

        if (currentRepetitions >= targetRepetitions)
        {
            FinishExercise();
            return;
        }

        UpdateUI("Repetición completada. Saca ambas manos.");
    }

    private void FinishExercise()
    {
        finished = true;

        SetRingColor(leftRing, finishedColor);
        SetRingColor(rightRing, finishedColor);

        UpdateUI("Sesión completada.");
    }

    private LineRenderer CreateCircle(Transform target, string circleName)
    {
        GameObject circleObject = new GameObject(circleName);
        circleObject.transform.SetParent(target);
        circleObject.transform.localPosition = Vector3.zero;

        // Esto hace que el círculo quede acostado en el piso.
        circleObject.transform.localRotation = Quaternion.Euler(90f, 0f, 0f);

        LineRenderer line = circleObject.AddComponent<LineRenderer>();

        line.useWorldSpace = false;
        line.loop = true;
        line.positionCount = circleSegments;
        line.widthMultiplier = ringWidth;
        line.material = new Material(Shader.Find("Sprites/Default"));

        for (int i = 0; i < circleSegments; i++)
        {
            float angle = ((float)i / circleSegments) * Mathf.PI * 2f;
            float x = Mathf.Cos(angle) * circleRadius;
            float y = Mathf.Sin(angle) * circleRadius;

            line.SetPosition(i, new Vector3(x, y, 0f));
        }

        return line;
    }

    private void SetRingColor(LineRenderer ring, Color color)
    {
        if (ring == null)
            return;

        ring.startColor = color;
        ring.endColor = color;
    }

    private void UpdateUI(string status)
    {
        if (statusText != null)
            statusText.text = status;

        if (repetitionsText != null)
            repetitionsText.text = "Repeticiones: " + currentRepetitions + " / " + targetRepetitions;

        if (timerText != null)
            timerText.text = "Tiempo: " + holdTimer.ToString("0.0") + " / " + requiredHoldTime.ToString("0.0") + " s";
    }

    private void OnDrawGizmos()
    {
        if (leftCircleTarget != null)
        {
            Gizmos.color = Color.green;
            Gizmos.DrawWireSphere(leftCircleTarget.position, targetRadius);

            Gizmos.color = Color.yellow;
            Gizmos.DrawWireSphere(leftCircleTarget.position, exitRadius);
        }

        if (rightCircleTarget != null)
        {
            Gizmos.color = Color.green;
            Gizmos.DrawWireSphere(rightCircleTarget.position, targetRadius);

            Gizmos.color = Color.yellow;
            Gizmos.DrawWireSphere(rightCircleTarget.position, exitRadius);
        }
    }
}