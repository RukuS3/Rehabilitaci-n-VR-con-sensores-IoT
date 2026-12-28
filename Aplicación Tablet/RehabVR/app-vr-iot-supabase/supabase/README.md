# Supabase compartido SRD + RehabVR

- `01_srd_schema_original.sql`: esquema original entregado con la web SRD. Se conserva como referencia/fresh install.
- `02_ionic_extension.sql`: migración que debes ejecutar sobre el Supabase actual de SRD para habilitar la aplicación Ionic/Angular.
- `03_gamification_optional.sql`: gamificación proveniente del proyecto SRD; no es obligatoria para el flujo base de RehabVR.
- `functions/create-user`: función original de SRD.
- `functions/create-patient`: creación segura de paciente + Auth + código de activación.
- `functions/activate-patient`: activación inicial de la cuenta del paciente.

Para una instancia SRD que ya está operativa, **no ejecutes de nuevo el schema original; ejecuta solo `02_ionic_extension.sql` y despliega las Edge Functions**.

Consulta `../BACKEND_SUPABASE.md` para el procedimiento completo.
