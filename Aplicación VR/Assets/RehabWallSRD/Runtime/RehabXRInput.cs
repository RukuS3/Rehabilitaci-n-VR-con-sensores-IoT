using System.Collections.Generic;
using UnityEngine;
using UnityEngine.XR;
using UnityEngine.XR.Interaction.Toolkit.Interactors;
using UnityEngine.XR.Interaction.Toolkit.Interactors.Visuals;
using Nueva = UnityEngine.InputSystem;

namespace RehabWall.SRD
{
    /// <summary>
    /// Alimenta el "clic" de los rayos de XRI desde el gatillo del mando y los hace
    /// salir por la pose de PUNTERÍA del mando en vez de por la del puño.
    ///
    /// Por qué así y no con un asset de acciones de entrada: el resto del proyecto
    /// ya lee el gatillo con InputDevices/CommonUsages, y montar el sistema de
    /// acciones de XRI obligaría a arrastrar los Starter Assets y a tener la
    /// entrada repartida en dos sitios. Los interactores quedan en modo manual
    /// (ManualValue) y este componente les inyecta el estado cada fotograma.
    ///
    /// La puntería sí sale del Input System, y no por capricho: los rayos cuelgan
    /// de RightHandAnchor/LeftHandAnchor del OVRCameraRig, que OVRCameraRig llena
    /// con OVRInput.GetLocalControllerRotation() — la pose de AGARRE. El +Z del
    /// agarre sigue el eje del mango y apunta hacia abajo, así que el rayo caía por
    /// debajo de lo que el usuario creía estar señalando: en el panel del teclado
    /// el láser pasaba por debajo de las teclas y no se podía pulsar nada.
    /// El perfil de OpenXR que usa el proyecto (Meta Quest Touch Plus, el mando del
    /// Quest 3 y 3S) publica las dos poses por separado, atadas a rutas distintas:
    ///     devicePose  -> /input/grip/pose   (el puño, lo que veníamos usando)
    ///     pointer     -> /input/aim/pose    (la puntería real)
    /// UnityEngine.XR.CommonUsages sólo expone la del puño, así que la de puntería
    /// hay que leerla por Input System. No hace falta ningún asset de acciones: se
    /// lee el control del dispositivo directamente, igual de puntual que
    /// InputDevices.GetDeviceAtXRNode. Y el ángulo lo da el runtime de Meta medido
    /// para ese mando, en vez de un desvío fijo a ojo.
    ///
    /// Los rayos se apagan cuando su mando no está rastreado, para que no quede
    /// un láser clavado apuntando a ninguna parte.
    /// </summary>
    // NO adelantar este número por delante de los interactores (-99).
    // QueueManualState es una cola de UN fotograma: marca su estado para
    // Time.frameCount + 1, y el interactor lo consume al leerlo. Si este
    // componente corre ANTES que el interactor, vuelve a encolar antes de que
    // nadie haya leído, empuja el objetivo un fotograma más allá y el estado no
    // llega a aplicarse nunca: el gatillo deja de registrarse por completo.
    // Debe correr DESPUÉS del interactor, que ya consumió lo del fotograma
    // anterior. La pose no sufre por esto: se escribe además en
    // Application.onBeforeRender, que va al final de todo.
    [DefaultExecutionOrder(-50)]
    [DisallowMultipleComponent]
    public sealed class RehabXRInput : MonoBehaviour
    {
        [Tooltip("Rayo de la mano izquierda. Si se deja vacío se busca por nombre al arrancar.")]
        public XRRayInteractor rayoIzquierdo;
        [Tooltip("Rayo de la mano derecha. Si se deja vacío se busca por nombre al arrancar.")]
        public XRRayInteractor rayoDerecho;
        [Tooltip("Oculta el rayo cuando el mando no está rastreado.")]
        public bool ocultarSinSeguimiento = true;
        [Tooltip("Hace salir el rayo por la pose de puntería del mando en vez de por la del puño.")]
        public bool usarPosePunteria = true;
        [Tooltip("Punto en el extremo del rayo. Sin él no se ve dónde aterriza.")]
        public bool mostrarReticula = true;
        [Range(0.004f, 0.05f)] public float tamanoReticula = 0.012f;

        /// <summary>Cómo se llena el origen de puntería.</summary>
        private enum Modo
        {
            /// <summary>Pose absoluta colgada del espacio de seguimiento. Lo preferible.</summary>
            Absoluto,
            /// <summary>Desvío de la puntería respecto al puño, colgado del propio rayo.
            /// Para cuando no aparece un espacio de seguimiento donde anclar.</summary>
            Delta,
        }

        /// <summary>Origen de puntería de un rayo y los controles de los que se llena.</summary>
        private sealed class Punteria
        {
            public Transform origen;
            public XRRayInteractor rayo;
            public bool izquierda;
            public Modo modo;
            public Nueva.InputDevice mando;
            public Nueva.Controls.Vector3Control punteriaPos;
            public Nueva.Controls.QuaternionControl punteriaRot;
            public Nueva.Controls.Vector3Control punoPos;
            public Nueva.Controls.QuaternionControl punoRot;
            public bool avisado, trazado;
        }
        private Punteria _punteriaIzquierda, _punteriaDerecha;
        private readonly List<GameObject> _creados = new List<GameObject>();

        private bool _pausado;
        private bool _enfocado = true;
        private readonly List<InputDevice> _dispositivos = new List<InputDevice>();

        private void OnEnable()
        {
            if (rayoIzquierdo == null || rayoDerecho == null) Localizar();
            // Sólo la primera vez: si no, cada reactivación colgaría otro origen
            // del espacio de seguimiento y dejaría el anterior suelto.
            if (_punteriaIzquierda == null) _punteriaIzquierda = Preparar(rayoIzquierdo, true);
            if (_punteriaDerecha == null) _punteriaDerecha = Preparar(rayoDerecho, false);
            // El visual de la línea se actualiza en BeforeRender; si la pose sólo se
            // escribiera en Update, el láser dibujado iría un paso por detrás de la mano.
            Application.onBeforeRender += AplicarPunterias;
        }

        private void OnApplicationPause(bool pausado) { _pausado = pausado; if (pausado) Soltar(); }
        private void OnApplicationFocus(bool enfocado) { _enfocado = enfocado; if (!enfocado) Soltar(); }
        private void OnDisable()
        {
            Application.onBeforeRender -= AplicarPunterias;
            Soltar();
        }
        private void OnDestroy()
        {
            foreach (var objeto in _creados) if (objeto != null) Destroy(objeto);
            _creados.Clear();
        }

        private void Localizar()
        {
            var rayos = FindObjectsByType<XRRayInteractor>(FindObjectsInactive.Include, FindObjectsSortMode.None);
            foreach (var r in rayos)
            {
                if (r.name.EndsWith("_I")) rayoIzquierdo = r;
                else if (r.name.EndsWith("_D")) rayoDerecho = r;
            }
            if (rayoIzquierdo == null && rayoDerecho == null)
                Debug.LogWarning("RehabXRInput: no se encontraron rayos de XRI en la escena.", this);
        }

        private void Update()
        {
            if (_pausado || !_enfocado) return;
            AplicarPunterias();
            Alimentar(rayoIzquierdo, XRNode.LeftHand);
            Alimentar(rayoDerecho, XRNode.RightHand);
        }

        private void Alimentar(XRRayInteractor rayo, XRNode nodo)
        {
            if (rayo == null) return;

            InputDevice mando = InputDevices.GetDeviceAtXRNode(nodo);
            bool rastreado = mando.isValid &&
                mando.TryGetFeatureValue(CommonUsages.isTracked, out bool seguido) && seguido;

            if (ocultarSinSeguimiento && rayo.gameObject.activeSelf != rastreado)
                rayo.gameObject.SetActive(rastreado);
            if (!rastreado) return;

            // Valor analógico cuando el mando lo da; si no, el booleano del gatillo.
            float valor = mando.TryGetFeatureValue(CommonUsages.trigger, out float analogico) ? analogico : 0f;
            bool pulsado = mando.TryGetFeatureValue(CommonUsages.triggerButton, out bool boton) && boton;
            if (!pulsado && valor > 0.6f) pulsado = true;   // umbral por si falta el booleano

            float analogicoFinal = pulsado ? Mathf.Max(valor, 1f) : valor;
            rayo.selectInput.QueueManualState(pulsado, analogicoFinal);
            // XRI usa una entrada SEPARADA para pulsar interfaz. Sin esta, el rayo
            // resalta los botones pero el gatillo no los activa nunca: era justo el
            // sintoma reportado, "el cursor lo detecta pero no presiona".
            rayo.uiPressInput.QueueManualState(pulsado, analogicoFinal);
        }

        /// <summary>
        /// Cuelga un transform que llevará la pose de puntería y se lo da al rayo
        /// como origen.
        ///
        /// Preferentemente bajo el espacio de seguimiento, porque lo que publica
        /// Input System son coordenadas de ese espacio: colgarlo ahí evita toda
        /// conversión y saca a OVRInput del camino, que es de donde venía el error.
        /// Si no aparece ese espacio se recurre al desvío puntería-respecto-a-puño,
        /// que no depende de la jerarquía: ambas poses salen del mismo mando y en el
        /// mismo espacio, así que su diferencia vale colgada del propio rayo, que ya
        /// lleva la del puño puesta por el anclaje del OVRCameraRig.
        /// </summary>
        private Punteria Preparar(XRRayInteractor rayo, bool izquierda)
        {
            if (rayo == null) return null;
            PrepararLinea(rayo);
            if (!usarPosePunteria) return null;

            Transform espacio = EspacioDeSeguimiento(rayo.transform);
            var objeto = new GameObject(rayo.name + "_OrigenPunteria");
            _creados.Add(objeto);
            Transform origen = objeto.transform;
            Modo modo;
            if (espacio != null) { origen.SetParent(espacio, false); modo = Modo.Absoluto; }
            else { origen.SetParent(rayo.transform, false); modo = Modo.Delta; }

            // Sólo se avisa del camino inesperado; el normal no necesita ruido.
            if (espacio == null)
                Debug.LogWarning("[RehabXRInput] " + rayo.name + ": no encontre espacio de seguimiento, " +
                    "tiro del desvio puño->punteria. Cadena = " + Cadena(rayo.transform), this);
            rayo.rayOriginTransform = origen;
            return new Punteria { origen = origen, rayo = rayo, izquierda = izquierda, modo = modo };
        }

        /// <summary>
        /// El espacio de seguimiento por nombre. TrackingSpace es el del OVRCameraRig;
        /// los demás cubren un rig de XRI por si la escena se regenera con otro.
        /// </summary>
        private static Transform EspacioDeSeguimiento(Transform desde)
        {
            for (Transform actual = desde; actual != null; actual = actual.parent)
                if (actual.name == "TrackingSpace" || actual.name == "Camera Offset" ||
                    actual.name == "CameraOffset") return actual;
            return null;
        }

        /// <summary>La cadena de padres, para poder ver en el log por qué no se encontró.</summary>
        private static string Cadena(Transform desde)
        {
            string texto = "";
            for (Transform actual = desde; actual != null; actual = actual.parent)
                texto += (texto.Length == 0 ? "" : " < ") + actual.name;
            return texto;
        }

        private void AplicarPunterias()
        {
            Aplicar(_punteriaIzquierda);
            Aplicar(_punteriaDerecha);
        }

        private static void Aplicar(Punteria p)
        {
            if (p == null || p.origen == null) return;
            Resolver(p);
            if (p.punteriaPos == null || p.punteriaRot == null) return;

            Quaternion punteriaRot = p.punteriaRot.ReadValue();
            // Un mando que acaba de perderse publica el cuaternión en cero; asignarlo
            // deja el transform con una rotación inválida y el rayo apuntando a nada.
            if (!EsValido(punteriaRot)) return;
            Vector3 punteriaPos = p.punteriaPos.ReadValue();

            // El mando volvió después de haber caído: recupera el origen.
            if (p.rayo != null && p.rayo.rayOriginTransform != p.origen)
                p.rayo.rayOriginTransform = p.origen;

            if (p.modo == Modo.Absoluto)
            {
                p.origen.localPosition = punteriaPos;
                p.origen.localRotation = punteriaRot;
            }
            else
            {
                if (p.punoPos == null || p.punoRot == null) return;
                Quaternion punoRot = p.punoRot.ReadValue();
                if (!EsValido(punoRot)) return;
                Quaternion inversa = Quaternion.Inverse(punoRot);
                p.origen.localRotation = inversa * punteriaRot;
                p.origen.localPosition = inversa * (punteriaPos - p.punoPos.ReadValue());
            }
            Trazar(p, punteriaRot);
        }

        private static bool EsValido(Quaternion q) =>
            Mathf.Abs(q.x) + Mathf.Abs(q.y) + Mathf.Abs(q.z) + Mathf.Abs(q.w) > 0.001f;

        /// <summary>
        /// Una sola línea, la primera vez que la pose se aplica de verdad: qué mando
        /// hay, en qué modo y cuántos grados separan el puño de la puntería. Si eso
        /// saliera 0, el runtime daría la misma pose para ambos y este componente
        /// sobraría. Se lee con: adb logcat -s Unity:I
        /// </summary>
        private static void Trazar(Punteria p, Quaternion punteriaRot)
        {
            if (p.trazado || p.punoRot == null) return;
            p.trazado = true;
            Debug.Log("[RehabXRInput] " + (p.izquierda ? "I" : "D") + " " + p.mando.layout +
                " modo=" + p.modo + " corrige=" +
                Quaternion.Angle(p.punoRot.ReadValue(), punteriaRot).ToString("F0") + " grados");
        }

        /// <summary>
        /// Busca el mando y, dentro de él, los controles de puntería y de puño. Se
        /// repite mientras no haya mando porque el visor arranca sin ellos encendidos.
        /// </summary>
        private static void Resolver(Punteria p)
        {
            if (p.mando != null && p.mando.added) return;

            p.mando = Nueva.InputSystem.GetDevice<Nueva.XR.XRController>(
                p.izquierda ? Nueva.CommonUsages.LeftHand : Nueva.CommonUsages.RightHand);
            if (p.mando == null) { p.punteriaPos = null; p.punteriaRot = null; return; }

            // Por nombre y no por tipo concreto: así sirve igual para el Touch Plus del
            // Quest 3/3S y para cualquier otro perfil que publique la pose de puntería.
            p.punteriaPos = p.mando.TryGetChildControl<Nueva.Controls.Vector3Control>("pointerPosition");
            p.punteriaRot = p.mando.TryGetChildControl<Nueva.Controls.QuaternionControl>("pointerRotation");
            p.punoPos = p.mando.TryGetChildControl<Nueva.Controls.Vector3Control>("devicePosition");
            p.punoRot = p.mando.TryGetChildControl<Nueva.Controls.QuaternionControl>("deviceRotation");

            if ((p.punteriaPos == null || p.punteriaRot == null) && !p.avisado)
            {
                p.avisado = true;
                Debug.LogWarning("[RehabXRInput] " + p.mando.layout + " no publica pose de punteria. " +
                    "Devuelvo el rayo a su origen de siempre en vez de dejarlo clavado en el suelo.");
                // Sin pose que escribir, el origen se quedaría en el espacio de
                // seguimiento y el rayo saldría del suelo: peor que el fallo original.
                if (p.rayo != null) p.rayo.rayOriginTransform = null;
            }
        }

        /// <summary>
        /// Orden de dibujado del rayo y su retícula. Por encima de cualquier lienzo
        /// del proyecto: el panel de conexión usa 15, el registro de alineación 14 y
        /// RehabUIKit 10 por defecto.
        /// </summary>
        private const int OrdenDeDibujo = 30;

        /// <summary>Línea recta, por delante de los paneles, y un punto en la punta.</summary>
        private void PrepararLinea(XRRayInteractor rayo)
        {
            var visual = rayo.GetComponent<XRInteractorLineVisual>();
            if (visual == null) return;

            // El panel tapaba el láser. Los dos son transparentes y ninguno escribe
            // profundidad, así que entre ellos no decide quién está más cerca sino el
            // orden de dibujado: el lienzo iba en 15 y el LineRenderer en 0, de modo
            // que el panel se pintaba encima aunque el láser pasara por delante.
            var linea = rayo.GetComponent<LineRenderer>();
            if (linea != null) linea.sortingOrder = OrdenDeDibujo;

            // La línea se dibujaba curvada sin motivo. En XRInteractorLineVisual la
            // decisión de curvar es "overrideInteractorLineOrigin && hay impacto", sin
            // comprobar que el transform de sustitución no sea nulo — y aquí lo era.
            // El origen no llegaba a sustituirse (eso sí mira el nulo) pero la curva se
            // aplicaba igual. Para un panel plano la línea debe ser recta.
            visual.overrideInteractorLineOrigin = false;

            if (!mostrarReticula || visual.reticle != null) return;
            var punto = GameObject.CreatePrimitive(PrimitiveType.Sphere);
            punto.name = rayo.name + "_Reticula";
            _creados.Add(punto);
            // La esfera nace con collider: sin quitarlo el propio rayo se lo encontraría
            // delante. Destroy tarda hasta el fin del fotograma, así que además va a la
            // capa que el raycast ignora.
            var collider = punto.GetComponent<Collider>();
            if (collider != null) Destroy(collider);
            punto.layer = 2;   // Ignore Raycast
            punto.transform.localScale = Vector3.one * tamanoReticula;
            var render = punto.GetComponent<MeshRenderer>();
            render.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            render.receiveShadows = false;
            // Lo mismo que la línea: sin esto la retícula queda detrás del panel, que
            // es justo donde más falta hace verla.
            render.sortingOrder = OrdenDeDibujo;
            render.sharedMaterial = new Material(Shader.Find("Sprites/Default"))
            { color = new Color(0.24f, 0.68f, 0.9f, 0.95f) };
            visual.reticle = punto;
        }

        /// <summary>Suelta el gatillo en todos los rayos; evita un clic colgado al perder foco.</summary>
        private void Soltar()
        {
            Soltar(rayoIzquierdo);
            Soltar(rayoDerecho);
        }
        private static void Soltar(XRRayInteractor rayo)
        {
            if (rayo == null) return;
            rayo.selectInput.QueueManualState(false, 0f);
            // También la de interfaz: si sólo se suelta la de selección, al perder el
            // foco con el gatillo apretado queda una pulsación de UI colgada.
            rayo.uiPressInput.QueueManualState(false, 0f);
        }
    }
}
