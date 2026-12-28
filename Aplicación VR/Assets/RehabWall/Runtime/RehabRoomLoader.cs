using System.Collections;
using System.Threading.Tasks;
using Meta.XR.MRUtilityKit;
using UnityEngine;
#if UNITY_ANDROID && !UNITY_EDITOR
using UnityEngine.Android;
#endif

namespace RehabWall
{
    /// <summary>Carga el espacio sólo después del permiso. No sustituye una pared real por una sala de ejemplo.</summary>
    public sealed class RehabRoomLoader : MonoBehaviour
    {
        public MRUK mruk;
        public bool IsLoading { get; private set; }
        public string Message { get; private set; } = "Preparando datos espaciales...";
        private void Start() { ReloadRoom(); }

        [ContextMenu("Volver a cargar habitacion")]
        public void ReloadRoom()
        {
            if (Application.isPlaying && !IsLoading) StartCoroutine(LoadRoutine());
        }

        private IEnumerator LoadRoutine()
        {
            IsLoading = true;
            if (mruk == null) mruk = MRUK.Instance;
            if (mruk == null) { Message = "Falta MRUK en la escena."; IsLoading = false; yield break; }
            yield return null;
#if UNITY_ANDROID && !UNITY_EDITOR
            const string scenePermission = "com.oculus.permission.USE_SCENE";
            if (!Permission.HasUserAuthorizedPermission(scenePermission))
            {
                Message = "Acepta el permiso de datos espaciales en el visor.";
                bool answered = false;
                var callbacks = new PermissionCallbacks();
                callbacks.PermissionGranted += _ => answered = true;
                callbacks.PermissionDenied += _ => answered = true;
                Permission.RequestUserPermission(scenePermission, callbacks);
                float start = Time.realtimeSinceStartup;
                while (!answered && !Permission.HasUserAuthorizedPermission(scenePermission) &&
                    Time.realtimeSinceStartup - start < 60f) yield return null;
                if (!Permission.HasUserAuthorizedPermission(scenePermission))
                {
                    Message = "Sin permiso espacial. Autorízalo en Ajustes y reabre la app o reintenta la carga.";
                    IsLoading = false;
                    yield break;
                }
            }
#endif
            Message = "Cargando la habitación; completa Space Setup si el visor lo solicita.";
            Task<MRUK.LoadDeviceResult> task = null;
            try { task = mruk.LoadSceneFromDevice(true, true, MRUK.SceneModel.V2FallbackV1); }
            catch (System.Exception ex) { Message = "No se pudo iniciar la carga: " + ex.Message; }
            if (task == null) { IsLoading = false; yield break; }
            while (!task.IsCompleted) yield return null;
            if (task.IsFaulted) Message = "Error al cargar habitación: " + task.Exception?.GetBaseException().Message;
            else if (task.IsCanceled) Message = "Carga de habitación cancelada.";
            else if (task.Result == MRUK.LoadDeviceResult.Success) Message = "Habitación cargada. Mira una pared despejada.";
            else Message = "No se cargó la habitación (" + task.Result + "). Revisa el permiso y Space Setup.";
            IsLoading = false;
            if (task.IsFaulted || (!task.IsCanceled && task.Result != MRUK.LoadDeviceResult.Success))
                Debug.LogWarning("RehabWall: " + Message, this);
        }
    }
}
