using System;
using UnityEngine;
using UnityEngine.Scripting;

namespace RehabWall.SRD
{
    // Nombres de campos tomados de PROYECTO SRD/supabase/schema.sql.
    [Serializable, Preserve] public sealed class SRDName { public string name; public string full_name; }
    [Serializable, Preserve] public sealed class SRDProfile { public string id; public string full_name; public string role; public bool active; }
    [Serializable, Preserve] public sealed class SRDSession
    {
        public string id, patient_id, exercise_id, kinesiologo_id, status, started_at, assignment_id;
        public SRDName patient, exercise;
        public string Label => (patient != null && !string.IsNullOrEmpty(patient.full_name) ? patient.full_name : "Paciente") +
            " | " + (exercise != null && !string.IsNullOrEmpty(exercise.name) ? exercise.name : ShortId(exercise_id)) +
            " | #" + ShortId(id);
        public static string ShortId(string value) => string.IsNullOrEmpty(value) ? "?" : value.Substring(0, Math.Min(8, value.Length));
    }
    [Serializable, Preserve] public sealed class SRDSensor
    {
        public string id, exercise_id, name, body_zone, unit;
        public float min_value, max_value;
    }
    [Serializable, Preserve] public sealed class SRDReading
    {
        public long id;
        public string session_id, exercise_id, sensor_id, unit, recorded_at;
        public float value;
        public bool in_range;
    }
    [Serializable, Preserve] internal sealed class SRDReadingInsert
    {
        public string session_id, exercise_id, sensor_id;
        public float value = 1f;
        public string unit = "estado";
        public bool in_range = true;
        // Se omiten id y recorded_at: los genera PostgreSQL.
    }
    [Serializable, Preserve] internal sealed class SRDAuthUser { public string id; }
    [Serializable, Preserve] internal sealed class SRDAuthResponse
    {
        public string access_token, refresh_token;
        public int expires_in;
        public SRDAuthUser user;
    }
    [Serializable, Preserve] internal sealed class SRDPasswordRequest { public string email, password; }
    [Serializable, Preserve] internal sealed class SRDRefreshRequest { public string refresh_token; }
    [Serializable, Preserve] internal sealed class SRDError { public string code, error_code; }
    [Serializable, Preserve] internal sealed class SRDJwtRole { public string role; }
    [Serializable, Preserve] internal sealed class SRDArray<T> { public T[] items; }

    public static class SRDJson
    {
        // JsonUtility no deserializa arrays de nivel superior sin un objeto contenedor.
        public static bool TryArray<T>(string json, out T[] items)
        {
            items = Array.Empty<T>();
            if (string.IsNullOrWhiteSpace(json) || !json.TrimStart().StartsWith("[", StringComparison.Ordinal)) return false;
            try
            {
                var wrapper = JsonUtility.FromJson<SRDArray<T>>("{\"items\":" + json + "}");
                if (wrapper == null || wrapper.items == null) return false;
                items = wrapper.items;
                return true;
            }
            catch (ArgumentException) { return false; }
        }

        public static bool IsPostureSensor(SRDSensor sensor, string expectedName)
        {
            return sensor != null && Guid.TryParse(sensor.id, out _) &&
                string.Equals(sensor.name, expectedName, StringComparison.OrdinalIgnoreCase) &&
                string.Equals(sensor.unit, "estado", StringComparison.OrdinalIgnoreCase) &&
                Mathf.Approximately(sensor.min_value, 1f) && Mathf.Approximately(sensor.max_value, 1f);
        }
    }
}
