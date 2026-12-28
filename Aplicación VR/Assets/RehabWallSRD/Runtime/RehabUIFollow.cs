using UnityEngine;

namespace RehabWall.SRD
{
    /// <summary>
    /// Configuración común del seguimiento de los paneles.
    ///
    /// Usa RehabPanelFollow, propio del proyecto, en lugar de LazyFollow de XRI.
    /// El motivo está documentado en RehabPanelFollow: en el visor el panel
    /// aparecía colocado y luego no volvía a moverse, porque el recorte de IL2CPP
    /// se llevaba su LateUpdate.
    /// </summary>
    public static class RehabUIFollow
    {
        /// <summary>
        /// Panel grande de configuración: se coloca delante al abrirse y después
        /// queda anclado en el espacio, como una ventana del sistema. Se mueve
        /// arrastrándolo por su barra. Es lo que permite tocarlo con el dedo.
        /// </summary>
        public static RehabPanelFollow AsPanel(GameObject target, Transform head, float distance, float height = -0.05f)
        {
            var follow = Apply(target, head, distance, height, 2f, 8f);
            if (follow != null) follow.oneShot = true;
            return follow;
        }

        /// <summary>Indicador pequeño: igual de pegado, algo más ágil.</summary>
        public static RehabPanelFollow AsBadge(GameObject target, Transform head, float distance, float height)
            => Apply(target, head, distance, height, 2f, 9f);

        private static RehabPanelFollow Apply(GameObject target, Transform head,
            float distance, float height, float deadZone, float speed)
        {
            if (target == null || head == null) return null;

            // Añadir el componente a un objeto ACTIVO ejecuta su OnEnable en el acto.
            // Se desactiva mientras se configura para que no corra sin referencias.
            var follow = target.GetComponent<RehabPanelFollow>();
            bool wasActive = target.activeSelf;
            if (follow == null)
            {
                if (wasActive) target.SetActive(false);
                follow = target.AddComponent<RehabPanelFollow>();
            }
            else wasActive = false;

            follow.head = head;
            follow.distance = distance;
            follow.height = height;
            follow.deadZoneDegrees = deadZone;
            follow.speed = speed;
            follow.SnapNow();

            if (wasActive) target.SetActive(true);
            return follow;
        }
    }
}
