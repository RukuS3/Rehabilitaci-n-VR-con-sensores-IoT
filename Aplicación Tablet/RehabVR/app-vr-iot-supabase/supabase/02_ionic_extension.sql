-- =============================================================
-- SRD + RehabVR (Ionic/Angular)
-- Extensión compatible con el backend que usa la aplicación web SRD.
--
-- IMPORTANTE:
--   1) Si el proyecto Supabase de SRD YA tiene schema.sql aplicado,
--      ejecuta solamente este archivo en SQL Editor.
--   2) No renombra ni elimina tablas/columnas usadas por la web React.
--      Solo agrega los campos que necesita RehabVR.
-- =============================================================

create extension if not exists "pgcrypto";

-- -------------------------------------------------------------
-- PERFIL CLÍNICO DEL PACIENTE
-- -------------------------------------------------------------
alter table public.profiles add column if not exists rut text;
alter table public.profiles add column if not exists birth_date date;
alter table public.profiles add column if not exists diagnosis text;
alter table public.profiles add column if not exists clinical_notes text;
alter table public.profiles add column if not exists activation_code text;
alter table public.profiles add column if not exists account_activated boolean not null default true;

create unique index if not exists uq_profiles_rut_normalized
on public.profiles ((regexp_replace(lower(rut), '[^0-9k]', '', 'g')))
where rut is not null and btrim(rut) <> '';

create unique index if not exists uq_profiles_activation_code
on public.profiles (activation_code)
where activation_code is not null and btrim(activation_code) <> '';

-- -------------------------------------------------------------
-- CAMPOS DE REHABVR PARA EJERCICIOS
-- La web SRD sigue usando name/description/instructions/active.
-- -------------------------------------------------------------
alter table public.exercises add column if not exists code text;
alter table public.exercises add column if not exists category text;
alter table public.exercises add column if not exists default_series integer;
alter table public.exercises add column if not exists default_repetitions integer;
alter table public.exercises add column if not exists duration_seconds integer;
alter table public.exercises add column if not exists rest_seconds integer;
alter table public.exercises add column if not exists common_errors text;

-- Completar valores razonables para ejercicios ya creados desde SRD.
update public.exercises
set
  code = coalesce(code, upper(substr(replace(id::text, '-', ''), 1, 2))),
  category = coalesce(category, 'Rehabilitación'),
  default_series = coalesce(default_series, 3),
  default_repetitions = coalesce(default_repetitions, 10),
  duration_seconds = coalesce(duration_seconds, 10),
  rest_seconds = coalesce(rest_seconds, 0)
where
  code is null
  or category is null
  or default_series is null
  or default_repetitions is null
  or duration_seconds is null
  or rest_seconds is null;

-- -------------------------------------------------------------
-- PLAN / ASIGNACIÓN
-- -------------------------------------------------------------
alter table public.assignments add column if not exists target_sessions integer;
alter table public.assignments add column if not exists completed_sessions integer not null default 0;
alter table public.assignments add column if not exists notes text;

-- -------------------------------------------------------------
-- MÉTRICAS CLÍNICAS DE LA SESIÓN VR/IoT
-- -------------------------------------------------------------
alter table public.sessions add column if not exists session_date date;
alter table public.sessions add column if not exists duration_min integer;
alter table public.sessions add column if not exists rom numeric;
alter table public.sessions add column if not exists precision numeric;
alter table public.sessions add column if not exists symmetry numeric;
alter table public.sessions add column if not exists errors integer not null default 0;
alter table public.sessions add column if not exists observation text;
alter table public.sessions add column if not exists clinical_status text;

update public.sessions
set session_date = coalesce(session_date, started_at::date)
where session_date is null;

-- -------------------------------------------------------------
-- VALIDACIONES DE DATOS
-- -------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'assignments_target_sessions_positive') then
    alter table public.assignments
      add constraint assignments_target_sessions_positive
      check (target_sessions is null or target_sessions > 0);
  end if;

  if not exists (select 1 from pg_constraint where conname = 'assignments_completed_sessions_nonnegative') then
    alter table public.assignments
      add constraint assignments_completed_sessions_nonnegative
      check (completed_sessions >= 0);
  end if;

  if not exists (select 1 from pg_constraint where conname = 'sessions_duration_positive') then
    alter table public.sessions
      add constraint sessions_duration_positive
      check (duration_min is null or duration_min > 0);
  end if;

  if not exists (select 1 from pg_constraint where conname = 'sessions_rom_range') then
    alter table public.sessions
      add constraint sessions_rom_range
      check (rom is null or (rom >= 0 and rom <= 180));
  end if;

  if not exists (select 1 from pg_constraint where conname = 'sessions_precision_range') then
    alter table public.sessions
      add constraint sessions_precision_range
      check (precision is null or (precision >= 0 and precision <= 100));
  end if;

  if not exists (select 1 from pg_constraint where conname = 'sessions_symmetry_range') then
    alter table public.sessions
      add constraint sessions_symmetry_range
      check (symmetry is null or (symmetry >= 0 and symmetry <= 100));
  end if;

  if not exists (select 1 from pg_constraint where conname = 'sessions_errors_nonnegative') then
    alter table public.sessions
      add constraint sessions_errors_nonnegative
      check (errors >= 0);
  end if;
end $$;

-- -------------------------------------------------------------
-- SINCRONIZAR PROGRESO DE ASIGNACIONES
-- Sirve tanto para sesiones creadas por SRD web como por RehabVR.
-- Solo cierra automáticamente asignaciones que tengan target_sessions.
-- -------------------------------------------------------------
create or replace function public.sync_assignment_progress(p_assignment_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  completed_count integer;
  target_count integer;
begin
  if p_assignment_id is null then
    return;
  end if;

  select count(*)::integer
    into completed_count
  from public.sessions
  where assignment_id = p_assignment_id
    and status = 'completada';

  select target_sessions
    into target_count
  from public.assignments
  where id = p_assignment_id;

  update public.assignments
  set
    completed_sessions = completed_count,
    active = case
      when target_count is not null and completed_count >= target_count then false
      else active
    end
  where id = p_assignment_id;
end;
$$;

create or replace function public.trg_sync_assignment_progress()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    perform public.sync_assignment_progress(old.assignment_id);
    return old;
  end if;

  if tg_op = 'UPDATE' and old.assignment_id is distinct from new.assignment_id then
    perform public.sync_assignment_progress(old.assignment_id);
  end if;

  perform public.sync_assignment_progress(new.assignment_id);
  return new;
end;
$$;

drop trigger if exists trg_sessions_sync_assignment on public.sessions;
create trigger trg_sessions_sync_assignment
after insert or update or delete on public.sessions
for each row execute function public.trg_sync_assignment_progress();

-- -------------------------------------------------------------
-- RLS COMPATIBLE CON LA GESTIÓN CLÍNICA DESDE IONIC
-- El esquema SRD original permitía actualizar perfiles solo al admin
-- o al propio usuario. RehabVR necesita que el kinesiólogo pueda
-- actualizar/desactivar a los pacientes que tiene asignados.
-- -------------------------------------------------------------
drop policy if exists "profiles_update_admin" on public.profiles;
create policy "profiles_update_staff_or_self" on public.profiles
for update to authenticated
using (
  public.current_role() = 'admin'
  or id = auth.uid()
  or (
    public.current_role() = 'kinesiologo'
    and role = 'paciente'
    and assigned_kinesiologo_id = auth.uid()
  )
)
with check (
  public.current_role() = 'admin'
  or id = auth.uid()
  or (
    public.current_role() = 'kinesiologo'
    and role = 'paciente'
    and assigned_kinesiologo_id = auth.uid()
  )
);

-- Reemplaza la protección anterior por una versión que también cubre
-- modificaciones hechas por un kinesiólogo sobre sus pacientes.
create or replace function public.protect_profile_security_fields()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  actor_role public.user_role;
begin
  actor_role := public.current_role();

  if actor_role is distinct from 'admin'::public.user_role then
    -- Ningún cliente no-admin puede alterar privilegios, vínculo clínico
    -- o el estado interno del proceso de activación.
    new.role := old.role;
    new.assigned_kinesiologo_id := old.assigned_kinesiologo_id;
    new.activation_code := old.activation_code;
    new.account_activated := old.account_activated;
  end if;

  if auth.uid() = old.id and actor_role is distinct from 'admin'::public.user_role then
    -- Un usuario no puede activarse/desactivarse a sí mismo desde el cliente.
    new.active := old.active;
  end if;

  if auth.uid() = old.id and actor_role = 'paciente'::public.user_role then
    -- La información clínica la administra el equipo tratante.
    new.rut := old.rut;
    new.email := old.email;
    new.diagnosis := old.diagnosis;
    new.clinical_notes := old.clinical_notes;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_protect_profile_security_fields on public.profiles;
create trigger trg_protect_profile_security_fields
before update on public.profiles
for each row execute function public.protect_profile_security_fields();

-- -------------------------------------------------------------
-- INTEGRIDAD DE SESIONES
-- Si una sesión referencia una asignación, paciente y ejercicio deben
-- corresponder a esa asignación. Esto evita inconsistencias incluso si
-- alguien intenta saltarse la lógica del frontend.
-- -------------------------------------------------------------
create or replace function public.validate_session_assignment()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  assignment_patient uuid;
  assignment_exercise uuid;
  assignment_kine uuid;
begin
  if new.assignment_id is null then
    return new;
  end if;

  select patient_id, exercise_id, kinesiologo_id
    into assignment_patient, assignment_exercise, assignment_kine
  from public.assignments
  where id = new.assignment_id;

  if assignment_patient is null then
    raise exception 'La asignación asociada a la sesión no existe';
  end if;

  if new.patient_id is distinct from assignment_patient then
    raise exception 'La sesión no pertenece al paciente de la asignación';
  end if;

  if new.exercise_id is distinct from assignment_exercise then
    raise exception 'El ejercicio de la sesión no coincide con la asignación';
  end if;

  new.kinesiologo_id := assignment_kine;
  return new;
end;
$$;

drop trigger if exists trg_validate_session_assignment on public.sessions;
create trigger trg_validate_session_assignment
before insert or update on public.sessions
for each row execute function public.validate_session_assignment();

-- -------------------------------------------------------------
-- INTEGRIDAD DE LECTURAS IoT / VR
-- La base de datos determina exercise_id, unit e in_range desde el sensor
-- y valida que el sensor pertenezca al mismo ejercicio de la sesión.
-- -------------------------------------------------------------
create or replace function public.validate_sensor_reading()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  session_exercise uuid;
  sensor_exercise uuid;
  sensor_min numeric;
  sensor_max numeric;
  sensor_unit text;
begin
  select exercise_id
    into session_exercise
  from public.sessions
  where id = new.session_id;

  if session_exercise is null then
    raise exception 'La sesión indicada no existe';
  end if;

  select exercise_id, min_value, max_value, unit
    into sensor_exercise, sensor_min, sensor_max, sensor_unit
  from public.sensors
  where id = new.sensor_id;

  if sensor_exercise is null then
    raise exception 'El sensor indicado no existe';
  end if;

  if sensor_exercise is distinct from session_exercise then
    raise exception 'El sensor no corresponde al ejercicio de la sesión';
  end if;

  new.exercise_id := session_exercise;
  new.unit := sensor_unit;
  new.in_range := new.value between sensor_min and sensor_max;
  return new;
end;
$$;

drop trigger if exists trg_validate_sensor_reading on public.sensor_readings;
create trigger trg_validate_sensor_reading
before insert or update on public.sensor_readings
for each row execute function public.validate_sensor_reading();

-- -------------------------------------------------------------
-- REALTIME PARA LECTURAS IoT (idempotente)
-- -------------------------------------------------------------
do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'sensor_readings'
  ) then
    alter publication supabase_realtime add table public.sensor_readings;
  end if;
exception
  when undefined_object then
    null;
end $$;

-- -------------------------------------------------------------
-- ÍNDICES PARA CONSULTAS DE REHABVR
-- -------------------------------------------------------------
create index if not exists idx_profiles_email_lower on public.profiles ((lower(email)));
create index if not exists idx_sessions_assignment on public.sessions(assignment_id);
create index if not exists idx_sessions_date on public.sessions(session_date desc);
