# SRD — Plataforma de Rehabilitación Deportiva

Plataforma web responsiva para que kinesiólogos y administradores gestionen pacientes, ejercicios, sensores, asignaciones y sesiones de rehabilitación.

## Stack

- React + Vite
- Supabase Auth
- PostgreSQL + Row Level Security (RLS)
- Supabase Edge Function para crear usuarios sin exponer la `service_role`
- CSS responsive
- Preparada para integrar Arduino/ESP32 mediante `sensor_readings`

## 1. Requisitos

Instala Node.js LTS y crea un proyecto gratuito en Supabase.

## 2. Configurar Supabase

1. Crea un proyecto en Supabase.
2. Ve a **SQL Editor**.
3. Ejecuta `supabase/schema.sql` completo.
4. En **Authentication > Providers > Email**, habilita Email/Password.
5. Para una demo académica puedes desactivar temporalmente la confirmación de correo.
6. Ve a **Project Settings > API** y copia:
   - Project URL
   - anon/public key

## 3. Crear el archivo `.env`

Copia `.env.example` como `.env`:

```bash
cp .env.example .env
```

En Windows también puedes simplemente copiar/pegar el archivo y renombrarlo a `.env`.

Completa:

```env
VITE_SUPABASE_URL=...
VITE_SUPABASE_ANON_KEY=...
```

## 4. Crear el primer administrador

La forma más sencilla para la primera demo:

1. En Supabase ve a Authentication > Users.
2. Crea un usuario con email y contraseña.
3. Copia su UUID.
4. En SQL Editor ejecuta:

```sql
update public.profiles
set role = 'admin', full_name = 'Administrador SRD'
where id = 'UUID_DEL_USUARIO';
```

## 5. Edge Function para registrar usuarios

La carpeta `supabase/functions/create-user` contiene una función segura que usa `SUPABASE_SERVICE_ROLE_KEY` solo del lado servidor.

Con Supabase CLI:

```bash
supabase login
supabase link --project-ref TU_PROJECT_REF
supabase secrets set SUPABASE_SERVICE_ROLE_KEY=TU_SERVICE_ROLE_KEY
supabase functions deploy create-user
```

Nunca pongas la service role key en `.env` del frontend ni la subas a GitHub.

## 6. Ejecutar localmente

```bash
npm install
npm run dev
```

Abre la dirección que indique Vite, normalmente:

`http://localhost:5173`

## 7. Subir a GitHub

```bash
git init
git add .
git commit -m "Primer prototipo SRD"
git branch -M main
git remote add origin https://github.com/TU-USUARIO/srd-rehabilitacion-web.git
git push -u origin main
```

## 8. Publicar en Vercel

1. Entra a Vercel.
2. Importa el repositorio de GitHub.
3. Agrega las mismas variables:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
4. Deploy.

## Roles

### Administrador
- Gestiona usuarios.
- Acceso global a pacientes, ejercicios y sesiones.

### Kinesiólogo
- Ve sus pacientes.
- Crea/edita/desactiva ejercicios.
- Configura hasta 3 sensores por ejercicio.
- Define rangos esperados.
- Asigna ejercicios.
- Supervisa sesiones y lecturas.

### Paciente
- Ve solo sus ejercicios asignados.
- Ve sus sesiones.
- Puede iniciar una sesión y registrar datos.

## Integración Arduino

La tabla `sensor_readings` está preparada para recibir:

- `session_id`
- `exercise_id`
- `sensor_id`
- `value`
- `unit`
- `recorded_at`

La próxima etapa puede reemplazar el simulador de lecturas por una API/Edge Function conectada a ESP32/Arduino.


## Integración RehabVR / VR — revisión v4

Esta versión incorpora la integración entre la plataforma web **SRD** y el módulo **RehabVR**, manteniendo el mismo backend de Supabase utilizado por la aplicación web.

### Objetivo de la integración

La integración permite coordinar las sesiones de rehabilitación entre:

* La plataforma web SRD.
* El kinesiólogo responsable del tratamiento.
* El paciente.
* El visor o aplicación RehabVR.
* Los sensores asociados a los ejercicios.
* Supabase como backend compartido.

La aplicación web continúa gestionando usuarios, pacientes, tratamientos, ejercicios y sesiones, mientras RehabVR participa en la ejecución y seguimiento de las sesiones de rehabilitación.

### Archivos incorporados para RehabVR

Se agregaron los siguientes archivos al frontend:

```text
src/components/VrControlStatus.jsx
src/lib/rehabvr-sesiones.mjs
src/lib/useVrControl.js
```

#### `VrControlStatus.jsx`

Componente encargado de mostrar en la interfaz el estado del control de una sesión VR.

#### `rehabvr-sesiones.mjs`

Contiene funciones utilizadas por la web para comunicarse con las funciones de Supabase relacionadas con las sesiones RehabVR.

#### `useVrControl.js`

Hook utilizado para consultar y mantener actualizado el estado de una sesión VR desde la interfaz React.

### Comunicación con Supabase

La integración RehabVR utiliza funciones RPC disponibles en Supabase:

```text
iniciar_sesion_vr
cancelar_sesion_vr
estado_captura_vr
```

Estas funciones permiten coordinar el inicio, cancelación y seguimiento de las sesiones realizadas mediante RehabVR.

La lógica relacionada con estas funciones debe mantenerse sincronizada con la versión del backend utilizada por RehabVR.

### Importante sobre la base de datos

La base de datos de SRD y RehabVR es compartida.

La revisión v4 utiliza cambios de base de datos preparados específicamente para la integración VR. Por este motivo, no se deben volver a ejecutar migraciones antiguas sobre una base de datos que ya tenga aplicada la actualización correspondiente.

En particular:

* No volver a ejecutar el esquema inicial completo si la base ya está configurada.
* No volver a aplicar migraciones anteriores de RehabVR sin verificar primero el estado actual de Supabase.
* No volver a ejecutar scripts de gamificación o extensiones antiguas únicamente para intentar corregir la integración VR.
* Los cambios nuevos de base de datos deben aplicarse de forma incremental.

La actualización de base de datos utilizada para esta revisión fue preparada para ser aplicada sobre la instalación existente de SRD.

### Flujo general de una sesión VR

El flujo esperado es:

1. El kinesiólogo asigna un tratamiento o ejercicio al paciente.
2. Se inicia una sesión asociada al tratamiento.
3. RehabVR identifica la sesión activa.
4. El paciente realiza el ejercicio utilizando el visor y los dispositivos correspondientes.
5. Los sensores registran información de la ejecución.
6. El estado de la sesión se sincroniza mediante Supabase.
7. La plataforma web puede consultar el estado y los resultados registrados.
8. La sesión queda disponible en el historial correspondiente.

### Roles de la plataforma

#### Administrador

Responsable de la gestión general del sistema y del catálogo clínico.

Entre sus funciones se encuentran:

* Gestión de usuarios.
* Gestión de pacientes.
* Administración del catálogo de ejercicios.
* Configuración de sensores.
* Supervisión general de la información registrada.

#### Kinesiólogo

Responsable de los tratamientos y seguimiento de sus pacientes.

Puede:

* Consultar el catálogo de ejercicios.
* Gestionar pacientes asignados.
* Crear tratamientos personalizados utilizando ejercicios existentes.
* Supervisar las sesiones relacionadas con sus pacientes.
* Consultar información obtenida durante la rehabilitación.

#### Paciente

Puede acceder a la información correspondiente a su propio proceso de rehabilitación:

* Ejercicios asignados.
* Sesiones.
* Progreso.
* Recompensas.
* Ayuda.
* Opciones de accesibilidad.

### Backend compartido

La plataforma utiliza:

* **Supabase Auth** para autenticación.
* **PostgreSQL** para almacenamiento de información.
* **Row Level Security (RLS)** para controlar el acceso según usuario y rol.
* **Supabase RPC** para operaciones específicas de RehabVR.
* **Realtime / actualización de estados** para el seguimiento de sesiones cuando corresponde.

### Desarrollo local

Instalar dependencias:

```bash
npm install
```

Ejecutar el proyecto en desarrollo:

```bash
npm run dev
```

Generar la versión de producción:

```bash
npm run build
```

Revisar vulnerabilidades de dependencias:

```bash
npm audit
```

Después de la actualización de seguridad realizada en esta revisión, el proyecto debe reportar:

```text
found 0 vulnerabilities
```

### Actualización de seguridad

Durante la integración se actualizaron dependencias vulnerables:

```text
source-map-js  1.2.1 → 1.2.2
Vite           6.4.3 → 6.4.5
```

La aplicación fue compilada correctamente después de estas actualizaciones.

### Consideraciones para futuros cambios

Antes de integrar una nueva versión de RehabVR:

1. Crear una rama de integración.
2. No reemplazar automáticamente archivos que hayan sido modificados posteriormente en la web.
3. Comparar los cambios de React antes de incorporarlos.
4. Revisar cualquier script SQL antes de ejecutarlo.
5. No modificar ni compartir el archivo `.env`.
6. Ejecutar `npm audit`.
7. Ejecutar `npm run build`.
8. Probar la aplicación localmente.
9. Recién después integrar los cambios a la rama principal.

Esto permite mantener coordinadas la plataforma web SRD y RehabVR sin perder funcionalidades desarrolladas previamente.
