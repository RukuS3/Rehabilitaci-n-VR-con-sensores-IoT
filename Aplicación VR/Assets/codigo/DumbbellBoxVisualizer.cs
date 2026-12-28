using UnityEngine;

[RequireComponent(typeof(LineRenderer))]
public class DumbbellBoxVisualizer : MonoBehaviour
{
    [SerializeField] private DumbbellHoldManager detector;
    [SerializeField] private Camera xrCamera;
    [SerializeField] private float drawDepth = 1.2f;
    [SerializeField] private float lineWidth = 0.01f;

    private LineRenderer line;

    private void Awake()
    {
        line = GetComponent<LineRenderer>();
        line.useWorldSpace = false;
        line.loop = false;
        line.positionCount = 5;
        line.enabled = false;
        line.startWidth = lineWidth;
        line.endWidth = lineWidth;
    }

    private void Update()
    {
        if (detector == null || xrCamera == null)
        {
            line.enabled = false;
            return;
        }

        if (!detector.HasTargetDetection)
        {
            line.enabled = false;
            return;
        }

        Rect r = detector.LastBestViewportRect;

        float planeHeight = 2f * drawDepth * Mathf.Tan(xrCamera.fieldOfView * 0.5f * Mathf.Deg2Rad);
        float planeWidth = planeHeight * xrCamera.aspect;

        float xMin = (r.xMin - 0.5f) * planeWidth;
        float xMax = (r.xMax - 0.5f) * planeWidth;
        float yMin = (r.yMin - 0.5f) * planeHeight;
        float yMax = (r.yMax - 0.5f) * planeHeight;

        Vector3 bl = new Vector3(xMin, yMin, drawDepth);
        Vector3 tl = new Vector3(xMin, yMax, drawDepth);
        Vector3 tr = new Vector3(xMax, yMax, drawDepth);
        Vector3 br = new Vector3(xMax, yMin, drawDepth);

        line.enabled = true;
        line.SetPosition(0, bl);
        line.SetPosition(1, tl);
        line.SetPosition(2, tr);
        line.SetPosition(3, br);
        line.SetPosition(4, bl);
    }
}