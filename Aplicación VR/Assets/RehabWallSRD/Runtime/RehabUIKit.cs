using System;
using TMPro;
using UnityEngine;
using UnityEngine.UI;
using UnityEngine.XR.Interaction.Toolkit.UI;

namespace RehabWall.SRD
{
    /// <summary>
    /// Piezas comunes de interfaz para los paneles del visor.
    ///
    /// Criterios, tomados de la guía de Meta para UI en Quest:
    /// - Lienzo world-space a escala 0.001, es decir 1 unidad = 1 mm.
    /// - Fondo OPACO. Los translúcidos se leen fatal sobre el passthrough.
    /// - Botones de 300x110 unidades como mínimo (30 x 11 cm) y 24 de separación,
    ///   porque a 1,4 m un botón pequeño es imposible de acertar con el rayo.
    /// - Texto de 30 puntos o más, nunca autoajustado.
    /// - raycastTarget apagado en todo lo que no sea pulsable: cada elemento con
    ///   raycast activo es trabajo extra por fotograma y puede robar el clic.
    /// </summary>
    public static class RehabUIKit
    {
        public static readonly Color Fondo = new Color(0.06f, 0.08f, 0.11f, 1f);
        public static readonly Color FondoSeccion = new Color(0.10f, 0.13f, 0.17f, 1f);
        public static readonly Color Texto = new Color(0.93f, 0.94f, 0.96f, 1f);
        public static readonly Color TextoSuave = new Color(0.62f, 0.67f, 0.73f, 1f);
        public static readonly Color Acento = new Color(0.16f, 0.52f, 0.72f, 1f);
        public static readonly Color AcentoVivo = new Color(0.24f, 0.68f, 0.90f, 1f);
        public static readonly Color Exito = new Color(0.16f, 0.62f, 0.38f, 1f);
        public static readonly Color Aviso = new Color(0.78f, 0.45f, 0.10f, 1f);
        public static readonly Color Peligro = new Color(0.70f, 0.24f, 0.22f, 1f);
        public static readonly Color Apagado = new Color(0.16f, 0.18f, 0.21f, 1f);

        public const float TituloPt = 44f;
        public const float CuerpoPt = 30f;
        public const float BotonPt = 30f;
        public const float NotaPt = 23f;

        /// <summary>Lienzo world-space listo para recibir el rayo y el dedo.</summary>
        public static RectTransform Canvas(string nombre, Vector2 tamano, Camera camara, int orden = 10)
        {
            var go = new GameObject(nombre, typeof(RectTransform), typeof(UnityEngine.Canvas));
            var rect = go.GetComponent<RectTransform>();
            rect.sizeDelta = tamano;
            rect.localScale = Vector3.one * 0.001f;

            var canvas = go.GetComponent<UnityEngine.Canvas>();
            canvas.renderMode = RenderMode.WorldSpace;
            canvas.worldCamera = camara;
            canvas.sortingOrder = orden;

            // El raycaster de XRI es lo que convierte el rayo del mando y el dedo
            // en eventos de puntero sobre este lienzo. Sin él, los botones no
            // reciben nada aunque el rayo los cruce.
            go.AddComponent<TrackedDeviceGraphicRaycaster>();
            return rect;
        }

        public static Image Fondo2D(RectTransform padre, Color color, bool estirar = true, Vector2 tamano = default)
        {
            var go = new GameObject("Fondo", typeof(RectTransform), typeof(Image));
            var rect = go.GetComponent<RectTransform>();
            rect.SetParent(padre, false);
            if (estirar)
            {
                rect.anchorMin = Vector2.zero; rect.anchorMax = Vector2.one;
                rect.offsetMin = rect.offsetMax = Vector2.zero;
            }
            else rect.sizeDelta = tamano;
            var img = go.GetComponent<Image>();
            img.color = color;
            img.raycastTarget = false;
            return img;
        }

        public static TextMeshProUGUI Etiqueta(RectTransform padre, string texto, Vector2 pos, Vector2 tamano,
            float pt, TextAlignmentOptions alineacion = TextAlignmentOptions.Left, Color? color = null)
        {
            var go = new GameObject("Texto", typeof(RectTransform), typeof(TextMeshProUGUI));
            var rect = go.GetComponent<RectTransform>();
            rect.SetParent(padre, false);
            rect.anchorMin = rect.anchorMax = rect.pivot = new Vector2(0.5f, 0.5f);
            rect.sizeDelta = tamano;
            rect.anchoredPosition = pos;

            var txt = go.GetComponent<TextMeshProUGUI>();
            if (TMP_Settings.defaultFontAsset != null) txt.font = TMP_Settings.defaultFontAsset;
            txt.text = texto;
            txt.fontSize = pt;
            txt.richText = false;
            txt.alignment = alineacion;
            txt.color = color ?? Texto;
            txt.raycastTarget = false;          // nunca roba el clic al botón
            txt.overflowMode = TextOverflowModes.Ellipsis;
            return txt;
        }

        /// <summary>
        /// Botón pulsable de verdad: Image + Button + etiqueta. Responde al rayo del
        /// mando, al dedo y al puntero del Editor, porque todo pasa por el EventSystem.
        /// </summary>
        public static Button Boton(RectTransform padre, string nombre, string texto, Vector2 pos, Vector2 tamano,
            Action alPulsar, Color? colorBase = null, float pt = BotonPt,
            TextAlignmentOptions alineacion = TextAlignmentOptions.Center)
        {
            var go = new GameObject("Boton_" + nombre, typeof(RectTransform), typeof(Image), typeof(Button));
            var rect = go.GetComponent<RectTransform>();
            rect.SetParent(padre, false);
            rect.anchorMin = rect.anchorMax = rect.pivot = new Vector2(0.5f, 0.5f);
            rect.sizeDelta = tamano;
            rect.anchoredPosition = pos;

            Color baseColor = colorBase ?? Acento;
            var img = go.GetComponent<Image>();
            img.color = baseColor;
            img.raycastTarget = true;

            var boton = go.GetComponent<Button>();
            boton.targetGraphic = img;
            boton.transition = Selectable.Transition.ColorTint;
            var colores = boton.colors;
            colores.normalColor = Color.white;                       // multiplica sobre img.color
            colores.highlightedColor = new Color(1.35f, 1.35f, 1.35f, 1f);
            colores.pressedColor = new Color(0.72f, 0.72f, 0.72f, 1f);
            colores.selectedColor = Color.white;
            colores.disabledColor = new Color(0.45f, 0.45f, 0.45f, 0.85f);
            // Sin desvanecido: en VR la respuesta tiene que ser inmediata para que
            // el usuario sepa que el rayo está encima.
            colores.fadeDuration = 0.03f;
            colores.colorMultiplier = 1f;
            boton.colors = colores;
            if (alPulsar != null) boton.onClick.AddListener(() => alPulsar());

            float margen = alineacion == TextAlignmentOptions.Center ? 24f : 34f;
            Etiqueta(rect, texto, Vector2.zero, new Vector2(tamano.x - margen, tamano.y - 12f), pt, alineacion);
            return boton;
        }

        /// <summary>Cambia el color de fondo de un botón ya creado.</summary>
        public static void Pintar(Button boton, Color color)
        {
            if (boton == null) return;
            var img = boton.targetGraphic as Image;
            if (img != null) img.color = color;
        }

        /// <summary>Cambia el texto de un botón ya creado.</summary>
        public static void Reetiquetar(Button boton, string texto)
        {
            if (boton == null) return;
            var txt = boton.GetComponentInChildren<TextMeshProUGUI>();
            if (txt != null) txt.text = texto;
        }
    }
}
