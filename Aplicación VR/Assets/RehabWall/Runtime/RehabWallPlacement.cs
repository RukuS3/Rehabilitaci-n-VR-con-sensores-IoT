using System.Collections.Generic;
using Meta.XR.MRUtilityKit;
using UnityEngine;
using UnityEngine.XR;

namespace RehabWall
{
    [DefaultExecutionOrder(100)]
    [DisallowMultipleComponent]
    public sealed class RehabWallPlacement : MonoBehaviour
    {
        public Transform head;
        public RehabRoomLoader roomLoader;
        public Transform targetsRoot;
        public Transform leftTarget;
        public Transform rightTarget;
        [Min(0.5f)] public float maxWallDistance = 3f;
        [Tooltip("Distancia entre centros, en metros. No debe solapar los círculos.")]
        [Min(0.20f)] public float targetSeparation = 0.42f;
        [Min(0.03f)] public float circleRadius = 0.10f;
        [Tooltip("Altura de los círculos respecto a los ojos al elegir pared.")]
        public float heightBelowEyes = 0.22f;
        [Tooltip("Desplazamiento exclusivamente visual para no dibujar dentro de la pared.")]
        [Range(0.002f, 0.03f)] public float visualWallOffset = 0.008f;
        [Min(0f)] public float wallEdgeMargin = 0.04f;
        [Tooltip("No permite seguir con una habitación de ejemplo como si fuese una pared real.")]
        public bool requireDeviceRoom = true;
        public bool requireWorldLock = true;

        public bool IsFixed { get; private set; }
        public bool HasCandidate { get; private set; }
        public int PlacementVersion { get; private set; }
        public string Message { get; private set; } = "Cargando habitación escaneada...";
        public Vector3 Normal => leftTarget != null ? leftTarget.forward : Vector3.forward;
        public Vector3 UserRight => RehabWallMath.UserRight(Normal);
        public bool IsReady => IsFixed && _selectedWall != null && IsHeadTracked() &&
            (!requireWorldLock || (MRUK.Instance != null && MRUK.Instance.IsWorldLockActive));

        private MRUKAnchor _candidateWall;
        private MRUKAnchor _selectedWall;
        private MRUKRoom _watchedRoom;
        private Vector3 _candidateCentre;
        private Vector3 _candidateNormal;
        private readonly List<XRInputSubsystem> _inputs = new List<XRInputSubsystem>();
        private readonly List<XRInputSubsystem> _subscribedInputs = new List<XRInputSubsystem>();
        private float _nextInputSearch;
        private bool _focused = true;
        private bool _wasWorldLocked;

        private void OnEnable() { _nextInputSearch = 0f; }
        private void Start() { SetTargetsVisible(false); }
        private void OnDisable()
        {
            WatchRoom(null);
            foreach (var input in _subscribedInputs) input.trackingOriginUpdated -= OnOriginChanged;
            _subscribedInputs.Clear();
            ResetPlacement();
        }
        private void OnApplicationPause(bool paused) { if (paused) ResetPlacement(); }
        private void OnApplicationFocus(bool focused)
        {
            _focused = focused;
            if (!focused) ResetPlacement();
        }
        private void OnOriginChanged(XRInputSubsystem input) { ResetPlacement(); }

        private void Update()
        {
            if (Time.realtimeSinceStartup >= _nextInputSearch)
            {
                _nextInputSearch = Time.realtimeSinceStartup + 1f;
                SubsystemManager.GetSubsystems(_inputs);
                foreach (var input in _inputs)
                    if (!_subscribedInputs.Contains(input))
                    {
                        input.trackingOriginUpdated += OnOriginChanged;
                        _subscribedInputs.Add(input);
                    }
            }
            if (head == null || targetsRoot == null || leftTarget == null || rightTarget == null)
            {
                InvalidateCandidate("Faltan referencias de cámara/objetivos.");
                return;
            }
            if (!_focused || !IsHeadTracked())
            {
                if (IsFixed) ResetPlacement();
                InvalidateCandidate("Esperando seguimiento del visor.");
                return;
            }
            MRUK mruk = MRUK.Instance;
            MRUKRoom room = mruk != null ? mruk.GetCurrentRoom() : null;
            if (room == null)
            {
                if (IsFixed) ResetPlacement();
                InvalidateCandidate(roomLoader != null ? roomLoader.Message : "Sin habitación. Permite datos espaciales y completa Space Setup en el visor.");
                return;
            }
            if (requireDeviceRoom && !room.IsLocal)
            {
                if (IsFixed) ResetPlacement();
                InvalidateCandidate("Habitación simulada: no se usa como pared física.");
                return;
            }
            bool locked = !requireWorldLock || mruk.IsWorldLockActive;
            if (!locked)
            {
                if (IsFixed || _wasWorldLocked) ResetPlacement();
                _wasWorldLocked = false;
                InvalidateCandidate("Localizando habitación. Mira el entorno; no avances hacia la pared.");
                return;
            }
            _wasWorldLocked = true;
            if (IsFixed)
            {
                if (_selectedWall == null || room != _watchedRoom || !_selectedWall.gameObject.activeInHierarchy)
                {
                    ResetPlacement();
                    return;
                }
                SetTargetsVisible(true);
                Message = "Pared fijada";
                return;
            }
            WatchRoom(room);
            FindCandidate(room);
        }

        public bool IsHeadTracked()
        {
            if (!_focused) return false;
            InputDevice device = InputDevices.GetDeviceAtXRNode(XRNode.Head);
            return device.isValid && device.TryGetFeatureValue(CommonUsages.isTracked, out bool tracked) && tracked &&
                device.TryGetFeatureValue(CommonUsages.trackingState, out InputTrackingState state) &&
                (state & (InputTrackingState.Position | InputTrackingState.Rotation)) ==
                (InputTrackingState.Position | InputTrackingState.Rotation);
        }

        private void FindCandidate(MRUKRoom room)
        {
            Vector3 gaze = Vector3.ProjectOnPlane(head.forward, Vector3.up);
            if (gaze.sqrMagnitude < 0.01f) { InvalidateCandidate("Mira hacia una pared."); return; }
            Vector3 origin = head.position - Vector3.up * heightBelowEyes;
            Ray ray = new Ray(origin, gaze.normalized);
            if (!room.Raycast(ray, maxWallDistance, new LabelFilter(MRUKAnchor.SceneLabels.WALL_FACE),
                out RaycastHit hit, out MRUKAnchor wall) || wall == null || !wall.PlaneRect.HasValue)
            {
                InvalidateCandidate("Mira una pared reconocida en el escaneo.");
                return;
            }
            Vector3 normal = wall.transform.forward;
            if (Mathf.Abs(Vector3.Dot(normal, Vector3.up)) > 0.20f)
            {
                InvalidateCandidate("Selecciona una pared vertical."); return;
            }
            if (Vector3.Dot(normal, head.position - hit.point) < 0f) normal = -normal;
            Vector3 userRight = RehabWallMath.UserRight(normal);
            if (targetSeparation < 2f * (circleRadius + 0.01f))
            {
                InvalidateCandidate("La separación configurada solapa los círculos."); return;
            }
            Vector3 left = hit.point - userRight * (targetSeparation * 0.5f);
            Vector3 right = hit.point + userRight * (targetSeparation * 0.5f);
            if (!CircleFits(wall, left, normal) || !CircleFits(wall, right, normal))
            {
                InvalidateCandidate("Busca una zona más amplia, lejos de bordes, puertas y ventanas."); return;
            }
            if (KnownObstacleInPath(room, wall, left) || KnownObstacleInPath(room, wall, right))
            {
                InvalidateCandidate("El escaneo indica un objeto delante. Busca una zona despejada."); return;
            }
            _candidateWall = wall;
            _candidateCentre = hit.point;
            _candidateNormal = normal;
            HasCandidate = true;
            ApplyTargets(hit.point, normal);
            SetTargetsVisible(true);
            Message = "Comprueba la pared real y fija con un pellizco derecho o el gatillo derecho.";
        }

        private bool CircleFits(MRUKAnchor wall, Vector3 centre, Vector3 normal)
        {
            Vector3 u = RehabWallMath.UserRight(normal);
            Vector3 v = Vector3.Cross(normal, u).normalized;
            float radius = circleRadius + wallEdgeMargin;
            if (!InsideBoundary(wall, centre)) return false;
            for (int i = 0; i < 24; i++)
            {
                float angle = i * Mathf.PI * 2f / 24f;
                if (!InsideBoundary(wall, centre + radius * (u * Mathf.Cos(angle) + v * Mathf.Sin(angle))))
                    return false;
            }
            // Rechazo conservador de marcos y elementos adosados conocidos. No prueba ausencia de obstáculos reales.
            if (wall.ChildAnchors == null) return true;
            foreach (var child in wall.ChildAnchors)
            {
                if (child == null || !child.PlaneRect.HasValue) continue;
                var forbidden = MRUKAnchor.SceneLabels.DOOR_FRAME | MRUKAnchor.SceneLabels.WINDOW_FRAME |
                    MRUKAnchor.SceneLabels.WALL_ART;
                if ((child.Label & forbidden) == 0) continue;
                Vector3 local = child.transform.InverseTransformPoint(centre);
                Rect rect = child.PlaneRect.Value;
                float sx = Mathf.Max(0.0001f, Mathf.Abs(child.transform.lossyScale.x));
                float sy = Mathf.Max(0.0001f, Mathf.Abs(child.transform.lossyScale.y));
                rect.xMin -= radius / sx; rect.xMax += radius / sx;
                rect.yMin -= radius / sy; rect.yMax += radius / sy;
                if (rect.Contains(new Vector2(local.x, local.y))) return false;
            }
            return true;
        }

        private static bool InsideBoundary(MRUKAnchor wall, Vector3 point)
        {
            Vector3 local = wall.transform.InverseTransformPoint(point);
            Vector2 xy = new Vector2(local.x, local.y);
            if (wall.PlaneBoundary2D != null && wall.PlaneBoundary2D.Count >= 3)
                return wall.IsPositionInBoundary(xy);
            return wall.PlaneRect.HasValue && wall.PlaneRect.Value.Contains(xy);
        }

        private bool KnownObstacleInPath(MRUKRoom room, MRUKAnchor wall, Vector3 point)
        {
            Vector3 delta = point - head.position;
            float distance = delta.magnitude;
            if (distance < 0.01f) return true;
            Ray ray = new Ray(head.position, delta / distance);
            foreach (var anchor in room.Anchors)
            {
                if (anchor == null || anchor == wall || !anchor.VolumeBounds.HasValue) continue;
                if (anchor.Raycast(ray, Mathf.Max(0f, distance - 0.08f), out RaycastHit unused)) return true;
            }
            return false;
        }

        private void ApplyTargets(Vector3 centre, Vector3 normal)
        {
            Quaternion rotation = Quaternion.LookRotation(normal, Vector3.up);
            targetsRoot.SetPositionAndRotation(centre, rotation);
            Vector3 side = RehabWallMath.UserRight(normal) * (targetSeparation * 0.5f);
            leftTarget.SetPositionAndRotation(centre - side + normal * visualWallOffset, rotation);
            rightTarget.SetPositionAndRotation(centre + side + normal * visualWallOffset, rotation);
        }

        [ContextMenu("Fijar pared candidata")]
        public void ConfirmPlacement()
        {
            if (!Application.isPlaying || IsFixed || !HasCandidate || _candidateWall == null || !IsHeadTracked()) return;
            if (requireWorldLock && (MRUK.Instance == null || !MRUK.Instance.IsWorldLockActive)) return;
            ApplyTargets(_candidateCentre, _candidateNormal);
            _selectedWall = _candidateWall;
            // Sólo reparentamos nuestros objetivos; nunca movemos/modificamos los anchors de MRUK.
            targetsRoot.SetParent(_selectedWall.transform, true);
            IsFixed = true;
            PlacementVersion++;
            Message = "Pared fijada. Prepara una postura cómoda para calibrar.";
        }

        [ContextMenu("Volver a elegir pared")]
        public void ResetPlacement()
        {
            if (targetsRoot != null) targetsRoot.SetParent(null, true);
            IsFixed = false;
            HasCandidate = false;
            _selectedWall = null;
            _candidateWall = null;
            PlacementVersion++;
            SetTargetsVisible(false);
            Message = "Vuelve a elegir y comprobar la pared.";
        }

        private void InvalidateCandidate(string message)
        {
            HasCandidate = false;
            _candidateWall = null;
            Message = message;
            SetTargetsVisible(false);
        }
        private void SetTargetsVisible(bool visible) { if (targetsRoot != null) targetsRoot.gameObject.SetActive(visible); }
        private void WatchRoom(MRUKRoom room)
        {
            if (_watchedRoom == room) return;
            if (_watchedRoom != null)
            {
                _watchedRoom.AnchorRemovedEvent.RemoveListener(OnAnchorChanged);
                _watchedRoom.AnchorUpdatedEvent.RemoveListener(OnAnchorChanged);
            }
            _watchedRoom = room;
            if (_watchedRoom != null)
            {
                _watchedRoom.AnchorRemovedEvent.AddListener(OnAnchorChanged);
                _watchedRoom.AnchorUpdatedEvent.AddListener(OnAnchorChanged);
            }
        }
        private void OnAnchorChanged(MRUKAnchor anchor)
        {
            if (anchor == _selectedWall || anchor == _candidateWall) ResetPlacement();
        }
    }
}
