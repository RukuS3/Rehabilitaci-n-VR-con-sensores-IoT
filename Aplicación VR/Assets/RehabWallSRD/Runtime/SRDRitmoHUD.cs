using System;
using System.Globalization;
using TMPro;
using UnityEngine;
using UnityEngine.UI;

namespace RehabWall.SRD
{
    /// <summary>
    /// Lo único que el paciente necesita ver mientras trabaja: en qué está, cuánto
    /// le queda y cuándo descansa.
    ///
    /// Va anclado sobre los círculos de la pared, que es donde ya tiene los ojos, y
    /// no 22° más abajo como el HUD de detalle. Todo lo que es para quien monta el
    /// sistema —UUID, telemetría, centímetros y grados por mano— vive en el panel
    /// de muñeca del registro 1 Hz.
    ///
    /// Los datos de ritmo ya venían en cada pulso del protocolo y no se estaban
    /// usando: se resumían en una frase dentro de la caja de depuración.
    /// </summary>
    [DefaultExecutionOrder(750)]
    [DisallowMultipleComponent]
    public sealed class SRDRitmoHUD : MonoBehaviour
    {
        public SRDPostureSender sender;
        public SRDSessionProtocol protocol;
        [Tooltip("Altura del cartel sobre el centro de los dos círculos, en metros.")]
        [Range(0.1f, 1f)] public float alturaSobreCirculos = 0.45f;
        [Tooltip("Distancia a la que sigue la mirada mientras la pared no esté fijada.")]
        [Range(0.6f, 3f)] public float distanciaSinPared = 1.3f;

        private RectTransform _raiz;
        private TextMeshProUGUI _titulo, _numero;
        private RectTransform _barra, _barraRelleno;
        private Image _fondoBarra, _relleno;
        private RehabPanelFollow _follow;
        private Transform _head;

        // Anclaje local de la cuenta atrás. El pulso llega cada 0,5 s en el mejor
        // caso y cada 5 s en el peor, así que pintar directamente lo último recibido
        // haría saltar el número. Se ancla al recibir y se interpola con el reloj
        // local; si el pulso deja de estar fresco se deja de contar, en vez de seguir
        // bajando un número que ya no se sabe si es cierto.
        private SRDSessionProtocol.State _ultimoEstado;
        private float _anclaLocal = -1f, _segundosAlAnclar, _totalAlAnclar;

        private void Start()
        {
            if (sender == null) sender = GetComponent<SRDPostureSender>();
            if (sender == null || sender.exercise == null || sender.exercise.head == null)
            {
                Debug.LogWarning("SRDRitmoHUD: faltan el emisor o la cámara del ejercicio; me apago.", this);
                enabled = false;
                return;
            }
            // El protocolo no se exige aquí: SRDPostureSender lo añade en su OnEnable,
            // así que en modo edición no existe en la escena y en ejecución aparece
            // solo. Se resuelve de forma perezosa en LateUpdate.
            _head = sender.exercise.head;
            Construir();
        }

        private void OnDestroy() { if (_raiz != null) Destroy(_raiz.gameObject); }

        private void Construir()
        {
            var go = new GameObject("SRD_Ritmo", typeof(RectTransform), typeof(Canvas));
            _raiz = go.GetComponent<RectTransform>();
            _raiz.sizeDelta = new Vector2(620f, 280f);
            // Sobre la pared, a distancia de brazo: 620 x 0.0006 = 37 cm de ancho,
            // unos 30° a 70 cm. Lo bastante grande para reconocerlo sin leerlo.
            _raiz.localScale = Vector3.one * 0.0006f;
            var canvas = go.GetComponent<Canvas>();
            canvas.renderMode = RenderMode.WorldSpace;
            canvas.worldCamera = _head.GetComponent<Camera>();
            // Por debajo del panel de conexión (15) y del rayo (30): si el paciente
            // abre el panel, lo que manda es el panel.
            canvas.sortingOrder = 12;

            var fondo = RehabUIKit.Fondo2D(_raiz, RehabUIKit.Fondo);
            fondo.raycastTarget = false;

            _titulo = RehabUIKit.Etiqueta(_raiz, "", new Vector2(0f, 96f), new Vector2(580f, 64f),
                RehabUIKit.TituloPt, TextAlignmentOptions.Center);
            _numero = RehabUIKit.Etiqueta(_raiz, "", new Vector2(0f, -6f), new Vector2(580f, 140f),
                120f, TextAlignmentOptions.Center);

            _barra = Rect(_raiz, "Barra", new Vector2(0f, -108f), new Vector2(540f, 22f));
            _fondoBarra = _barra.gameObject.AddComponent<Image>();
            _fondoBarra.color = RehabUIKit.Apagado;
            _fondoBarra.raycastTarget = false;
            // Pivote a la izquierda para poder vaciarla con la escala, sin sprites.
            _barraRelleno = Rect(_barra, "Relleno", Vector2.zero, new Vector2(540f, 22f));
            _barraRelleno.anchorMin = _barraRelleno.anchorMax = new Vector2(0.5f, 0.5f);
            _barraRelleno.pivot = new Vector2(0f, 0.5f);
            _barraRelleno.anchoredPosition = new Vector2(-270f, 0f);
            _relleno = _barraRelleno.gameObject.AddComponent<Image>();
            _relleno.raycastTarget = false;

            _follow = RehabUIFollow.AsBadge(go, _head, distanciaSinPared, 0.15f);
        }

        private static RectTransform Rect(Transform padre, string nombre, Vector2 pos, Vector2 tamano)
        {
            var go = new GameObject(nombre, typeof(RectTransform));
            var rect = go.GetComponent<RectTransform>();
            rect.SetParent(padre, false);
            rect.anchorMin = rect.anchorMax = rect.pivot = new Vector2(0.5f, 0.5f);
            rect.sizeDelta = tamano; rect.anchoredPosition = pos;
            return rect;
        }

        private void LateUpdate()
        {
            if (_raiz == null) return;
            if (protocol == null) protocol = GetComponent<SRDSessionProtocol>();
            Colocar();
            Pintar();
        }

        /// <summary>
        /// Sobre los círculos cuando la pared está fijada; mientras tanto, siguiendo
        /// la mirada. Es el mismo criterio que ya usa la insignia del panel SRD.
        /// </summary>
        private void Colocar()
        {
            // Pared: sobre los círculos. Suelo: entre las manos, bajo la cara. Lo decide
            // cada ejercicio; aquí solo se coloca y se orienta hacia la cabeza.
            Vector3 punto = Vector3.zero, arriba = Vector3.up;
            bool anclado = sender.exercise != null &&
                sender.exercise.TryGetHudAnchor(RehabExercise.HudSlot.Ritmo, alturaSobreCirculos, out punto, out arriba);
            if (_follow != null && _follow.enabled == anclado) _follow.enabled = !anclado;
            if (!anclado) return;

            _raiz.position = punto;
            Vector3 haciaMi = _raiz.position - _head.position;
            if (haciaMi.sqrMagnitude > 0.01f)
                _raiz.rotation = Quaternion.LookRotation(haciaMi, arriba);
        }

        private void Pintar()
        {
            string titulo, numero = "";
            Color color = RehabUIKit.Acento;
            float fraccion = -1f;

            var estado = protocol != null ? protocol.Current : null;
            if (protocol == null || !protocol.Fresh || estado == null)
            {
                // Sin confirmación reciente no se inventa una cuenta atrás.
                titulo = "ESPERANDO AL SERVIDOR";
                color = RehabUIKit.Apagado;
                _ultimoEstado = null; _anclaLocal = -1f;
            }
            else if (sender.SelectedSessionEnded)
            {
                titulo = sender.SessionOutcomeText.ToUpperInvariant();
                color = titulo.Contains("CANCEL") ? RehabUIKit.Peligro : RehabUIKit.Exito;
            }
            else if (estado.phase == "completada") { titulo = "SESIÓN COMPLETADA"; color = RehabUIKit.Exito; }
            else if (estado.phase == "cancelada") { titulo = "SESIÓN CANCELADA"; color = RehabUIKit.Peligro; }
            else if (estado.phase == "sin_sesion") { titulo = "INICIA EN LA TABLET"; color = RehabUIKit.Apagado; }
            else if (estado.phase == "version_anterior") { titulo = "SESIÓN ANTIGUA"; color = RehabUIKit.Aviso; }
            else if (sender.SelectedSession == null || sender.SelectedSession.id != estado.session_id)
            { titulo = "ELIGE LA SESIÓN"; color = RehabUIKit.Aviso; }
            else if (estado.phase == "descanso")
            {
                Anclar(estado, SegundosDeDescanso(estado), Mathf.Max(1, estado.rest_seconds));
                titulo = "DESCANSO";
                numero = Mathf.CeilToInt(Restante()).ToString();
                fraccion = Fraccion();
                color = RehabUIKit.Acento;
            }
            else if (!estado.capture_allowed && protocol.WaitingForSensor)
            {
                // Ejercicio 2: el ultrasónico aún no está presente; las manos pueden estar bien.
                titulo = "ESPERANDO EL SENSOR";
                color = RehabUIKit.Aviso;
                _ultimoEstado = null; _anclaLocal = -1f;
            }
            else if (!estado.capture_allowed)
            {
                titulo = "COLOCA LAS MANOS";
                color = RehabUIKit.Aviso;
                _ultimoEstado = null; _anclaLocal = -1f;
            }
            else if (sender.exercise != null && sender.exercise.TryGetRepetitions(out int hechas, out int meta))
            {
                // Repeticiones fijas (ejercicio 3): se cuentan repeticiones, no segundos.
                titulo = "SERIE " + estado.current_series + " DE " + estado.series;
                numero = Mathf.Min(hechas, meta) + "/" + meta;
                fraccion = Mathf.Clamp01((float)hechas / meta);
                color = hechas >= meta ? RehabUIKit.Exito : RehabUIKit.Acento;
                _ultimoEstado = null; _anclaLocal = -1f;
            }
            else
            {
                float total = Mathf.Max(1f, estado.repetitions * estado.repetition_seconds);
                Anclar(estado, total - estado.work_seconds, total);
                titulo = "SERIE " + estado.current_series + " DE " + estado.series;
                numero = Mathf.CeilToInt(Restante()).ToString();
                fraccion = Fraccion();
                color = RehabUIKit.Exito;
            }

            _titulo.text = titulo;
            _numero.text = numero;
            // Sin número el cartel es sólo un rótulo: el título ocupa el centro.
            _numero.gameObject.SetActive(numero.Length > 0);
            _barra.gameObject.SetActive(fraccion >= 0f);
            if (fraccion >= 0f)
            {
                _barraRelleno.sizeDelta = new Vector2(540f * Mathf.Clamp01(fraccion), 22f);
                _relleno.color = color;
            }
            _titulo.color = numero.Length > 0 ? RehabUIKit.Texto : color;
        }

        /// <summary>Segundos de descanso que quedan según el reloj del servidor.</summary>
        private static float SegundosDeDescanso(SRDSessionProtocol.State estado)
        {
            if (!Fecha(estado.rest_until, out DateTime fin) || !Fecha(estado.server_now, out DateTime ahora))
                return Mathf.Max(0, estado.rest_seconds);
            return (float)Math.Max(0d, (fin - ahora).TotalSeconds);
        }

        private static bool Fecha(string texto, out DateTime valor)
        {
            valor = default;
            return !string.IsNullOrEmpty(texto) && DateTime.TryParse(texto, CultureInfo.InvariantCulture,
                DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal, out valor);
        }

        /// <summary>
        /// Fija el origen de la cuenta atrás. Se reancla cuando llega un pulso nuevo,
        /// y también si lo que dice el servidor se separa más de segundo y medio de
        /// lo que estábamos contando: así una pausa o un salto del servidor se
        /// corrigen, pero el jitter normal de la red no se ve.
        /// </summary>
        private void Anclar(SRDSessionProtocol.State estado, float segundos, float total)
        {
            bool nuevo = !ReferenceEquals(_ultimoEstado, estado);
            bool desviado = _anclaLocal < 0f || Mathf.Abs(Restante() - segundos) > 1.5f;
            if (!nuevo && !desviado) return;
            _ultimoEstado = estado;
            _anclaLocal = Time.realtimeSinceStartup;
            _segundosAlAnclar = Mathf.Max(0f, segundos);
            _totalAlAnclar = Mathf.Max(1f, total);
        }

        private float Restante()
        {
            if (_anclaLocal < 0f) return 0f;
            return Mathf.Max(0f, _segundosAlAnclar - (Time.realtimeSinceStartup - _anclaLocal));
        }

        private float Fraccion() => _totalAlAnclar <= 0f ? 0f : Mathf.Clamp01(Restante() / _totalAlAnclar);
    }
}
