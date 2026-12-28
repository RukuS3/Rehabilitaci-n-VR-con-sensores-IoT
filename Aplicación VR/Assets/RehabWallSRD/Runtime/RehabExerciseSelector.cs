using UnityEngine;

namespace RehabWall.SRD
{
    /// <summary>
    /// Elige qué ejercicio corre en el visor según la sesión seleccionada en SRD.
    ///
    /// Una sola app con varios ejercicios: el kinesiólogo asigna el ejercicio en la
    /// plataforma, el paciente elige su sesión en el panel y aquí se activa el que
    /// corresponde por el UUID del ejercicio (RehabExercise.sessionExerciseIds) o, si no
    /// hay UUID configurado, por su nombre (RehabExercise.sessionKeywords). Sin sesión
    /// elegida, o si nada coincide, corre el primero de la lista.
    ///
    /// Se ejecuta antes que SRDPostureSender (500) para que el emisor ya lea el
    /// ejercicio nuevo en el mismo fotograma.
    /// </summary>
    [DefaultExecutionOrder(450)]
    [DisallowMultipleComponent]
    public sealed class RehabExerciseSelector : MonoBehaviour
    {
        public SRDPostureSender sender;
        [Tooltip("El primero es el ejercicio por defecto (pared).")]
        public RehabExercise[] exercises = new RehabExercise[0];
        [Tooltip("Solo para pruebas en el visor sin sesión en SRD: índice del ejercicio que se fuerza " +
                 "(0 pared, 1 cuadrupedia, 2 elevación frontal). -1 = lo decide la sesión.")]
        public int forceExercise = -1;

        public RehabExercise Active { get; private set; }

        private string _seenSessionId, _seenName, _seenExerciseId;
        private SRDConnectionPanel _panel;

        private void Start()
        {
            if (sender == null) sender = GetComponent<SRDPostureSender>();
            _panel = sender != null ? sender.GetComponent<SRDConnectionPanel>() : null;
            if (sender == null || exercises == null || exercises.Length == 0 || exercises[0] == null)
            {
                Debug.LogWarning("RehabExerciseSelector: falta el emisor SRD o la lista de ejercicios; me apago.", this);
                enabled = false;
                return;
            }
            if (Forced) { Activate(exercises[forceExercise]); return; }
            bool listed = sender.exercise != null && System.Array.IndexOf(exercises, sender.exercise) >= 0;
            Activate(listed ? sender.exercise : exercises[0]);
        }

        private bool Forced => forceExercise >= 0 && forceExercise < exercises.Length && exercises[forceExercise] != null;

        private void Update()
        {
            if (Forced) return;
            var session = sender.SelectedSession;
            // Sin sesión se queda el actual: limpiar la selección no debe hacer saltar
            // al paciente de un ejercicio a otro.
            if (session == null) return;
            string name = session.exercise != null ? session.exercise.name : null;
            if (session.id == _seenSessionId && name == _seenName && session.exercise_id == _seenExerciseId) return;
            _seenSessionId = session.id;
            _seenName = name;
            _seenExerciseId = session.exercise_id;
            Activate(Pick(session.exercise_id, name));
        }

        /// <summary>
        /// Primero el UUID del ejercicio (sessionExerciseIds), que no cambia si se renombra;
        /// luego el nombre (sessionKeywords); si nada coincide, el primero de la lista.
        /// </summary>
        /// <summary>El ejercicio que correrá con esta sesión, respetando forceExercise.</summary>
        public RehabExercise Resolve(string exerciseId, string exerciseName)
        {
            if (exercises == null || exercises.Length == 0) return null;
            return Forced ? exercises[forceExercise] : Pick(exerciseId, exerciseName);
        }

        public RehabExercise Pick(string exerciseId, string exerciseName)
        {
            foreach (var e in exercises)
                if (e != null && e.MatchesExerciseId(exerciseId)) return e;
            foreach (var e in exercises)
                if (e != null && e.MatchesSession(exerciseName)) return e;
            return exercises[0];
        }

        private void Activate(RehabExercise target)
        {
            if (target == null) return;
            foreach (var e in exercises)
                if (e != null && e != target) e.SetSelected(false);
            target.SetSelected(true);
            Active = target;
            sender.SetExercise(target);
            if (_panel != null) _panel.ExerciseReselected();
        }
    }
}
