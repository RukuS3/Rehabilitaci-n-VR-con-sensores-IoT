-- RehabVR 14: retirar tratamientos sin perder historial y editar metas.
-- Aditivo. No cambia RPC, políticas ni tablas de VR, sensores o sesiones.
-- Ejecutar completo. Conserva las políticas RLS de assignments.
BEGIN;
DO $$
DECLARE faltantes text;
BEGIN
 SELECT string_agg(req.tabla||'.'||req.columna,', ') INTO faltantes
 FROM (VALUES
 ('assignments','id'),('assignments','patient_id'),('assignments','active'),
 ('assignments','series'),('assignments','repetitions'),('assignments','duration_seconds'),
 ('assignments','rest_seconds'),('assignments','target_sessions'),('assignments','completed_sessions'),
 ('assignments','frequency'),('assignments','notes'),('profiles','id'),('profiles','role'),
 ('profiles','active'),('sessions','assignment_id'),('sessions','status')
 ) AS req(tabla,columna)
 WHERE NOT EXISTS(SELECT 1 FROM information_schema.columns c
  WHERE c.table_schema='public' AND c.table_name=req.tabla AND c.column_name=req.columna);
 IF faltantes IS NOT NULL OR to_regprocedure('public.can_manage_assigned_patient(uuid)') IS NULL THEN
  RAISE EXCEPTION 'Faltan requisitos de tratamientos: %. No se aplicó 14.',coalesce(faltantes,'can_manage_assigned_patient(uuid)');
 END IF;
END $$;
ALTER TABLE public.assignments ADD COLUMN IF NOT EXISTS retired_at timestamptz;

CREATE OR REPLACE FUNCTION public.gestionar_tratamiento(
 p_assignment_id uuid, p_patient_id uuid, p_retirar boolean,
 p_series integer DEFAULT NULL, p_repetitions integer DEFAULT NULL,
 p_duration_seconds integer DEFAULT NULL, p_rest_seconds integer DEFAULT NULL,
 p_target_sessions integer DEFAULT NULL, p_frequency text DEFAULT NULL,
 p_notes text DEFAULT NULL
) RETURNS SETOF public.assignments
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE a public.assignments%ROWTYPE;
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(
  SELECT 1 FROM public.profiles actor WHERE actor.id=auth.uid()
   AND actor.role='kinesiologo' AND actor.active
 ) OR NOT public.can_manage_assigned_patient(p_patient_id) THEN
  RAISE EXCEPTION 'Solo el kinesiólogo actual del paciente puede modificar el tratamiento.' USING ERRCODE='42501';
 END IF;
 -- Mismo orden que iniciar_sesion_vr: bloqueo del paciente, luego asignación.
 PERFORM pg_advisory_xact_lock(hashtextextended(p_patient_id::text,11));
 SELECT * INTO a FROM public.assignments
  WHERE id=p_assignment_id AND patient_id=p_patient_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'El tratamiento no está disponible para tu cuenta.' USING ERRCODE='42501'; END IF;
 IF EXISTS(SELECT 1 FROM public.sessions WHERE assignment_id=a.id AND status='en_progreso') THEN
  RAISE EXCEPTION 'Finaliza o cancela la sesión de ejercicio abierta antes de modificar este tratamiento.';
 END IF;
 IF coalesce(p_retirar,false) THEN
  UPDATE public.assignments SET active=false,retired_at=coalesce(retired_at,clock_timestamp())
   WHERE id=a.id AND patient_id=p_patient_id RETURNING * INTO a;
 ELSE
  IF a.retired_at IS NOT NULL THEN RAISE EXCEPTION 'Este tratamiento fue retirado. Asigna uno nuevo desde el perfil del paciente.'; END IF;
  IF p_series IS NULL OR p_series<1 OR p_repetitions IS NULL OR p_repetitions<1
    OR p_duration_seconds IS NULL OR p_duration_seconds<1
    OR p_rest_seconds IS NULL OR p_rest_seconds<0
    OR p_target_sessions IS NULL OR p_target_sessions<1
    OR p_target_sessions<coalesce(a.completed_sessions,0)
    OR coalesce(trim(p_frequency),'')='' THEN
   RAISE EXCEPTION 'Revisa series, repeticiones, segundos, descanso, frecuencia y total de sesiones; el total no puede ser menor que las completadas.';
  END IF;
  UPDATE public.assignments SET series=p_series,repetitions=p_repetitions,
   duration_seconds=p_duration_seconds,rest_seconds=p_rest_seconds,
   target_sessions=p_target_sessions,frequency=trim(p_frequency),notes=coalesce(trim(p_notes),''),
   active=(p_target_sessions>coalesce(completed_sessions,0))
   WHERE id=a.id AND patient_id=p_patient_id RETURNING * INTO a;
 END IF;
 IF NOT FOUND THEN RAISE EXCEPTION 'No se guardó el cambio. Revisa los permisos del tratamiento.' USING ERRCODE='42501'; END IF;
 RETURN NEXT a;
END $$;
REVOKE ALL ON FUNCTION public.gestionar_tratamiento(uuid,uuid,boolean,integer,integer,integer,integer,integer,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.gestionar_tratamiento(uuid,uuid,boolean,integer,integer,integer,integer,integer,text,text) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
