# RehabVR Ionic/Angular + backend Supabase de SRD

Este proyecto es la aplicación **RehabVR hecha con Ionic + Angular**. Se adaptó para trabajar contra el **mismo proyecto Supabase y el mismo modelo de datos de la aplicación web SRD** entregada como referencia.

La web React de SRD no fue reemplazada ni reescrita. La idea es que ambas aplicaciones compartan los mismos datos clínicos:

```text
                    SUPABASE SRD
          Auth + PostgreSQL + RLS + Realtime
                         │
              ┌──────────┴──────────┐
              │                     │
       Web SRD React/Vite      RehabVR Ionic/Angular
       (proyecto compañera)      (este proyecto)
              │                     │
       Administración SRD       Médico + Paciente
              └──────────┬──────────┘
                         │
                VR / IoT (integración)
```

## 1. Qué se conectó a Supabase

RehabVR dejó de depender de `localStorage` como fuente principal de datos. Ahora utiliza:

- **Supabase Auth** para iniciar/cerrar sesión.
- **`profiles`** para administrador, kinesiólogo y paciente.
- **`exercises`** para la biblioteca de ejercicios.
- **`assignments`** para ejercicios asignados a pacientes.
- **`sessions`** para las sesiones y métricas de rehabilitación.
- **`sensors`** para sensores asociados a cada ejercicio.
- **`sensor_readings`** para lecturas IoT/VR.
- **Supabase Realtime** para recibir nuevas lecturas de sensores.
- **RLS (Row Level Security)** para separar permisos de admin, kinesiólogo y paciente.
- **Edge Functions** para operaciones que necesitan privilegios de servidor.

## 2. Compatibilidad con la aplicación SRD

El archivo `supabase/01_srd_schema_original.sql` es una copia de referencia del esquema que venía en el proyecto SRD.

El archivo que realmente agrega lo necesario para RehabVR es:

```text
supabase/02_ionic_extension.sql
```

Esa migración **no elimina ni renombra** las tablas/campos que consume React. Agrega campos para la ficha clínica y métricas de RehabVR.

### Extensiones principales

| Tabla SRD | Campos agregados para RehabVR |
|---|---|
| `profiles` | `rut`, `birth_date`, `diagnosis`, `clinical_notes`, `activation_code`, `account_activated` |
| `exercises` | `code`, `category`, `default_series`, `default_repetitions`, `duration_seconds`, `rest_seconds`, `common_errors` |
| `assignments` | `target_sessions`, `completed_sessions`, `notes` |
| `sessions` | `session_date`, `duration_min`, `rom`, `precision`, `symmetry`, `errors`, `observation`, `clinical_status` |

Las asignaciones que ya existan desde la página SRD y no tengan `target_sessions` siguen funcionando: RehabVR las interpreta como planes abiertos y no las cierra después de una sola sesión.

## 3. Flujo de usuarios

### Médico / kinesiólogo

1. Inicia sesión con una cuenta existente de Supabase Auth.
2. Se valida que su `profiles.role` sea `admin` o `kinesiologo`.
3. Puede ver pacientes, ejercicios, asignaciones, sesiones y reportes según las políticas RLS.
4. Al crear un paciente desde RehabVR se llama a la Edge Function `create-patient`.
5. El paciente recibe un código de activación `RV-XXXXXX`.

### Paciente

1. El kinesiólogo crea primero su ficha.
2. El paciente abre **Activar cuenta**.
3. Ingresa RUT/correo, código y nueva contraseña.
4. La Edge Function `activate-patient` cambia la contraseña de Auth y marca `account_activated = true`.
5. Desde ese momento inicia sesión normalmente con correo + contraseña.

## 4. Seguridad implementada

- La `SUPABASE_SERVICE_ROLE_KEY` **no está en Angular**.
- Las operaciones administrativas de Auth ocurren únicamente en Edge Functions.
- La aplicación cliente utiliza solo la URL del proyecto y la clave pública/anon de Supabase.
- RLS continúa siendo la capa principal de autorización.
- Un paciente no puede cambiar su rol ni activarse a sí mismo desde el cliente.
- El paciente no puede modificar RUT, correo, diagnóstico ni notas clínicas mediante una actualización directa de `profiles`.
- Un kinesiólogo puede actualizar/desactivar solamente a los pacientes que tiene asignados.
- Una sesión que indique `assignment_id` debe pertenecer al mismo paciente y ejercicio de la asignación.
- Las lecturas IoT se validan en PostgreSQL: sensor, ejercicio y sesión deben coincidir; `unit` e `in_range` se determinan en el backend.
- La eliminación desde RehabVR es lógica (`active = false`) para conservar historial clínico.

## 5. Archivos importantes en Angular

```text
src/app/services/supabase.service.ts
src/app/services/auth.service.ts
src/app/services/rehab-data.service.ts
src/app/auth/auth.guard.ts
src/environments/environment.ts
src/environments/environment.prod.ts
```

`rehab-data.service.ts` concentra la comunicación clínica con Supabase y mantiene nombres de métodos parecidos al servicio anterior para no rehacer toda la interfaz.

## 6. Instalación

Desde la carpeta del proyecto:

```bash
npm install
ionic serve
```

La dependencia agregada es:

```text
@supabase/supabase-js
```

La configuración del cliente apunta al mismo proyecto Supabase utilizado por SRD. Si la clínica cambia de proyecto Supabase, actualiza `src/environments/environment.ts` y `src/environments/environment.prod.ts`.

## 7. Configurar la base de datos

### Caso A — el backend SRD ya existe en Supabase

Este es el caso recomendado para integrar las dos aplicaciones.

1. Haz una copia/backup antes de migrar.
2. Abre el proyecto Supabase usado por SRD.
3. Ve a **SQL Editor**.
4. Ejecuta **solo**:

```text
supabase/02_ionic_extension.sql
```

No vuelvas a ejecutar `01_srd_schema_original.sql` si las tablas de SRD ya existen y están en uso.

### Caso B — proyecto Supabase nuevo

1. Ejecuta `supabase/01_srd_schema_original.sql`.
2. Ejecuta `supabase/02_ionic_extension.sql`.
3. `03_gamification_optional.sql` solo es necesario si también se utilizará la gamificación que venía en SRD.

## 8. Desplegar las Edge Functions

Necesitas Supabase CLI conectado al proyecto correcto.

```bash
supabase login
supabase link --project-ref TU_PROJECT_REF
supabase functions deploy create-user
supabase functions deploy create-patient
supabase functions deploy activate-patient --no-verify-jwt
```

`create-user` es la función que ya venía desde SRD y se incluye para conservar el backend compartido. `create-patient` implementa el flujo clínico de RehabVR. `activate-patient` es pública porque se usa antes de que el paciente tenga una sesión válida; el código de activación y la contraseña se validan dentro de la función.

Supabase inyecta `SUPABASE_URL`, `SUPABASE_ANON_KEY` y `SUPABASE_SERVICE_ROLE_KEY` en las Edge Functions desplegadas dentro del mismo proyecto.

## 9. Prueba recomendada de punta a punta

1. Inicia sesión en RehabVR como `admin` o `kinesiologo`.
2. Crea un paciente desde **Nuevo paciente**.
3. Guarda el código `RV-XXXXXX` mostrado.
4. Cierra sesión.
5. En **Activar cuenta**, usa el correo/RUT del paciente y el código.
6. Define una contraseña.
7. Inicia sesión como paciente.
8. Como kinesiólogo, asigna un ejercicio.
9. Como paciente, registra/ejecuta una sesión.
10. Verifica que la sesión aparezca en perfil, progreso, sesiones y reportes.
11. Comprueba en Supabase que `assignments.completed_sessions` se actualice.

## 10. Integración posterior con Quest / IoT

La estructura de backend ya dispone de `sessions`, `sensors`, `sensor_readings` y Realtime. Eso permite que la aplicación VR/IoT envíe mediciones al mismo backend.

Lo que **no está simulado como hardware real** es la comunicación física de Meta Quest/ESP32/IMU. El frontend y la base están preparados para consumir esas lecturas, pero el software del dispositivo todavía debe implementar el envío a Supabase/API.

Para una integración real se recomienda que cada sesión VR se cree con el paciente autenticado o mediante una Edge Function/API de dispositivo, y que cada lectura se asocie a `session_id` + `sensor_id`.

## 11. Resultado de arquitectura

El objetivo es que la clínica tenga **una sola fuente de datos**:

- SRD web puede administrar los registros existentes.
- RehabVR puede usarlos desde Ionic/Angular.
- Una asignación hecha en SRD puede ser visible en RehabVR si corresponde al paciente.
- Las sesiones guardadas desde RehabVR quedan en la misma tabla `sessions` y pueden ser consultadas por SRD.
- Los sensores y lecturas se mantienen en las tablas que ya definió el proyecto SRD.

De esta forma Supabase no es un backend temporal: puede ser la capa de autenticación, base de datos, autorización y tiempo real de ambas aplicaciones.
