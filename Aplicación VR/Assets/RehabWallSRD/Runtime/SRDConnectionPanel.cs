using System;
using TMPro;
using UnityEngine;
using UnityEngine.UI;
using UnityEngine.XR;

namespace RehabWall.SRD
{
    /// <summary>
    /// Panel World Space de preparación: puntero de cabeza + pellizco/gatillo o permanencia.
    /// Incluye teclado propio; no depende del teclado Android ni añade un EventSystem.
    /// Sólo suspende el componente del ejercicio mientras se usa la configuración.
    /// </summary>
    [DefaultExecutionOrder(700)]
    [DisallowMultipleComponent]
    public sealed class SRDConnectionPanel : MonoBehaviour
    {
        public SRDPostureSender sender;
        public bool showAtStartup = true;
        [Tooltip("Distancia del panel, en metros. Debe quedar al alcance del brazo " +
                 "para poder pulsar con el dedo: por encima de 0,7 m el dedo no llega.")]
        [Range(0.45f, 2.5f)] public float panelDistance = 0.62f;
        public bool IsOpen { get; private set; }

        private RectTransform _root, _page, _badge;
        private TextMeshProUGUI _stateText, _badgeText;
        // Se apaga cuando la insignia queda anclada a la pared del ejercicio.
        private RehabPanelFollow _badgeFollow, _rootFollow;
        private RehabPanelHandle _handle;
        private Transform _head;
        private GameObject _exerciseHud;
        private RehabExercise _pausedExercise;
        private bool _exerciseWasEnabled, _hudWasActive, _ownsExercisePause, _resumePending;
        private float _neutralTime;
        private string _email = "", _password = "", _field = "email";
        private bool _upper, _symbols, _oldMenu;
        private int _pageNumber, _seenVersion = -1;
        private bool _rebuild, _focused = true, _paused, _returnFromSystemMenu;

        private void Start()
        {
            if (sender == null) sender = GetComponent<SRDPostureSender>();
            if (sender == null || sender.exercise == null || sender.exercise.head == null)
            { Debug.LogWarning("SRD: falta la cámara del ejercicio para el panel VR.", this); enabled = false; return; }
            _head = sender.exercise.head;
            _exerciseHud = sender.exercise.Hud;
            _root = MakeCanvas("SRD_Preparacion", new Vector2(1120f, 850f));
            Background(_root, new Vector2(1120f, 850f), new Color(0.015f, 0.035f, 0.05f, 0.98f));
            // Escala menor que el 0.001 habitual SOLO en este panel: al acercarlo
            // para poder tocarlo con el dedo, a tamaño completo ocuparía casi todo
            // el campo de visión. 1120 x 0.00062 = 69 cm de ancho a 62 cm.
            _root.localScale = Vector3.one * 0.00062f;
            _page = MakeRect(_root, "Contenido", Vector2.zero, new Vector2(1120f, 850f));
            // Ya no hay puntero dibujado: el rayo del mando es el puntero.
            _badge = MakeCanvas("SRD_Estado", new Vector2(620f, 96f));
            Background(_badge, new Vector2(620f, 96f), RehabUIKit.Fondo);
            _badgeText = RehabUIKit.Etiqueta(_badge, "", Vector2.zero, new Vector2(595f, 88f), 22f,
                TextAlignmentOptions.Center);
            // La insignia entera es pulsable: apunta con el mando y gatillo para abrir.
            var abrir = RehabUIKit.Boton(_badge, "abrir-srd", "", Vector2.zero, new Vector2(620f, 96f),
                Show, new Color(1f, 1f, 1f, 0f));
            abrir.transition = Selectable.Transition.None;
            _badgeText.transform.SetAsLastSibling();
            _root.gameObject.SetActive(false);
            // Seguimiento amortiguado. La zona muerta del panel grande (30°) supera
            // su propio semiángulo, así que puedes apuntar a cualquier borde sin que
            // se mueva; sólo se recoloca al girarte de verdad.
            _rootFollow = RehabUIFollow.AsPanel(_root.gameObject, _head, panelDistance);
            CrearBarraDeAgarre();
            _badgeFollow = RehabUIFollow.AsBadge(_badge.gameObject, _head, 1.4f, 0.26f);
            PlaceBadgeAhead();
            if (showAtStartup) Show();
        }
        /// <summary>
        /// Barra superior para arrastrar el panel, como una ventana del sistema.
        /// Cuelga de la raíz y NO del contenido, porque el contenido se destruye y
        /// se reconstruye cada vez que cambia el estado; la barra debe sobrevivir.
        /// </summary>
        private void CrearBarraDeAgarre()
        {
            var barra = MakeRect(_root, "BarraAgarre", new Vector2(0f, 452f), new Vector2(1120f, 58f));
            var fondo = barra.gameObject.AddComponent<Image>();
            fondo.color = RehabUIKit.Acento;
            fondo.raycastTarget = true;              // es lo que recibe el arrastre
            _handle = barra.gameObject.AddComponent<RehabPanelHandle>();
            _handle.panel = _root;
            _handle.head = _head;
            _handle.follow = _rootFollow;
            RehabUIKit.Etiqueta(barra, ": : :   Arrastra con el gatillo para mover el panel",
                new Vector2(-120f, 0f), new Vector2(820f, 48f), RehabUIKit.NotaPt,
                TextAlignmentOptions.Center);
            RehabUIKit.Boton(barra, "recentrar", "Traer delante", new Vector2(420f, 0f),
                new Vector2(250f, 46f), () => { if (_handle != null) _handle.Recentrar(); },
                RehabUIKit.FondoSeccion, RehabUIKit.NotaPt);
        }

        private RectTransform MakeCanvas(string name, Vector2 size)
        {
            var go = new GameObject(name, typeof(RectTransform), typeof(Canvas));
            // Se destruyen en OnDestroy; no dependen de escalar el objeto RehabWall_System.
            var rect = go.GetComponent<RectTransform>();
            rect.sizeDelta = size; rect.localScale = Vector3.one * 0.001f;
            var canvas = go.GetComponent<Canvas>();
            canvas.renderMode = RenderMode.WorldSpace;
            canvas.worldCamera = _head.GetComponent<Camera>();
            canvas.sortingOrder = 15;
            // Sin este raycaster los botones no reciben nada aunque el rayo los cruce.
            go.AddComponent<UnityEngine.XR.Interaction.Toolkit.UI.TrackedDeviceGraphicRaycaster>();
            return rect;
        }

        public void Show()
        {
            if (_root == null || IsOpen || sender == null) return;
            sender.Disarm();
            IsOpen = true;
            if (!_ownsExercisePause)
            {
                _pausedExercise = sender.exercise;
                _exerciseHud = sender.exercise.Hud;
                _exerciseWasEnabled = sender.exercise.enabled;
                _hudWasActive = _exerciseHud != null && _exerciseHud.activeSelf;
                _ownsExercisePause = true;
            }
            _resumePending = false;
            sender.exercise.enabled = false;
            if (_exerciseHud != null) _exerciseHud.SetActive(false);
            // LazyFollow tiene snapOnEnable, así que al activarlo aparece ya colocado
            // delante y después sigue la mirada con amortiguación.
            _root.gameObject.SetActive(true); _badge.gameObject.SetActive(false);
            Rebuild();
        }
        public void Close()
        {
            if (!IsOpen) return;
            IsOpen = false;
            _password = "";
            if (_root != null) _root.gameObject.SetActive(false);
            // El pellizco/gatillo usado para cerrar no debe llegar al ejercicio
            // y arrancar una calibración por accidente. Espera la liberación.
            _resumePending = true; _neutralTime = 0f;
            if (_badge != null) { _badge.gameObject.SetActive(true); PlaceBadgeAhead(); }
        }
        private void OnDisable()
        {
            Close();
            RestoreExercise();
            _email = ""; _password = "";
            if (_badge != null) _badge.gameObject.SetActive(false);
        }
        private void OnEnable() { if (_badge != null && !IsOpen) _badge.gameObject.SetActive(true); }
        private void OnDestroy()
        {
            Close();
            RestoreExercise();
            if (_root != null) Destroy(_root.gameObject);
            if (_badge != null) Destroy(_badge.gameObject);
        }
        private void OnApplicationFocus(bool focused)
        {
            _focused = focused;
            if (!focused) PrepareReturn();
        }
        private void OnApplicationPause(bool paused)
        {
            _paused = paused;
            if (paused) PrepareReturn();
        }
        private void PrepareReturn()
        {
            _password = ""; _rebuild = true;
            _returnFromSystemMenu = true;
        }
        private void LateUpdate()
        {
            if (_root == null || sender == null || _head == null || !_focused || _paused) return;
            if (_returnFromSystemMenu)
            {
                _returnFromSystemMenu = false;
                // La selección y el UUID del visor sobreviven a Home. No se crea sesión.
                // El panel NO se recoloca: es una ventana anclada en el espacio y
                // donde lo dejaste es donde debe seguir. Si queda fuera de la vista,
                // para eso está el botón "Traer delante" de la barra de agarre.
                if (IsOpen) Rebuild();
                else if (sender.IsSignedIn) Show();
                else PlaceBadgeAhead();
            }
            if (_resumePending) TryRestoreExercise();
            if (LeerMenu()) { if (IsOpen) Close(); else Show(); return; }
            if (IsOpen)
            {
                if (_seenVersion != sender.ViewVersion || _rebuild) Rebuild();
                // El resaltado y la pulsación los lleva el EventSystem a través del
                // raycaster de XRI. Aquí sólo queda refrescar el texto de estado.
                if (_stateText != null) _stateText.text = sender.Status;
            }
            else UpdateBadge();
        }
        private void TryRestoreExercise()
        {
            var right = InputDevices.GetDeviceAtXRNode(XRNode.RightHand);
            bool pressed = (right.TryGetFeatureValue(CommonUsages.triggerButton, out bool t) && t) ||
                (right.TryGetFeatureValue(CommonUsages.secondaryButton, out bool b) && b);
            var exercise = sender.exercise;
            pressed |= exercise.leftHand != null && exercise.leftHand.IsPinching;
            pressed |= exercise.rightHand != null && exercise.rightHand.IsPinching;
            _neutralTime = pressed ? 0f : _neutralTime + Mathf.Min(Time.unscaledDeltaTime, 0.05f);
            if (_neutralTime >= 0.15f) RestoreExercise();
        }
        private void RestoreExercise()
        {
            _resumePending = false;
            if (!_ownsExercisePause) return;
            _ownsExercisePause = false;
            if (sender != null && sender.exercise != null) sender.exercise.enabled = _exerciseWasEnabled;
            if (_exerciseHud != null) _exerciseHud.SetActive(_hudWasActive);
            _pausedExercise = null;
        }

        /// <summary>
        /// RehabExerciseSelector acaba de activar un ejercicio. Si el panel está abierto,
        /// ese ejercicio queda en pausa hasta cerrarlo, igual que lo habría estado el
        /// anterior; al cerrar vuelve activo y con su HUD. Si la sesión elegida pidió
        /// otro ejercicio, el panel pasa a custodiar el nuevo.
        /// </summary>
        internal void ExerciseReselected()
        {
            if (!_ownsExercisePause || sender == null || sender.exercise == null) return;
            if (sender.exercise != _pausedExercise)
            {
                _pausedExercise = sender.exercise;
                _exerciseWasEnabled = true;
                _exerciseHud = sender.exercise.Hud;
                _hudWasActive = _exerciseHud != null && _exerciseHud.activeSelf;
            }
            sender.exercise.enabled = false;
            if (_exerciseHud != null) _exerciseHud.SetActive(false);
        }

        /// <summary>
        /// Flanco del botón de menú del mando izquierdo, que abre y cierra el panel.
        /// Lo demás lo lleva el EventSystem desde el rayo de XRI; este componente ya
        /// no calcula a qué botón se está apuntando ni cuándo se pulsa.
        /// </summary>
        private bool LeerMenu()
        {
            var left = InputDevices.GetDeviceAtXRNode(XRNode.LeftHand);
            bool pulsado = left.TryGetFeatureValue(CommonUsages.menuButton, out bool m) && m;
            bool flanco = pulsado && !_oldMenu;
            _oldMenu = pulsado;
            return flanco;
        }

        private void Rebuild()
        {
            _rebuild = false; _seenVersion = sender.ViewVersion;
            for (int i = _page.childCount - 1; i >= 0; i--)
            { var child = _page.GetChild(i).gameObject; child.SetActive(false); Destroy(child); }
            RehabUIKit.Fondo2D(_page, RehabUIKit.Fondo);
            RehabUIKit.Etiqueta(_page, "SRD · Registro de postura", new Vector2(0, 377), new Vector2(1060, 62),
                RehabUIKit.TituloPt, TextAlignmentOptions.Center);
            RehabUIKit.Etiqueta(_page, "Apunta con el mando y pulsa el gatillo, o toca el botón con el dedo.",
                new Vector2(0, 323), new Vector2(1050, 44), RehabUIKit.NotaPt,
                TextAlignmentOptions.Center, RehabUIKit.TextoSuave);
            RehabUIKit.Fondo2D(_page, RehabUIKit.FondoSeccion, false, new Vector2(1060f, 116f))
                .rectTransform.anchoredPosition = new Vector2(0f, -348f);
            _stateText = RehabUIKit.Etiqueta(_page, sender.Status, new Vector2(0, -348), new Vector2(1030, 108),
                RehabUIKit.CuerpoPt - 4f, TextAlignmentOptions.Center);
            bool free = !sender.IsBusy;
            if (!sender.IsSignedIn)
            {
                Button("email", (_field == "email" ? "> " : "") + "Correo: " + _email,
                    -120, 246, 790, 62, () => { _field = "email"; }, free, 23);
                Button("password", (_field == "password" ? "> " : "") + "Clave: " + new string('•', Math.Min(_password.Length, 48)),
                    -120, 173, 790, 62, () => { _field = "password"; }, free, 23);
                Button("login", "Ingresar", 415, 246, 205, 62, () => {
                    string password = _password; _password = ""; sender.Login(_email, password); }, free);
                Button("offline", "Sin registro", 415, 173, 205, 62, Close, free, 22);
                DrawKeyboard(free);
            }
            else
            {
                _password = "";
                Text(_page, "Cuenta: " + sender.SignedInName, new Vector2(0, 255), new Vector2(1030, 50), 25);
                if (sender.SelectedSession != null)
                    Text(_page, "Elegida: " + sender.SelectedSession.Label,
                        new Vector2(0, 205), new Vector2(1030, 56), 23);
                int pageCount = Mathf.Max(1, Mathf.CeilToInt(sender.Sessions.Count / 3f));
                _pageNumber = Mathf.Clamp(_pageNumber, 0, pageCount - 1);
                bool changeAllowed = free && !sender.HasPendingPose && !sender.HasUnconfirmedSend;
                for (int row = 0; row < 3; row++)
                {
                    int index = _pageNumber * 3 + row;
                    if (index >= sender.Sessions.Count) break;
                    SRDSession session = sender.Sessions[index];
                    Button("session-" + session.id, session.Label, 0, 122 - row * 75, 1030, 64,
                        () => sender.SelectSession(session.id), changeAllowed, 24);
                }
                Button("prev", "<", -465, -106, 94, 55, () => _pageNumber--, free && _pageNumber > 0);
                Text(_page, (_pageNumber + 1) + " / " + pageCount, new Vector2(-330, -106), new Vector2(150, 50), 23);
                Button("next", ">", -197, -106, 94, 55, () => _pageNumber++, free && _pageNumber < pageCount - 1);
                Button("refresh", "Actualizar lista", 192, -106, 630, 55, sender.RefreshSessions, free);
                Button("arm", "Continuar sesión", -270, -184, 495, 64,
                    () => { if (sender.ContinueExercise()) Close(); }, sender.CanContinueExercise, 24);
                Button("resume", "Cerrar panel", 270, -184, 495, 64, Close, free, 24);
                Button("retry", sender.HasUnconfirmedSend ? "Verificar envío" : "Reintentar pendiente", -345, -264, 325, 58,
                    sender.RetryPending, free && sender.HasPendingPose && !sender.WasSaved, 22);
                Button("verify", "Consultar registro", 0, -264, 325, 58, sender.VerifyPending,
                    free && sender.SelectedSensor != null, 22);
                Button("logout", "Desconectar*", 345, -264, 325, 58, () => {
                    _email = ""; sender.Logout(); }, free, 22);
                Text(_page, "* Borra el acceso y el pendiente local. No borra registros de Supabase.",
                    new Vector2(0, -410), new Vector2(1040, 26), 17);
            }
        }

        private void DrawKeyboard(bool available)
        {
            string[] rows = _symbols ? new[] { "!@#$%^&*()", "_-+=[]{}\\|", ";:'\",.<>/?", "`~" } :
                new[] { "1234567890", "qwertyuiop", "asdfghjkl@", "zxcvbnm._-" };
            for (int row = 0; row < rows.Length; row++)
            {
                for (int col = 0; col < rows[row].Length; col++)
                {
                    char raw = rows[row][col];
                    char key = _upper ? char.ToUpperInvariant(raw) : raw;
                    string label = key.ToString();
                    Button("key-" + row + "-" + col, label, -459 + col * 102, 84 - row * 68, 91, 58,
                        () => Append(label), available, 27);
                }
            }
            Button("shift", _upper ? "minúsculas" : "MAYÚSCULAS", -385, -203, 250, 57,
                () => _upper = !_upper, available, 21);
            Button("symbols", _symbols ? "ABC" : "Símbolos", -118, -203, 250, 57,
                () => _symbols = !_symbols, available, 22);
            Button("back", "Borrar último", 149, -203, 250, 57, Backspace, available, 22);
            Button("space", "Espacio", 416, -203, 250, 57, () => Append(" "), available, 22);
            Text(_page, "No se guarda la contraseña en el proyecto ni en el visor.",
                new Vector2(0, -266), new Vector2(1030, 48), 21);
        }
        private void Append(string value)
        {
            if (_field == "password") { if (_password.Length < 256) _password += value; }
            else if (_email.Length < 254) _email += value;
        }
        private void Backspace()
        {
            if (_field == "password") { if (_password.Length > 0) _password = _password.Substring(0, _password.Length - 1); }
            else if (_email.Length > 0) _email = _email.Substring(0, _email.Length - 1);
        }
        /// <summary>
        /// Crea un Button de uGUI de verdad. Antes era un rectángulo dibujado a mano
        /// con su propio cálculo de "a cuál estoy mirando"; ahora el resaltado y la
        /// pulsación los gestiona el EventSystem, así que responde igual al rayo del
        /// mando, al dedo y al ratón en el Editor.
        /// </summary>
        private void Button(string id, string text, float x, float y, float w, float h, Action action, bool available, float font = 25f)
        {
            var boton = RehabUIKit.Boton(_page, id, text, new Vector2(x, y), new Vector2(w, h),
                () => { action?.Invoke(); _rebuild = true; }, ColorDe(id, available), font);
            boton.interactable = available;
        }

        /// <summary>Jerarquía visual por acción: confirmar, destruir o neutro.</summary>
        private static Color ColorDe(string id, bool available)
        {
            if (!available) return RehabUIKit.Apagado;
            if (id == "login" || id == "arm") return RehabUIKit.Exito;
            if (id == "logout") return RehabUIKit.Peligro;
            if (id == "retry" || id == "verify") return RehabUIKit.Aviso;
            if (id.StartsWith("key-") || id == "shift" || id == "symbols" || id == "back" || id == "space")
                return RehabUIKit.FondoSeccion;
            return RehabUIKit.Acento;
        }
        private void PlaceBadgeAhead()
        {
            if (_badge == null || _head == null) return;
            Vector3 forward = Vector3.ProjectOnPlane(_head.forward, Vector3.up).normalized;
            if (forward.sqrMagnitude < 0.5f) forward = Vector3.forward;
            _badge.SetPositionAndRotation(_head.position + forward * 1.4f + Vector3.up * 0.26f,
                Quaternion.LookRotation(forward, Vector3.up));
        }
        private void UpdateBadge()
        {
            // Con la zona del ejercicio fijada (en la pared, sobre los círculos), la
            // insignia se ancla ahí: el anclaje al mundo es lo correcto y el seguimiento
            // estorbaría. Cada ejercicio decide si tiene dónde anclarla.
            Vector3 anchor = Vector3.zero, up = Vector3.up;
            bool anchored = sender.exercise != null &&
                sender.exercise.TryGetHudAnchor(RehabExercise.HudSlot.Insignia, 0.30f, out anchor, out up);
            if (_badgeFollow != null && _badgeFollow.enabled == anchored)
                _badgeFollow.enabled = !anchored;
            if (anchored)
            {
                _badge.position = anchor;
                Vector3 direction = _badge.position - _head.position;
                if (direction.sqrMagnitude > 0.01f) _badge.rotation = Quaternion.LookRotation(direction, up);
            }
            string title = sender.SelectedSessionEnded ? sender.SessionOutcomeText.ToUpperInvariant() : sender.WasSaved ? "SRD: POSTURA REGISTRADA" : sender.IsBusy ? "SRD: COMPROBANDO..." :
                sender.HasPendingPose ? "SRD: ENVÍO PENDIENTE / REVISAR" : sender.IsArmed ? "SRD: REGISTRO ACTIVO" : "SRD: SIN REGISTRO ACTIVO";
            // Ya no hay permanencia: la insignia entera es un botón de uGUI y se
            // activa con el rayo. Decía "Mira aquí 1,2 s" mucho después de que el
            // dwell dejara de existir, y la gente se quedaba mirándola en vano.
            _badgeText.text = title + "\nApunta con el mando y pulsa el gatillo";
        }
        private static RectTransform MakeRect(Transform parent, string name, Vector2 pos, Vector2 size)
        {
            var obj = new GameObject(name, typeof(RectTransform));
            var rect = obj.GetComponent<RectTransform>(); rect.SetParent(parent, false);
            rect.anchorMin = rect.anchorMax = rect.pivot = new Vector2(0.5f, 0.5f);
            rect.sizeDelta = size; rect.anchoredPosition = pos;
            return rect;
        }
        private static void Background(RectTransform root, Vector2 size, Color color)
        {
            var obj = MakeRect(root, "Fondo", Vector2.zero, size);
            var image = obj.gameObject.AddComponent<Image>(); image.color = color; image.raycastTarget = false;
        }
        private static TextMeshProUGUI Text(Transform root, string value, Vector2 pos, Vector2 size, float font)
        {
            var rect = MakeRect(root, "Texto", pos, size);
            var text = rect.gameObject.AddComponent<TextMeshProUGUI>();
            if (TMP_Settings.defaultFontAsset != null) text.font = TMP_Settings.defaultFontAsset;
            text.text = value; text.fontSize = font; text.richText = false;
            text.alignment = TextAlignmentOptions.Center; text.color = Color.white;
            text.raycastTarget = false; text.overflowMode = TextOverflowModes.Ellipsis;
            return text;
        }
    }
}
