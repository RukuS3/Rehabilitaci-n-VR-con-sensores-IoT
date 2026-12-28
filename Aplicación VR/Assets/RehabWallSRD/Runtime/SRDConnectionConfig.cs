using System;
using System.Text;
using UnityEngine;

namespace RehabWall.SRD
{
    [CreateAssetMenu(fileName = "SRDConnection", menuName = "Rehabilitacion VR/SRD Connection")]
    public sealed class SRDConnectionConfig : ScriptableObject
    {
        [Tooltip("URL pública del proyecto Supabase. No es una cadena de conexión PostgreSQL.")]
        public string projectUrl;
        [Tooltip("Sólo sb_publishable_... o la clave anon heredada. Nunca secret/service_role.")]
        [TextArea(2, 5)] public string publicKey;
        [Tooltip("Nombre exacto del sensor lógico configurado en el panel SRD.")]
        public string postureSensorName = "Postura correcta VR";
        [Range(5, 60)] public int requestTimeoutSeconds = 15;
        public string BaseUrl => (projectUrl ?? "").Trim().TrimEnd('/');

        public bool Validate(out string error)
        {
            error = "";
            if (!Uri.TryCreate(BaseUrl, UriKind.Absolute, out Uri uri) || uri.Scheme != "https" ||
                string.IsNullOrEmpty(uri.Host) || !string.IsNullOrEmpty(uri.UserInfo) ||
                !string.IsNullOrEmpty(uri.Query) || !string.IsNullOrEmpty(uri.Fragment) || uri.AbsolutePath != "/")
            {
                error = "Configura la URL base HTTPS de Supabase, sin /rest/v1 ni credenciales.";
                return false;
            }
            string key = (publicKey ?? "").Trim();
            if (key.StartsWith("sb_publishable_", StringComparison.Ordinal) && key.Length > 20) { }
            else if (!IsLegacyAnon(key))
            {
                error = "Se requiere una clave pública publishable/anon. Las claves administrativas se rechazan.";
                return false;
            }
            if (string.IsNullOrWhiteSpace(postureSensorName))
            {
                error = "Indica el nombre del sensor lógico de postura.";
                return false;
            }
            return true;
        }

        private static bool IsLegacyAnon(string key)
        {
            // Sólo filtra el tipo de clave; la autenticidad la verifica Supabase, no este decode.
            try
            {
                string[] parts = key.Split('.');
                if (parts.Length != 3) return false;
                string payload = parts[1].Replace('-', '+').Replace('_', '/');
                payload = payload.PadRight(payload.Length + (4 - payload.Length % 4) % 4, '=');
                var role = JsonUtility.FromJson<SRDJwtRole>(Encoding.UTF8.GetString(Convert.FromBase64String(payload)));
                return role != null && role.role == "anon";
            }
            catch (Exception) { return false; }
        }
    }
}
