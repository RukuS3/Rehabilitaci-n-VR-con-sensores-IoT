using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.XR.Interaction.Toolkit.UI;

namespace RehabWall.SRD
{
    /// <summary>
    /// Barra de agarre para mover el panel por el espacio, como las ventanas del
    /// sistema de Meta Horizon: apuntas a la barra, mantienes el gatillo y lo
    /// arrastras donde quieras. Al soltar, el panel se queda ahí.
    ///
    /// Por qué importa: un panel que persigue la mirada es imposible de tocar con
    /// el dedo, porque al bajar la vista hacia la mano el botón se aparta. Anclado
    /// en el espacio, el problema desaparece.
    ///
    /// Se apoya en los eventos de arrastre normales de uGUI, que el módulo de
    /// entrada de XRI ya genera a partir del rayo. No hace falta un interactor de
    /// agarre aparte ni colisionadores.
    /// </summary>
    [DisallowMultipleComponent]
    public sealed class RehabPanelHandle : MonoBehaviour,
        IBeginDragHandler, IDragHandler, IEndDragHandler
    {
        [Tooltip("El objeto que se mueve; normalmente la raíz del lienzo.")]
        public Transform panel;
        [Tooltip("La cámara del visor, para que el panel siga mirando al usuario.")]
        public Transform head;
        [Tooltip("Se apaga al arrastrar: a partir de ahí manda la colocación manual.")]
        public RehabPanelFollow follow;
        [Min(0.3f)] public float minDistance = 0.35f;
        [Min(0.5f)] public float maxDistance = 2.5f;

        public bool IsDragging { get; private set; }

        private float _distance;

        public void OnBeginDrag(PointerEventData eventData)
        {
            if (panel == null || !TryRay(eventData, out Vector3 origen, out Vector3 direccion)) return;
            // Se conserva la distancia a la que estaba: el panel no salta al agarrarlo.
            _distance = Mathf.Clamp(Vector3.Distance(origen, panel.position), minDistance, maxDistance);
            IsDragging = true;
            // La colocación manual gana sobre el seguimiento automático.
            if (follow != null) follow.enabled = false;
        }

        public void OnDrag(PointerEventData eventData)
        {
            if (!IsDragging || panel == null) return;
            if (!TryRay(eventData, out Vector3 origen, out Vector3 direccion)) return;

            Vector3 destino = origen + direccion * _distance;
            panel.position = destino;
            Encarar();
        }

        public void OnEndDrag(PointerEventData eventData) { IsDragging = false; }

        /// <summary>Lo trae de vuelta delante del usuario sin reactivar el seguimiento.</summary>
        public void Recentrar()
        {
            if (panel == null || head == null) return;
            Vector3 forward = Vector3.ProjectOnPlane(head.forward, Vector3.up);
            if (forward.sqrMagnitude < 0.0001f) forward = Vector3.forward;
            forward.Normalize();
            float d = follow != null ? follow.distance : 0.62f;
            float h = follow != null ? follow.height : -0.05f;
            panel.position = head.position + forward * d + Vector3.up * h;
            Encarar();
        }

        private void Encarar()
        {
            if (head == null) return;
            Vector3 hacia = Vector3.ProjectOnPlane(panel.position - head.position, Vector3.up);
            if (hacia.sqrMagnitude < 0.0001f) return;
            panel.rotation = Quaternion.LookRotation(hacia.normalized, Vector3.up);
        }

        /// <summary>
        /// Saca origen y dirección del rayo que está arrastrando. Con el mando llega
        /// un TrackedDeviceEventData con sus puntos; en el Editor, con ratón, se
        /// recurre a la cámara para poder probarlo sin visor.
        /// </summary>
        private bool TryRay(PointerEventData eventData, out Vector3 origen, out Vector3 direccion)
        {
            origen = Vector3.zero; direccion = Vector3.forward;
            if (eventData is TrackedDeviceEventData tracked &&
                tracked.rayPoints != null && tracked.rayPoints.Count >= 2)
            {
                origen = tracked.rayPoints[0];
                Vector3 delta = tracked.rayPoints[1] - tracked.rayPoints[0];
                if (delta.sqrMagnitude < 0.000001f) return false;
                direccion = delta.normalized;
                return true;
            }
            if (eventData.pressEventCamera != null)
            {
                Ray r = eventData.pressEventCamera.ScreenPointToRay(eventData.position);
                origen = r.origin; direccion = r.direction;
                return true;
            }
            return false;
        }
    }
}
