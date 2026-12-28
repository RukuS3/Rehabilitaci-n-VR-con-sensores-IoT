-- RehabVR: aplicar después de 01, 02, 06, 09 y 10_raspberry_ingesta.
-- No modifica sesiones históricas. Las sesiones nuevas requieren el visor actualizado.
BEGIN;
CREATE TABLE IF NOT EXISTS public.vr_presence (
 patient_id uuid PRIMARY KEY REFERENCES public.profiles(id),
 seen_at timestamptz NOT NULL, device_id uuid NOT NULL
);
CREATE TABLE IF NOT EXISTS public.session_protocol (
 session_id uuid PRIMARY KEY REFERENCES public.sessions(id) ON DELETE CASCADE,
 series integer NOT NULL CHECK(series>0), repetitions integer NOT NULL CHECK(repetitions>0),
 repetition_seconds integer NOT NULL CHECK(repetition_seconds>0), rest_seconds integer NOT NULL CHECK(rest_seconds>=0),
 current_series integer NOT NULL DEFAULT 1,
 phase text NOT NULL DEFAULT 'espera' CHECK(phase IN ('espera','trabajo','descanso','completada','cancelada')),
 work_seconds numeric NOT NULL DEFAULT 0,
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 ready boolean NOT NULL DEFAULT false,
 rest_until timestamptz,
 device_id uuid NOT NULL
);
-- Intervalos confirmados por dos pulsos consecutivos del visor; no se infiere postura entre desconexiones.
CREATE TABLE IF NOT EXISTS public.vr_capture_windows (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 session_id uuid NOT NULL REFERENCES public.sessions(id) ON DELETE CASCADE,
 started_at timestamptz NOT NULL, ended_at timestamptz NOT NULL,
 CHECK(ended_at>=started_at)
);
CREATE INDEX IF NOT EXISTS vr_windows_session_time ON public.vr_capture_windows(session_id,started_at,ended_at);
ALTER TABLE public.sensor_readings ADD COLUMN IF NOT EXISTS capture_validated boolean;
-- Mantener el catálogo accesible para consultar históricos y reenviar la cola
-- después de que completed_sessions haya desactivado la asignación.
DROP POLICY IF EXISTS exercises_read_session_history ON public.exercises;
CREATE POLICY exercises_read_session_history ON public.exercises FOR SELECT TO authenticated USING(EXISTS(
 SELECT 1 FROM public.sessions s WHERE s.exercise_id=exercises.id AND (s.patient_id=auth.uid() OR s.kinesiologo_id=auth.uid())));
DROP POLICY IF EXISTS sensors_read_session_history ON public.sensors;
CREATE POLICY sensors_read_session_history ON public.sensors FOR SELECT TO authenticated USING(EXISTS(
 SELECT 1 FROM public.sessions s WHERE s.exercise_id=sensors.exercise_id AND (s.patient_id=auth.uid() OR s.kinesiologo_id=auth.uid())));

COMMENT ON COLUMN public.sensor_readings.capture_validated IS 'NULL: histórico sin protocolo; false: sin intervalo confirmado; true: postura y fase de trabajo confirmadas. No valida ROM clínico.';
ALTER TABLE public.vr_presence ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.session_protocol ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vr_capture_windows ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vr_presence, public.session_protocol, public.vr_capture_windows FROM anon, authenticated;
GRANT SELECT ON public.vr_presence, public.session_protocol TO authenticated;
DROP POLICY IF EXISTS vr_presence_read ON public.vr_presence;
CREATE POLICY vr_presence_read ON public.vr_presence FOR SELECT TO authenticated USING(patient_id=auth.uid());
DROP POLICY IF EXISTS protocol_read ON public.session_protocol;
CREATE POLICY protocol_read ON public.session_protocol FOR SELECT TO authenticated USING(EXISTS(
 SELECT 1 FROM public.sessions s WHERE s.id=session_id));
-- No iniciar/finalizar con un INSERT/UPDATE directo desde versiones antiguas.
DROP POLICY IF EXISTS sessions_protocol_insert ON public.sessions;
CREATE POLICY sessions_protocol_insert ON public.sessions AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK(false);
DROP POLICY IF EXISTS sessions_protocol_update ON public.sessions;
CREATE POLICY sessions_protocol_update ON public.sessions AS RESTRICTIVE FOR UPDATE TO authenticated USING(false);

CREATE OR REPLACE FUNCTION public.iniciar_sesion_vr(p_assignment_id uuid)
RETURNS SETOF public.sessions LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a public.assignments%ROWTYPE; s public.sessions%ROWTYPE; v public.vr_presence%ROWTYPE;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=auth.uid() AND role='paciente' AND active) THEN
  RAISE EXCEPTION 'Inicia sesión como paciente activo.' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(auth.uid()::text,11));
 SELECT * INTO a FROM public.assignments WHERE id=p_assignment_id AND patient_id=auth.uid() FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Asignación no disponible.'; END IF;
 SELECT * INTO s FROM public.sessions WHERE patient_id=auth.uid() AND status='en_progreso' ORDER BY started_at DESC LIMIT 1;
 IF FOUND THEN
  IF s.assignment_id=a.id AND EXISTS(SELECT 1 FROM public.session_protocol WHERE session_id=s.id) THEN RETURN NEXT s; RETURN; END IF;
  RAISE EXCEPTION 'Existe otra sesión abierta. Cancélala antes de iniciar esta.';
 END IF;
 IF NOT a.active OR (a.target_sessions IS NOT NULL AND a.completed_sessions>=a.target_sessions) THEN
  RAISE EXCEPTION 'Esta asignación ya no tiene sesiones pendientes.'; END IF;
 IF a.series IS NULL OR a.series<1 OR a.repetitions IS NULL OR a.repetitions<1 OR a.duration_seconds IS NULL OR a.duration_seconds<1 OR a.rest_seconds IS NULL OR a.rest_seconds<0 THEN
  RAISE EXCEPTION 'El kinesiólogo debe completar series, repeticiones, segundos por repetición y descanso.'; END IF;
 SELECT * INTO v FROM public.vr_presence WHERE patient_id=auth.uid();
 IF NOT FOUND OR v.seen_at<clock_timestamp()-interval '3 seconds' THEN
  RAISE EXCEPTION 'Enciende el visor y abre RehabVR con la cuenta de este paciente.'; END IF;
 INSERT INTO public.sessions(patient_id,exercise_id,kinesiologo_id,assignment_id,status,started_at)
 VALUES(a.patient_id,a.exercise_id,a.kinesiologo_id,a.id,'en_progreso',clock_timestamp()) RETURNING * INTO s;
 INSERT INTO public.session_protocol(session_id,series,repetitions,repetition_seconds,rest_seconds,device_id)
 VALUES(s.id,a.series,a.repetitions,a.duration_seconds,a.rest_seconds,v.device_id);
 RETURN NEXT s;
END $$;

CREATE OR REPLACE FUNCTION public.vr_pulso(p_device_id uuid, p_session_id uuid DEFAULT NULL, p_ready boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE s public.sessions%ROWTYPE; c public.session_protocol%ROWTYPE; v public.vr_presence%ROWTYPE;
 t timestamptz:=clock_timestamp(); dt numeric; available numeric; finish_at timestamptz; accepted boolean;
BEGIN
 IF auth.uid() IS NULL OR p_device_id IS NULL OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=auth.uid() AND role='paciente' AND active) THEN
  RAISE EXCEPTION 'El visor debe usar la cuenta del paciente activo.' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(auth.uid()::text,11));
 SELECT * INTO v FROM public.vr_presence WHERE patient_id=auth.uid();
 IF FOUND AND v.device_id<>p_device_id AND v.seen_at>t-interval '3 seconds' THEN
  RAISE EXCEPTION 'Ya hay otro visor conectado con este paciente.'; END IF;
 INSERT INTO public.vr_presence(patient_id,seen_at,device_id) VALUES(auth.uid(),t,p_device_id)
 ON CONFLICT(patient_id) DO UPDATE SET seen_at=t,device_id=p_device_id;
 -- El visor descubre la sesión creada por la tablet. No acepta una postura hasta seleccionar ese UUID explícitamente.
 SELECT * INTO s FROM public.sessions WHERE patient_id=auth.uid() AND status='en_progreso' ORDER BY started_at DESC LIMIT 1 FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('session_id',NULL,'phase','sin_sesion','capture_allowed',false); END IF;
 SELECT * INTO c FROM public.session_protocol WHERE session_id=s.id FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('session_id',s.id,'phase','version_anterior','capture_allowed',false); END IF;
 accepted:=coalesce(p_ready,false) AND p_session_id=s.id AND c.device_id=p_device_id;
 -- Recuperar con otro visor exige una nueva confirmación; no se acredita el intervalo anterior.
 IF c.device_id<>p_device_id THEN c.ready:=false; c.device_id:=p_device_id; END IF;
 dt:=extract(epoch FROM t-c.updated_at);
 IF c.phase='trabajo' AND c.ready AND accepted AND dt BETWEEN 0 AND 3 THEN
  available:=greatest(0,c.repetitions::numeric*c.repetition_seconds-c.work_seconds);
  finish_at:=c.updated_at+least(dt,available)*interval '1 second';
  IF finish_at>c.updated_at THEN
   INSERT INTO public.vr_capture_windows(session_id,started_at,ended_at) VALUES(s.id,c.updated_at,finish_at);
   UPDATE public.sensor_readings SET capture_validated=true
    WHERE session_id=s.id AND unit='cm' AND recorded_at>=c.updated_at AND recorded_at<=finish_at AND capture_validated IS DISTINCT FROM true;
  END IF;
  c.work_seconds:=c.work_seconds+least(dt,available);
  IF c.work_seconds>=c.repetitions::numeric*c.repetition_seconds THEN
   IF c.current_series>=c.series THEN
    c.phase:='completada';
    UPDATE public.sessions SET status='completada',ended_at=finish_at,
      duration_min=ceil(extract(epoch FROM finish_at-started_at)/60)::integer WHERE id=s.id;
   ELSE c.phase:='descanso'; c.rest_until:=finish_at+c.rest_seconds*interval '1 second'; END IF;
  END IF;
 END IF;
 IF c.phase='descanso' AND t>=c.rest_until THEN
  c.current_series:=c.current_series+1; c.work_seconds:=0; c.phase:='espera'; c.rest_until:=NULL;
 END IF;
 IF c.phase='espera' AND accepted THEN c.phase:='trabajo'; END IF;
 c.ready:=accepted AND c.phase='trabajo'; c.updated_at:=t;
 UPDATE public.session_protocol SET current_series=c.current_series,phase=c.phase,work_seconds=c.work_seconds,
 updated_at=t,ready=c.ready,rest_until=c.rest_until,device_id=c.device_id WHERE session_id=s.id;
 RETURN to_jsonb(c)||jsonb_build_object('capture_allowed',c.ready,'server_now',t);
END $$;

-- La Raspberry consulta estado, pero no puede declarar postura ni avanzar el tratamiento.
CREATE OR REPLACE FUNCTION public.estado_captura_vr(p_session_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE s public.sessions%ROWTYPE; c public.session_protocol%ROWTYPE; t timestamptz:=clock_timestamp();
BEGIN
 SELECT * INTO s FROM public.sessions WHERE id=p_session_id AND (patient_id=auth.uid() OR kinesiologo_id=auth.uid() OR public.current_role()='admin');
 IF NOT FOUND THEN RAISE EXCEPTION 'Sesión no disponible.' USING ERRCODE='42501'; END IF;
 SELECT * INTO c FROM public.session_protocol WHERE session_id=s.id;
 IF NOT FOUND THEN RETURN jsonb_build_object('session_id',s.id,'status',s.status,'phase','version_anterior','capture_allowed',false); END IF;
 RETURN to_jsonb(c)||jsonb_build_object('status',s.status,'server_now',t,
  'phase',CASE WHEN s.status='cancelada' THEN 'cancelada' ELSE c.phase END,
  'capture_allowed',s.status='en_progreso' AND c.phase='trabajo' AND c.ready AND c.updated_at>=t-interval '3 seconds');
END $$;

CREATE OR REPLACE FUNCTION public.validar_intervalo_captura()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 -- El cliente nunca decide capture_validated, ni siquiera al reenviar una cola.
 IF EXISTS(SELECT 1 FROM public.session_protocol WHERE session_id=new.session_id) THEN
  new.capture_validated:=EXISTS(SELECT 1 FROM public.vr_capture_windows w WHERE w.session_id=new.session_id
    AND new.recorded_at>=w.started_at AND new.recorded_at<=w.ended_at);
 ELSE new.capture_validated:=NULL; END IF;
 RETURN new;
END $$;
DROP TRIGGER IF EXISTS zz_validar_intervalo_captura ON public.sensor_readings;
CREATE TRIGGER zz_validar_intervalo_captura BEFORE INSERT OR UPDATE ON public.sensor_readings FOR EACH ROW EXECUTE FUNCTION public.validar_intervalo_captura();
REVOKE ALL ON FUNCTION public.iniciar_sesion_vr(uuid),public.vr_pulso(uuid,uuid,boolean),public.estado_captura_vr(uuid),public.validar_intervalo_captura() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.iniciar_sesion_vr(uuid),public.vr_pulso(uuid,uuid,boolean),public.estado_captura_vr(uuid) TO authenticated;
CREATE OR REPLACE FUNCTION public.mi_kinesiologo_asignado()
RETURNS TABLE(nombre text,correo text,telefono text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT k.full_name::text,k.email::text,k.phone::text FROM public.profiles p
 JOIN public.profiles k ON k.id=p.assigned_kinesiologo_id
 WHERE p.id=auth.uid() AND p.role='paciente' AND p.active;
$$;
REVOKE ALL ON FUNCTION public.mi_kinesiologo_asignado() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.mi_kinesiologo_asignado() TO authenticated;
COMMIT;
