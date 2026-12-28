-- Compatible con una base que ya ejecutó el antiguo 05 o que nunca lo ejecutó.
begin;
drop trigger if exists trg_sync_active_assignment_exercise_settings on public.exercises;
drop function if exists public.sync_active_assignment_exercise_settings();

alter table public.assignments add column if not exists duration_seconds integer check (duration_seconds > 0);
alter table public.assignments add column if not exists rest_seconds integer check (rest_seconds >= 0);
-- Capturar valores actuales sin sobrescribir tratamientos personalizados.
update public.assignments a
set duration_seconds = coalesce(a.duration_seconds, greatest(coalesce(e.duration_seconds, 10), 1)),
    rest_seconds = coalesce(a.rest_seconds, greatest(coalesce(e.rest_seconds, 0), 0))
from public.exercises e
where a.exercise_id = e.id and (a.duration_seconds is null or a.rest_seconds is null);
alter table public.assignments alter column duration_seconds set not null;
alter table public.assignments alter column rest_seconds set not null;

create or replace function public.initialize_assignment_treatment()
returns trigger language plpgsql set search_path = '' as $$
begin
  select coalesce(new.duration_seconds, greatest(coalesce(e.duration_seconds, 10), 1)),
         coalesce(new.rest_seconds, greatest(coalesce(e.rest_seconds, 0), 0))
    into new.duration_seconds, new.rest_seconds
  from public.exercises e where e.id = new.exercise_id;
  return new;
end;
$$;
drop trigger if exists trg_initialize_assignment_treatment on public.assignments;
create trigger trg_initialize_assignment_treatment before insert on public.assignments
for each row execute function public.initialize_assignment_treatment();

-- El vínculo actual del paciente decide el acceso, incluso si otro profesional
-- creó la asignación. Función de lectura sin recursión de RLS.
create or replace function public.can_manage_assigned_patient(p_patient_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles actor
    where actor.id = auth.uid() and actor.active = true
      and (actor.role = 'admin' or (
        actor.role = 'kinesiologo' and exists (
          select 1 from public.profiles patient
          where patient.id = p_patient_id and patient.role = 'paciente'
            and patient.active = true and patient.assigned_kinesiologo_id = actor.id
        )
      ))
  );
$$;
revoke all on function public.can_manage_assigned_patient(uuid) from public;
grant execute on function public.can_manage_assigned_patient(uuid) to authenticated;

drop policy if exists "assignments_select" on public.assignments;
create policy "assignments_select" on public.assignments for select to authenticated
using (patient_id = auth.uid() or public.can_manage_assigned_patient(patient_id));
drop policy if exists "assignments_insert_staff" on public.assignments;
create policy "assignments_insert_staff" on public.assignments for insert to authenticated
with check (public.can_manage_assigned_patient(patient_id)
  and (public.current_role() = 'admin' or kinesiologo_id = auth.uid()));
drop policy if exists "assignments_update_staff" on public.assignments;
create policy "assignments_update_staff" on public.assignments for update to authenticated
using (public.can_manage_assigned_patient(patient_id))
with check (public.can_manage_assigned_patient(patient_id));
drop policy if exists "assignments_delete_current_staff" on public.assignments;
create policy "assignments_delete_current_staff" on public.assignments for delete to authenticated
using (public.can_manage_assigned_patient(patient_id));

-- Proteger escrituras incluso si hay otras políticas permisivas en la base.
drop policy if exists "assignments_insert_current_owner_only" on public.assignments;
create policy "assignments_insert_current_owner_only" on public.assignments as restrictive
for insert to authenticated with check (public.can_manage_assigned_patient(patient_id)
  and (public.current_role() = 'admin' or kinesiologo_id = auth.uid()));
drop policy if exists "assignments_update_current_owner_only" on public.assignments;
create policy "assignments_update_current_owner_only" on public.assignments as restrictive
for update to authenticated using (public.can_manage_assigned_patient(patient_id))
with check (public.can_manage_assigned_patient(patient_id));
drop policy if exists "assignments_delete_current_owner_only" on public.assignments;
create policy "assignments_delete_current_owner_only" on public.assignments as restrictive
for delete to authenticated using (public.can_manage_assigned_patient(patient_id));

-- Solo el administrador modifica el catálogo compartido.
drop policy if exists "exercises_insert_admin_only" on public.exercises;
create policy "exercises_insert_admin_only" on public.exercises as restrictive
for insert to authenticated with check (public.current_role() = 'admin');
drop policy if exists "exercises_update_admin_only" on public.exercises;
create policy "exercises_update_admin_only" on public.exercises as restrictive
for update to authenticated using (public.current_role() = 'admin')
with check (public.current_role() = 'admin');
drop policy if exists "exercises_delete_admin_only" on public.exercises;
create policy "exercises_delete_admin_only" on public.exercises as restrictive
for delete to authenticated using (public.current_role() = 'admin');
commit;
