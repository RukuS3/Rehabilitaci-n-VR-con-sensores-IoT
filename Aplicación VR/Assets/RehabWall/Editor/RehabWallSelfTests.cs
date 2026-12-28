using System;
using Meta.XR.MRUtilityKit;
using UnityEditor;
using UnityEngine;

namespace RehabWall.Editor
{
    public static class RehabWallSelfTests
    {
        [MenuItem("Rehabilitacion VR/2 - Verificar geometria y escena")]
        public static void Run()
        {
            int passed = 0;
            Action<bool, string> check = (ok, name) =>
            {
                if (!ok) throw new InvalidOperationException("RehabWall TEST FALLÓ: " + name);
                passed++;
            };
            check(Mathf.Abs(RehabWallMath.RadialDistance(new Vector3(0.03f, 0.04f, 2f), Vector3.zero, Vector3.forward) - 0.05f) < 0.0001f,
                "El radio ignora la profundidad");
            check(RehabWallMath.InsideSurfaceBand(0.03f, -0.015f, 0.08f), "Palma en banda frontal");
            check(!RehabWallMath.InsideSurfaceBand(-0.10f, -0.015f, 0.08f), "Rechazo detrás de la pared");
            check(!RehabWallMath.InsideSurfaceBand(0.20f, -0.015f, 0.08f), "Rechazo lejos de la pared");
            check(!RehabWallMath.InsideSurfaceBand(float.NaN, -0.015f, 0.08f), "Rechazo NaN");
            check(Vector3.Dot(RehabWallMath.UserRight(Vector3.back), Vector3.right) > 0.999f,
                "La derecha del usuario no se invierte frente a una pared");
            check(Vector3.Dot(RehabWallMath.UserRight(Vector3.left), Vector3.back) > 0.999f,
                "La derecha del usuario rota con otra pared");
            Vector3 wrist = Vector3.zero;
            Vector3 middle = new Vector3(0f, 0.06f, 0f);
            check(RehabWallMath.TryPalmFrame(true, wrist, new Vector3(0.03f, 0.06f, 0f), middle,
                new Vector3(-0.03f, 0.05f, 0f), out Vector3 leftNormal, out Vector3 unused1) && leftNormal.z > 0.99f,
                "Cara palmar izquierda");
            check(RehabWallMath.TryPalmFrame(false, wrist, new Vector3(-0.03f, 0.06f, 0f), middle,
                new Vector3(0.03f, 0.05f, 0f), out Vector3 rightNormal, out Vector3 unused2) && rightNormal.z > 0.99f,
                "Cara palmar derecha");
            check(!RehabWallMath.TryPalmFrame(true, wrist, wrist, wrist, wrist, out Vector3 unused3, out Vector3 unused4),
                "Rechazo de geometría degenerada");
            check(RehabWallMath.FingerStraight(Vector3.zero, Vector3.up * 0.02f, Vector3.up * 0.04f, Vector3.up * 0.06f, 35f),
                "Dedo recto");
            check(!RehabWallMath.FingerStraight(Vector3.zero, Vector3.up * 0.02f,
                new Vector3(0.02f, 0.02f, 0f), new Vector3(0.04f, 0.02f, 0f), 35f), "Dedo flexionado");
            var gate = new RehabStableGate();
            for (int i = 0; i < 4; i++) gate.Step(true, 0.05f, 0.25f);
            check(!gate.Accepted, "No aceptar antes de la estabilización");
            gate.Step(true, 0.05f, 0.25f);
            check(gate.Accepted, "Aceptar después de estabilizar");
            gate.Step(false, 0.01f, 0.25f);
            check(!gate.Accepted && gate.ContinuousSeconds == 0f, "Pérdida invalida inmediatamente");
            gate.Step(true, 3f, 0.25f);
            check(!gate.Accepted, "Un frame largo no genera un acierto");

            var exercise = UnityEngine.Object.FindAnyObjectByType<RehabWallExercise>();
            if (exercise != null)
            {
                check(exercise.placement != null && exercise.leftHand != null && exercise.rightHand != null && exercise.head != null,
                    "Referencias del ejercicio");
                check(exercise.leftHand.side == RehabTrackedHand.Side.Left && exercise.rightHand.side == RehabTrackedHand.Side.Right,
                    "Lateralidad de los componentes");
                check(exercise.leftHand.trackingSpace != null && exercise.rightHand.trackingSpace != null,
                    "TrackingSpace asignado");
                check(exercise.lineMaterial != null && exercise.statusText != null && exercise.detailText != null,
                    "Visuales y HUD asignados");
                check(UnityEngine.Object.FindObjectsByType<OVRCameraRig>().Length == 1,
                    "Un solo OVRCameraRig activo");
                var mruks = UnityEngine.Object.FindObjectsByType<MRUK>();
                check(mruks.Length == 1 && mruks[0].EnableWorldLock, "MRUK único con World Lock");
                check(exercise.placement.targetSeparation > 2f * exercise.placement.circleRadius,
                    "Los círculos no se solapan");
                check(exercise.placement.requireDeviceRoom && exercise.placement.requireWorldLock,
                    "Sin sustitución silenciosa por una pared simulada");
            }
            Debug.Log($"RehabWall: {passed} comprobaciones superadas. Esto verifica geometría y referencias, NO detección física, rendimiento, ni precisión clínica. La prueba Android/Quest sigue pendiente.");
        }
    }
}
