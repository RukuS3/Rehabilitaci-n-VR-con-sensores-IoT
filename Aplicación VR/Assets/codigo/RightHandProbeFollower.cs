using System.Collections.Generic;
using UnityEngine;
using UnityEngine.XR.Hands;

public class RightHandProbeFollower : MonoBehaviour
{
    [Header("Joint a seguir")]
    [SerializeField] private XRHandJointID jointToTrack = XRHandJointID.Palm;

    [Header("Ajuste fino de posición")]
    [Tooltip("Offset en metros. 0.01 = 1 cm")]
    [SerializeField] private Vector3 localPalmOffset = new Vector3(0f, 0f, -0.05f);

    [SerializeField] private bool useJointRotationForOffset = true;

    [Header("Actualización")]
    [SerializeField] private bool updateOnlyBeforeRender = false;

    [Header("Debug")]
    [SerializeField] private bool showLogs = true;

    private XRHandSubsystem handSubsystem;
    private readonly List<XRHandSubsystem> handSubsystems = new List<XRHandSubsystem>();

    private bool subscribed = false;
    private float nextLogTime = 0f;

    private void Start()
    {
        TryConnectHandSubsystem();
    }

    private void Update()
    {
        if (handSubsystem == null || !handSubsystem.running)
        {
            TryConnectHandSubsystem();
        }
    }

    private void OnDestroy()
    {
        Unsubscribe();
    }

    private void TryConnectHandSubsystem()
    {
        handSubsystems.Clear();
        SubsystemManager.GetSubsystems(handSubsystems);

        for (int i = 0; i < handSubsystems.Count; i++)
        {
            XRHandSubsystem subsystem = handSubsystems[i];

            if (subsystem != null && subsystem.running)
            {
                if (handSubsystem != subsystem)
                {
                    Unsubscribe();

                    handSubsystem = subsystem;
                    handSubsystem.updatedHands += OnUpdatedHands;
                    subscribed = true;

                    if (showLogs)
                        Debug.Log("RightHandProbeFollower: XRHandSubsystem conectado.");
                }

                return;
            }
        }

        if (showLogs && Time.time >= nextLogTime)
        {
            Debug.LogWarning("RightHandProbeFollower: esperando XRHandSubsystem activo...");
            nextLogTime = Time.time + 1f;
        }
    }

    private void Unsubscribe()
    {
        if (handSubsystem != null && subscribed)
        {
            handSubsystem.updatedHands -= OnUpdatedHands;
            subscribed = false;
        }
    }

    private void OnUpdatedHands(
        XRHandSubsystem subsystem,
        XRHandSubsystem.UpdateSuccessFlags updateSuccessFlags,
        XRHandSubsystem.UpdateType updateType)
    {
        if (updateOnlyBeforeRender && updateType != XRHandSubsystem.UpdateType.BeforeRender)
            return;

        XRHand rightHand = subsystem.rightHand;

        if (!rightHand.isTracked)
        {
            if (showLogs && Time.time >= nextLogTime)
            {
                Debug.Log("RightHandProbeFollower: mano derecha no detectada.");
                nextLogTime = Time.time + 1f;
            }

            return;
        }

        XRHandJoint joint = rightHand.GetJoint(jointToTrack);

        if (!joint.TryGetPose(out Pose pose))
        {
            if (showLogs && Time.time >= nextLogTime)
            {
                Debug.LogWarning("RightHandProbeFollower: no se pudo obtener la pose del joint.");
                nextLogTime = Time.time + 1f;
            }

            return;
        }

        Vector3 finalPosition = pose.position;

        if (useJointRotationForOffset)
            finalPosition += pose.rotation * localPalmOffset;
        else
            finalPosition += localPalmOffset;

        transform.localPosition = finalPosition;
        transform.localRotation = pose.rotation;
    }
}