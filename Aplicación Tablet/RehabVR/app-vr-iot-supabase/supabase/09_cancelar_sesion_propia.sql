-- Ejecutar como administrador en Supabase SQL Editor.
-- No desactiva RLS ni otorga UPDATE general a pacientes.
BEGIN;

CREATE OR REPLACE FUNCTION public.cancelar_sesion_vr_propia(p_session_id uuid)
RETURNS SETOF public.sessions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  actor uuid := auth.uid();
  sesion public.sessions%ROWTYPE;
BEGIN
  IF actor IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = actor AND p.role = 'paciente'
  ) THEN
    RAISE EXCEPTION 'Debes iniciar sesión como paciente.' USING ERRCODE = '42501';
  END IF;

  SELECT s.* INTO sesion
  FROM public.sessions s
  WHERE s.id = p_session_id AND s.patient_id = actor
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'La sesión no existe o no está disponible para este paciente.'
      USING ERRCODE = '42501';
  END IF;

  -- El bloqueo serializa cancelación y finalización. Nunca reabrir ni
  -- convertir en cancelada una sesión ya completada por el visor.
  IF sesion.status = 'en_progreso' THEN
    UPDATE public.sessions s
    SET status = 'cancelada', ended_at = clock_timestamp()
    WHERE s.id = sesion.id AND s.patient_id = actor
      AND s.status = 'en_progreso'
    RETURNING s.* INTO sesion;
  END IF;

  RETURN NEXT sesion;
END;
$$;

REVOKE ALL ON FUNCTION public.cancelar_sesion_vr_propia(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.cancelar_sesion_vr_propia(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.cancelar_sesion_vr_propia(uuid) TO authenticated;

COMMIT;
