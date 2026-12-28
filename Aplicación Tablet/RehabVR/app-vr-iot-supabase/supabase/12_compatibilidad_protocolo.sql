-- RehabVR v4. Aplicar DESPUÉS de 11; no repetir 01/02 en una base existente.
-- Primero ejecutar 00_diagnostico_protocolo_v4.sql. No borra historial ni sensores.
-- Conserva el bloqueo de INSERT/UPDATE directo de sessions: la web debe usar RPC.
BEGIN;
DO $preflight$
DECLARE missing text;
BEGIN
 SELECT string_agg(requisito,', ' ORDER BY requisito) INTO missing FROM (
 WITH required(table_name,column_name) AS (VALUES
 ('profiles','id'),
 ('profiles','role'),
 ('profiles','active'),
 ('profiles','assigned_kinesiologo_id'),
 ('profiles','full_name'),
 ('profiles','email'),
 ('profiles','phone'),
 ('assignments','id'),
 ('assignments','patient_id'),
 ('assignments','exercise_id'),
 ('assignments','kinesiologo_id'),
 ('assignments','active'),
 ('assignments','series'),
 ('assignments','repetitions'),
 ('assignments','duration_seconds'),
 ('assignments','rest_seconds'),
 ('assignments','target_sessions'),
 ('assignments','completed_sessions'),
 ('sessions','id'),
 ('sessions','patient_id'),
 ('sessions','exercise_id'),
 ('sessions','assignment_id'),
 ('sessions','kinesiologo_id'),
 ('sessions','status'),
 ('sessions','started_at'),
 ('sessions','ended_at'),
 ('sessions','duration_min'),
 ('sensors','id'),
 ('sensors','exercise_id'),
 ('sensors','unit'),
 ('sensors','min_value'),
 ('sensors','max_value'),
 ('sensor_readings','id'),
 ('sensor_readings','session_id'),
 ('sensor_readings','sensor_id'),
 ('sensor_readings','exercise_id'),
 ('sensor_readings','unit'),
 ('sensor_readings','recorded_at'),
 ('sensor_readings','capture_validated'),
 ('sensor_readings','client_reading_id'),
 ('sensor_readings','received_at'),
 ('sensor_readings','timestamp_source'),
 ('sensor_readings','acquisition_run_id'),
 ('sensor_readings','sample_sequence'),
 ('vr_presence','patient_id'),
 ('vr_presence','seen_at'),
 ('vr_presence','device_id'),
 ('session_protocol','session_id'),
 ('session_protocol','series'),
 ('session_protocol','repetitions'),
 ('session_protocol','repetition_seconds'),
 ('session_protocol','rest_seconds'),
 ('session_protocol','current_series'),
 ('session_protocol','phase'),
 ('session_protocol','work_seconds'),
 ('session_protocol','updated_at'),
 ('session_protocol','ready'),
 ('session_protocol','rest_until'),
 ('session_protocol','device_id'),
 ('vr_capture_windows','session_id'),
 ('vr_capture_windows','started_at'),
 ('vr_capture_windows','ended_at')
)
SELECT r.table_name||'.'||r.column_name AS requisito,
       CASE WHEN c.column_name IS NULL THEN 'FALTA' ELSE 'OK' END AS estado
FROM required r LEFT JOIN information_schema.columns c
 ON c.table_schema='public' AND c.table_name=r.table_name AND c.column_name=r.column_name
 UNION ALL
 SELECT signature,CASE WHEN to_regprocedure(signature) IS NULL THEN 'FALTA' ELSE 'OK' END
 FROM (VALUES ('public.can_manage_assigned_patient(uuid)'),
 ('public.cancelar_sesion_vr_propia(uuid)'),
 ('public.registrar_lectura_raspberry(jsonb)'),
 ('public.iniciar_sesion_vr(uuid)'),
 ('public.vr_pulso(uuid,uuid,boolean)'),
 ('public.estado_captura_vr(uuid)'),
 ('public.validate_sensor_reading()')) AS f(signature)
 ) q WHERE estado='FALTA';
 IF missing IS NOT NULL THEN
  RAISE EXCEPTION 'Faltan requisitos de migraciones 01/02/06/09/10/11: %. No se aplicó la corrección 12.',missing;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.sessions'::regclass AND tgname='trg_sessions_sync_assignment' AND tgenabled<>'D') THEN
  RAISE EXCEPTION 'Falta el trigger activo trg_sessions_sync_assignment de 02. No se aplicó la corrección 12.';
 END IF;
END $preflight$;

CREATE OR REPLACE FUNCTION public.iniciar_sesion_vr(p_assignment_id uuid)
RETURNS SETOF public.sessions LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a public.assignments%ROWTYPE; s public.sessions%ROWTYPE; v public.vr_presence%ROWTYPE;
 patient public.profiles%ROWTYPE; pid uuid; open_count integer;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=auth.uid() AND active AND role IN ('paciente','kinesiologo','admin')) THEN
  RAISE EXCEPTION 'Inicia sesión con una cuenta activa.' USING ERRCODE='42501';
 END IF;
 SELECT patient_id INTO pid FROM public.assignments WHERE id=p_assignment_id;
 IF NOT FOUND OR NOT (pid=auth.uid() OR public.can_manage_assigned_patient(pid)) THEN
  RAISE EXCEPTION 'Asignación no disponible para esta cuenta.' USING ERRCODE='42501';
 END IF;
 -- Mismo bloqueo por PACIENTE para tablet, web y pulso; nunca por el actor profesional.
 PERFORM pg_advisory_xact_lock(hashtextextended(pid::text,11));
 SELECT * INTO a FROM public.assignments WHERE id=p_assignment_id AND patient_id=pid FOR UPDATE;
 IF NOT FOUND OR NOT (a.patient_id=auth.uid() OR public.can_manage_assigned_patient(a.patient_id)) THEN
  RAISE EXCEPTION 'Asignación no disponible para esta cuenta.' USING ERRCODE='42501';
 END IF;
 SELECT * INTO patient FROM public.profiles WHERE id=a.patient_id AND role='paciente' AND active;
 IF NOT FOUND THEN RAISE EXCEPTION 'El paciente no está activo.'; END IF;
 SELECT count(*) INTO open_count FROM public.sessions WHERE patient_id=pid AND status='en_progreso';
 IF open_count>1 THEN RAISE EXCEPTION 'Hay varias sesiones abiertas del paciente. Cancela las anteriores antes de continuar.'; END IF;
 SELECT * INTO s FROM public.sessions WHERE patient_id=pid AND status='en_progreso' LIMIT 1;
 IF FOUND THEN
  IF s.assignment_id=a.id AND EXISTS(SELECT 1 FROM public.session_protocol WHERE session_id=s.id) THEN RETURN NEXT s; RETURN; END IF;
  RAISE EXCEPTION 'Existe otra sesión abierta o anterior al protocolo. Cancélala antes de iniciar esta.';
 END IF;
 IF NOT a.active OR (a.target_sessions IS NOT NULL AND a.completed_sessions>=a.target_sessions) THEN
  RAISE EXCEPTION 'Esta asignación ya no tiene sesiones pendientes.'; END IF;
 IF a.series IS NULL OR a.series<1 OR a.repetitions IS NULL OR a.repetitions<1 OR a.duration_seconds IS NULL OR a.duration_seconds<1 OR a.rest_seconds IS NULL OR a.rest_seconds<0 THEN
  RAISE EXCEPTION 'El kinesiólogo debe completar series, repeticiones, segundos por repetición y descanso.'; END IF;
 SELECT * INTO v FROM public.vr_presence WHERE patient_id=pid;
 IF NOT FOUND OR v.seen_at<clock_timestamp()-interval '3 seconds' THEN
  RAISE EXCEPTION 'Enciende el visor y abre RehabVR con la cuenta de este paciente.'; END IF;
 INSERT INTO public.sessions(patient_id,exercise_id,kinesiologo_id,assignment_id,status,started_at)
 VALUES(a.patient_id,a.exercise_id,coalesce(patient.assigned_kinesiologo_id,a.kinesiologo_id),a.id,'en_progreso',clock_timestamp()) RETURNING * INTO s;
 INSERT INTO public.session_protocol(session_id,series,repetitions,repetition_seconds,rest_seconds,device_id)
 VALUES(s.id,a.series,a.repetitions,a.duration_seconds,a.rest_seconds,v.device_id);
 RETURN NEXT s;
END $$;

CREATE OR REPLACE FUNCTION public.vr_pulso(p_device_id uuid, p_session_id uuid DEFAULT NULL, p_ready boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE s public.sessions%ROWTYPE; c public.session_protocol%ROWTYPE; v public.vr_presence%ROWTYPE;
 t timestamptz; dt numeric; available numeric; finish_at timestamptz; accepted boolean;
BEGIN
 IF auth.uid() IS NULL OR p_device_id IS NULL OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=auth.uid() AND role='paciente' AND active) THEN
  RAISE EXCEPTION 'El visor debe usar la cuenta del paciente activo.' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(auth.uid()::text,11));
 t:=clock_timestamp();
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
 accepted:=coalesce(p_ready,false) AND p_session_id IS NOT NULL AND p_session_id=s.id AND c.device_id=p_device_id;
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

-- Cancela sin contar como completada; paciente propio, kinesiólogo asignado o admin.
-- El RPC 09 cancelar_sesion_vr_propia sigue disponible para clientes anteriores.
CREATE OR REPLACE FUNCTION public.cancelar_sesion_vr(p_session_id uuid)
RETURNS SETOF public.sessions LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE s public.sessions%ROWTYPE;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=auth.uid() AND active) THEN
  RAISE EXCEPTION 'Inicia sesión con una cuenta activa.' USING ERRCODE='42501'; END IF;
 SELECT * INTO s FROM public.sessions
 WHERE id=p_session_id AND (patient_id=auth.uid() OR public.can_manage_assigned_patient(patient_id))
 FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Sesión no disponible para esta cuenta.' USING ERRCODE='42501'; END IF;
 IF s.status='en_progreso' THEN
  UPDATE public.sessions SET status='cancelada',ended_at=clock_timestamp()
   WHERE id=s.id RETURNING * INTO s;
  UPDATE public.session_protocol SET phase='cancelada',ready=false,updated_at=clock_timestamp()
   WHERE session_id=s.id;
 END IF;
 RETURN NEXT s;
END $$;
REVOKE ALL ON FUNCTION public.cancelar_sesion_vr(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.cancelar_sesion_vr(uuid) TO authenticated;
-- Reafirmar permisos de RPC reemplazados; no se habilitan escrituras directas.
REVOKE ALL ON FUNCTION public.iniciar_sesion_vr(uuid),public.vr_pulso(uuid,uuid,boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.iniciar_sesion_vr(uuid),public.vr_pulso(uuid,uuid,boolean) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
