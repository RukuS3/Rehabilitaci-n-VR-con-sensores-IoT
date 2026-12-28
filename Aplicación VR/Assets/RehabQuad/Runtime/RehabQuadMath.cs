using UnityEngine;

namespace RehabQuad
{
    /// <summary>Geometría en metros y grados. Sin inferencia clínica.</summary>
    public static class RehabQuadMath
    {
        /// <summary>
        /// Adelante del cuerpo en el plano del suelo. Sirve con la cabeza erguida
        /// (manda forward) y mirando al suelo en cuadrupedia (manda up, la coronilla).
        /// </summary>
        public static Vector3 BodyForward(Quaternion head)
        {
            Vector3 f = Vector3.ProjectOnPlane(head * Vector3.forward + head * Vector3.up, Vector3.up);
            return f.sqrMagnitude < 1e-6f ? Vector3.forward : f.normalized;
        }

        /// <summary>0° = brazo colgando, 90° = horizontal, 180° = vertical hacia arriba.</summary>
        public static float Elevation(Vector3 shoulder, Vector3 hand)
        {
            Vector3 arm = hand - shoulder;
            return arm.sqrMagnitude < 1e-6f ? 0f : Vector3.Angle(Vector3.down, arm);
        }

        /// <summary>
        /// Desvío horizontal del brazo respecto de la dirección esperada. Con el brazo
        /// casi vertical la proyección no significa nada y se devuelve 0.
        /// </summary>
        public static float PlaneDeviation(Vector3 shoulder, Vector3 hand, Vector3 expected)
        {
            Vector3 h = Vector3.ProjectOnPlane(hand - shoulder, Vector3.up);
            return h.sqrMagnitude < 0.0025f ? 0f : Vector3.Angle(h, expected);
        }

        /// <summary>Ángulo entre la mirada y la vertical hacia abajo. 0° = cara al suelo.</summary>
        public static float FaceLift(Quaternion head)
        {
            return Vector3.Angle(head * Vector3.forward, Vector3.down);
        }

        public static float HorizontalDistance(Vector3 a, Vector3 b)
        {
            return new Vector2(a.x - b.x, a.z - b.z).magnitude;
        }
    }

    /// <summary>
    /// Fuente externa del ángulo del brazo (p. ej. el IMU 2 del brazo). Si la escena
    /// asigna una y está activa, sustituye a la estimación por seguimiento de manos.
    /// </summary>
    public abstract class RehabQuadArmSource : MonoBehaviour
    {
        // El lector de una IMU real puede sobrescribirlo con "imu". La mera
        // presencia de una fuente externa no demuestra que exista hardware IMU.
        public virtual string MeasurementSource => "external";
        /// <summary>Elevación en grados: 0 colgando, 90 horizontal, 180 arriba.</summary>
        public abstract bool TryGetElevation(bool leftArm, out float elevationDegrees);
    }
}
