using UnityEngine;

[RequireComponent(typeof(LineRenderer))]
public class FixedBoxDebug : MonoBehaviour
{
    [SerializeField] private float width = 0.35f;
    [SerializeField] private float height = 0.35f;
    [SerializeField] private float depth = 1.2f;

    private LineRenderer line;

    private void Awake()
    {
        line = GetComponent<LineRenderer>();
        line.useWorldSpace = false;
        line.loop = false;
        line.positionCount = 5;
        line.enabled = true;
    }

    private void Update()
    {
        float halfW = width * 0.5f;
        float halfH = height * 0.5f;

        Vector3 bl = new Vector3(-halfW, -halfH, depth);
        Vector3 tl = new Vector3(-halfW,  halfH, depth);
        Vector3 tr = new Vector3( halfW,  halfH, depth);
        Vector3 br = new Vector3( halfW, -halfH, depth);

        line.SetPosition(0, bl);
        line.SetPosition(1, tl);
        line.SetPosition(2, tr);
        line.SetPosition(3, br);
        line.SetPosition(4, bl);
    }
}