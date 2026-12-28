using Meta.XR;
using UnityEngine;

public class LeftPcaCameraDebug : MonoBehaviour
{
    [SerializeField] private PassthroughCameraAccess cameraAccess;

    private void Update()
    {
        if (cameraAccess == null)
            return;

        if (Time.frameCount % 60 == 0)
        {
            Debug.Log(
                $"IsSupported={PassthroughCameraAccess.IsSupported} | " +
                $"IsPlaying={cameraAccess.IsPlaying} | " +
                $"UpdatedThisFrame={cameraAccess.IsUpdatedThisFrame} | " +
                $"HasTexture={(cameraAccess.GetTexture() != null)}"
            );
        }
    }
}