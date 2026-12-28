using UnityEngine;

namespace RehabWall
{
    /// <summary>Geometría en metros; no contiene ninguna inferencia clínica.</summary>
    public static class RehabWallMath
    {
        public static bool IsFinite(Vector3 value)
        {
            return !float.IsNaN(value.x) && !float.IsInfinity(value.x) &&
                !float.IsNaN(value.y) && !float.IsInfinity(value.y) &&
                !float.IsNaN(value.z) && !float.IsInfinity(value.z);
        }

        public static float RadialDistance(Vector3 point, Vector3 centre, Vector3 normal)
        {
            return Vector3.ProjectOnPlane(point - centre, normal).magnitude;
        }

        public static bool InsideSurfaceBand(float signedDepth, float minDepth, float maxDepth)
        {
            return !float.IsNaN(signedDepth) && signedDepth >= minDepth && signedDepth <= maxDepth;
        }

        public static Vector3 UserRight(Vector3 normalFacingUser)
        {
            return Vector3.Cross(Vector3.up, -normalFacingUser).normalized;
        }

        // Norma de la cara palmar, obtenida de puntos anatómicos y de la lateralidad.
        // No depende del eje forward del GameObject del probe.
        public static bool TryPalmFrame(bool isLeft, Vector3 wrist, Vector3 indexBase,
            Vector3 middleBase, Vector3 littleBase, out Vector3 normal, out Vector3 fingers)
        {
            fingers = middleBase - wrist;
            normal = Vector3.Cross(indexBase - littleBase, fingers);
            if (!isLeft) normal = -normal;
            if (!IsFinite(normal) || !IsFinite(fingers) || normal.sqrMagnitude < 0.00000001f || fingers.sqrMagnitude < 0.000001f)
                return false;
            normal.Normalize();
            fingers.Normalize();
            return true;
        }

        public static bool FingerStraight(Vector3 proximal, Vector3 intermediate,
            Vector3 distal, Vector3 tip, float maxBend)
        {
            Vector3 a = intermediate - proximal;
            Vector3 b = distal - intermediate;
            Vector3 c = tip - distal;
            if (!IsFinite(a) || !IsFinite(b) || !IsFinite(c) || a.sqrMagnitude < 0.00000001f || b.sqrMagnitude < 0.00000001f || c.sqrMagnitude < 0.00000001f)
                return false;
            return Vector3.Angle(a, b) <= maxBend && Vector3.Angle(b, c) <= maxBend;
        }
    }

    /// <summary>Exige continuidad antes de aceptar. Una pérdida de datos invalida inmediatamente.</summary>
    public sealed class RehabStableGate
    {
        public bool Accepted { get; private set; }
        public float ContinuousSeconds { get; private set; }

        public bool Step(bool validNow, float deltaTime, float confirmationSeconds)
        {
            if (!validNow) { Reset(); return false; }
            ContinuousSeconds += Mathf.Clamp(deltaTime, 0f, 0.05f);
            Accepted = ContinuousSeconds >= confirmationSeconds;
            return Accepted;
        }

        public void Reset()
        {
            Accepted = false;
            ContinuousSeconds = 0f;
        }
    }
}
