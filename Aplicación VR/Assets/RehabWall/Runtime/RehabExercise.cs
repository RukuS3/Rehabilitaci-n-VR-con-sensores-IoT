using UnityEngine;
using UnityEngine.Events;

namespace RehabWall
{
    /// <summary>
    /// Lo que la conexión con SRD necesita de un ejercicio, sea cual sea.
    ///
    /// SRDPostureSender, el registro 1 Hz, el pulso del protocolo, el panel y el
    /// indicador de ritmo leen solo esto. Así el ejercicio de pared y el de
    /// cuadrupedia comparten inicio de sesión, sesión y envíos sin duplicar código.
    ///
    /// head, leftHand y rightHand viven aquí y no en cada ejercicio para que las
    /// escenas ya guardadas conserven sus referencias: Unity serializa por nombre
    /// de campo, también los heredados.
    /// </summary>
    public abstract class RehabExercise : MonoBehaviour
    {
        public enum HudSlot { Ritmo, Insignia }

        public Transform head;
        public RehabTrackedHand leftHand;
        public RehabTrackedHand rightHand;

        [Tooltip("Palabras del nombre del ejercicio en SRD que eligen este ejercicio, separadas por comas. " +
                 "Vacío = ejercicio por defecto.")]
        public string sessionKeywords = "";

        [Tooltip("UUID del ejercicio en la tabla exercises de SRD, separados por comas. Si la sesión trae " +
                 "uno de estos exercise_id se elige este ejercicio antes de mirar el nombre.")]
        public string sessionExerciseIds = "";

        /// <summary>
        /// El ejercicio guarda en SRD con sensores (logro "Postura correcta VR" y registro
        /// 1 Hz). Si es false, la sesión se acepta sin sensores y el visor solo envía el
        /// protocolo (pulso, series, pérdida de postura); no se busca ni se crea sensor.
        /// </summary>
        public virtual bool UsesSrdSensors => true;

        /// <summary>
        /// Antes de comenzar cada serie, un sensor físico de este ejercicio debe estar
        /// presente (SRDSensorPresence). Cuadrupedia: el ultrasónico de la Raspberry. Solo
        /// condiciona el permiso VR de inicio; no cambia de dónde sale ningún ángulo.
        /// </summary>
        public virtual bool RequiresSensorPresence => false;

        /// <summary>
        /// El paciente ya hizo todas las repeticiones de la serie. El visor sigue
        /// publicando "listo" para que el reloj del servidor termine la serie y cierre la
        /// sesión, pero no registra más muestras de postura: ese tramo no es medición.
        /// </summary>
        public virtual bool IsFinished => false;

        /// <summary>
        /// Ejercicio de repeticiones fijas (elevación frontal): el indicador de ritmo muestra
        /// las repeticiones hechas en vez de la cuenta atrás de tiempo del servidor.
        /// </summary>
        public virtual bool TryGetRepetitions(out int done, out int total) { done = total = 0; return false; }

        /// <summary>Calibrado y midiendo: fuera de vista previa, colocación o calibración.</summary>
        public abstract bool IsReadyToMeasure { get; }

        /// <summary>La postura que este ejercicio considera correcta, en este fotograma.</summary>
        public abstract bool PostureCorrect { get; }

        /// <summary>
        /// El seguimiento basta para opinar sobre la postura. Sin él no se marca ni
        /// acierto ni pérdida de postura: perder la mano no es un error del paciente.
        /// </summary>
        public abstract bool TrackingReliable { get; }

        /// <summary>
        /// true: para registrar el logro hay que haber visto antes una postura
        /// incorrecta (pared: retirar y volver a colocar las manos). false: el evento
        /// ya es un logro completo por sí mismo (cuadrupedia: una repetición).
        /// </summary>
        public virtual bool NeedsRepositionBeforeAchievement => true;

        /// <summary>Se emite cuando el ejercicio alcanza su logro (postura o repetición).</summary>
        public abstract UnityEvent AchievementEvent { get; }

        /// <summary>Detalle para quien monta el sistema; lo muestra el panel de muñeca.</summary>
        public abstract string HandDetail { get; }

        /// <summary>HUD propio del ejercicio, que el panel oculta mientras está abierto.</summary>
        public abstract GameObject Hud { get; }

        /// <summary>
        /// Nombre del sensor SRD del registro 1 Hz para este ejercicio. Vacío = el
        /// que tenga configurado SRDAlignmentLogger ("Manos alineadas").
        /// </summary>
        public virtual string SampleSensorName => "";

        /// <summary>
        /// Muestra el resultado de la sesión (completada, cancelada) y detiene el
        /// ejercicio; null lo reanuda. El servidor decide el cierre, no el ejercicio.
        /// </summary>
        public abstract void SetSessionOutcome(string message);

        /// <summary>
        /// Dónde anclar un panel cuando el ejercicio ya tiene su zona fijada.
        /// preferredHeight es la altura pedida sobre la zona de trabajo (en la pared);
        /// cada ejercicio la interpreta según dónde mira el paciente. up sirve como
        /// referencia de giro al orientar el panel hacia la cabeza.
        /// false: aún no hay zona y el panel sigue la mirada.
        /// </summary>
        public abstract bool TryGetHudAnchor(HudSlot slot, float preferredHeight, out Vector3 position, out Vector3 up);

        /// <summary>
        /// Activa o retira este ejercicio cuando la sesión elegida pide otro. Debe
        /// ocultar sus visuales y dejar de leer la entrada.
        /// </summary>
        public abstract void SetSelected(bool selected);

        /// <summary>El exercise_id de la sesión es uno de los UUID configurados (sin importar mayúsculas).</summary>
        public bool MatchesExerciseId(string exerciseId)
        {
            if (string.IsNullOrWhiteSpace(sessionExerciseIds) || string.IsNullOrWhiteSpace(exerciseId)) return false;
            string id = exerciseId.Trim();
            foreach (string raw in sessionExerciseIds.Split(','))
            {
                string key = raw.Trim();
                if (key.Length > 0 && string.Equals(key, id, System.StringComparison.OrdinalIgnoreCase)) return true;
            }
            return false;
        }

        public bool MatchesSession(string exerciseName)
        {
            if (string.IsNullOrWhiteSpace(sessionKeywords) || string.IsNullOrEmpty(exerciseName)) return false;
            string name = Normalize(exerciseName);
            foreach (string raw in sessionKeywords.Split(','))
            {
                string key = Normalize(raw);
                if (key.Length > 0 && name.Contains(key)) return true;
            }
            return false;
        }

        /// <summary>Minúsculas y sin tildes: "Cuadrupedia" y "cuadrupédia" deben coincidir.</summary>
        public static string Normalize(string s)
        {
            if (string.IsNullOrEmpty(s)) return "";
            var d = s.Trim().ToLowerInvariant().Normalize(System.Text.NormalizationForm.FormD);
            var sb = new System.Text.StringBuilder(d.Length);
            foreach (char c in d)
                if (System.Globalization.CharUnicodeInfo.GetUnicodeCategory(c) != System.Globalization.UnicodeCategory.NonSpacingMark)
                    sb.Append(c);
            return sb.ToString();
        }
    }
}
