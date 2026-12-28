using System.Collections.Generic;
using UnityEngine;
using UnityEngine.XR;
using UnityEngine.XR.Hands;

public class HandProbeFollower : MonoBehaviour
{
    public enum HandSide
    {
        Left,
        Right
    }

    [Header("Mano a seguir")]
    public HandSide handSide = HandSide.Right;

    [Header("Joint a seguir")]
    public XRHandJointID jointToTrack = XRHandJointID.Palm;

    [Header("Ajuste fino")]
    public Vector3 localPalmOffset = Vector3.zero;
    public bool useJointRotationForOffset = true;

    [Header("Actualización")]
    public bool updateOnlyBeforeRender = true;

    [Header("Debug")]
    public bool showLogs = false;
    public bool hideRenderersWhenNotTracked = true;

    private static readonly List<XRHandSubsystem> handSubsystems = new List<XRHandSubsystem>();
    private XRHandSubsystem handSubsystem;
    private Renderer[] childRenderers;

    private void Awake()
    {
        childRenderers = GetComponentsInChildren<Renderer>(true);
    }

    private void OnEnable()
    {
        TryFindHandSubsystem();
    }

    private void Update()
    {
        if (!updateOnlyBeforeRender)
        {
            UpdateProbe();
        }
    }

    private void OnBeforeRender()
    {
        if (updateOnlyBeforeRender)
        {
            UpdateProbe();
        }
    }

    private void TryFindHandSubsystem()
    {
        SubsystemManager.GetSubsystems(handSubsystems);

        foreach (XRHandSubsystem subsystem in handSubsystems)
        {
            if (subsystem != null && subsystem.running)
            {
                handSubsystem = subsystem;

                if (showLogs)
                    Debug.Log("XRHandSubsystem encontrado.");

                return;
            }
        }

        if (showLogs)
            Debug.LogWarning("No se encontró XRHandSubsystem activo.");
    }

    private void UpdateProbe()
    {
        if (handSubsystem == null || !handSubsystem.running)
        {
            TryFindHandSubsystem();
        }

        if (handSubsystem == null)
        {
            SetVisible(false);
            return;
        }

        XRHand hand = handSide == HandSide.Left
            ? handSubsystem.leftHand
            : handSubsystem.rightHand;

        if (!hand.isTracked)
        {
            SetVisible(false);
            return;
        }

        XRHandJoint joint = hand.GetJoint(jointToTrack);

        if (!joint.TryGetPose(out Pose jointPose))
        {
            SetVisible(false);
            return;
        }

        Vector3 offset = useJointRotationForOffset
            ? jointPose.rotation * localPalmOffset
            : localPalmOffset;

        transform.position = jointPose.position + offset;
        transform.rotation = jointPose.rotation;

        SetVisible(true);
    }

    private void SetVisible(bool visible)
    {
        if (!hideRenderersWhenNotTracked)
            return;

        if (childRenderers == null)
            return;

        foreach (Renderer renderer in childRenderers)
        {
            if (renderer != null)
                renderer.enabled = visible;
        }
    }
}