-- Sincronización global retirada. Ejecutar 06 para habilitar tratamientos individuales.
begin;
drop trigger if exists trg_sync_active_assignment_exercise_settings on public.exercises;
drop function if exists public.sync_active_assignment_exercise_settings();
commit;
