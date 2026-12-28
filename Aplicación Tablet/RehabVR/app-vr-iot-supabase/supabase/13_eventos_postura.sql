-- RehabVR: eventos de pérdida de postura. Aplicar después de 11 y 12.
-- ADITIVO: no sustituye vr_pulso, ni modifica políticas de sessions.
-- Clientes anteriores siguen usando vr_pulso(uuid,uuid,boolean).
BEGIN;
DO $$
BEGIN
 IF to_regprocedure('public.vr_pulso(uuid,uuid,boolean)') IS NULL
    OR to_regprocedure('public.cancelar_sesion_vr(uuid)') IS NULL
    OR to_regclass('public.session_protocol') IS NULL THEN
  RAISE EXCEPTION 'Faltan requisitos: aplicar y verificar 11 y 12 antes de 13.';
 END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.vr_session_events (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 session_id uuid NOT NULL REFERENCES public.sessions(id) ON DELETE CASCADE,
 kind text NOT NULL CHECK(kind IN ('monitor_started','posture_loss')),
 recorded_at timestamptz NOT NULL,
 series_index integer NOT NULL CHECK(series_index>0)
);
CREATE INDEX IF NOT EXISTS vr_session_events_session_time
 ON public.vr_session_events(session_id,recorded_at,id);
CREATE UNIQUE INDEX IF NOT EXISTS vr_session_events_monitor_once
 ON public.vr_session_events(session_id) WHERE kind='monitor_started';
ALTER TABLE public.vr_session_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vr_session_events FROM anon,authenticated;
GRANT SELECT ON public.vr_session_events TO authenticated;
DROP POLICY IF EXISTS vr_session_events_read ON public.vr_session_events;
-- La subconsulta respeta las políticas SELECT de sessions del usuario.
CREATE POLICY vr_session_events_read ON public.vr_session_events
 FOR SELECT TO authenticated USING(EXISTS(
  SELECT 1 FROM public.sessions s WHERE s.id=vr_session_events.session_id));

CREATE OR REPLACE FUNCTION public.vr_pulso_con_eventos(
 p_device_id uuid, p_session_id uuid DEFAULT NULL,
 p_ready boolean DEFAULT false, p_posture_lost boolean DEFAULT false
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE previous public.session_protocol%ROWTYPE; result jsonb; t timestamptz;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Se requiere autenticación.' USING ERRCODE='42501'; END IF;
 -- Mismo cerrojo que vr_pulso: lectura previa, pulso y evento son atómicos.
 PERFORM pg_advisory_xact_lock(hashtextextended(auth.uid()::text,11));
 SELECT c.* INTO previous FROM public.session_protocol c
 JOIN public.sessions s ON s.id=c.session_id
 WHERE s.id=p_session_id AND s.patient_id=auth.uid() AND s.status='en_progreso';
 result:=public.vr_pulso(p_device_id,p_session_id,p_ready);
 IF previous.session_id IS NOT NULL AND result->>'session_id'=p_session_id::text THEN
  t:=(result->>'updated_at')::timestamptz;
  INSERT INTO public.vr_session_events(session_id,kind,recorded_at,series_index)
   VALUES(p_session_id,'monitor_started',t,(result->>'current_series')::integer)
   ON CONFLICT DO NOTHING;
  -- Un episodio = transición de trabajo confirmado a pausa por postura.
  -- No contar cada pulso false, descanso, preparación, cambio de dispositivo,
  -- regreso de Home, pérdida de seguimiento o reconexión tras un hueco >3 s.
  IF previous.phase='trabajo' AND previous.ready AND previous.device_id=p_device_id
     AND result->>'phase'='trabajo'
     AND NOT coalesce((result->>'capture_allowed')::boolean,false)
     AND NOT coalesce(p_ready,false) AND coalesce(p_posture_lost,false)
     AND extract(epoch FROM t-previous.updated_at) BETWEEN 0 AND 3 THEN
   INSERT INTO public.vr_session_events(session_id,kind,recorded_at,series_index)
    VALUES(p_session_id,'posture_loss',t,previous.current_series);
  END IF;
 END IF;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.vr_pulso_con_eventos(uuid,uuid,boolean,boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.vr_pulso_con_eventos(uuid,uuid,boolean,boolean) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
