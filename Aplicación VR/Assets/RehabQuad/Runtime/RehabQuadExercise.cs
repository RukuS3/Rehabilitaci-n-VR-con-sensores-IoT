// RehabQuadExercise - prototipo de estabilización escapular en cuadrupedia.
// Fase 1: marcas en el suelo para las manos. Fase 2: alcance con un brazo.
// Todo el feedback del paciente se dibuja en el suelo para mantener el cuello neutro.
// El hombro es una estimación (vertical sobre la marca); la escápula no se mide aquí:
// eso corresponde al IMU 1. Las tolerancias son técnicas, no una prescripción.
using System;
using System.IO;
using System.Text;
using RehabWall;
using TMPro;
using UnityEngine;
using UnityEngine.Events;
using UnityEngine.XR.Hands;

namespace RehabQuad
{
    [DefaultExecutionOrder(200)]
    [DisallowMultipleComponent]
    public sealed class RehabQuadExercise : RehabExercise
    {
        public enum Phase { Preview, PlaceHands, Ready, Lifting, Lowering, Done }
        public enum Movement { Lateral, Forward }

        // head, leftHand y rightHand están en RehabExercise.
        [Header("Referencias")]
        [Tooltip("TrackingSpace del OVRCameraRig. Con origen FloorLevel, su altura es el suelo inicial.")]
        public Transform trackingSpace;
        public Material lineMaterial;
        [Tooltip("Opcional: fuente externa del ángulo (IMU del brazo). Vacío = seguimiento de manos.")]
        public RehabQuadArmSource armSource;

        [Header("Fase 1 - marcas de manos")]
        [Tooltip("Distancia hacia delante desde la cabeza (de rodillas erguido) hasta la línea de manos.")]
        public float markerForward = 0.45f;
        [Tooltip("Distancia entre centros de las marcas (≈ ancho de hombros).")]
        public float markerSeparation = 0.38f;
        public float markerRadius = 0.09f;
        public float palmCentreTolerance = 0.08f;
        public float palmMaxHeightUncalibrated = 0.12f;
        public float palmMaxHeightCalibrated = 0.06f;
        [Range(10f, 90f)] public float palmDownMaxAngle = 50f;
        public float placeHoldSeconds = 1f;
        public float palmThickness = 0.015f;
        public float pinchHoldSeconds = 0.3f;
        public float resetPinchSeconds = 1.5f;

        [Header("Pellizco")]
        [Tooltip("Fuerza del pellizco del sistema (Meta Hand Tracking Aim) para empezar a contar.")]
        [Range(0.3f, 1f)] public float pinchOnStrength = 0.75f;
        [Tooltip("Por debajo de esta fuerza se considera soltado (histéresis).")]
        [Range(0.1f, 0.9f)] public float pinchOffStrength = 0.45f;
        [Tooltip("Respaldo si el sistema no da fuerza: distancia pulgar-índice para empezar / soltar.")]
        public float pinchOnDistance = 0.035f;
        public float pinchOffDistance = 0.055f;
        [Tooltip("Cortes breves del seguimiento que no interrumpen el pellizco.")]
        public float pinchGapTolerance = 0.2f;

        [Header("Fase 2 - alcance")]
        public Movement movement = Movement.Lateral;
        [Range(30f, 180f)] public float targetElevation = 90f;
        [Range(3f, 30f)] public float targetTolerance = 15f;
        [Range(10f, 90f)] public float maxPlaneDeviation = 45f;
        public float liftStartElevation = 25f;
        public float holdSeconds = 1f;
        [Tooltip("Con 'Solo por tiempo': repeticiones seguidas con un brazo antes de cambiar al otro. " +
                 "Sin esa opción: repeticiones por brazo para terminar la serie.")]
        [Min(1)] public int repsPerSide = 5;
        [Tooltip("La serie la marca el tiempo del servidor: no se muestran repeticiones como meta y el " +
                 "ejercicio no termina por repeticiones (alterna de brazo cada 'Reps Per Side').")]
        public bool timeBasedOnly = true;
        public bool startWithRight = true;
        [Tooltip("Altura del hombro respecto de los ojos en cuadrupedia neutra.")]
        public float shoulderAboveEyes = 0f;
        [Range(0.5f, 1f)] public float minExtensionRatio = 0.7f;

        [Header("Compensación (estimada con el visor)")]
        [Tooltip("Desplazamiento máximo de la cabeza durante el alcance: proxy de tronco.")]
        public float maxHeadDrift = 0.1f;
        [Tooltip("Ángulo máximo entre la mirada y el suelo antes de avisar.")]
        public float maxFaceLiftAngle = 60f;
        public bool pauseHoldOnCompensation = true;
        [Tooltip("En cuadrupedia la mano que sube sale de la vista del visor cerca de la meta. Si se la vio " +
                 "llegar a 'Infer Min Elevation' y luego se pierde, se sigue contando el tiempo mantenido. El " +
                 "ángulo no se inventa: queda como no medido (arm_tracked=false, ángulo null).")]
        public bool inferWhenOutOfView = true;
        [Range(30f, 120f)] public float inferMinElevation = 50f;
        [Tooltip("Salidas de la franja más cortas que esto (temblor del seguimiento) no reinician el tiempo mantenido.")]
        [Range(0f, 1f)] public float targetGraceSeconds = 0.3f;

        [Header("Visual en el suelo")]
        public float gaugeForward = 0.22f;
        public float gaugeRadius = 0.16f;
        public float lineWidth = 0.008f;
        public Color previewColor = new Color(0.25f, 0.75f, 1f);
        public Color waitingColor = new Color(1f, 0.65f, 0.05f);
        public Color okColor = new Color(0.10f, 1f, 0.35f);
        public Color wrongColor = new Color(1f, 0.25f, 0.20f);
        public Color idleColor = new Color(0.6f, 0.6f, 0.6f);

        [Header("Panel de depuración (operador)")]
        public bool showDebugHud = true;
        public TextMeshProUGUI debugText;

        [Header("Simulación (sólo para probar en el Editor)")]
        public bool simulate;
        public Vector3 simHeadPosition = new Vector3(0f, 1.25f, 0f);
        public Vector3 simHeadEuler = new Vector3(15f, 0f, 0f);
        public Vector3 simLeftPalm = new Vector3(-0.3f, 0.8f, 0.2f);
        public Vector3 simRightPalm = new Vector3(0.3f, 0.8f, 0.2f);
        public bool simLeftTracked = true;
        public bool simRightTracked = true;
        public bool simPinch;

        [Header("Conexión SRD")]
        [Tooltip("Sensor SRD del registro 1 Hz (apoyo estable sin compensar). Lo crea el equipo en el ejercicio de cuadrupedia.")]
        public string sampleSensorName = "Apoyo correcto";
        [Tooltip("Se emite al completar cada repetición válida.")]
        public UnityEvent onRepetition = new UnityEvent();

        [Header("Registro")]
        public bool writeCsv = true;

        // ---- Estado público (lectura) ----
        public Phase CurrentPhase { get; private set; } = Phase.Preview;
        public bool LiftingLeft { get; private set; }
        /// <summary>Repeticiones contadas con la mano fuera de la vista (ángulo no medido).</summary>
        public int InferredReps { get; private set; }
        /// <summary>La última repetición se contó con la mano fuera de la vista.</summary>
        public bool LastRepInferred { get; private set; }
        public float Elevation { get; private set; }
        public bool ArmTracked { get; private set; }
        public float HeadDrift { get; private set; }
        public float FaceLiftAngle { get; private set; }
        public string Status { get; private set; } = "";
        public int RepsLeft => _reps[0];
        public int RepsRight => _reps[1];
        public float TrackingCoverage => _liftFrames == 0 ? 0f : (float)_liftTrackedFrames / _liftFrames;
        // Un ciclo identifica el conjunto de contadores desde el último reinicio.
        public string MeasurementCycleId { get; private set; } = Guid.NewGuid().ToString();
        public string AngleMeasurementSource => armSource != null && armSource.isActiveAndEnabled
            ? armSource.MeasurementSource : "hand_tracking";
        public string TelemetryStatus { get; set; } = "";
        public string CsvPath { get; private set; } = "";

        // ---- Contrato con SRD (RehabExercise) ----
        private bool Measuring => CurrentPhase == Phase.Ready || CurrentPhase == Phase.Lifting || CurrentPhase == Phase.Lowering;
        public override bool IsReadyToMeasure => Measuring && string.IsNullOrEmpty(_sessionOutcome);
        /// <summary>
        /// Apoyo en su marca y, mientras se levanta el brazo, sin compensar. Es lo que
        /// la cuadrupedia pide en cada instante; la altura del brazo es la meta de la
        /// repetición, no la postura.
        /// </summary>
        public override bool PostureCorrect =>
            Measuring && _supportOk && !(CurrentPhase == Phase.Lifting && _compensating);
        /// <summary>
        /// Basta con la mano de apoyo: la que se levanta puede salir de la vista del
        /// visor, y eso no debe contar como pérdida de postura.
        /// </summary>
        public override bool TrackingReliable
        {
            get
            {
                if (simulate) return LiftingLeft ? simRightTracked : simLeftTracked;
                var support = LiftingLeft ? rightHand : leftHand;
                return support != null && support.IsReliable;
            }
        }
        public override bool NeedsRepositionBeforeAchievement => false;
        public override UnityEvent AchievementEvent => onRepetition ?? (onRepetition = new UnityEvent());
        public override GameObject Hud => debugText != null && debugText.canvas != null ? debugText.canvas.gameObject : null;
        public override string SampleSensorName => sampleSensorName;
        // El ultrasónico (cm) de la Raspberry debe estar presente antes de cada serie.
        // armSource no cambia: el ángulo sigue saliendo de las manos o del IMU.
        public override bool RequiresSensorPresence => true;
        public override string HandDetail =>
            "Fase " + CurrentPhase + " | brazo " + (LiftingLeft ? "I" : "D") +
            " | elev " + (ArmTracked ? Elevation.ToString("0") + "°" : "sin ver") +
            "\nApoyo " + (_supportOk ? "ok" : "fuera") + (_compensating ? " | compensa: " + _compReason : "") +
            " | reps I " + _reps[0] + " / D " + _reps[1] + " (estimadas " + InferredReps + ")" +
            (string.IsNullOrEmpty(TelemetryStatus) ? "" : "\nRegistro: " + TelemetryStatus);

        private string _sessionOutcome;
        public override void SetSessionOutcome(string message)
        {
            if (_sessionOutcome == message) return;
            _sessionOutcome = message;
            // Al cerrar la sesión se detiene; al quitar el cierre se empieza de cero.
            if (string.IsNullOrEmpty(message)) ResetAll();
        }

        public override bool TryGetHudAnchor(HudSlot slot, float preferredHeight, out Vector3 position, out Vector3 up)
        {
            // En el suelo, el paciente mira hacia abajo con el cuello neutro. El ritmo va
            // entre las manos y un poco hacia atrás, bajo la cara, donde no tapa el dial
            // ni el texto. La insignia del operador no se ancla: sigue la mirada.
            up = _forward;
            position = Vector3.zero;
            if (slot != HudSlot.Ritmo || CurrentPhase == Phase.Preview) return false;
            position = (_markerL + _markerR) * 0.5f - _forward * 0.12f + Vector3.up * 0.01f;
            return true;
        }

        public override void SetSelected(bool selected)
        {
            // Objeto propio: se apaga entero, con las cintas del suelo. El HUD del
            // operador cuelga de la cámara, así que se apaga aparte.
            gameObject.SetActive(selected);
            var hud = Hud;
            if (hud != null) hud.SetActive(selected && showDebugHud);
        }

        private struct HandSample { public bool tracked; public Vector3 palm; public Vector3 normal; public bool pinch; }

        private readonly int[] _reps = new int[2];
        private int _sideReps; // repeticiones desde el último cambio de brazo (solo por tiempo)
        private Vector3 _markerL, _markerR, _forward = Vector3.forward, _right = Vector3.right;
        private float _floorY;
        private bool _floorCalibrated;
        private float _shoulderHeight = 0.6f, _armLength = 0.6f;
        private Vector3 _refHead;
        private float _pinchTimer, _resetTimer, _placeTimer, _hold;
        private bool _requireRelease;
        private bool _compensating, _supportOk;
        private float _planeDev, _extension = 1f;
        // Última vez que se vio el brazo en esta subida: si iba bien y cerca de la meta.
        private bool _seenNearTarget;
        private float _outOfTarget;
        private int _liftFrames, _liftTrackedFrames;
        private float _nextCompSound, _nextCsv;
        private string _compReason = "";
        private readonly bool[] _pinchRaw = new bool[2];
        private readonly float[] _pinchLastSeen = { -10f, -10f };
        private readonly float[] _pinchStrength = new float[2];
        private readonly string[] _pinchSource = { "-", "-" };

        // Visuales
        private Transform _floorRoot;
        private LineRenderer _ringL, _ringR, _arc, _band, _needle, _holdRing;
        private RectTransform _floorCanvas;
        private TextMeshProUGUI _floorText;
        private AudioSource _audio;
        private AudioClip _repClip, _compClip;
        private StreamWriter _csv;

        private void Start()
        {
            if (head == null || leftHand == null || rightHand == null || lineMaterial == null)
            {
                Debug.LogError("RehabQuad: faltan referencias. Usa Rehabilitacion VR > Cuadrupedia > Crear escena.", this);
                enabled = false;
                return;
            }
            LiftingLeft = !startWithRight;
            BuildVisuals();
            BuildAudio();
            if (debugText != null) debugText.transform.parent.gameObject.SetActive(showDebugHud);
            _started = true;
            OpenCsv();
        }

        private bool _started;
        // El panel SRD apaga el componente mientras está abierto: al volver, un CSV nuevo.
        private void OnEnable() { if (_started && _csv == null) OpenCsv(); }
        private void OnDisable() { CloseCsv(); }

        [ContextMenu("Reiniciar ejercicio")]
        public void ResetAll()
        {
            MeasurementCycleId = Guid.NewGuid().ToString();
            CurrentPhase = Phase.Preview;
            _reps[0] = _reps[1] = 0;
            _sideReps = 0;
            InferredReps = 0; LastRepInferred = false; _seenNearTarget = false;
            LiftingLeft = !startWithRight;
            _pinchTimer = _resetTimer = _placeTimer = _hold = 0f;
            _floorCalibrated = false;
            _liftFrames = _liftTrackedFrames = 0;
            _requireRelease = true;
        }

        [ContextMenu("Fijar marcas aquí")]
        public void FixMarkers()
        {
            if (CurrentPhase != Phase.Preview) return;
            CurrentPhase = Phase.PlaceHands;
            _placeTimer = 0f;
            _requireRelease = true;
        }

        private void Update()
        {
            float dt = Time.deltaTime;
            Pose h = HeadPose();
            HandSample l = Sample(leftHand, true);
            HandSample r = Sample(rightHand, false);
            if (!_floorCalibrated) _floorY = trackingSpace != null ? trackingSpace.position.y : 0f;

            if (_requireRelease && !l.pinch && !r.pinch) _requireRelease = false;
            if (CurrentPhase != Phase.Preview && !_requireRelease && l.pinch && r.pinch)
            {
                _resetTimer += dt;
                if (_resetTimer >= resetPinchSeconds) { _resetTimer = 0f; ResetAll(); }
            }
            else _resetTimer = 0f;

            FaceLiftAngle = RehabQuadMath.FaceLift(h.rotation);

            if (!string.IsNullOrEmpty(_sessionOutcome))
            {
                // Sesión cerrada desde la tablet: se muestra y no se cuenta nada más.
                Status = _sessionOutcome;
                UpdateVisuals(l, r);
                UpdateDebug(l, r);
                return;
            }

            switch (CurrentPhase)
            {
                case Phase.Preview: StepPreview(h, l, r, dt); break;
                case Phase.PlaceHands: StepPlaceHands(h, l, r, dt); break;
                case Phase.Ready: StepReady(h, l, r); break;
                case Phase.Lifting: StepLifting(h, l, r, dt); break;
                case Phase.Lowering: StepLowering(l, r); break;
                case Phase.Done:
                    Status = "Serie completa. Pellizca con las dos manos para repetir.";
                    break;
            }

            UpdateVisuals(l, r);
            UpdateDebug(l, r);
            WriteCsv();
        }

        // ---------------- Fases ----------------

        private void StepPreview(Pose h, HandSample l, HandSample r, float dt)
        {
            _forward = RehabQuadMath.BodyForward(h.rotation);
            _right = Vector3.Cross(Vector3.up, _forward).normalized;
            Vector3 headFloor = new Vector3(h.position.x, _floorY, h.position.z);
            Vector3 line = headFloor + _forward * markerForward;
            _markerL = line - _right * (markerSeparation * 0.5f);
            _markerR = line + _right * (markerSeparation * 0.5f);
            Status = _pinchTimer > 0f ? "Mantén el pellizco..." :
                "De rodillas y erguido, mirando al frente.\nPellizca para fijar las marcas.";

            if (!_requireRelease && (l.pinch || r.pinch))
            {
                _pinchTimer += dt;
                if (_pinchTimer >= pinchHoldSeconds) { _pinchTimer = 0f; FixMarkers(); }
            }
            else _pinchTimer = 0f;
        }

        private void StepPlaceHands(Pose h, HandSample l, HandSample r, float dt)
        {
            bool lOk = PalmOnMarker(l, _markerL), rOk = PalmOnMarker(r, _markerR);
            if (lOk && rOk)
            {
                _placeTimer += dt;
                Status = "Mantén la posición...";
                if (_placeTimer >= placeHoldSeconds) Calibrate(h, l, r);
            }
            else
            {
                _placeTimer = 0f;
                Status = !lOk && !rOk ? "Apoya las dos palmas en las marcas." :
                    !lOk ? "Apoya la palma izquierda en su marca." : "Apoya la palma derecha en su marca.";
            }
        }

        private void Calibrate(Pose h, HandSample l, HandSample r)
        {
            if (!_floorCalibrated)
            {
                _floorY = (l.palm.y + r.palm.y) * 0.5f - palmThickness;
                _floorCalibrated = true;
            }
            _markerL.y = _markerR.y = _floorY;
            _shoulderHeight = Mathf.Max(0.3f, h.position.y - _floorY + shoulderAboveEyes);
            _armLength = Mathf.Max(0.3f, _shoulderHeight - palmThickness);
            _refHead = h.position;
            _supportOk = true; // ambas palmas acaban de confirmar la calibración
            ArmTracked = false; // el ángulo se actualiza en StepReady
            CurrentPhase = Phase.Ready;
        }

        private void StepReady(Pose h, HandSample l, HandSample r)
        {
            HandSample support = LiftingLeft ? r : l;
            HandSample lift = LiftingLeft ? l : r;
            _supportOk = PalmOnMarker(support, LiftingLeft ? _markerR : _markerL);
            bool liftDown = PalmOnMarker(lift, LiftingLeft ? _markerL : _markerR);
            if (_supportOk && liftDown) _refHead = h.position; // referencia en reposo

            ArmTracked = TryElevation(LiftingLeft, lift, out float elev);
            Elevation = ArmTracked ? elev : 0f;
            _hold = 0f;
            string side = LiftingLeft ? "izquierdo" : "derecho";
            string dir = movement == Movement.Lateral ? "hacia el costado" : "hacia delante";
            Status = !_supportOk ? "Mantén la otra mano en su marca." :
                "Levanta el brazo " + side + " " + dir + " hasta la franja verde.";

            if (ArmTracked && Elevation >= liftStartElevation && _supportOk)
            {
                CurrentPhase = Phase.Lifting;
                _compensating = false;
                _seenNearTarget = false;
                _outOfTarget = 0f;
            }
        }

        private void StepLifting(Pose h, HandSample l, HandSample r, float dt)
        {
            HandSample support = LiftingLeft ? r : l;
            HandSample lift = LiftingLeft ? l : r;
            _supportOk = PalmOnMarker(support, LiftingLeft ? _markerR : _markerL);
            HeadDrift = Vector3.Distance(h.position, _refHead);

            _liftFrames++;
            ArmTracked = TryElevation(LiftingLeft, lift, out float elev);
            if (ArmTracked) { _liftTrackedFrames++; Elevation = elev; }

            bool wasComp = _compensating;
            _compReason = !_supportOk ? "La mano de apoyo se movió." :
                HeadDrift > maxHeadDrift ? "El tronco se mueve: quédate estable." :
                FaceLiftAngle > maxFaceLiftAngle ? "Mantén la mirada al suelo." : "";
            _compensating = _compReason.Length > 0;
            if (_compensating && !wasComp && Time.time >= _nextCompSound)
            {
                _audio.PlayOneShot(_compClip);
                _nextCompSound = Time.time + 1.5f;
            }

            if (!ArmTracked)
            {
                if (!inferWhenOutOfView || !_seenNearTarget)
                {
                    // Se perdió lejos de la meta: no se sabe dónde está; ni avanza ni reinicia.
                    Status = "No veo tu mano. Sube el brazo despacio\nhasta la altura del hombro.";
                    return;
                }
                // Se la vio llegar cerca de la meta y salió de la vista: sigue arriba. Cuenta
                // el tiempo mantenido, pero el ángulo queda como no medido (no se inventa).
                if (!(pauseHoldOnCompensation && _compensating)) _hold += dt;
                Status = _compensating ? _compReason : "¡Ahí! Mantén el brazo arriba.";
                if (_hold >= holdSeconds) CountRepetition(true);
                return;
            }

            // Basta con verla subir hasta inferMinElevation: cerca de la franja la mano casi
            // siempre sale de la vista. Si se la ve bajar claramente, deja de valer.
            if (Elevation >= inferMinElevation) _seenNearTarget = true;
            else if (Elevation < inferMinElevation - 15f) _seenNearTarget = false;
            bool inTarget = Mathf.Abs(Elevation - targetElevation) <= targetTolerance &&
                _planeDev <= maxPlaneDeviation && _extension >= minExtensionRatio;
            if (inTarget)
            {
                _outOfTarget = 0f;
                if (!(pauseHoldOnCompensation && _compensating)) _hold += dt;
            }
            else if ((_outOfTarget += dt) > targetGraceSeconds) _hold = 0f; // temblores breves no reinician

            if (_compensating) Status = _compReason;
            else if (_extension < minExtensionRatio) Status = "Estira el codo.";
            else if (_planeDev > maxPlaneDeviation)
                Status = movement == Movement.Lateral ? "Lleva el brazo más al costado." : "Lleva el brazo más al frente.";
            else if (Elevation < targetElevation - targetTolerance) Status = "Sube un poco más.";
            else if (Elevation > targetElevation + targetTolerance) Status = "Baja un poco.";
            else Status = "¡Ahí! Mantén.";

            if (_hold >= holdSeconds) CountRepetition(false);
            else if (Elevation < liftStartElevation * 0.6f)
            {
                _hold = 0f;
                CurrentPhase = Phase.Ready; // intento abortado
            }
        }

        private void CountRepetition(bool inferred)
        {
            _reps[LiftingLeft ? 0 : 1]++;
            LastRepInferred = inferred;
            if (inferred) InferredReps++;
            _audio.PlayOneShot(_repClip);
            _hold = 0f;
            _seenNearTarget = false;
            CurrentPhase = Phase.Lowering;
            // Después de cambiar de fase: quien escuche ya lee el estado nuevo.
            onRepetition?.Invoke();
        }

        private void StepLowering(HandSample l, HandSample r)
        {
            HandSample lift = LiftingLeft ? l : r;
            // Actualizar también al bajar: no reenviar el ángulo antiguo del alcance.
            ArmTracked = TryElevation(LiftingLeft, lift, out float currentElevation);
            if (ArmTracked) Elevation = currentElevation;
            HandSample support = LiftingLeft ? r : l;
            _supportOk = PalmOnMarker(support, LiftingLeft ? _markerR : _markerL);
            Status = "Bien. Baja la mano a su marca.";
            bool back = PalmOnMarker(lift, LiftingLeft ? _markerL : _markerR);
            if (!back && armSource != null && armSource.isActiveAndEnabled &&
                armSource.TryGetElevation(LiftingLeft, out float e)) back = e < 15f;
            if (!back) return;

            if (timeBasedOnly)
            {
                // Solo por tiempo: nunca termina por repeticiones; alterna de brazo y sigue
                // hasta que el servidor cierre la serie (descanso) o la sesión.
                if (++_sideReps >= repsPerSide)
                {
                    _sideReps = 0;
                    LiftingLeft = !LiftingLeft;
                    ArmTracked = false; // no atribuir el ángulo anterior al otro brazo
                }
                CurrentPhase = Phase.Ready;
                return;
            }
            int done = _reps[LiftingLeft ? 0 : 1];
            if (done >= repsPerSide)
            {
                int other = _reps[LiftingLeft ? 1 : 0];
                if (other >= repsPerSide) { CurrentPhase = Phase.Done; return; }
                LiftingLeft = !LiftingLeft;
                ArmTracked = false; // no atribuir el ángulo anterior al otro brazo
            }
            CurrentPhase = Phase.Ready;
        }

        // ---------------- Medición ----------------

        private bool PalmOnMarker(HandSample s, Vector3 marker)
        {
            if (!s.tracked) return false;
            float height = s.palm.y - _floorY;
            float maxH = _floorCalibrated ? palmMaxHeightCalibrated : palmMaxHeightUncalibrated;
            return RehabQuadMath.HorizontalDistance(s.palm, marker) <= palmCentreTolerance &&
                height <= maxH && height >= -0.08f &&
                Vector3.Angle(s.normal, Vector3.down) <= palmDownMaxAngle;
        }

        private bool TryElevation(bool left, HandSample s, out float elevation)
        {
            if (armSource != null && armSource.isActiveAndEnabled)
            {
                _planeDev = 0f; _extension = 1f;
                return armSource.TryGetElevation(left, out elevation);
            }
            elevation = 0f;
            if (!s.tracked) return false;
            Vector3 shoulder = (left ? _markerL : _markerR) + Vector3.up * _shoulderHeight;
            Vector3 expected = movement == Movement.Lateral ? (left ? -_right : _right) : _forward;
            elevation = RehabQuadMath.Elevation(shoulder, s.palm);
            _planeDev = RehabQuadMath.PlaneDeviation(shoulder, s.palm, expected);
            _extension = Vector3.Distance(shoulder, s.palm) / _armLength;
            return true;
        }

        private Pose HeadPose()
        {
            return simulate ? new Pose(simHeadPosition, Quaternion.Euler(simHeadEuler))
                : new Pose(head.position, head.rotation);
        }

        private HandSample Sample(RehabTrackedHand hand, bool left)
        {
            if (simulate)
                return new HandSample
                {
                    tracked = left ? simLeftTracked : simRightTracked,
                    palm = left ? simLeftPalm : simRightPalm,
                    normal = Vector3.down,
                    pinch = simPinch
                };
            bool pinch = Pinch(left, hand);
            if (hand == null || !hand.IsReliable) return new HandSample { pinch = pinch };
            return new HandSample { tracked = true, palm = hand.PalmPosition, normal = hand.PalmNormal, pinch = pinch };
        }

        /// <summary>
        /// Pellizco con el gesto del sistema (el mismo del menú del Quest) y, si no está
        /// disponible, con la distancia pulgar-índice. Histéresis y tolerancia a cortes breves.
        /// </summary>
        private bool Pinch(bool left, RehabTrackedHand hand)
        {
            int i = left ? 0 : 1;
            MetaAimHand aim = left ? MetaAimHand.left : MetaAimHand.right;
            bool known = true, raw;
            if (aim != null && aim.added && (aim.aimFlags.ReadValue() & (int)MetaAimFlags.Computed) != 0)
            {
                float s = aim.pinchStrengthIndex.ReadValue();
                _pinchStrength[i] = s;
                _pinchSource[i] = "sistema";
                raw = _pinchRaw[i] ? s >= pinchOffStrength : s >= pinchOnStrength;
            }
            else if (hand != null && hand.HasFreshPose && !float.IsInfinity(hand.PinchDistance))
            {
                float d = hand.PinchDistance;
                _pinchStrength[i] = Mathf.Clamp01(1f - (d - 0.01f) / 0.06f);
                _pinchSource[i] = "distancia";
                raw = _pinchRaw[i] ? d <= pinchOffDistance : d <= pinchOnDistance;
            }
            else
            {
                // Puntas ocultas o sin datos: no se decide nada, decide la tolerancia a cortes.
                known = false;
                raw = false;
                _pinchSource[i] = "-";
            }
            if (known) _pinchRaw[i] = raw;
            if (known && raw) _pinchLastSeen[i] = Time.time;
            return Time.time - _pinchLastSeen[i] <= pinchGapTolerance;
        }

        // ---------------- Visuales ----------------

        private void BuildVisuals()
        {
            _floorRoot = new GameObject("RehabQuad_Suelo").transform;
            _floorRoot.SetParent(transform, false);
            _floorRoot.rotation = Quaternion.Euler(90f, 0f, 0f); // TransformZ hacia abajo: cintas planas en el suelo
            _ringL = NewLine("Marca_I", true, 64);
            _ringR = NewLine("Marca_D", true, 64);
            _arc = NewLine("Dial", false, 49);
            _band = NewLine("Franja_objetivo", false, 17);
            _needle = NewLine("Aguja", false, 2);
            _holdRing = NewLine("Mantener", false, 49);
            _band.widthMultiplier = lineWidth * 3.5f;
            _needle.widthMultiplier = lineWidth * 1.6f;
            _holdRing.widthMultiplier = lineWidth * 2.5f;

            var canvasGo = new GameObject("Texto_suelo", typeof(RectTransform), typeof(Canvas));
            _floorCanvas = canvasGo.GetComponent<RectTransform>();
            _floorCanvas.SetParent(transform, false);
            _floorCanvas.sizeDelta = new Vector2(520f, 160f);
            _floorCanvas.localScale = Vector3.one * 0.001f;
            canvasGo.GetComponent<Canvas>().renderMode = RenderMode.WorldSpace;
            var textGo = new GameObject("Texto", typeof(RectTransform), typeof(TextMeshProUGUI));
            textGo.transform.SetParent(_floorCanvas, false);
            var tr = textGo.GetComponent<RectTransform>();
            tr.anchorMin = Vector2.zero; tr.anchorMax = Vector2.one; tr.offsetMin = tr.offsetMax = Vector2.zero;
            _floorText = textGo.GetComponent<TextMeshProUGUI>();
            if (TMP_Settings.defaultFontAsset != null) _floorText.font = TMP_Settings.defaultFontAsset;
            _floorText.fontSize = 30f;
            _floorText.alignment = TextAlignmentOptions.Center;
            _floorText.raycastTarget = false;
            _floorText.color = Color.white;
        }

        private LineRenderer NewLine(string name, bool loop, int points)
        {
            var go = new GameObject(name);
            go.transform.SetParent(_floorRoot, false);
            var line = go.AddComponent<LineRenderer>();
            line.useWorldSpace = true;
            line.alignment = LineAlignment.TransformZ;
            line.loop = loop;
            line.positionCount = points;
            line.widthMultiplier = lineWidth;
            line.sharedMaterial = lineMaterial;
            line.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            line.receiveShadows = false;
            line.numCapVertices = 2;
            return line;
        }

        private void UpdateVisuals(HandSample l, HandSample r)
        {
            const float lift = 0.004f; // evita parpadeo con el suelo real
            bool preview = CurrentPhase == Phase.Preview;
            bool exercising = CurrentPhase == Phase.Ready || CurrentPhase == Phase.Lifting ||
                CurrentPhase == Phase.Lowering;

            Color cl, cr;
            if (preview) cl = cr = previewColor;
            else if (CurrentPhase == Phase.PlaceHands)
            {
                cl = PalmOnMarker(l, _markerL) ? okColor : waitingColor;
                cr = PalmOnMarker(r, _markerR) ? okColor : waitingColor;
            }
            else if (exercising)
            {
                // La marca del brazo que se levanta queda tenue; la de apoyo dice si está bien.
                Color support = _supportOk ? okColor : wrongColor;
                cl = LiftingLeft ? idleColor : support;
                cr = LiftingLeft ? support : idleColor;
            }
            else cl = cr = okColor;
            Circle(_ringL, _markerL + Vector3.up * lift, markerRadius, cl);
            Circle(_ringR, _markerR + Vector3.up * lift, markerRadius, cr);

            // Dial: 0° apunta hacia el paciente (brazo colgando), 90° hacia el lado del brazo
            // que se levanta, 180° hacia delante.
            bool showGauge = exercising || CurrentPhase == Phase.Done;
            _arc.enabled = _band.enabled = _needle.enabled = _holdRing.enabled = showGauge;
            if (preview && _pinchTimer > 0f)
            {
                // Progreso del pellizco para fijar las marcas, entre las dos marcas.
                _holdRing.enabled = true;
                Vector3 mid = (_markerL + _markerR) * 0.5f + Vector3.up * lift;
                ArcLine(_holdRing, mid, markerRadius * 0.6f, _forward, _right, 0f,
                    360f * Mathf.Clamp01(_pinchTimer / pinchHoldSeconds), previewColor);
            }
            Vector3 centre = (_markerL + _markerR) * 0.5f + _forward * gaugeForward + Vector3.up * lift;
            Vector3 zero = -_forward;
            Vector3 ninety = LiftingLeft ? -_right : _right;
            if (showGauge)
            {
                ArcLine(_arc, centre, gaugeRadius, zero, ninety, 0f, 180f, new Color(1f, 1f, 1f, 0.55f));
                Color bandColor = _hold > 0f ? okColor : new Color(okColor.r, okColor.g, okColor.b, 0.6f);
                ArcLine(_band, centre, gaugeRadius, zero, ninety,
                    targetElevation - targetTolerance, targetElevation + targetTolerance, bandColor);
                Color needleColor = !ArmTracked ? idleColor : _compensating ? waitingColor :
                    Mathf.Abs(Elevation - targetElevation) <= targetTolerance ? okColor : previewColor;
                Vector3 tip = centre + Dial(zero, ninety, Mathf.Clamp(Elevation, 0f, 180f)) * (gaugeRadius * 1.05f);
                SetLine(_needle, needleColor, centre, tip);
                float progress = Mathf.Clamp01(_hold / holdSeconds);
                _holdRing.enabled = progress > 0f;
                if (progress > 0f) ArcLine(_holdRing, centre, gaugeRadius * 0.32f, _forward, _right, 0f, 360f * progress, okColor);
            }

            // Texto en el suelo, legible mirando hacia abajo con la coronilla hacia delante.
            Vector3 textPos = preview || CurrentPhase == Phase.PlaceHands
                ? (_markerL + _markerR) * 0.5f + _forward * 0.05f
                : centre + _forward * (gaugeRadius + 0.10f);
            _floorCanvas.SetPositionAndRotation(textPos + Vector3.up * lift, Quaternion.LookRotation(Vector3.down, _forward));
            // Solo por tiempo: la cuenta atrás del cartel de ritmo es la única meta visible.
            string reps = timeBasedOnly ? "" : exercising || CurrentPhase == Phase.Done
                ? "\n<size=70%>Izq " + _reps[0] + "/" + repsPerSide + "   Der " + _reps[1] + "/" + repsPerSide + "</size>"
                : "";
            _floorText.text = Status + reps;
        }

        private static Vector3 Dial(Vector3 zero, Vector3 ninety, float degrees)
        {
            float a = degrees * Mathf.Deg2Rad;
            return zero * Mathf.Cos(a) + ninety * Mathf.Sin(a);
        }

        private static void ArcLine(LineRenderer line, Vector3 centre, float radius, Vector3 zero, Vector3 ninety,
            float from, float to, Color color)
        {
            int n = line.positionCount;
            for (int i = 0; i < n; i++)
            {
                float t = n == 1 ? 0f : (float)i / (n - 1);
                line.SetPosition(i, centre + Dial(zero, ninety, Mathf.Lerp(from, to, t)) * radius);
            }
            line.startColor = line.endColor = color;
        }

        private static void Circle(LineRenderer line, Vector3 centre, float radius, Color color)
        {
            int n = line.positionCount;
            for (int i = 0; i < n; i++)
            {
                float a = (float)i / n * Mathf.PI * 2f;
                line.SetPosition(i, centre + new Vector3(Mathf.Cos(a), 0f, Mathf.Sin(a)) * radius);
            }
            line.startColor = line.endColor = color;
        }

        private static void SetLine(LineRenderer line, Color color, Vector3 a, Vector3 b)
        {
            line.SetPosition(0, a);
            line.SetPosition(1, b);
            line.startColor = line.endColor = color;
        }

        private void UpdateDebug(HandSample l, HandSample r)
        {
            if (debugText == null || !showDebugHud) return;
            debugText.text =
                "Fase: " + CurrentPhase + (simulate ? "  [SIMULACIÓN]" : "") +
                "   Brazo: " + (LiftingLeft ? "izq" : "der") +
                "\nManos: I " + (l.tracked ? "ok" : "--") + "  D " + (r.tracked ? "ok" : "--") +
                "   Suelo " + (_floorCalibrated ? "calibrado " : "inicial ") + _floorY.ToString("0.000") + " m" +
                "\nPellizco: I " + _pinchStrength[0].ToString("0.00") + (l.pinch ? " SI" : "") + " (" + _pinchSource[0] + ")" +
                "  D " + _pinchStrength[1].ToString("0.00") + (r.pinch ? " SI" : "") + " (" + _pinchSource[1] + ")" +
                "\nElevación " + Elevation.ToString("0") + "° (obj " + targetElevation.ToString("0") + "±" + targetTolerance.ToString("0") + ")" +
                "  plano " + _planeDev.ToString("0") + "°  ext " + _extension.ToString("0.00") +
                "\nCabeza: deriva " + (HeadDrift * 100f).ToString("0.0") + " cm  mirada " + FaceLiftAngle.ToString("0") + "°" +
                "\nSeguimiento del brazo al levantar: " + (TrackingCoverage * 100f).ToString("0") + "% de " + _liftFrames + " frames" +
                (string.IsNullOrEmpty(TelemetryStatus) ? "" : "\nDatos: " + TelemetryStatus);
        }

        // ---------------- Audio y registro ----------------

        private void BuildAudio()
        {
            _audio = gameObject.AddComponent<AudioSource>();
            _audio.playOnAwake = false;
            _audio.spatialBlend = 0f;
            _repClip = Tone("rep", 880f, 0.15f);
            _compClip = Tone("compensacion", 220f, 0.22f);
        }

        private static AudioClip Tone(string name, float freq, float seconds)
        {
            const int rate = 44100;
            int n = (int)(rate * seconds);
            var data = new float[n];
            for (int i = 0; i < n; i++)
            {
                float env = Mathf.Min(1f, i / (rate * 0.01f)) * Mathf.Min(1f, (n - i) / (rate * 0.03f));
                data[i] = Mathf.Sin(2f * Mathf.PI * freq * i / rate) * 0.3f * env;
            }
            var clip = AudioClip.Create(name, n, 1, rate, false);
            clip.SetData(data, 0);
            return clip;
        }

        private void OpenCsv()
        {
            if (!writeCsv) return;
            try
            {
                string dir = Path.Combine(Application.persistentDataPath, "RehabQuad");
                Directory.CreateDirectory(dir);
                CsvPath = Path.Combine(dir, "cuadrupedia_" + DateTime.Now.ToString("yyyyMMdd_HHmmss") + ".csv");
                _csv = new StreamWriter(CsvPath, false, new UTF8Encoding(false));
                _csv.WriteLine("t;fase;brazo;elevacion;seguida;plano;extension;deriva_cabeza_m;mirada;apoyo_ok;compensa;mantener;reps_i;reps_d");
            }
            catch (Exception ex)
            {
                Debug.LogWarning("RehabQuad: no se pudo abrir el CSV: " + ex.Message, this);
                _csv = null;
            }
        }

        private void WriteCsv()
        {
            if (_csv == null || Time.time < _nextCsv) return;
            _nextCsv = Time.time + 0.1f;
            var c = System.Globalization.CultureInfo.InvariantCulture;
            _csv.WriteLine(string.Join(";",
                Time.time.ToString("0.00", c), CurrentPhase, LiftingLeft ? "I" : "D",
                Elevation.ToString("0.0", c), ArmTracked ? 1 : 0, _planeDev.ToString("0.0", c),
                _extension.ToString("0.00", c), HeadDrift.ToString("0.000", c), FaceLiftAngle.ToString("0", c),
                _supportOk ? 1 : 0, _compensating ? 1 : 0, _hold.ToString("0.00", c), _reps[0], _reps[1]));
        }

        private void CloseCsv()
        {
            if (_csv == null) return;
            _csv.Flush();
            _csv.Dispose();
            _csv = null;
        }

        private void OnApplicationPause(bool paused) { if (paused) _csv?.Flush(); }
    }
}
