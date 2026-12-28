namespace RehabScaption
{
    // Contenedor de mediciones ya calculadas por el ejercicio. Sin datos de identidad.
    public sealed class ScaptionArm {
        public bool tracked;
        public float? elevation, plane, extension, thumb;
    }
    public sealed class ScaptionFrame {
        public string cycleId, phase;
        public ScaptionArm left, right;
        public bool evaluated;
        public bool? postureCorrect, compensating;
        public float? headDrift;
        public int repetitions;
        public float holdElapsed;
    }
}
