// RehabWallExercise - ejercicio de pared con guías visuales de brazos.
// Reemplazar Assets/RehabWall/Runtime/RehabWallExercise.cs conservando su .meta.
// Las líneas son aproximadas: no representan hombros/codos medidos ni segmentan
// la imagen de passthrough. No cambian la calibración ni las reglas del ejercicio.
using TMPro;
using UnityEngine;
using UnityEngine.Events;
using UnityEngine.XR;

namespace RehabWall
{
    [DefaultExecutionOrder(200)]
    [DisallowMultipleComponent]
    public sealed class RehabWallExercise : RehabExercise
    {
        // head, leftHand y rightHand están en RehabExercise.
        public RehabWallPlacement placement;
        public Material lineMaterial;
        public TextMeshProUGUI statusText;
        public TextMeshProUGUI detailText;

        [Header("Tolerancias técnicas iniciales; no son una prescripción")]
        [Min(0f)] public float centreExitMargin = 0.025f;
        [Min(0f)] public float maximumPalmDepth = 0.08f;
        [Min(0f)] public float behindWallTolerance = 0.015f;
        [Min(0f)] public float calibratedDepthTolerance = 0.025f;
        [Range(5f, 85f)] public float maxPalmAngle = 35f;
        [Range(5f, 90f)] public float maxFingersUpAngle = 40f;
        [Range(0f, 30f)] public float angularExitMargin = 10f;
        public bool requireOpenHand = true;
        public bool requireFingersUp = true;
        [Min(0.05f)] public float stablePoseSeconds = 0.25f;

        [Header("Calibración supervisada de alcance aproximado")]
        [Min(1f)] public float calibrationCountdown = 3f;
        [Min(0.5f)] public float calibrationHoldSeconds = 1.5f;
        [Min(0.005f)] public float maxCalibrationMovement = 0.03f;
        [Min(0.02f)] public float maxHeadDisplacement = 0.12f;
        [Min(0.05f)] public float estimatedShoulderHalfWidth = 0.18f;
        [Min(0.05f)] public float estimatedShoulderBelowEyes = 0.22f;
        public float estimatedShoulderForward = 0.02f;
        [Range(0.5f, 1f)] public float minimumReachRatio = 0.94f;
        [Range(0f, 0.15f)] public float reachExitMargin = 0.03f;

        [Header("Visuales")]
        [Min(0.001f)] public float ringWidth = 0.008f;
        public bool showPalmNormalDebug;
        public Color previewColor = new Color(0.25f, 0.75f, 1f);
        public Color unavailableColor = new Color(0.55f, 0.55f, 0.55f);
        public Color preparingColor = new Color(1f, 0.65f, 0.05f);
        public Color validColor = new Color(0.10f, 1f, 0.35f);
        public Color invalidColor = new Color(1f, 0.25f, 0.20f);
        public UnityEvent onBothHandsCorrect;

        [Header("Contorno de brazos (visual aproximado)")]
        [Tooltip("Dibuja una guía por brazo desde un hombro estimado hasta la muñeca/palma. No es una silueta real.")]
        public bool showArmOutline = true;
        [Tooltip("Grosor de la línea, en metros. Sólo modifica la visualización.")]
        [Min(0.002f)] public float armLineWidth = 0.018f;
        [Tooltip("Desvío visual del punto intermedio, en metros. Usa 0 para una línea recta; no mide el codo.")]
        [Range(0f, 0.12f)] public float armCurveAmount = 0.025f;
        [Tooltip("Activado: termina en la muñeca. Desactivado: termina en el centro de la palma.")]
        public bool useWristForArmEnd = true;

        public bool IsCalibrated { get; private set; }
        public bool BothCorrect { get; private set; }
        private string _sessionOutcome;
        // El servidor confirma el cierre; el ejercicio no finaliza sesiones por su cuenta.
        public override void SetSessionOutcome(string message)
        {
            if (_sessionOutcome == message) return;
            _sessionOutcome = message;
            ResetCalibration();
        }
        public float LeftReferenceReach => _referenceLeftReach;
        public float RightReferenceReach => _referenceRightReach;
        public string StageMessage { get; private set; } = "Cargando habitación...";
        /// <summary>
        /// Medidas por mano para quien monta el sistema: estado, centro, pared y
        /// palma. Lo lee el panel de muñeca del registro 1 Hz; no se dibuja al frente.
        /// </summary>
        public override string HandDetail => _handDetail;
        private string _handDetail = "";

        // ---- Contrato con SRD (RehabExercise) ----
        public override bool IsReadyToMeasure => IsCalibrated;
        public override bool PostureCorrect => BothCorrect;
        public override bool TrackingReliable =>
            leftHand != null && rightHand != null && leftHand.IsReliable && rightHand.IsReliable;
        public override UnityEvent AchievementEvent => onBothHandsCorrect ?? (onBothHandsCorrect = new UnityEvent());
        public override GameObject Hud => statusText != null && statusText.canvas != null ? statusText.canvas.gameObject : null;

        public override bool TryGetHudAnchor(HudSlot slot, float preferredHeight, out Vector3 position, out Vector3 up)
        {
            // Con la pared fijada, sobre los círculos: ahí ya tiene los ojos el paciente.
            up = Vector3.up;
            position = Vector3.zero;
            if (placement == null || !placement.IsFixed || !placement.IsReady ||
                placement.leftTarget == null || placement.rightTarget == null) return false;
            Vector3 centre = (placement.leftTarget.position + placement.rightTarget.position) * 0.5f;
            position = centre + Vector3.up * preferredHeight + placement.Normal * 0.04f;
            return true;
        }

        public override void SetSelected(bool selected)
        {
            // Comparte objeto con los componentes SRD, así que no se apaga el GameObject:
            // solo el ejercicio, la colocación (que oculta los círculos) y su HUD.
            enabled = selected;
            if (placement != null) placement.enabled = selected;
            var hud = Hud;
            if (hud != null) hud.SetActive(selected);
        }

        private readonly RehabStableGate _leftGate = new RehabStableGate();
        private readonly RehabStableGate _rightGate = new RehabStableGate();
        private LineRenderer _leftRing, _rightRing, _leftArrow, _rightArrow, _leftNormal, _rightNormal;
        private LineRenderer _leftArm, _rightArm;
        private bool _armVisualsFocused = true;
        private bool _armVisualsPaused;
        private int _seenPlacementVersion = -1;
        private bool _confirmArmed;
        private bool _resetArmed;
        private bool _previousTrigger;
        private bool _previousSecondary;
        private float _resetHold;
        private bool _capturing;
        private float _countdown;
        private float _captureTime;
        private int _captureSamples;
        private float _sumLeftReach, _sumRightReach, _sumLeftDepth, _sumRightDepth;
        private Vector3 _sumHead;
        private Vector3 _startHead, _startLeft, _startRight;
        private Vector3 _referenceHeadLocal;
        private float _referenceLeftReach, _referenceRightReach, _referenceLeftDepth, _referenceRightDepth;
        private uint _lastCapturedLeft, _lastCapturedRight;
        private float _lastRadius = -1f;
        private float _nextUiTime;
        private bool _geometryWasValid;

        private struct Measurement
        {
            public bool available;
            public bool valid;
            public string reason;
            public float radius, depth, angle, reach;
        }

        private void Start()
        {
            if (placement == null || leftHand == null || rightHand == null || head == null ||
                placement.leftTarget == null || placement.rightTarget == null || lineMaterial == null)
            {
                Debug.LogError("RehabWall: faltan referencias. Usa Rehabilitacion VR > Crear escena de pared.", this);
                enabled = false;
                return;
            }
            if (leftHand.side != RehabTrackedHand.Side.Left || rightHand.side != RehabTrackedHand.Side.Right)
            {
                Debug.LogError("RehabWall: las referencias izquierda/derecha están invertidas.", this);
                enabled = false;
                return;
            }
            _leftRing = CreateLine(placement.leftTarget, "Circulo_I", true);
            _rightRing = CreateLine(placement.rightTarget, "Circulo_D", true);
            _leftArrow = CreateLine(placement.leftTarget, "Dedos_arriba_I", false);
            _rightArrow = CreateLine(placement.rightTarget, "Dedos_arriba_D", false);
            _leftNormal = CreateLine(transform, "Debug_normal_I", false);
            _rightNormal = CreateLine(transform, "Debug_normal_D", false);
            _leftNormal.useWorldSpace = _rightNormal.useWorldSpace = true;
            _leftArm = CreateArmLine("Brazo_I");
            _rightArm = CreateArmLine("Brazo_D");
            BuildGeometry();
        }

        private void OnDisable()
        {
            InvalidateSuccess();
            HideArmVisuals();
        }

        private void OnApplicationPause(bool paused)
        {
            _armVisualsPaused = paused;
            if (paused)
            {
                ResetCalibration();
                HideArmVisuals();
            }
        }

        private void OnApplicationFocus(bool focused)
        {
            _armVisualsFocused = focused;
            if (!focused)
            {
                ResetCalibration();
                HideArmVisuals();
            }
        }

        private void OnDestroy()
        {
            // Las líneas se crean en ejecución; no se dejan objetos de brazo huérfanos
            // si se elimina sólo este componente.
            if (_leftArm != null) Destroy(_leftArm.gameObject);
            if (_rightArm != null) Destroy(_rightArm.gameObject);
        }

        private void LateUpdate()
        {
            if (placement == null || leftHand == null || rightHand == null || head == null)
            {
                HideArmVisuals();
                return;
            }
            if (!string.IsNullOrEmpty(_sessionOutcome))
            {
                InvalidateSuccess();
                HideArmVisuals();
                Paint(unavailableColor, unavailableColor);
                StageMessage = _sessionOutcome;
                Ui(_sessionOutcome, "Ejercicio detenido. Abre el panel SRD para seleccionar otra sesión indicada en la tablet.");
                return;
            }
            if (_seenPlacementVersion != placement.PlacementVersion)
            {
                _seenPlacementVersion = placement.PlacementVersion;
                ResetCalibration();
            }
            if (!Mathf.Approximately(_lastRadius, placement.circleRadius)) BuildGeometry();
            ReadCommands();
            UpdateNormalVisuals();
            float dt = Mathf.Clamp(Time.unscaledDeltaTime, 0f, 0.05f);

            if (!placement.IsFixed)
            {
                InvalidateSuccess();
                Paint(previewColor, previewColor);
                StageMessage = placement.Message;
                Ui(StageMessage, "Mira una zona despejada. Pellizco derecho / gatillo: fijar.\nLos círculos sólo son una vista previa hasta confirmar.");
                return;
            }
            if (!placement.IsReady)
            {
                ResetCalibration();
                Paint(unavailableColor, unavailableColor);
                Ui("Seguimiento del espacio no disponible.", "No continúes hasta volver a localizar y confirmar la pared.");
                return;
            }

            Measurement left = Measure(leftHand, placement.leftTarget, _leftGate.Accepted, IsCalibrated, true);
            Measurement right = Measure(rightHand, placement.rightTarget, _rightGate.Accepted, IsCalibrated, false);
            if (left.available && right.available &&
                Vector3.Dot(rightHand.PalmPosition - leftHand.PalmPosition, placement.UserRight) < 0.10f)
            {
                left.valid = right.valid = false;
                left.reason = right.reason = "Manos cruzadas o demasiado juntas";
            }

            if (!IsCalibrated)
            {
                InvalidateSuccess();
                Paint(left.available ? preparingColor : unavailableColor, right.available ? preparingColor : unavailableColor);
                if (!_capturing)
                {
                    StageMessage = "Pared fijada. Pellizco derecho / gatillo para iniciar calibración.";
                    Ui(StageMessage, "La postura de referencia debe revisarse antes de usarla.\nExtiende cómodamente, sin forzar ni bloquear los codos.\nPellizco izquierdo 1.5 s / B: elegir otra pared.");
                    return;
                }
                if (_countdown > 0f)
                {
                    _countdown -= dt;
                    StageMessage = $"Prepara ambas palmas abiertas en los círculos: {Mathf.CeilToInt(_countdown)}";
                    Ui(StageMessage, "Acerca o apoya suavemente las manos; no empujes la pared.\nUsa la postura cómoda revisada para esta persona.");
                    return;
                }
                CaptureCalibration(left, right, dt);
                return;
            }

            float headDisplacement = Vector3.Distance(placement.targetsRoot.InverseTransformPoint(head.position), _referenceHeadLocal);
            if (headDisplacement > maxHeadDisplacement)
            {
                left.valid = right.valid = false;
                left.reason = right.reason = "Vuelve a la posición calibrada o recalibra";
            }
            bool leftOk = _leftGate.Step(left.valid, dt, stablePoseSeconds);
            bool rightOk = _rightGate.Step(right.valid, dt, stablePoseSeconds);
            bool both = leftOk && rightOk;
            if (both && !BothCorrect) onBothHandsCorrect?.Invoke();
            BothCorrect = both;
            Paint(PoseColor(left, leftOk), PoseColor(right, rightOk));
            StageMessage = both ? "Ambas manos coinciden con la referencia calibrada." : "Ajusta la postura según las indicaciones.";
            // Los centímetros y los grados por mano van al panel de muñeca, no aquí:
            // a quien está con los brazos en alto no le dicen nada y tapaban la
            // instrucción. La advertencia sobre la extensión estimada tampoco se
            // repite cada fotograma; es un límite del método y vive en el informe.
            _handDetail = $"I:{Describe(left, leftOk)}\nD: {Describe(right, rightOk)}";
            Ui(StageMessage, "Pellizco derecho: recalibrar.   Izquierdo 1.5 s / B: cambiar pared.");
        }

        private Measurement Measure(RehabTrackedHand hand, Transform target, bool accepted, bool calibrated, bool isLeft)
        {
            Measurement m = new Measurement { available = false, reason = hand.TrackingMessage };
            if (!hand.IsReliable) return m;
            m.available = true;
            Vector3 surfacePoint = target.position - target.forward * placement.visualWallOffset;
            m.radius = RehabWallMath.RadialDistance(hand.PalmPosition, surfacePoint, target.forward);
            m.depth = Vector3.Dot(hand.PalmPosition - surfacePoint, target.forward);
            m.angle = Vector3.Angle(hand.PalmNormal, -target.forward);
            m.reach = Vector3.Distance(EstimateShoulder(isLeft), hand.PalmPosition);
            float angleLimit = maxPalmAngle + (accepted ? angularExitMargin : 0f);
            float radialLimit = placement.circleRadius + (accepted ? centreExitMargin : 0f);
            if (!RehabWallMath.InsideSurfaceBand(m.depth, -behindWallTolerance, maximumPalmDepth))
                m.reason = m.depth < -behindWallTolerance ? "Palma detrás del plano; revisa el escaneo" : "Acerca suavemente la palma a la pared";
            else if (m.radius > radialLimit) m.reason = "Centra la palma en su círculo";
            else if (m.angle > angleLimit) m.reason = "Gira la palma hacia la pared";
            else if (requireFingersUp && Vector3.Angle(hand.FingerDirection, target.up) >
                maxFingersUpAngle + (accepted ? angularExitMargin : 0f)) m.reason = "Orienta los dedos hacia arriba";
            else if (requireOpenHand && !hand.FingerDataValid)
            {
                m.available = false;
                m.reason = "Dedos ocultos o baja fidelidad";
            }
            else if (requireOpenHand && !hand.IsOpen) m.reason = "Abre los dedos";
            else if (calibrated && Mathf.Abs(m.depth - (isLeft ? _referenceLeftDepth : _referenceRightDepth)) >
                calibratedDepthTolerance + (accepted ? 0.015f : 0f)) m.reason = "Ajusta la cercanía a la pared";
            else if (calibrated && m.reach < (isLeft ? _referenceLeftReach : _referenceRightReach) *
                (minimumReachRatio - (accepted ? reachExitMargin : 0f))) m.reason = "Recupera el alcance cómodo calibrado";
            else
            {
                m.valid = true;
                m.reason = "Posición válida";
            }
            return m;
        }

        private Vector3 EstimateShoulder(bool isLeft)
        {
            // La orientación se obtiene de la pared, no del giro del cuello.
            return head.position - Vector3.up * estimatedShoulderBelowEyes - placement.Normal * estimatedShoulderForward +
                placement.UserRight * (isLeft ? -estimatedShoulderHalfWidth : estimatedShoulderHalfWidth);
        }

        private void CaptureCalibration(Measurement left, Measurement right, float dt)
        {
            bool geometryGood = left.valid && right.valid;
            if (!geometryGood || left.reach < 0.20f || right.reach < 0.20f || left.reach > 1.1f || right.reach > 1.1f)
            {
                ClearCapture();
                string why = !left.valid ? "I: " + left.reason : !right.valid ? "D: " + right.reason : "Revisa la postura y los hombros estimados.";
                Ui("Calibración: coloca ambas manos y mantén la postura cómoda.", why + "\nNo hay captura mientras falte seguimiento o la pose sea incorrecta.");
                return;
            }
            Vector3 headLocal = placement.targetsRoot.InverseTransformPoint(head.position);
            Vector3 leftLocal = placement.targetsRoot.InverseTransformPoint(leftHand.PalmPosition);
            Vector3 rightLocal = placement.targetsRoot.InverseTransformPoint(rightHand.PalmPosition);
            if (!_geometryWasValid)
            {
                _startHead = headLocal; _startLeft = leftLocal; _startRight = rightLocal;
                _geometryWasValid = true;
            }
            if (Vector3.Distance(headLocal, _startHead) > maxCalibrationMovement ||
                Vector3.Distance(leftLocal, _startLeft) > maxCalibrationMovement ||
                Vector3.Distance(rightLocal, _startRight) > maxCalibrationMovement)
            {
                ClearCapture();
                Ui("Calibración: estabiliza la postura.", "La captura se reinició por movimiento; no necesitas alcanzar más lejos.");
                return;
            }
            // No contamos varias veces la misma muestra de manos.
            if (leftHand.SampleSequence != _lastCapturedLeft && rightHand.SampleSequence != _lastCapturedRight)
            {
                _lastCapturedLeft = leftHand.SampleSequence; _lastCapturedRight = rightHand.SampleSequence;
                _captureTime += dt; _captureSamples++;
                _sumLeftReach += left.reach; _sumRightReach += right.reach;
                _sumLeftDepth += left.depth; _sumRightDepth += right.depth; _sumHead += headLocal;
            }
            Ui($"Calibrando: {Mathf.Clamp01(_captureTime / calibrationHoldSeconds):P0}",
                "Mantén una postura cómoda, sin forzar ni empujar.\nLa referencia de alcance NO verifica por sí sola el ángulo de los codos.");
            if (_captureTime < calibrationHoldSeconds || _captureSamples < 20) return;
            _referenceLeftReach = _sumLeftReach / _captureSamples;
            _referenceRightReach = _sumRightReach / _captureSamples;
            _referenceLeftDepth = _sumLeftDepth / _captureSamples;
            _referenceRightDepth = _sumRightDepth / _captureSamples;
            _referenceHeadLocal = _sumHead / _captureSamples;
            IsCalibrated = true;
            _capturing = false;
            _leftGate.Reset(); _rightGate.Reset();
            Debug.Log($"RehabWall calibrado: alcance estimado I={_referenceLeftReach:F3}m D={_referenceRightReach:F3}m. No es una medición clínica del codo.", this);
        }

        [ContextMenu("Iniciar / repetir calibracion")]
        public void BeginCalibration()
        {
            if (!Application.isPlaying || placement == null || !placement.IsReady) return;
            ResetCalibration();
            _capturing = true;
            _countdown = calibrationCountdown;
        }

        private void ResetCalibration()
        {
            IsCalibrated = false;
            _capturing = false;
            _countdown = 0f;
            ClearCapture();
            InvalidateSuccess();
        }
        private void ClearCapture()
        {
            _captureTime = 0f; _captureSamples = 0;
            _sumLeftReach = _sumRightReach = _sumLeftDepth = _sumRightDepth = 0f;
            _sumHead = Vector3.zero;
            _geometryWasValid = false;
        }
        private void InvalidateSuccess() { BothCorrect = false; _leftGate.Reset(); _rightGate.Reset(); }

        private void ReadCommands()
        {
            InputDevice rightController = InputDevices.GetDeviceAtXRNode(XRNode.RightHand);
            bool trigger = rightController.TryGetFeatureValue(CommonUsages.triggerButton, out bool t) && t;
            bool secondary = rightController.TryGetFeatureValue(CommonUsages.secondaryButton, out bool b) && b;
            bool command = trigger && !_previousTrigger;
            bool reset = secondary && !_previousSecondary;
            _previousTrigger = trigger; _previousSecondary = secondary;
            if (rightHand.IsReliable && rightHand.PinchDistance > 0.045f) _confirmArmed = true;
            if (_confirmArmed && rightHand.IsPinching) { command = true; _confirmArmed = false; }
            if (leftHand.IsReliable && leftHand.PinchDistance > 0.045f) _resetArmed = true;
            if (_resetArmed && leftHand.IsPinching) _resetHold += Mathf.Clamp(Time.unscaledDeltaTime, 0f, 0.05f);
            else _resetHold = 0f;
            if (_resetHold >= 1.5f) { reset = true; _resetHold = 0f; _resetArmed = false; }
            if (reset) { placement.ResetPlacement(); ResetCalibration(); return; }
            if (!command) return;
            if (!placement.IsFixed) placement.ConfirmPlacement();
            else BeginCalibration();
        }

        private LineRenderer CreateLine(Transform parent, string name, bool loop)
        {
            var obj = new GameObject(name);
            obj.transform.SetParent(parent, false);
            var line = obj.AddComponent<LineRenderer>();
            line.sharedMaterial = lineMaterial;
            line.useWorldSpace = false;
            line.loop = loop;
            line.widthMultiplier = ringWidth;
            line.numCornerVertices = 3;
            line.numCapVertices = 3;
            line.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            line.receiveShadows = false;
            return line;
        }
        private LineRenderer CreateArmLine(string name)
        {
            // Usa el mismo material de los círculos, que ya admite sus colores.
            LineRenderer line = CreateLine(transform, name, false);
            line.useWorldSpace = true;
            line.positionCount = 3;
            line.widthMultiplier = Mathf.Max(0.002f, armLineWidth);
            line.numCornerVertices = 4;
            line.numCapVertices = 4;
            line.enabled = false;
            return line;
        }

        private void HideArmVisuals()
        {
            if (_leftArm != null) _leftArm.enabled = false;
            if (_rightArm != null) _rightArm.enabled = false;
        }

        private void UpdateArmVisuals(Color leftColor, Color rightColor)
        {
            // No dibujar con referencias de una pared antigua ni durante la pausa.
            // HasCandidate permite mostrar las guías mientras se previsualiza la pared.
            if (!showArmOutline || !isActiveAndEnabled || !_armVisualsFocused || _armVisualsPaused ||
                placement == null || !placement.isActiveAndEnabled || head == null ||
                lineMaterial == null ||
                (placement.IsFixed ? !placement.IsReady : !placement.HasCandidate))
            {
                HideArmVisuals();
                return;
            }

            DrawArmLine(_leftArm, leftHand, true, leftColor);
            DrawArmLine(_rightArm, rightHand, false, rightColor);
        }

        private void DrawArmLine(LineRenderer line, RehabTrackedHand hand, bool isLeft, Color color)
        {
            if (line == null) return;

            // Nunca conservar una guía congelada cuando se pierde la mano.
            if (hand == null || !hand.IsReliable)
            {
                line.enabled = false;
                return;
            }

            Vector3 shoulder = EstimateShoulder(isLeft);
            Vector3 end = useWristForArmEnd ? hand.WristPosition : hand.PalmPosition;
            Vector3 delta = end - shoulder;
            if (!RehabWallMath.IsFinite(shoulder) || !RehabWallMath.IsFinite(end) ||
                delta.sqrMagnitude < 0.000001f)
            {
                line.enabled = false;
                return;
            }

            // Ligera curvatura hacia abajo y hacia fuera, simétrica entre brazos.
            // Es un recurso visual, NO una posición estimada/medida del codo.
            float sideSign = isLeft ? -1f : 1f;
            Vector3 bend = Vector3.ProjectOnPlane(
                Vector3.down + placement.UserRight * (0.25f * sideSign), delta.normalized);
            if (bend.sqrMagnitude > 0.000001f) bend.Normalize();
            else bend = Vector3.zero;

            Vector3 mid = Vector3.Lerp(shoulder, end, 0.5f) +
                bend * Mathf.Clamp(armCurveAmount, 0f, 0.12f);
            if (!RehabWallMath.IsFinite(mid))
            {
                line.enabled = false;
                return;
            }

            // Ajustes puramente visuales; no se utilizan al validar/calibrar.
            line.sharedMaterial = lineMaterial;
            line.widthMultiplier = Mathf.Max(0.002f, armLineWidth);
            line.SetPosition(0, shoulder);
            line.SetPosition(1, mid);
            line.SetPosition(2, end);
            ColorLine(line, color);
            line.enabled = true;
        }

        private void BuildGeometry()
        {
            if (_leftRing == null || _rightRing == null) return;
            _lastRadius = placement.circleRadius;
            foreach (var ring in new[] { _leftRing, _rightRing })
            {
                ring.positionCount = 80;
                for (int i = 0; i < 80; i++)
                {
                    float a = i * Mathf.PI * 2f / 80f;
                    ring.SetPosition(i, new Vector3(Mathf.Cos(a), Mathf.Sin(a), 0f) * _lastRadius);
                }
            }
            foreach (var arrow in new[] { _leftArrow, _rightArrow })
            {
                float r = _lastRadius;
                arrow.positionCount = 5;
                arrow.SetPositions(new[] { new Vector3(0f, -r * 0.30f, 0f), new Vector3(0f, r * 0.42f, 0f),
                    new Vector3(-r * 0.18f, r * 0.18f, 0f), new Vector3(0f, r * 0.42f, 0f), new Vector3(r * 0.18f, r * 0.18f, 0f) });
                arrow.widthMultiplier = ringWidth * 0.65f;
            }
        }
        private Color PoseColor(Measurement m, bool accepted)
        {
            return !m.available ? unavailableColor : accepted ? validColor : m.valid ? preparingColor : invalidColor;
        }
        private static string Describe(Measurement m, bool accepted)
        {
            if (!m.available) return m.reason;
            string state = accepted ? "Válida" : m.valid ? "Estabilizando" : m.reason;
            return $"{state} | centro {m.radius * 100f:F0} cm, pared {m.depth * 100f:F0} cm, palma {m.angle:F0}°";
        }
        private static void ColorLine(LineRenderer line, Color color)
        {
            if (line != null) { line.startColor = color; line.endColor = color; }
        }
        private void Paint(Color left, Color right)
        {
            ColorLine(_leftRing, left); ColorLine(_leftArrow, left);
            ColorLine(_rightRing, right); ColorLine(_rightArrow, right);
            // Un único punto de actualización mantiene brazo y círculo del mismo color
            // en vista previa, calibración, estabilización y ejercicio válido/inválido.
            UpdateArmVisuals(left, right);
        }
        private void UpdateNormalVisuals()
        {
            if (_leftNormal == null || _rightNormal == null) return;
            DrawNormal(_leftNormal, leftHand); DrawNormal(_rightNormal, rightHand);
        }
        private void DrawNormal(LineRenderer line, RehabTrackedHand hand)
        {
            line.enabled = showPalmNormalDebug && hand.IsReliable;
            if (!line.enabled) return;
            line.positionCount = 2;
            line.SetPosition(0, hand.PalmPosition);
            line.SetPosition(1, hand.PalmPosition + hand.PalmNormal * 0.10f);
            ColorLine(line, previewColor);
        }
        private void Ui(string title, string detail)
        {
            StageMessage = title;
            if (Time.realtimeSinceStartup < _nextUiTime) return;
            _nextUiTime = Time.realtimeSinceStartup + 0.10f;
            if (statusText != null) statusText.text = title;
            if (detailText != null) detailText.text = detail;
        }
    }
}
