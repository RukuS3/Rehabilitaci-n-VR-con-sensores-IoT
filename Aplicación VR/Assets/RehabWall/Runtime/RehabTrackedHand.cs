using System.Collections.Generic;
using UnityEngine;
using UnityEngine.XR;
using UnityEngine.XR.Hands;

namespace RehabWall
{
    [DefaultExecutionOrder(-200)]
    [DisallowMultipleComponent]
    public sealed class RehabTrackedHand : MonoBehaviour
    {
        public enum Side { Left, Right }
        public Side side;
        [Tooltip("TrackingSpace del OVRCameraRig; NO CenterEyeAnchor ni la cámara.")]
        public Transform trackingSpace;
        [Tooltip("XR Hands 1.7: rechaza las articulaciones sin el indicador HighFidelityPose.")]
        public bool requireHighFidelity = true;
        [Min(0.02f)] public float maxSampleAge = 0.08f;
        [Min(0f)] public float reacquisitionSeconds = 0.15f;
        [Tooltip("Sólo suaviza el probe visual. La validación utiliza posiciones sin suavizar.")]
        [Min(0f)] public float visualSmoothingSeconds = 0.025f;
        [Range(5f, 70f)] public float maxFingerBend = 35f;
        [Range(1, 4)] public int requiredStraightFingers = 4;
        public bool invertPalmNormal;

        public bool IsReliable => isActiveAndEnabled && _focused && !_paused && trackingSpace != null &&
            _subsystem != null && _subsystem.running &&
            _sampleGood && Time.realtimeSinceStartup - _lastGoodTime <= maxSampleAge &&
            Time.realtimeSinceStartup - _continuousSince >= reacquisitionSeconds;
        public bool HasFreshPose => isActiveAndEnabled && _focused && !_paused && trackingSpace != null && _sampleGood &&
            Time.realtimeSinceStartup - _lastGoodTime <= maxSampleAge;
        public string TrackingMessage { get; private set; } = "Esperando seguimiento";
        // Conserva las muestras en TrackingSpace y convierte al consultar. Así una corrección
        // posterior de World Lock no mezcla una mano del marco anterior con la pared actual.
        public Vector3 PalmPosition => trackingSpace != null ? trackingSpace.TransformPoint(_palmLocal) : Vector3.zero;
        public Vector3 WristPosition => trackingSpace != null ? trackingSpace.TransformPoint(_wristLocal) : Vector3.zero;
        public Vector3 PalmNormal => trackingSpace != null ? trackingSpace.TransformDirection(_normalLocal).normalized : Vector3.zero;
        public Vector3 FingerDirection => trackingSpace != null ? trackingSpace.TransformDirection(_fingersLocal).normalized : Vector3.zero;
        public bool FingerDataValid { get; private set; }
        public int StraightFingers { get; private set; }
        public bool IsOpen => IsReliable && FingerDataValid && StraightFingers >= requiredStraightFingers;
        public float PinchDistance { get; private set; } = float.PositiveInfinity;
        public bool IsPinching => IsReliable && PinchDistance <= 0.025f;
        public uint SampleSequence { get; private set; }

        private readonly List<XRHandSubsystem> _subsystems = new List<XRHandSubsystem>();
        private XRHandSubsystem _subsystem;
        private float _nextSearch;
        private float _lastGoodTime = float.NegativeInfinity;
        private float _continuousSince;
        private bool _sampleGood;
        private bool _hasVisualPose;
        private bool _focused = true;
        private bool _paused;
        private Vector3 _palmLocal, _wristLocal, _normalLocal, _fingersLocal;
        private Renderer[] _renderers;
        private readonly XRHandJointID[,] _fingers = {
            { XRHandJointID.IndexProximal, XRHandJointID.IndexIntermediate, XRHandJointID.IndexDistal, XRHandJointID.IndexTip },
            { XRHandJointID.MiddleProximal, XRHandJointID.MiddleIntermediate, XRHandJointID.MiddleDistal, XRHandJointID.MiddleTip },
            { XRHandJointID.RingProximal, XRHandJointID.RingIntermediate, XRHandJointID.RingDistal, XRHandJointID.RingTip },
            { XRHandJointID.LittleProximal, XRHandJointID.LittleIntermediate, XRHandJointID.LittleDistal, XRHandJointID.LittleTip }
        };

        private void Awake() { _renderers = GetComponentsInChildren<Renderer>(true); }
        private void OnEnable() { _nextSearch = 0f; Invalidate("Esperando seguimiento"); }
        private void OnDisable() { Unsubscribe(); Invalidate("Seguimiento desactivado"); }
        private void OnApplicationPause(bool paused) { _paused = paused; if (paused) Invalidate("Aplicación pausada"); }
        private void OnApplicationFocus(bool focused)
        {
            _focused = focused;
            if (!focused) Invalidate("Sin foco del visor");
        }

        private void Update()
        {
            if (_subsystem != null && !_subsystem.running) Unsubscribe();
            if (_subsystem == null && Time.realtimeSinceStartup >= _nextSearch)
            {
                _nextSearch = Time.realtimeSinceStartup + 0.5f;
                SubsystemManager.GetSubsystems(_subsystems);
                foreach (var candidate in _subsystems)
                {
                    if (!candidate.running) continue;
                    _subsystem = candidate;
                    _subsystem.updatedHands += OnHandsUpdated;
                    break;
                }
            }
            if (Time.realtimeSinceStartup - _lastGoodTime > maxSampleAge)
                Invalidate(_subsystem == null ? "XR Hands no disponible" : "Sin datos recientes");
            SetVisible(IsReliable);
        }

        private void Unsubscribe()
        {
            if (_subsystem != null) _subsystem.updatedHands -= OnHandsUpdated;
            _subsystem = null;
        }

        private void OnHandsUpdated(XRHandSubsystem subsystem, XRHandSubsystem.UpdateSuccessFlags flags,
            XRHandSubsystem.UpdateType updateType)
        {
            // La lógica nunca depende del callback visual BeforeRender.
            if (updateType != XRHandSubsystem.UpdateType.Dynamic) return;
            if (!_focused || _paused || trackingSpace == null)
            {
                Invalidate(trackingSpace == null ? "Falta TrackingSpace" : "Sin foco del visor");
                return;
            }
            var needed = side == Side.Left ? XRHandSubsystem.UpdateSuccessFlags.LeftHandJoints :
                XRHandSubsystem.UpdateSuccessFlags.RightHandJoints;
            XRHand hand = side == Side.Left ? subsystem.leftHand : subsystem.rightHand;
            if ((flags & needed) == 0 || !hand.isTracked)
            {
                Invalidate("Mano no detectada");
                return;
            }
            if (!TryJoint(hand, XRHandJointID.Palm, out Pose palm) ||
                !TryJoint(hand, XRHandJointID.Wrist, out Pose wrist) ||
                !TryJoint(hand, XRHandJointID.IndexProximal, out Pose index) ||
                !TryJoint(hand, XRHandJointID.MiddleProximal, out Pose middle) ||
                !TryJoint(hand, XRHandJointID.LittleProximal, out Pose little))
            {
                Invalidate(requireHighFidelity ? "Palma oculta o baja fidelidad" : "Pose de palma incompleta");
                return;
            }
            if (!RehabWallMath.TryPalmFrame(side == Side.Left, wrist.position, index.position,
                middle.position, little.position, out Vector3 normal, out Vector3 fingers))
            {
                Invalidate("Geometría de mano no válida");
                return;
            }
            float now = Time.realtimeSinceStartup;
            if (!_sampleGood || now - _lastGoodTime > maxSampleAge)
            {
                _continuousSince = now;
                _hasVisualPose = false;
            }
            _sampleGood = true;
            _lastGoodTime = now;
            _palmLocal = trackingSpace.InverseTransformPoint(palm.position);
            _wristLocal = trackingSpace.InverseTransformPoint(wrist.position);
            _normalLocal = trackingSpace.InverseTransformDirection(invertPalmNormal ? -normal : normal);
            _fingersLocal = trackingSpace.InverseTransformDirection(fingers);
            SampleSequence++;
            ReadFingers(hand);
            PinchDistance = TryJoint(hand, XRHandJointID.ThumbTip, out Pose thumb) &&
                TryJoint(hand, XRHandJointID.IndexTip, out Pose indexTip)
                ? Vector3.Distance(thumb.position, indexTip.position) : float.PositiveInfinity;
            TrackingMessage = IsReliable ? "Seguimiento válido" : "Recuperando seguimiento";

            // El filtro es exclusivamente visual: no puede mantener un acierto con una pose antigua.
            float alpha = visualSmoothingSeconds <= 0f ? 1f :
                1f - Mathf.Exp(-Time.unscaledDeltaTime / visualSmoothingSeconds);
            Quaternion rotation = Quaternion.LookRotation(PalmNormal, FingerDirection);
            transform.SetPositionAndRotation(_hasVisualPose ? Vector3.Lerp(transform.position, PalmPosition, alpha) : PalmPosition,
                _hasVisualPose ? Quaternion.Slerp(transform.rotation, rotation, alpha) : rotation);
            _hasVisualPose = true;
        }

        private bool TryJoint(XRHand hand, XRHandJointID id, out Pose worldPose)
        {
            worldPose = default;
            XRHandJoint joint = hand.GetJoint(id);
            if (requireHighFidelity && (joint.trackingState & XRHandJointTrackingState.HighFidelityPose) == 0)
                return false;
            if (!joint.TryGetPose(out Pose local) || !RehabWallMath.IsFinite(local.position)) return false;
            worldPose = new Pose(trackingSpace.TransformPoint(local.position), trackingSpace.rotation * local.rotation);
            return true;
        }

        private void ReadFingers(XRHand hand)
        {
            StraightFingers = 0;
            int available = 0;
            for (int i = 0; i < 4; i++)
            {
                if (!TryJoint(hand, _fingers[i, 0], out Pose a) || !TryJoint(hand, _fingers[i, 1], out Pose b) ||
                    !TryJoint(hand, _fingers[i, 2], out Pose c) || !TryJoint(hand, _fingers[i, 3], out Pose d)) continue;
                available++;
                if (Vector3.Angle(d.position - a.position, FingerDirection) <= maxFingerBend + 10f &&
                    RehabWallMath.FingerStraight(a.position, b.position, c.position, d.position, maxFingerBend))
                    StraightFingers++;
            }
            FingerDataValid = available >= requiredStraightFingers;
        }

        private void Invalidate(string message)
        {
            _sampleGood = false;
            _hasVisualPose = false;
            FingerDataValid = false;
            StraightFingers = 0;
            PinchDistance = float.PositiveInfinity;
            TrackingMessage = message;
            SetVisible(false);
        }

        private void SetVisible(bool visible)
        {
            if (_renderers == null) return;
            foreach (var item in _renderers) if (item != null) item.enabled = visible;
        }
    }
}
