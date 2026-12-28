-- Ejecutar después de 04 y 06. No elimina fotos, ejercicios ni tratamientos.
begin;

-- Los tratamientos los gestiona el kinesiólogo actual del paciente.
drop policy if exists "assignments_insert_kine_only" on public.assignments;
create policy "assignments_insert_kine_only" on public.assignments as restrictive
for insert to authenticated with check (public.current_role() = 'kinesiologo'
  and public.can_manage_assigned_patient(patient_id));
drop policy if exists "assignments_update_kine_only" on public.assignments;
create policy "assignments_update_kine_only" on public.assignments as restrictive
for update to authenticated using (public.current_role() = 'kinesiologo'
  and public.can_manage_assigned_patient(patient_id))
with check (public.current_role() = 'kinesiologo' and public.can_manage_assigned_patient(patient_id));
drop policy if exists "assignments_delete_kine_only" on public.assignments;
create policy "assignments_delete_kine_only" on public.assignments as restrictive
for delete to authenticated using (public.current_role() = 'kinesiologo'
  and public.can_manage_assigned_patient(patient_id));

-- Los campos clínicos legados del catálogo se conservan para lectura histórica.
-- Las nuevas configuraciones pertenecen a assignments, no al catálogo.
create or replace function public.protect_base_exercise_dosage()
returns trigger language plpgsql set search_path = '' as $$
begin
  if auth.uid() is not null and (
    new.default_series is distinct from old.default_series or
    new.default_repetitions is distinct from old.default_repetitions or
    new.duration_seconds is distinct from old.duration_seconds or
    new.rest_seconds is distinct from old.rest_seconds
  ) then
    raise exception 'Configura series, repeticiones, duración y descanso en la asignación del paciente.';
  end if;
  return new;
end;
$$;
drop trigger if exists trg_protect_base_exercise_dosage on public.exercises;
create trigger trg_protect_base_exercise_dosage before update on public.exercises
for each row execute function public.protect_base_exercise_dosage();

-- El dueño puede ver su foto; solo el administrador puede gestionar archivos.
drop policy if exists "profile_photos_read_own" on storage.objects;
create policy "profile_photos_read_own" on storage.objects for select to authenticated
using (bucket_id = 'profile-photos' and (
  (storage.foldername(name))[1] = auth.uid()::text or public.current_role() = 'admin'));

drop policy if exists "profile_photos_insert_own" on storage.objects;
create policy "profile_photos_insert_own" on storage.objects for insert to authenticated
with check (bucket_id = 'profile-photos' and public.current_role() = 'admin'
  and exists (select 1 from public.profiles p where p.id::text = (storage.foldername(name))[1]
    and p.role = 'kinesiologo'));
drop policy if exists "profile_photos_delete_own" on storage.objects;
create policy "profile_photos_delete_own" on storage.objects for delete to authenticated
using (bucket_id = 'profile-photos' and public.current_role() = 'admin');

drop policy if exists "profile_photos_insert_admin_only" on storage.objects;
create policy "profile_photos_insert_admin_only" on storage.objects as restrictive
for insert to authenticated with check (bucket_id <> 'profile-photos' or public.current_role() = 'admin');
drop policy if exists "profile_photos_update_admin_only" on storage.objects;
create policy "profile_photos_update_admin_only" on storage.objects as restrictive
for update to authenticated using (bucket_id <> 'profile-photos' or public.current_role() = 'admin')
with check (bucket_id <> 'profile-photos' or public.current_role() = 'admin');
drop policy if exists "profile_photos_delete_admin_only" on storage.objects;
create policy "profile_photos_delete_admin_only" on storage.objects as restrictive
for delete to authenticated using (bucket_id <> 'profile-photos' or public.current_role() = 'admin');

-- También bloquear cambios directos al perfil por parte de un kinesiólogo.
create or replace function public.protect_profile_photo_admin()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.avatar_path is not distinct from old.avatar_path then return new; end if;
  elsif new.avatar_path is null then
    return new;
  end if;
  if auth.uid() is not null and public.current_role() is distinct from 'admin'::public.user_role then
    raise exception 'Solo el administrador puede cambiar la foto del kinesiólogo.';
  end if;
  if new.avatar_path is not null and (
    new.role <> 'kinesiologo' or new.avatar_path not like new.id::text || '/%'
  ) then
    raise exception 'La foto debe pertenecer al kinesiólogo seleccionado.';
  end if;
  return new;
end;
$$;
drop trigger if exists trg_protect_profile_photo_admin on public.profiles;
create trigger trg_protect_profile_photo_admin before insert or update on public.profiles
for each row execute function public.protect_profile_photo_admin();

commit;
