using UnityEngine;
using UnityEngine.XR;

namespace RehabWall.SRD
{
    /// <summary>
    /// Mantiene un panel delante del usuario, amortiguado.
    ///
    /// Por qué propio y no LazyFollow de XRI: en el visor el panel aparecía
    /// colocado y después no se movía nunca más. Es decir, su OnEnable corría pero
    /// su LateUpdate no, síntoma típico del recorte de código de IL2CPP sobre un
    /// tipo que sólo se instancia por AddComponent. Este componente vive en
    /// RehabWall.SRD.*, que el link.xml del proyecto ya preserva.
    ///
    /// Diferencia importante de comportamiento: la dirección se toma SÓLO del giro
    /// horizontal de la cabeza. Con la rotación completa, al mirar un poco hacia
    /// abajo —que es la postura natural— el panel se hundía y se quedaba por debajo
    /// de la línea de visión. Con giro horizontal, la altura es constante respecto
    /// a los ojos, que es lo que se espera de una interfaz anclada al cuerpo.
    /// </summary>
    [DefaultExecutionOrder(800)]
    [DisallowMultipleComponent]
    public sealed class RehabPanelFollow : MonoBehaviour
    {
        [Tooltip("La cámara del visor. Sin esto el componente no hace nada.")]
        public Transform head;
        [Tooltip("Distancia al usuario, en metros.")]
        [Min(0.3f)] public float distance = 1.35f;
        [Tooltip("Altura respecto a la línea de los ojos. Negativo = por debajo.")]
        public float height = -0.05f;
        [Tooltip("Grados de giro que se toleran antes de empezar a recolocar.")]
        [Range(0f, 40f)] public float deadZoneDegrees = 2f;
        [Tooltip("Mayor = más pegado a la cabeza. Menor = más perezoso.")]
        [Range(1f, 25f)] public float speed = 8f;
        [Tooltip("Coloca el panel delante una sola vez y se apaga, dejándolo anclado " +
                 "en el espacio como una ventana del sistema. Es lo que permite tocarlo " +
                 "con el dedo: si persigue la mirada, el botón se aparta al mirar la mano.")]
        public bool oneShot;

        private const float AnclarTrasSegundos = 1f;

        private bool _snap = true;
        private bool _paused;
        private bool _focused = true;
        private float _trackedTime;

        /// <summary>El visor ya reporta posición y rotación reales de la cabeza.</summary>
        private static bool SeguimientoValido()
        {
            InputDevice cabeza = InputDevices.GetDeviceAtXRNode(XRNode.Head);
            return cabeza.isValid &&
                cabeza.TryGetFeatureValue(CommonUsages.isTracked, out bool seguida) && seguida &&
                cabeza.TryGetFeatureValue(CommonUsages.trackingState, out InputTrackingState estado) &&
                (estado & (InputTrackingState.Position | InputTrackingState.Rotation)) ==
                (InputTrackingState.Position | InputTrackingState.Rotation);
        }

        /// <summary>Que la próxima colocación sea instantánea, sin verlo viajar.</summary>
        public void SnapNow() { _snap = true; }

        private void OnEnable() { _snap = true; _trackedTime = 0f; }
        private void OnApplicationPause(bool paused) { _paused = paused; if (!paused) _snap = true; }
        private void OnApplicationFocus(bool focused) { _focused = focused; if (focused) _snap = true; }

        private void LateUpdate()
        {
            if (head == null || _paused || !_focused) return;

            Vector3 forward = Vector3.ProjectOnPlane(head.forward, Vector3.up);
            if (forward.sqrMagnitude < 0.0001f) return;   // mirando justo arriba o abajo
            forward.Normalize();

            Vector3 goal = head.position + forward * distance + Vector3.up * height;
            Quaternion goalRotation = Quaternion.LookRotation(forward, Vector3.up);

            // Al arrancar, la cámara sigue en el origen hasta que el seguimiento de
            // cabeza inicializa. Anclar en ese instante dejaba el panel clavado a
            // los pies del usuario, atravesándolo, y sin forma de recuperarlo.
            // Hasta que el seguimiento lleve un segundo estable, se sigue colocando
            // cada fotograma y NO se ancla.
            bool listo = SeguimientoValido();
            _trackedTime = listo ? _trackedTime + Mathf.Clamp(Time.unscaledDeltaTime, 0f, 0.05f) : 0f;

            if (_snap || (oneShot && _trackedTime < AnclarTrasSegundos))
            {
                _snap = false;
                transform.SetPositionAndRotation(goal, goalRotation);
                // Modo ventana: colocado delante una vez y a partir de ahí quieto,
                // para poder moverlo a mano y tocarlo sin que se escape.
                if (oneShot && _trackedTime >= AnclarTrasSegundos) enabled = false;
                return;
            }
            if (oneShot) { transform.SetPositionAndRotation(goal, goalRotation); enabled = false; return; }

            // Zona muerta: por debajo de este giro no se toca nada, para que no
            // tiemble con los microajustes del cuello.
            Vector3 actual = transform.position - head.position;
            Vector3 deseado = goal - head.position;
            if (actual.sqrMagnitude > 0.0001f && deseado.sqrMagnitude > 0.0001f &&
                Vector3.Angle(actual, deseado) < deadZoneDegrees) return;

            float t = 1f - Mathf.Exp(-speed * Mathf.Clamp(Time.unscaledDeltaTime, 0f, 0.05f));
            transform.SetPositionAndRotation(
                Vector3.Lerp(transform.position, goal, t),
                Quaternion.Slerp(transform.rotation, goalRotation, t));
        }
    }
}
