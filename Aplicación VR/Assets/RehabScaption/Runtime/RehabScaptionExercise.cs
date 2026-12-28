// RehabScaptionExercise - ejercicio 3: elevación frontal de los dos brazos.
// De pie, los dos brazos a la vez, rectos hacia adelante hasta la altura del hombro
// (90°), pulgares hacia arriba, sin peso. Solo usa el visor (sin IMU ni Raspberry).
// Nació como scaption (plano escapular, 30°): armDirectionAngle = 30 la recupera.
// Calibración: brazos extendidos al frente a la altura del hombro. Los hombros son
// una estimación a partir de la cabeza y esa calibración: no se miden. El codo no
// se mide (se estima por la distancia palma-hombro) y el pulgar se infiere de la
// orientación de la palma. Las tolerancias son técnicas, no una prescripción.
using System;
using System.IO;
using System.Text;
using RehabQuad;
using RehabWall;
using TMPro;
using UnityEngine;
using UnityEngine.Events;
using UnityEngine.Serialization;

namespace RehabScaption
{
    [DefaultExecutionOrder(200)]
    [DisallowMultipleComponent]
    public sealed class RehabScaptionExercise : RehabExercise
    {
        public enum Phase { Preview, Ready, Lifting, Lowering, Done }

        // head, leftHand y rightHand están en RehabExercise.
        [Header("Referencias")]
        public Material lineMaterial;
        [Tooltip("Opcional: fuente externa del ángulo (IMU del brazo). Vacío = seguimiento de manos.")]
        public RehabQuadArmSource armSource;

        [Header("Calibración (brazos al frente, a la altura del hombro)")]
        public float calibrateHoldSeconds = 1.5f;
        [Tooltip("Cuánto pueden moverse las palmas mientras se calibra.")]
        public float calibrateStillness = 0.04f;
        [Tooltip("Los ojos quedan algo por delante de los hombros.")]
        public float shoulderBehindEyes = 0.08f;

        [Header("Movimiento")]
        [Tooltip("Dirección del brazo medida desde el costado hacia adelante: 90 = recto al frente " +
                 "(elevación frontal), 30 = plano escapular (scaption), 0 = abducción lateral.")]
        [FormerlySerializedAs("scapularPlaneAngle")]
        [Range(0f, 90f)] public float armDirectionAngle = 90f;
        public float targetElevation = 90f;
        public float targetTolerance = 12f;
        [Tooltip("Elevación a partir de la cual empieza la repetición. Más abajo las manos suelen quedar fuera de la vista.")]
        public float liftStartElevation = 55f;
        [Tooltip("Por debajo de esto el brazo se da por bajado.")]
        public float loweredElevation = 45f;
        public float holdSeconds = 1f;
        public int repsTotal = 10;
        public float maxPlaneDeviation = 20f;
        [Range(0.5f, 1f)] public float minExtensionRatio = 0.85f;
        [Tooltip("Diferencia máxima de altura entre los dos brazos.")]
        public float maxAsymmetry = 15f;
        [Tooltip("Exigir pulgares hacia arriba (palmas mirándose). Se infiere de la orientación de la palma; " +
                 "sin seguimiento de la mano queda desconocido y no se da por correcto.")]
        public bool requireThumbUp = true;
        [Tooltip("Cuánto debe mirar la palma hacia el centro del cuerpo (1 = exacto; 0,6 ≈ 53° de giro tolerado).")]
        [Range(0f, 1f)] public float minThumbUpDot = 0.6f;

        [Header("Compensación (estimada con el visor)")]
        [Tooltip("Desplazamiento máximo de la cabeza respecto del reposo: inclinar el tronco o arquear la espalda.")]
        public float maxHeadDrift = 0.05f;
        public bool pauseHoldOnCompensation = true;

        [Header("Visual")]
        public float lineWidth = 0.008f;
        public float targetRadius = 0.08f;
        public float textDistance = 1.3f;
        public Color previewColor = new Color(0.25f, 0.75f, 1f);
        public Color waitingColor = new Color(1f, 0.65f, 0.05f);
        public Color okColor = new Color(0.10f, 1f, 0.35f);
        public Color wrongColor = new Color(1f, 0.25f, 0.20f);
        public Color idleColor = new Color(0.6f, 0.6f, 0.6f);

        [Header("Panel de depuración (operador)")]
        public bool showDebugHud = true;
        public TextMeshProUGUI debugText;

        [Header("Conexión SRD")]
        [Tooltip("Ejercicio sin sensores en SRD: el visor envía el protocolo de la sesión y no busca " +
                 "'Postura correcta VR' ni el sensor del registro 1 Hz.")]
        public bool useSrdSensors = false;
        [Tooltip("Sensor SRD del registro 1 Hz (tronco estable y brazos bien dirigidos). Lo crea el equipo en el ejercicio 3.")]
        public string sampleSensorName = "Postura estable";
        [Tooltip("Se emite al completar cada repetición válida.")]
        public UnityEvent onRepetition = new UnityEvent();
        [Tooltip("Pellizcar con las dos manos 1,5 s reinicia el ejercicio. Apagado: al terminar las " +
                 "repeticiones el ejercicio queda completado y la sesión la cierra el servidor.")]
        public bool allowPinchRestart = false;

        [Header("Registro")]
        public bool writeCsv = true;

        public Phase CurrentPhase { get; private set; } = Phase.Preview;
        public string Status { get; private set; } = "";
        public int Reps { get; private set; }
        public string CsvPath { get; private set; } = "";
        public string MeasurementCycleId { get; private set; } = Guid.NewGuid().ToString();
        public string TelemetryStatus { get; set; } = "";
        /// <summary>Texto al terminar las repeticiones; SRDScaptionLogger lo completa con la serie y el envío.</summary>
        public string DoneMessage { get; set; } = "¡Ejercicio completado!";
        public override bool IsFinished => CurrentPhase == Phase.Done && string.IsNullOrEmpty(_sessionOutcome);
        public override bool TryGetRepetitions(out int done, out int total)
        { done = Reps; total = Mathf.Max(1, repsTotal); return true; }
        public bool HasExternalSource => armSource != null && armSource.isActiveAndEnabled;

        // Snapshot numérico: nunca parsear HandDetail ni tratar un dato ausente como cero.
        public ScaptionFrame CaptureFrame(bool repetition)
        {
            var left = TelemetryArm(_l); var right = TelemetryArm(_r);
            bool evaluated = _telemetryEvaluationReady && _calibrated && FiniteMetric(_headDrift) && left.tracked && right.tracked &&
                (CurrentPhase == Phase.Lifting || (repetition && CurrentPhase == Phase.Lowering));
            bool postureKnown = evaluated && (!requireThumbUp || (_l.thumbKnown && _r.thumbKnown));
            return new ScaptionFrame {
                cycleId = MeasurementCycleId, phase = CurrentPhase.ToString(), left = left, right = right,
                evaluated = evaluated, postureCorrect = postureKnown ? (bool?)(!_compensating && _armsOk) : null,
                compensating = evaluated ? (bool?)_compensating : null,
                headDrift = evaluated ? (float?)_headDrift : null,
                repetitions = Reps, holdElapsed = _hold
            };
        }
        private static ScaptionArm TelemetryArm(Arm arm)
        {
            bool valid = arm.tracked && FiniteMetric(arm.elevation) && arm.elevation >= 0f && arm.elevation <= 180f &&
                FiniteMetric(arm.plane) && arm.plane >= 0f && arm.plane <= 180f &&
                FiniteMetric(arm.extension) && arm.extension >= 0f && arm.extension <= 5f;
            return new ScaptionArm { tracked = valid,
                elevation = valid ? (float?)arm.elevation : null, plane = valid ? (float?)arm.plane : null,
                extension = valid ? (float?)arm.extension : null,
                thumb = valid && arm.thumbKnown && FiniteMetric(arm.thumbDot) ? (float?)arm.thumbDot : null };
        }
        private static bool FiniteMetric(float n) => !float.IsNaN(n) && !float.IsInfinity(n);

        // thumbKnown = false cuando no se puede evaluar el pulgar (sin mano o con fuente externa).
        private struct Arm
        {
            public bool tracked; public Vector3 palm; public float elevation, plane, extension; public bool outward;
            public bool thumbKnown; public float thumbDot;
        }

        private Arm _l, _r;
        private Vector3 _forward = Vector3.forward, _right = Vector3.right;
        private float _shoulderDrop = 0.22f, _shoulderHalf = 0.19f, _armL = 0.6f, _armR = 0.6f;
        private Vector3 _refHead, _textAnchor;
        private bool _calibrated;
        private float _calibTimer, _hold, _resetTimer, _nextCompSound, _nextCsv;
        private Vector3 _calibL, _calibR;
        private bool _compensating, _armsOk, _telemetryEvaluationReady;
        private float _headDrift;
        private string _compReason = "";
        private string _sessionOutcome;
        private bool _started, _requireRelease;

        private LineRenderer _ringL, _ringR, _holdL, _holdR, _armLineL, _armLineR, _calibArc;
        private RectTransform _textCanvas;
        private TextMeshProUGUI _text;
        private AudioSource _audio;
        private AudioClip _repClip, _compClip;
        private StreamWriter _csv;

        // ---- Contrato con SRD (RehabExercise) ----
        private bool Measuring => CurrentPhase == Phase.Ready || CurrentPhase == Phase.Lifting || CurrentPhase == Phase.Lowering;
        public override bool IsReadyToMeasure => Measuring && string.IsNullOrEmpty(_sessionOutcome);
        /// <summary>
        /// Tronco quieto y, mientras suben los brazos, los dos en la dirección pedida, con
        /// los codos estirados y los pulgares arriba. La altura es la meta, no la postura.
        /// </summary>
        public override bool PostureCorrect =>
            Measuring && !_compensating && (CurrentPhase != Phase.Lifting || _armsOk);
        /// <summary>
        /// Con los brazos abajo las manos quedan fuera de la vista y eso es normal: basta
        /// la cabeza. Con los brazos arriba hacen falta las dos manos (o el IMU).
        /// </summary>
        public override bool TrackingReliable =>
            CurrentPhase == Phase.Ready || (_l.tracked && _r.tracked);
        public override bool NeedsRepositionBeforeAchievement => false;
        public override UnityEvent AchievementEvent => onRepetition ?? (onRepetition = new UnityEvent());
        public override GameObject Hud => debugText != null && debugText.canvas != null ? debugText.canvas.gameObject : null;
        public override string SampleSensorName => sampleSensorName;
        public override bool UsesSrdSensors => useSrdSensors;
        public override string HandDetail =>
            "Fase " + CurrentPhase + " | reps " + Reps + "/" + repsTotal +
            "\nI " + Describe(_l) + "\nD " + Describe(_r) +
            "\nTronco " + (_headDrift * 100f).ToString("0") + " cm" + (_compensating ? " | " + _compReason : "") + "\n" + TelemetryStatus;

        public override void SetSessionOutcome(string message)
        {
            if (_sessionOutcome == message) return;
            _sessionOutcome = message;
            if (string.IsNullOrEmpty(message)) ResetAll();
        }

        public override bool TryGetHudAnchor(HudSlot slot, float preferredHeight, out Vector3 position, out Vector3 up)
        {
            // El paciente mira al frente: el ritmo va encima del texto de estado, que queda
            // más lejos y más alto que los anillos donde llegan las manos.
            up = Vector3.up;
            position = Vector3.zero;
            if (slot != HudSlot.Ritmo || !_calibrated) return false;
            position = _textAnchor + Vector3.up * 0.22f;
            return true;
        }

        public override void SetSelected(bool selected)
        {
            gameObject.SetActive(selected);
            var hud = Hud;
            if (hud != null) hud.SetActive(selected && showDebugHud);
        }

        // ---------------- Ciclo de vida ----------------

        private void Start()
        {
            if (head == null || leftHand == null || rightHand == null || lineMaterial == null)
            {
                Debug.LogError("RehabScaption: faltan referencias. Usa Rehabilitacion VR > 13.", this);
                enabled = false;
                return;
            }
            BuildVisuals();
            BuildAudio();
            if (debugText != null) debugText.transform.parent.gameObject.SetActive(showDebugHud);
            _started = true;
            OpenCsv();
        }

        // El panel SRD apaga el componente mientras está abierto: al volver, un CSV nuevo.
        private void OnEnable() { if (_started && _csv == null) OpenCsv(); }
        private void OnDisable() { CloseCsv(); }
        private void OnApplicationPause(bool paused) { if (paused) _csv?.Flush(); }

        [ContextMenu("Reiniciar ejercicio")]
        public void ResetAll()
        {
            CurrentPhase = Phase.Preview;
            MeasurementCycleId = Guid.NewGuid().ToString();
            _telemetryEvaluationReady = false;
            Reps = 0;
            _calibrated = false;
            _calibTimer = _hold = _resetTimer = 0f;
            _compensating = false;
            _requireRelease = true;
        }

        private void Update()
        {
            _telemetryEvaluationReady = false;
            float dt = Time.deltaTime;
            Pose h = new Pose(head.position, head.rotation);

            // Reinicio: pellizco con las dos manos 1,5 s (las manos deben estar a la vista).
            bool pinching = leftHand.IsPinching && rightHand.IsPinching;
            if (_requireRelease && !leftHand.IsPinching && !rightHand.IsPinching) _requireRelease = false;
            if (allowPinchRestart && CurrentPhase != Phase.Preview && !_requireRelease && pinching)
            {
                _resetTimer += dt;
                if (_resetTimer >= 1.5f) ResetAll();
            }
            else _resetTimer = 0f;

            if (!string.IsNullOrEmpty(_sessionOutcome))
            {
                Status = _sessionOutcome;
                UpdateVisuals(h);
                UpdateDebug();
                return;
            }

            if (_calibrated)
            {
                _l = Measure(true, h);
                _r = Measure(false, h);
            }

            switch (CurrentPhase)
            {
                case Phase.Preview: StepPreview(h, dt); break;
                case Phase.Ready: StepReady(h); break;
                case Phase.Lifting: StepLifting(h, dt); break;
                case Phase.Lowering: StepLowering(); break;
                case Phase.Done: Status = allowPinchRestart
                    ? "Serie completa.\nPellizca con las dos manos para repetir." : DoneMessage; break;
            }

            UpdateVisuals(h);
            UpdateDebug();
            WriteCsv();
        }

        // ---------------- Fases ----------------

        private void StepPreview(Pose h, float dt)
        {
            bool lOk = leftHand.IsReliable, rOk = rightHand.IsReliable;
            Vector3 fwd = Flat(h.rotation * Vector3.forward);
            if (!lOk || !rOk)
            {
                _calibTimer = 0f;
                Status = "De pie, mirando al frente.\nExtiende los dos brazos al frente,\na la altura de los hombros.";
                return;
            }
            Vector3 pl = leftHand.PalmPosition, pr = rightHand.PalmPosition;
            float dropL = h.position.y - pl.y, dropR = h.position.y - pr.y;
            float aheadL = Vector3.Dot(pl - h.position, fwd), aheadR = Vector3.Dot(pr - h.position, fwd);
            bool pose = aheadL > 0.35f && aheadR > 0.35f && dropL > 0.05f && dropL < 0.45f &&
                        dropR > 0.05f && dropR < 0.45f && Mathf.Abs(pl.y - pr.y) < 0.08f;
            bool still = _calibTimer <= 0f ||
                (Vector3.Distance(pl, _calibL) < calibrateStillness && Vector3.Distance(pr, _calibR) < calibrateStillness);
            if (!pose || !still)
            {
                _calibTimer = 0f;
                _calibL = pl; _calibR = pr;
                Status = !pose ? "Brazos al frente, rectos,\na la altura de los hombros." : "Quieto un momento...";
                return;
            }
            if (_calibTimer <= 0f) { _calibL = pl; _calibR = pr; }
            _calibTimer += dt;
            Status = "Mantén los brazos así...";
            if (_calibTimer >= calibrateHoldSeconds) Calibrate(h, fwd, pl, pr);
        }

        private void Calibrate(Pose h, Vector3 fwd, Vector3 pl, Vector3 pr)
        {
            _forward = fwd;
            _right = Vector3.Cross(Vector3.up, _forward).normalized;
            _shoulderDrop = Mathf.Clamp(h.position.y - (pl.y + pr.y) * 0.5f, 0.10f, 0.40f);
            _shoulderHalf = Mathf.Clamp(Mathf.Abs(Vector3.Dot(pr - pl, _right)) * 0.5f, 0.12f, 0.28f);
            _calibrated = true;
            _armL = Mathf.Clamp(Vector3.Distance(Shoulder(true, h.position), pl), 0.40f, 0.85f);
            _armR = Mathf.Clamp(Vector3.Distance(Shoulder(false, h.position), pr), 0.40f, 0.85f);
            _refHead = h.position;
            _textAnchor = h.position + _forward * textDistance + Vector3.down * 0.10f;
            _calibTimer = 0f;
            CurrentPhase = Phase.Ready;
        }

        private void StepReady(Pose h)
        {
            bool lUp = _l.tracked && _l.elevation >= liftStartElevation;
            bool rUp = _r.tracked && _r.elevation >= liftStartElevation;
            if (!lUp && !rUp) _refHead = h.position; // referencia de tronco en reposo
            _headDrift = 0f;
            _compensating = false;
            _hold = 0f;
            Status = IsFrontRaise
                ? "Sube los dos brazos rectos al frente,\npulgares arriba, hasta los hombros."
                : "Sube los dos brazos en V, pulgares arriba,\nhasta la altura de los hombros.";
            if (lUp || rUp) CurrentPhase = Phase.Lifting;
        }

        private void StepLifting(Pose h, float dt)
        {
            _headDrift = Vector3.Distance(h.position, _refHead);
            bool both = _l.tracked && _r.tracked;

            bool wasComp = _compensating;
            _compReason = _headDrift > maxHeadDrift ? "Mantén el tronco quieto, sin inclinarte." :
                both && Mathf.Abs(_l.elevation - _r.elevation) > maxAsymmetry ? "Sube los dos brazos a la vez." : "";
            _compensating = _compReason.Length > 0;
            if (_compensating && !wasComp && Time.time >= _nextCompSound)
            {
                _audio.PlayOneShot(_compClip);
                _nextCompSound = Time.time + 1.5f;
            }

            if (!both)
            {
                _armsOk = false;
                Status = "Mantén las dos manos a la vista.";
                // Ni avanza ni reinicia el mantenimiento: perder la mano no es un error.
                if (!_l.tracked && !_r.tracked) { _hold = 0f; CurrentPhase = Phase.Ready; }
                return;
            }

            _armsOk = PlaneOk(_l) && PlaneOk(_r);
            _telemetryEvaluationReady = true;
            bool inTarget = _armsOk && InBand(_l) && InBand(_r);
            if (inTarget && !(pauseHoldOnCompensation && _compensating)) _hold += dt;
            else if (!inTarget) _hold = 0f;

            if (_compensating) Status = _compReason;
            else if (_l.extension < minExtensionRatio || _r.extension < minExtensionRatio) Status = "Estira los codos.";
            else if (_l.plane > maxPlaneDeviation || _r.plane > maxPlaneDeviation)
            {
                var worst = _l.plane >= _r.plane ? _l : _r;
                Status = worst.outward
                    ? (IsFrontRaise ? "Lleva los brazos rectos al frente,\nsin abrirlos." : "Lleva los brazos un poco más al frente.")
                    : (IsFrontRaise ? "No juntes las manos:\nseparadas al ancho de los hombros." : "Abre un poco los brazos hacia los lados.");
            }
            else if (!ThumbOk(_l) || !ThumbOk(_r)) Status = "Gira las manos: pulgares hacia arriba.";
            else if (Mathf.Min(_l.elevation, _r.elevation) < targetElevation - targetTolerance) Status = "Sube un poco más.";
            else if (Mathf.Max(_l.elevation, _r.elevation) > targetElevation + targetTolerance) Status = "Baja un poco, hasta el hombro.";
            else Status = "¡Ahí! Mantén.";

            if (_hold >= holdSeconds)
            {
                Reps++;
                _audio.PlayOneShot(_repClip);
                _hold = 0f;
                CurrentPhase = Phase.Lowering;
                // Después de cambiar de fase: quien escuche ya lee el estado nuevo.
                onRepetition?.Invoke();
            }
            else if (_l.elevation < loweredElevation && _r.elevation < loweredElevation)
            {
                _hold = 0f;
                CurrentPhase = Phase.Ready; // intento abortado
            }
        }

        private void StepLowering()
        {
            Status = "Bien. Baja los brazos despacio.";
            bool lDown = !_l.tracked || _l.elevation < loweredElevation;
            bool rDown = !_r.tracked || _r.elevation < loweredElevation;
            if (!lDown || !rDown) return;
            CurrentPhase = Reps >= repsTotal ? Phase.Done : Phase.Ready;
        }

        // ---------------- Medición ----------------

        private Vector3 Shoulder(bool left, Vector3 headPos)
        {
            return headPos + Vector3.down * _shoulderDrop - _forward * shoulderBehindEyes +
                   (left ? -_right : _right) * _shoulderHalf;
        }

        private bool IsFrontRaise => armDirectionAngle >= 75f;

        private Vector3 PlaneDirection(bool left)
        {
            float a = armDirectionAngle * Mathf.Deg2Rad;
            return ((left ? -_right : _right) * Mathf.Cos(a) + _forward * Mathf.Sin(a)).normalized;
        }

        private Arm Measure(bool left, Pose h)
        {
            var arm = new Arm();
            if (armSource != null && armSource.isActiveAndEnabled)
            {
                arm.tracked = armSource.TryGetElevation(left, out arm.elevation);
                arm.extension = 1f;
                return arm;
            }
            var hand = left ? leftHand : rightHand;
            if (hand == null || !hand.IsReliable) return arm;
            arm.tracked = true;
            arm.palm = hand.PalmPosition;
            Vector3 shoulder = Shoulder(left, h.position);
            Vector3 expected = PlaneDirection(left);
            arm.elevation = RehabQuadMath.Elevation(shoulder, arm.palm);
            arm.plane = RehabQuadMath.PlaneDeviation(shoulder, arm.palm, expected);
            // Hacia afuera = más abierto hacia el costado de ese brazo que la dirección pedida.
            Vector3 side = left ? -_right : _right;
            Vector3 flat = Vector3.ProjectOnPlane(arm.palm - shoulder, Vector3.up);
            arm.outward = Vector3.Dot(flat, side) > Vector3.Dot(expected, side) * flat.magnitude;
            arm.extension = Vector3.Distance(shoulder, arm.palm) / (left ? _armL : _armR);
            // Pulgar arriba con el brazo al frente = la palma mira hacia el centro del cuerpo.
            Vector3 normal = hand.PalmNormal;
            arm.thumbKnown = normal.sqrMagnitude > 0.5f;
            arm.thumbDot = arm.thumbKnown ? Vector3.Dot(normal, -side) : 0f;
            return arm;
        }

        private bool ThumbOk(Arm a) => !requireThumbUp || (a.thumbKnown && a.thumbDot >= minThumbUpDot);
        private bool PlaneOk(Arm a) => a.plane <= maxPlaneDeviation && a.extension >= minExtensionRatio && ThumbOk(a);
        private bool InBand(Arm a) => Mathf.Abs(a.elevation - targetElevation) <= targetTolerance;

        private static Vector3 Flat(Vector3 v)
        {
            v = Vector3.ProjectOnPlane(v, Vector3.up);
            return v.sqrMagnitude < 1e-6f ? Vector3.forward : v.normalized;
        }

        private string Describe(Arm a)
        {
            return !a.tracked ? "sin ver" :
                a.elevation.ToString("0") + "° dir " + a.plane.ToString("0") + "° codo " + (a.extension * 100f).ToString("0") + "%" +
                " pulgar " + (!a.thumbKnown ? "?" : a.thumbDot >= minThumbUpDot ? "arriba" : "girado");
        }

        // ---------------- Visuales ----------------

        private void BuildVisuals()
        {
            var root = new GameObject("RehabScaption_Guias").transform;
            root.SetParent(transform, false);
            _ringL = NewLine(root, "Objetivo_I", true, 48);
            _ringR = NewLine(root, "Objetivo_D", true, 48);
            _holdL = NewLine(root, "Mantener_I", false, 33);
            _holdR = NewLine(root, "Mantener_D", false, 33);
            _armLineL = NewLine(root, "Brazo_I", false, 2);
            _armLineR = NewLine(root, "Brazo_D", false, 2);
            _calibArc = NewLine(root, "Calibrar", false, 2);
            _holdL.widthMultiplier = _holdR.widthMultiplier = lineWidth * 2.5f;
            _calibArc.widthMultiplier = lineWidth * 3f;

            var canvasGo = new GameObject("Texto_estado", typeof(RectTransform), typeof(Canvas));
            _textCanvas = canvasGo.GetComponent<RectTransform>();
            _textCanvas.SetParent(transform, false);
            _textCanvas.sizeDelta = new Vector2(760f, 220f);
            _textCanvas.localScale = Vector3.one * 0.001f;
            canvasGo.GetComponent<Canvas>().renderMode = RenderMode.WorldSpace;
            var textGo = new GameObject("Texto", typeof(RectTransform), typeof(TextMeshProUGUI));
            textGo.transform.SetParent(_textCanvas, false);
            var tr = textGo.GetComponent<RectTransform>();
            tr.anchorMin = Vector2.zero; tr.anchorMax = Vector2.one; tr.offsetMin = tr.offsetMax = Vector2.zero;
            _text = textGo.GetComponent<TextMeshProUGUI>();
            if (TMP_Settings.defaultFontAsset != null) _text.font = TMP_Settings.defaultFontAsset;
            _text.fontSize = 36f;
            _text.alignment = TextAlignmentOptions.Center;
            _text.raycastTarget = false;
            _text.color = Color.white;
        }

        private LineRenderer NewLine(Transform parent, string name, bool loop, int points)
        {
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            var line = go.AddComponent<LineRenderer>();
            line.useWorldSpace = true;
            line.alignment = LineAlignment.View;
            line.loop = loop;
            line.positionCount = points;
            line.widthMultiplier = lineWidth;
            line.sharedMaterial = lineMaterial;
            line.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            line.receiveShadows = false;
            line.numCapVertices = 2;
            return line;
        }

        private void UpdateVisuals(Pose h)
        {
            bool exercising = Measuring || CurrentPhase == Phase.Done;
            _ringL.enabled = _ringR.enabled = exercising;
            _holdL.enabled = _holdR.enabled = exercising && _hold > 0f;
            _armLineL.enabled = exercising && _l.tracked && armSource == null;
            _armLineR.enabled = exercising && _r.tracked && armSource == null;
            _calibArc.enabled = CurrentPhase == Phase.Preview && _calibTimer > 0f;

            if (CurrentPhase == Phase.Preview)
            {
                // El texto sigue la mirada hasta calibrar; después queda fijo al frente.
                Vector3 fwd = Flat(h.rotation * Vector3.forward);
                PlaceText(h.position + fwd * textDistance + Vector3.down * 0.10f, h.position);
                if (_calibArc.enabled)
                {
                    float t = Mathf.Clamp01(_calibTimer / calibrateHoldSeconds);
                    Vector3 a = leftHand.PalmPosition, b = rightHand.PalmPosition;
                    SetLine(_calibArc, previewColor, a, Vector3.Lerp(a, b, t));
                }
            }
            else PlaceText(_textAnchor, h.position);

            if (exercising)
            {
                DrawTarget(true, h, _ringL, _holdL, _armLineL, _l);
                DrawTarget(false, h, _ringR, _holdR, _armLineR, _r);
            }

            string reps = exercising ? "\n<size=70%>Repeticiones " + Reps + "/" + repsTotal + "</size>" : "";
            _text.text = Status + reps;
        }

        private void DrawTarget(bool left, Pose h, LineRenderer ring, LineRenderer hold, LineRenderer armLine, Arm arm)
        {
            Vector3 shoulder = Shoulder(left, h.position);
            Vector3 dir = PlaneDirection(left);
            Vector3 centre = shoulder + dir * (left ? _armL : _armR);
            Color c = CurrentPhase == Phase.Done ? okColor :
                CurrentPhase != Phase.Lifting ? previewColor :
                !arm.tracked ? idleColor :
                _compensating ? waitingColor :
                PlaneOk(arm) && InBand(arm) ? okColor : wrongColor;

            // Anillo perpendicular al brazo, centrado donde debe llegar la mano.
            Vector3 u = Vector3.up, v = Vector3.Cross(dir, Vector3.up).normalized;
            Ring(ring, centre, targetRadius, u, v, 0f, 360f, c);
            if (hold.enabled) Ring(hold, centre, targetRadius * 1.35f, u, v, 0f, 360f * Mathf.Clamp01(_hold / holdSeconds), okColor);
            if (armLine.enabled) SetLine(armLine, c, shoulder, arm.palm);
        }

        private void PlaceText(Vector3 position, Vector3 headPos)
        {
            Vector3 look = position - headPos;
            _textCanvas.SetPositionAndRotation(position,
                look.sqrMagnitude > 0.01f ? Quaternion.LookRotation(look, Vector3.up) : Quaternion.identity);
        }

        private static void Ring(LineRenderer line, Vector3 centre, float radius, Vector3 u, Vector3 v,
            float from, float to, Color color)
        {
            int n = line.positionCount;
            bool full = line.loop;
            for (int i = 0; i < n; i++)
            {
                float t = full ? (float)i / n : (n == 1 ? 0f : (float)i / (n - 1));
                float a = Mathf.Lerp(from, to, t) * Mathf.Deg2Rad;
                line.SetPosition(i, centre + (u * Mathf.Cos(a) + v * Mathf.Sin(a)) * radius);
            }
            line.startColor = line.endColor = color;
        }

        private static void SetLine(LineRenderer line, Color color, Vector3 a, Vector3 b)
        {
            line.SetPosition(0, a);
            line.SetPosition(1, b);
            line.startColor = line.endColor = color;
        }

        private void UpdateDebug()
        {
            if (debugText == null || !showDebugHud) return;
            debugText.text = (IsFrontRaise ? "Elevación frontal | " : "Scaption | ") + HandDetail.Replace("\n", "   ");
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
                string dir = Path.Combine(Application.persistentDataPath, "RehabScaption");
                Directory.CreateDirectory(dir);
                CsvPath = Path.Combine(dir, "scaption_" + DateTime.Now.ToString("yyyyMMdd_HHmmss") + ".csv");
                _csv = new StreamWriter(CsvPath, false, new UTF8Encoding(false));
                _csv.WriteLine("t;fase;elev_i;elev_d;dir_i;dir_d;codo_i;codo_d;pulgar_i;pulgar_d;deriva_cabeza_m;compensa;mantener;reps");
            }
            catch (Exception ex)
            {
                Debug.LogWarning("RehabScaption: no se pudo abrir el CSV: " + ex.Message, this);
                _csv = null;
            }
        }

        private void WriteCsv()
        {
            if (_csv == null || Time.time < _nextCsv) return;
            _nextCsv = Time.time + 0.1f;
            var c = System.Globalization.CultureInfo.InvariantCulture;
            _csv.WriteLine(string.Join(";",
                Time.time.ToString("0.00", c), CurrentPhase,
                _l.tracked ? _l.elevation.ToString("0.0", c) : "", _r.tracked ? _r.elevation.ToString("0.0", c) : "",
                _l.tracked ? _l.plane.ToString("0.0", c) : "", _r.tracked ? _r.plane.ToString("0.0", c) : "",
                _l.tracked ? _l.extension.ToString("0.00", c) : "", _r.tracked ? _r.extension.ToString("0.00", c) : "",
                _l.thumbKnown ? _l.thumbDot.ToString("0.00", c) : "", _r.thumbKnown ? _r.thumbDot.ToString("0.00", c) : "",
                _headDrift.ToString("0.000", c), _compensating ? 1 : 0, _hold.ToString("0.00", c), Reps));
        }

        private void CloseCsv()
        {
            if (_csv == null) return;
            _csv.Flush();
            _csv.Dispose();
            _csv = null;
        }
    }
}
