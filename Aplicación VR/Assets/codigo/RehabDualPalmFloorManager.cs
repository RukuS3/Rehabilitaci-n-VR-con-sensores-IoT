using UnityEngine;
using TMPro;

public class RehabDualPalmFloorManager : MonoBehaviour
{
    public enum ObjectiveSurfaceMode
    {
        Floor,
        Wall
    }

    public enum HandDirectionAxis
    {
        Forward,
        Back,
        Right,
        Left,
        Up,
        Down
    }

    public enum ExpectedHandDirection
    {
        WorldForward,
        WorldBack,
        WorldRight,
        WorldLeft,
        WorldUp,
        WorldDown,
        TargetForward,
        TargetBack,
        TargetRight,
        TargetLeft,
        TargetUp,
        TargetDown
    }

    [Header("Modo del objetivo")]
    [Tooltip("Floor = objetivos en piso. Wall = objetivos verticales frente al usuario.")]
    public ObjectiveSurfaceMode objectiveSurfaceMode = ObjectiveSurfaceMode.Wall;

    [Header("Manos / Probes")]
    public Transform leftHandProbe;
    public Transform rightHandProbe;

    [Header("Objetivos")]
    public Transform leftCircleTarget;
    public Transform rightCircleTarget;

    [Header("Validación de centro")]
    [Tooltip("Radio real del círculo. En piso mide X/Z. En pared mide X/Y local del objetivo.")]
    public float centerRadius = 0.30f;

    [Header("Validación de cercanía al objetivo")]
    public bool validateHeight = true;

    [Tooltip("En piso: altura máxima sobre el objetivo. En pared: distancia máxima desde la palma al plano de la pared.")]
    public float maxPalmHeightAboveTarget = 0.20f;

    [Header("Validación de rotación / dirección")]
    public bool validateRotation = false;

    [Tooltip("Eje del probe que representa hacia dónde apunta la mano izquierda.")]
    public HandDirectionAxis leftHandDirectionAxis = HandDirectionAxis.Back;

    [Tooltip("Eje del probe que representa hacia dónde apunta la mano derecha.")]
    public HandDirectionAxis rightHandDirectionAxis = HandDirectionAxis.Back;

    [Tooltip("Dirección correcta esperada para ambas manos.")]
    public ExpectedHandDirection expectedHandDirection = ExpectedHandDirection.WorldUp;

    [Tooltip("Ángulo máximo permitido entre la dirección de la mano y la dirección esperada.")]
    public float maxHandRotationAngle = 45f;

    [Tooltip("Para piso conviene activarlo. Para pared normalmente conviene desactivarlo si usas WorldUp.")]
    public bool compareRotationOnlyOnFloorPlane = false;

    [Header("Validación aproximada de brazo extendido")]
    public bool validateArmExtension = false;

    [Tooltip("Main Camera del XR Origin. Se usa para estimar la posición de los hombros.")]
    public Transform cameraTransform;

    [Tooltip("Separación lateral aproximada desde la cabeza hacia cada hombro.")]
    public float shoulderSideOffset = 0.18f;

    [Tooltip("Altura aproximada del hombro respecto a la cámara/cabeza.")]
    public float shoulderDownOffset = 0.22f;

    [Tooltip("Ajuste hacia adelante/atrás para estimar hombros.")]
    public float shoulderForwardOffset = 0.02f;

    [Tooltip("Distancia mínima hombro estimado → palma para asumir brazo extendido.")]
    public float minExtendedArmDistance = 0.45f;

    [Header("Visual de círculos")]
    public float ringWidth = 0.025f;
    public int circleSegments = 96;
    public bool drawFlatValidationGizmos = false;

    [Header("Referencia visual de brazos")]
    public bool showArmReferences = true;
    public float armReferenceLineWidth = 0.02f;
    public float shoulderVisualRadius = 0.04f;
    public bool drawEstimatedShoulderGizmos = false;

    [Header("Colores")]
    public Color idleColor = Color.white;
    public Color correctColor = Color.green;
    public Color wrongColor = Color.red;

    [Header("UI opcional")]
    public TextMeshProUGUI statusText;
    public TextMeshProUGUI debugText;

    private LineRenderer leftRing;
    private LineRenderer rightRing;

    private LineRenderer leftArmLine;
    private LineRenderer rightArmLine;

    private GameObject leftShoulderVisual;
    private GameObject rightShoulderVisual;

    private void Start()
    {
        if (leftCircleTarget != null)
            leftRing = CreateCircle(leftCircleTarget, "LeftPalmCircleVisual");

        if (rightCircleTarget != null)
            rightRing = CreateCircle(rightCircleTarget, "RightPalmCircleVisual");

        SetRingColor(leftRing, idleColor);
        SetRingColor(rightRing, idleColor);

        CreateArmReferenceVisuals();

        UpdateStatus("Coloca ambas palmas en el centro de los círculos.");
    }

    private void Update()
    {
        if (leftHandProbe == null || rightHandProbe == null || leftCircleTarget == null || rightCircleTarget == null)
        {
            UpdateStatus("Faltan referencias en el Inspector.");
            SetArmReferenceActive(false);
            return;
        }

        PalmValidation left = ValidatePalm(
            leftHandProbe,
            leftCircleTarget,
            leftHandDirectionAxis,
            true
        );

        PalmValidation right = ValidatePalm(
            rightHandProbe,
            rightCircleTarget,
            rightHandDirectionAxis,
            false
        );

        bool leftOk =
            left.isCentered &&
            left.isCloseEnough &&
            left.isRotationAligned &&
            left.isArmExtended;

        bool rightOk =
            right.isCentered &&
            right.isCloseEnough &&
            right.isRotationAligned &&
            right.isArmExtended;

        SetRingColor(leftRing, leftOk ? correctColor : wrongColor);
        SetRingColor(rightRing, rightOk ? correctColor : wrongColor);

        UpdateArmReferenceVisuals(left, right);
        UpdateDebugText(left, right);

        if (leftOk && rightOk)
        {
            UpdateStatus("Correcto: ambas palmas están bien posicionadas.");
        }
        else
        {
            UpdateStatus(GetErrorMessage(left, right));
        }
    }

    private PalmValidation ValidatePalm(
        Transform handProbe,
        Transform target,
        HandDirectionAxis handDirectionAxis,
        bool isLeftHand
    )
    {
        PalmValidation result = new PalmValidation();

        if (objectiveSurfaceMode == ObjectiveSurfaceMode.Floor)
        {
            Vector2 handXZ = new Vector2(handProbe.position.x, handProbe.position.z);
            Vector2 targetXZ = new Vector2(target.position.x, target.position.z);

            result.distanceToCenter = Vector2.Distance(handXZ, targetXZ);
            result.distanceToSurface = handProbe.position.y - target.position.y;
        }
        else
        {
            Vector3 localHand = target.InverseTransformPoint(handProbe.position);

            // En pared, el círculo vive en el plano local X/Y del objetivo.
            result.distanceToCenter = new Vector2(localHand.x, localHand.y).magnitude;

            // En pared, la distancia al "muro" es el eje local Z del target.
            result.distanceToSurface = Mathf.Abs(localHand.z);
        }

        result.isCentered = result.distanceToCenter <= centerRadius;

        if (validateHeight)
        {
            if (objectiveSurfaceMode == ObjectiveSurfaceMode.Floor)
            {
                result.isCloseEnough =
                    result.distanceToSurface >= 0f &&
                    result.distanceToSurface <= maxPalmHeightAboveTarget;
            }
            else
            {
                result.isCloseEnough =
                    result.distanceToSurface <= maxPalmHeightAboveTarget;
            }
        }
        else
        {
            result.isCloseEnough = true;
        }

        if (validateRotation)
        {
            if (maxHandRotationAngle >= 179.9f)
            {
                result.rotationAngle = 0f;
                result.isRotationAligned = true;
            }
            else
            {
                Vector3 handDirection = GetHandDirection(handProbe, handDirectionAxis);
                Vector3 expectedDirection = GetExpectedDirection(expectedHandDirection, target);

                if (compareRotationOnlyOnFloorPlane)
                {
                    handDirection.y = 0f;
                    expectedDirection.y = 0f;
                }

                if (handDirection.sqrMagnitude < 0.001f || expectedDirection.sqrMagnitude < 0.001f)
                {
                    result.rotationAngle = 999f;
                    result.isRotationAligned = false;
                }
                else
                {
                    handDirection.Normalize();
                    expectedDirection.Normalize();

                    result.rotationAngle = Vector3.Angle(handDirection, expectedDirection);
                    result.isRotationAligned = result.rotationAngle <= maxHandRotationAngle;
                }
            }
        }
        else
        {
            result.rotationAngle = 0f;
            result.isRotationAligned = true;
        }

        if (validateArmExtension)
        {
            result.shoulderToHandDistance = GetShoulderToHandDistance(isLeftHand);
            result.isArmExtended = result.shoulderToHandDistance >= minExtendedArmDistance;
        }
        else
        {
            result.shoulderToHandDistance = 0f;
            result.isArmExtended = true;
        }

        return result;
    }

    private Vector3 GetHandDirection(Transform probe, HandDirectionAxis axis)
    {
        switch (axis)
        {
            case HandDirectionAxis.Forward:
                return probe.forward;

            case HandDirectionAxis.Back:
                return -probe.forward;

            case HandDirectionAxis.Right:
                return probe.right;

            case HandDirectionAxis.Left:
                return -probe.right;

            case HandDirectionAxis.Up:
                return probe.up;

            case HandDirectionAxis.Down:
                return -probe.up;

            default:
                return probe.forward;
        }
    }

    private Vector3 GetExpectedDirection(ExpectedHandDirection direction, Transform target)
    {
        switch (direction)
        {
            case ExpectedHandDirection.WorldForward:
                return Vector3.forward;

            case ExpectedHandDirection.WorldBack:
                return Vector3.back;

            case ExpectedHandDirection.WorldRight:
                return Vector3.right;

            case ExpectedHandDirection.WorldLeft:
                return Vector3.left;

            case ExpectedHandDirection.WorldUp:
                return Vector3.up;

            case ExpectedHandDirection.WorldDown:
                return Vector3.down;

            case ExpectedHandDirection.TargetForward:
                return target.forward;

            case ExpectedHandDirection.TargetBack:
                return -target.forward;

            case ExpectedHandDirection.TargetRight:
                return target.right;

            case ExpectedHandDirection.TargetLeft:
                return -target.right;

            case ExpectedHandDirection.TargetUp:
                return target.up;

            case ExpectedHandDirection.TargetDown:
                return -target.up;

            default:
                return Vector3.up;
        }
    }

    private float GetShoulderToHandDistance(bool isLeftArm)
    {
        if (cameraTransform == null)
        {
            Debug.LogWarning("Camera Transform no asignada. No se puede validar brazo extendido.");
            return 0f;
        }

        Transform handProbe = isLeftArm ? leftHandProbe : rightHandProbe;

        if (handProbe == null)
            return 0f;

        Vector3 estimatedShoulder = GetEstimatedShoulderPosition(isLeftArm);

        return Vector3.Distance(estimatedShoulder, handProbe.position);
    }

    private Vector3 GetEstimatedShoulderPosition(bool isLeftShoulder)
    {
        if (cameraTransform == null)
            return Vector3.zero;

        float side = isLeftShoulder ? -1f : 1f;

        Vector3 shoulderPosition =
            cameraTransform.position +
            cameraTransform.right * shoulderSideOffset * side -
            cameraTransform.up * shoulderDownOffset +
            cameraTransform.forward * shoulderForwardOffset;

        return shoulderPosition;
    }

    private string GetErrorMessage(PalmValidation left, PalmValidation right)
    {
        if (!left.isCentered && !right.isCentered)
            return "Ambas palmas están fuera del centro.";

        if (!left.isCentered)
            return "La palma izquierda no está centrada.";

        if (!right.isCentered)
            return "La palma derecha no está centrada.";

        if (!left.isCloseEnough && !right.isCloseEnough)
        {
            if (objectiveSurfaceMode == ObjectiveSurfaceMode.Floor)
                return "Ambas palmas están demasiado altas.";

            return "Ambas palmas están demasiado lejos de la pared.";
        }

        if (!left.isCloseEnough)
        {
            if (objectiveSurfaceMode == ObjectiveSurfaceMode.Floor)
                return "La palma izquierda está demasiado alta.";

            return "La palma izquierda está demasiado lejos de la pared.";
        }

        if (!right.isCloseEnough)
        {
            if (objectiveSurfaceMode == ObjectiveSurfaceMode.Floor)
                return "La palma derecha está demasiado alta.";

            return "La palma derecha está demasiado lejos de la pared.";
        }

        if (!left.isRotationAligned && !right.isRotationAligned)
            return "Ambas manos tienen rotación incorrecta.";

        if (!left.isRotationAligned)
            return "La mano izquierda tiene rotación incorrecta.";

        if (!right.isRotationAligned)
            return "La mano derecha tiene rotación incorrecta.";

        if (!left.isArmExtended && !right.isArmExtended)
            return "Ambos brazos parecen estar poco extendidos.";

        if (!left.isArmExtended)
            return "El brazo izquierdo parece estar poco extendido.";

        if (!right.isArmExtended)
            return "El brazo derecho parece estar poco extendido.";

        return "Ajusta la posición de las palmas.";
    }

    private LineRenderer CreateCircle(Transform target, string circleName)
    {
        GameObject circleObject = new GameObject(circleName);
        circleObject.transform.SetParent(target);
        circleObject.transform.localPosition = Vector3.zero;

        if (objectiveSurfaceMode == ObjectiveSurfaceMode.Floor)
        {
            // Piso: el círculo se acuesta sobre X/Z.
            circleObject.transform.localRotation = Quaternion.Euler(90f, 0f, 0f);
        }
        else
        {
            // Pared: el círculo queda en el plano local X/Y del target.
            circleObject.transform.localRotation = Quaternion.identity;
        }

        LineRenderer line = circleObject.AddComponent<LineRenderer>();

        line.useWorldSpace = false;
        line.loop = true;
        line.positionCount = circleSegments;
        line.widthMultiplier = ringWidth;

        Material material = new Material(Shader.Find("Sprites/Default"));
        line.material = material;

        ApplyCircleGeometry(line, centerRadius);

        return line;
    }

    private void ApplyCircleGeometry(LineRenderer line, float radius)
    {
        if (line == null)
            return;

        int safeSegments = Mathf.Max(12, circleSegments);

        line.positionCount = safeSegments;
        line.loop = true;

        for (int i = 0; i < safeSegments; i++)
        {
            float angle = ((float)i / safeSegments) * Mathf.PI * 2f;

            float x = Mathf.Cos(angle) * radius;
            float y = Mathf.Sin(angle) * radius;

            line.SetPosition(i, new Vector3(x, y, 0f));
        }
    }

    private void SetRingColor(LineRenderer ring, Color color)
    {
        if (ring == null)
            return;

        ring.startColor = color;
        ring.endColor = color;

        if (ring.material != null)
            ring.material.color = color;
    }

    private void CreateArmReferenceVisuals()
    {
        leftArmLine = CreateArmLine("LeftArmReferenceLine");
        rightArmLine = CreateArmLine("RightArmReferenceLine");

        leftShoulderVisual = CreateShoulderVisual("LeftEstimatedShoulder");
        rightShoulderVisual = CreateShoulderVisual("RightEstimatedShoulder");

        SetArmReferenceActive(showArmReferences);
    }

    private LineRenderer CreateArmLine(string objectName)
    {
        GameObject lineObject = new GameObject(objectName);
        lineObject.transform.SetParent(transform);

        LineRenderer line = lineObject.AddComponent<LineRenderer>();

        line.useWorldSpace = true;
        line.positionCount = 2;
        line.widthMultiplier = armReferenceLineWidth;

        Material material = new Material(Shader.Find("Sprites/Default"));
        line.material = material;

        return line;
    }

    private GameObject CreateShoulderVisual(string objectName)
    {
        GameObject sphere = GameObject.CreatePrimitive(PrimitiveType.Sphere);
        sphere.name = objectName;
        sphere.transform.SetParent(transform);
        sphere.transform.localScale = Vector3.one * shoulderVisualRadius;

        Collider col = sphere.GetComponent<Collider>();
        if (col != null)
            Destroy(col);

        Renderer renderer = sphere.GetComponent<Renderer>();
        if (renderer != null)
            renderer.material = new Material(Shader.Find("Sprites/Default"));

        return sphere;
    }

    private void UpdateArmReferenceVisuals(PalmValidation left, PalmValidation right)
    {
        if (!showArmReferences || cameraTransform == null || leftHandProbe == null || rightHandProbe == null)
        {
            SetArmReferenceActive(false);
            return;
        }

        SetArmReferenceActive(true);

        Vector3 leftShoulder = GetEstimatedShoulderPosition(true);
        Vector3 rightShoulder = GetEstimatedShoulderPosition(false);

        UpdateSingleArmReference(
            leftArmLine,
            leftShoulderVisual,
            leftShoulder,
            leftHandProbe.position,
            left.isArmExtended
        );

        UpdateSingleArmReference(
            rightArmLine,
            rightShoulderVisual,
            rightShoulder,
            rightHandProbe.position,
            right.isArmExtended
        );
    }

    private void UpdateSingleArmReference(
        LineRenderer line,
        GameObject shoulderVisual,
        Vector3 shoulderPosition,
        Vector3 handPosition,
        bool armExtended
    )
    {
        Color color = armExtended ? correctColor : wrongColor;

        if (line != null)
        {
            line.SetPosition(0, shoulderPosition);
            line.SetPosition(1, handPosition);

            line.startColor = color;
            line.endColor = color;

            if (line.material != null)
                line.material.color = color;
        }

        if (shoulderVisual != null)
        {
            shoulderVisual.transform.position = shoulderPosition;
            shoulderVisual.transform.localScale = Vector3.one * shoulderVisualRadius;

            Renderer renderer = shoulderVisual.GetComponent<Renderer>();
            if (renderer != null)
                renderer.material.color = color;
        }
    }

    private void SetArmReferenceActive(bool active)
    {
        if (leftArmLine != null)
            leftArmLine.gameObject.SetActive(active);

        if (rightArmLine != null)
            rightArmLine.gameObject.SetActive(active);

        if (leftShoulderVisual != null)
            leftShoulderVisual.SetActive(active);

        if (rightShoulderVisual != null)
            rightShoulderVisual.SetActive(active);
    }

    private void UpdateStatus(string message)
    {
        if (statusText != null)
            statusText.text = message;
    }

    private void UpdateDebugText(PalmValidation left, PalmValidation right)
    {
        if (debugText == null)
            return;

        string distanceLabel = objectiveSurfaceMode == ObjectiveSurfaceMode.Floor
            ? "Altura"
            : "Distancia pared";

        debugText.text =
            "Izquierda\n" +
            "Centro: " + left.distanceToCenter.ToString("0.00") + " m\n" +
            distanceLabel + ": " + left.distanceToSurface.ToString("0.00") + " m\n" +
            "Rotación: " + left.rotationAngle.ToString("0") + "°\n" +
            "Hombro-Mano: " + left.shoulderToHandDistance.ToString("0.00") + " m\n" +
            "Centrada: " + left.isCentered + "\n" +
            "Cerca objetivo: " + left.isCloseEnough + "\n" +
            "Rotación OK: " + left.isRotationAligned + "\n" +
            "Brazo extendido: " + left.isArmExtended + "\n\n" +

            "Derecha\n" +
            "Centro: " + right.distanceToCenter.ToString("0.00") + " m\n" +
            distanceLabel + ": " + right.distanceToSurface.ToString("0.00") + " m\n" +
            "Rotación: " + right.rotationAngle.ToString("0") + "°\n" +
            "Hombro-Mano: " + right.shoulderToHandDistance.ToString("0.00") + " m\n" +
            "Centrada: " + right.isCentered + "\n" +
            "Cerca objetivo: " + right.isCloseEnough + "\n" +
            "Rotación OK: " + right.isRotationAligned + "\n" +
            "Brazo extendido: " + right.isArmExtended;
    }

    private void OnDrawGizmos()
    {
        if (drawFlatValidationGizmos)
        {
            if (leftCircleTarget != null)
            {
                Gizmos.color = Color.green;
                DrawTargetCircleGizmo(leftCircleTarget, centerRadius);
            }

            if (rightCircleTarget != null)
            {
                Gizmos.color = Color.green;
                DrawTargetCircleGizmo(rightCircleTarget, centerRadius);
            }
        }

        if (drawEstimatedShoulderGizmos && cameraTransform != null)
        {
            Vector3 leftShoulder = GetEstimatedShoulderPosition(true);
            Vector3 rightShoulder = GetEstimatedShoulderPosition(false);

            Gizmos.color = Color.cyan;
            Gizmos.DrawSphere(leftShoulder, 0.04f);
            Gizmos.DrawSphere(rightShoulder, 0.04f);

            if (leftHandProbe != null)
                Gizmos.DrawLine(leftShoulder, leftHandProbe.position);

            if (rightHandProbe != null)
                Gizmos.DrawLine(rightShoulder, rightHandProbe.position);
        }
    }

    private void DrawTargetCircleGizmo(Transform target, float radius)
    {
        int segments = 96;

        Vector3 previousPoint;

        if (objectiveSurfaceMode == ObjectiveSurfaceMode.Floor)
        {
            previousPoint = target.position + new Vector3(radius, 0f, 0f);

            for (int i = 1; i <= segments; i++)
            {
                float angle = ((float)i / segments) * Mathf.PI * 2f;

                Vector3 nextPoint = target.position + new Vector3(
                    Mathf.Cos(angle) * radius,
                    0f,
                    Mathf.Sin(angle) * radius
                );

                Gizmos.DrawLine(previousPoint, nextPoint);
                previousPoint = nextPoint;
            }
        }
        else
        {
            previousPoint = target.TransformPoint(new Vector3(radius, 0f, 0f));

            for (int i = 1; i <= segments; i++)
            {
                float angle = ((float)i / segments) * Mathf.PI * 2f;

                Vector3 localPoint = new Vector3(
                    Mathf.Cos(angle) * radius,
                    Mathf.Sin(angle) * radius,
                    0f
                );

                Vector3 nextPoint = target.TransformPoint(localPoint);

                Gizmos.DrawLine(previousPoint, nextPoint);
                previousPoint = nextPoint;
            }
        }
    }

    private struct PalmValidation
    {
        public float distanceToCenter;
        public float distanceToSurface;
        public float rotationAngle;
        public float shoulderToHandDistance;

        public bool isCentered;
        public bool isCloseEnough;
        public bool isRotationAligned;
        public bool isArmExtended;
    }
}