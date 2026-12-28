-- RehabVR v21: ejercicio 3 con seguimiento de manos, sin sensores externos.
-- Ejecutar una vez en la base existente; luego crear una sesión NUEVA de prueba.
-- No requiere SQL 19, no renombra ejercicios ni traslada historial.
BEGIN;
CREATE TABLE IF NOT EXISTS public.scaption_exercises (
 exercise_id uuid PRIMARY KEY REFERENCES public.exercises(id) ON DELETE RESTRICT,
 exercise_kind text NOT NULL DEFAULT 'elevacion_frontal' CHECK(exercise_kind='elevacion_frontal'),
 enabled_from timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.scaption_exercises ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.scaption_exercises FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.scaption_exercises TO authenticated;
DROP POLICY IF EXISTS scaption_exercises_read ON public.scaption_exercises;
CREATE POLICY scaption_exercises_read ON public.scaption_exercises FOR SELECT TO authenticated
 USING(EXISTS(SELECT 1 FROM public.exercises e WHERE e.id=exercise_id));
DO $$ DECLARE target uuid; n integer; BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.scaption_exercises) THEN
  -- Primero el nombre actual confirmado por Lucas; alternativa canónica si no existe.
  SELECT count(*) INTO n FROM public.exercises WHERE translate(lower(btrim(name)),'áéíóúü','aeiouu')='elevacion escapular';
  IF n=1 THEN SELECT id INTO target FROM public.exercises WHERE translate(lower(btrim(name)),'áéíóúü','aeiouu')='elevacion escapular';
  ELSIF n>1 THEN RAISE EXCEPTION 'Hay varios ejercicios Elevación Escapular. Revisar UUID; no se eligió uno al azar.';
  ELSE
   SELECT count(*) INTO n FROM public.exercises WHERE translate(lower(btrim(name)),'áéíóúü','aeiouu')='elevacion frontal de brazo';
   IF n<>1 THEN RAISE EXCEPTION 'Se necesita un ejercicio Elevación Escapular o Elevación frontal de brazo único. No se creó ni renombró otro.'; END IF;
   SELECT id INTO target FROM public.exercises WHERE translate(lower(btrim(name)),'áéíóúü','aeiouu')='elevacion frontal de brazo';
  END IF;
  INSERT INTO public.scaption_exercises(exercise_id) VALUES(target);
 END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS sessions_id_exercise_scaption ON public.sessions(id,exercise_id);
CREATE TABLE IF NOT EXISTS public.scaption_samples (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 exercise_id uuid NOT NULL REFERENCES public.scaption_exercises(exercise_id) ON DELETE RESTRICT,
 received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 goal_repetitions integer NOT NULL CHECK(goal_repetitions>0),
 goal_series integer NOT NULL CHECK(goal_series>0),
 session_id uuid NOT NULL,
 client_sample_id uuid NOT NULL UNIQUE,
 acquisition_run_id uuid NOT NULL,
 cycle_id uuid NOT NULL,
 sample_sequence bigint NOT NULL CHECK(sample_sequence>=0),
 recorded_at timestamptz NOT NULL,
 sample_kind text NOT NULL CHECK(sample_kind IN ('periodic','repetition')),
 protocol_phase text NOT NULL CHECK(protocol_phase IN ('espera','trabajo','descanso')),
 series_index integer NOT NULL CHECK(series_index>0),
 exercise_phase text NOT NULL CHECK(exercise_phase IN ('Ready','Lifting','Lowering','Done')),
 left_tracked boolean NOT NULL,
 right_tracked boolean NOT NULL,
 evaluation_valid boolean NOT NULL,
 posture_correct boolean,
 compensating boolean,
 head_drift_m double precision CHECK(head_drift_m BETWEEN 0 AND 20),
 reps_completed integer NOT NULL CHECK(reps_completed BETWEEN 0 AND 10000),
 hold_elapsed_seconds double precision NOT NULL CHECK(hold_elapsed_seconds BETWEEN 0 AND 3600),
 left_elevation_deg double precision CHECK(left_elevation_deg BETWEEN 0 AND 180),
 left_plane_dev_deg double precision CHECK(left_plane_dev_deg BETWEEN 0 AND 180),
 left_extension_ratio double precision CHECK(left_extension_ratio BETWEEN 0 AND 5),
 left_thumb_dot double precision CHECK(left_thumb_dot BETWEEN -1 AND 1),
 right_elevation_deg double precision CHECK(right_elevation_deg BETWEEN 0 AND 180),
 right_plane_dev_deg double precision CHECK(right_plane_dev_deg BETWEEN 0 AND 180),
 right_extension_ratio double precision CHECK(right_extension_ratio BETWEEN 0 AND 5),
 right_thumb_dot double precision CHECK(right_thumb_dot BETWEEN -1 AND 1),
 arm_direction_deg double precision NOT NULL CHECK(arm_direction_deg BETWEEN 0 AND 90),
 target_elevation_deg double precision NOT NULL CHECK(target_elevation_deg BETWEEN 0 AND 180),
 target_tolerance_deg double precision NOT NULL CHECK(target_tolerance_deg BETWEEN 0 AND 180),
 max_plane_dev_deg double precision NOT NULL CHECK(max_plane_dev_deg BETWEEN 0 AND 180),
 min_extension_ratio double precision NOT NULL CHECK(min_extension_ratio BETWEEN 0.5 AND 1),
 max_asymmetry_deg double precision NOT NULL CHECK(max_asymmetry_deg BETWEEN 0 AND 180),
 max_head_drift_m double precision NOT NULL CHECK(max_head_drift_m BETWEEN 0 AND 20),
 min_thumb_up_dot double precision NOT NULL CHECK(min_thumb_up_dot BETWEEN 0 AND 1),
 hold_goal_seconds double precision NOT NULL CHECK(hold_goal_seconds BETWEEN 0.01 AND 3600),
 require_thumb_up boolean NOT NULL,
 CHECK((left_tracked AND left_elevation_deg IS NOT NULL AND left_plane_dev_deg IS NOT NULL AND left_extension_ratio IS NOT NULL) OR (NOT left_tracked AND left_elevation_deg IS NULL AND left_plane_dev_deg IS NULL AND left_extension_ratio IS NULL AND left_thumb_dot IS NULL)),
 CHECK((right_tracked AND right_elevation_deg IS NOT NULL AND right_plane_dev_deg IS NOT NULL AND right_extension_ratio IS NOT NULL) OR (NOT right_tracked AND right_elevation_deg IS NULL AND right_plane_dev_deg IS NULL AND right_extension_ratio IS NULL AND right_thumb_dot IS NULL)),
 CHECK((evaluation_valid AND left_tracked AND right_tracked AND head_drift_m IS NOT NULL AND compensating IS NOT NULL) OR (NOT evaluation_valid AND head_drift_m IS NULL AND compensating IS NULL AND posture_correct IS NULL)),
 CHECK(NOT evaluation_valid OR exercise_phase='Lifting' OR (sample_kind='repetition' AND exercise_phase='Lowering')),
 CHECK(sample_kind<>'repetition' OR (protocol_phase='trabajo' AND evaluation_valid AND reps_completed>0)),
 CHECK(posture_correct IS NULL OR NOT require_thumb_up OR (left_thumb_dot IS NOT NULL AND right_thumb_dot IS NOT NULL)),
 UNIQUE(session_id,acquisition_run_id,sample_sequence),
 FOREIGN KEY(session_id,exercise_id) REFERENCES public.sessions(id,exercise_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS scaption_session_time ON public.scaption_samples(session_id,recorded_at,id);
CREATE UNIQUE INDEX IF NOT EXISTS scaption_rep_once ON public.scaption_samples(session_id,cycle_id,reps_completed) WHERE sample_kind='repetition';
COMMENT ON TABLE public.scaption_samples IS 'Ejercicio 3. Estimaciones del visor: hombros por calibración, extensión por distancia palma-hombro, pulgar por normal de palma. No mide directamente escápulas, codos ni tronco. Repetición reconocida al mantener objetivo, no garantiza descenso completo.';
ALTER TABLE public.scaption_samples ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.scaption_samples FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.scaption_samples TO authenticated;
DROP POLICY IF EXISTS scaption_samples_read ON public.scaption_samples;
CREATE POLICY scaption_samples_read ON public.scaption_samples FOR SELECT TO authenticated
 USING(EXISTS(SELECT 1 FROM public.sessions s WHERE s.id=session_id));

CREATE OR REPLACE FUNCTION public.preparar_elevacion_vr(p_session_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE s public.sessions%ROWTYPE; a public.assignments%ROWTYPE; since timestamptz;
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=auth.uid() AND active AND role::text='paciente') THEN
  RAISE EXCEPTION 'El emisor debe iniciar sesión como paciente activo.' USING ERRCODE='42501'; END IF;
 SELECT * INTO s FROM public.sessions WHERE id=p_session_id AND patient_id=auth.uid();
 IF NOT FOUND THEN RAISE EXCEPTION 'Sesión no disponible para este paciente.' USING ERRCODE='42501'; END IF;
 SELECT enabled_from INTO since FROM public.scaption_exercises WHERE exercise_id=s.exercise_id;
 IF since IS NULL OR s.started_at<since OR s.status::text<>'en_progreso' THEN
  RAISE EXCEPTION 'Selecciona una sesión nueva en progreso del ejercicio 3, posterior a SQL 21.' USING ERRCODE='22023'; END IF;
 SELECT * INTO a FROM public.assignments WHERE id=s.assignment_id AND patient_id=s.patient_id AND exercise_id=s.exercise_id AND kinesiologo_id=s.kinesiologo_id;
 IF NOT FOUND OR a.repetitions IS NULL OR a.repetitions<1 OR a.series IS NULL OR a.series<1 THEN
  RAISE EXCEPTION 'La sesión debe tener una asignación con series y repeticiones.' USING ERRCODE='22023'; END IF;
 RETURN jsonb_build_object('session_id',s.id,'exercise_id',s.exercise_id,'repetitions',a.repetitions,'series',a.series);
END $$;
REVOKE ALL ON FUNCTION public.preparar_elevacion_vr(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.preparar_elevacion_vr(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.registrar_muestras_elevacion(p_samples jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE p jsonb; q public.scaption_samples%ROWTYPE; previous public.scaption_samples%ROWTYPE;
 s public.sessions%ROWTYPE; a public.assignments%ROWTYPE; since timestamptz; canonical jsonb;
 result jsonb:='[]'::jsonb; saved_id bigint;
 required_keys text[]:=ARRAY['session_id','client_sample_id','acquisition_run_id','cycle_id','sample_sequence','recorded_at','sample_kind','protocol_phase','series_index','exercise_phase','left_tracked','right_tracked','evaluation_valid','posture_correct','compensating','head_drift_m','reps_completed','hold_elapsed_seconds','left_elevation_deg','left_plane_dev_deg','left_extension_ratio','left_thumb_dot','right_elevation_deg','right_plane_dev_deg','right_extension_ratio','right_thumb_dot','arm_direction_deg','target_elevation_deg','target_tolerance_deg','max_plane_dev_deg','min_extension_ratio','max_asymmetry_deg','max_head_drift_m','min_thumb_up_dot','hold_goal_seconds','require_thumb_up'];
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=auth.uid() AND active AND role::text='paciente') THEN
  RAISE EXCEPTION 'El emisor debe iniciar sesión como paciente activo.' USING ERRCODE='42501'; END IF;
 IF jsonb_typeof(p_samples) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'p_samples debe ser un arreglo.' USING ERRCODE='22023'; END IF;
 IF jsonb_array_length(p_samples) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Lote de 1 a 100 muestras requerido.' USING ERRCODE='22023'; END IF;
 FOR p IN SELECT value FROM jsonb_array_elements(p_samples) LOOP
  IF jsonb_typeof(p) IS DISTINCT FROM 'object' OR NOT(p ?& required_keys) THEN RAISE EXCEPTION 'Muestra incompleta de elevación.' USING ERRCODE='22023'; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_object_keys(p) k WHERE k<>ALL(required_keys)) THEN RAISE EXCEPTION 'Campos no admitidos en la muestra.' USING ERRCODE='22023'; END IF;
  IF coalesce(p->>'recorded_at','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,6})?(Z|[+-][0-9]{2}:[0-9]{2})$' THEN RAISE EXCEPTION 'recorded_at requiere zona horaria ISO8601.' USING ERRCODE='22023'; END IF;
  q:=jsonb_populate_record(NULL::public.scaption_samples,p);
  SELECT * INTO s FROM public.sessions WHERE id=q.session_id AND patient_id=auth.uid() FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Sesión no disponible para este paciente.' USING ERRCODE='42501'; END IF;
  SELECT enabled_from INTO since FROM public.scaption_exercises WHERE exercise_id=s.exercise_id;
  IF since IS NULL OR s.started_at<since THEN RAISE EXCEPTION 'La sesión no pertenece a la nueva integración del ejercicio 3.' USING ERRCODE='22023'; END IF;
  q.exercise_id:=s.exercise_id;
  -- Reenvíos idénticos conservan la pauta capturada, aunque luego se edite la asignación.
  SELECT * INTO previous FROM public.scaption_samples WHERE client_sample_id=q.client_sample_id;
  IF FOUND THEN
   IF (to_jsonb(previous)-'id'-'received_at'-'goal_repetitions'-'goal_series') IS DISTINCT FROM (to_jsonb(q)-'id'-'received_at'-'goal_repetitions'-'goal_series') THEN
    RAISE EXCEPTION 'Un UUID de muestra no puede reutilizarse con otros datos.' USING ERRCODE='22023'; END IF;
   result:=result||jsonb_build_array(jsonb_build_object('client_sample_id',q.client_sample_id,'id',previous.id)); CONTINUE;
  END IF;
  SELECT * INTO a FROM public.assignments WHERE id=s.assignment_id AND patient_id=s.patient_id AND exercise_id=s.exercise_id AND kinesiologo_id=s.kinesiologo_id;
  IF NOT FOUND OR a.repetitions IS NULL OR a.series IS NULL THEN RAISE EXCEPTION 'Asignación de sesión no disponible.' USING ERRCODE='22023'; END IF;
  q.goal_repetitions:=a.repetitions; q.goal_series:=a.series;
  IF q.series_index>a.series THEN RAISE EXCEPTION 'Serie fuera de la pauta.' USING ERRCODE='22023'; END IF;
  IF NOT isfinite(q.recorded_at) OR q.recorded_at<s.started_at OR q.recorded_at>clock_timestamp()+interval '5 seconds' THEN RAISE EXCEPTION 'Hora de captura fuera de la sesión o adelantada.' USING ERRCODE='22023'; END IF;
  IF s.status::text NOT IN ('en_progreso','completada','cancelada') OR (s.status::text<>'en_progreso' AND s.ended_at IS NULL) OR (s.ended_at IS NOT NULL AND q.recorded_at>s.ended_at) THEN RAISE EXCEPTION 'No se aceptan capturas posteriores al cierre.' USING ERRCODE='22023'; END IF;
  INSERT INTO public.scaption_samples(exercise_id,goal_repetitions,goal_series,session_id,client_sample_id,acquisition_run_id,cycle_id,sample_sequence,recorded_at,sample_kind,protocol_phase,series_index,exercise_phase,left_tracked,right_tracked,evaluation_valid,posture_correct,compensating,head_drift_m,reps_completed,hold_elapsed_seconds,left_elevation_deg,left_plane_dev_deg,left_extension_ratio,left_thumb_dot,right_elevation_deg,right_plane_dev_deg,right_extension_ratio,right_thumb_dot,arm_direction_deg,target_elevation_deg,target_tolerance_deg,max_plane_dev_deg,min_extension_ratio,max_asymmetry_deg,max_head_drift_m,min_thumb_up_dot,hold_goal_seconds,require_thumb_up)
  VALUES(q.exercise_id,q.goal_repetitions,q.goal_series,q.session_id,q.client_sample_id,q.acquisition_run_id,q.cycle_id,q.sample_sequence,q.recorded_at,q.sample_kind,q.protocol_phase,q.series_index,q.exercise_phase,q.left_tracked,q.right_tracked,q.evaluation_valid,q.posture_correct,q.compensating,q.head_drift_m,q.reps_completed,q.hold_elapsed_seconds,q.left_elevation_deg,q.left_plane_dev_deg,q.left_extension_ratio,q.left_thumb_dot,q.right_elevation_deg,q.right_plane_dev_deg,q.right_extension_ratio,q.right_thumb_dot,q.arm_direction_deg,q.target_elevation_deg,q.target_tolerance_deg,q.max_plane_dev_deg,q.min_extension_ratio,q.max_asymmetry_deg,q.max_head_drift_m,q.min_thumb_up_dot,q.hold_goal_seconds,q.require_thumb_up)
  ON CONFLICT(client_sample_id) DO NOTHING RETURNING id INTO saved_id;
  IF saved_id IS NULL THEN
   SELECT * INTO previous FROM public.scaption_samples WHERE client_sample_id=q.client_sample_id;
   IF (to_jsonb(previous)-'id'-'received_at'-'goal_repetitions'-'goal_series') IS DISTINCT FROM (to_jsonb(q)-'id'-'received_at'-'goal_repetitions'-'goal_series') THEN RAISE EXCEPTION 'Conflicto entre muestras con el mismo UUID.' USING ERRCODE='22023'; END IF;
   saved_id:=previous.id;
  END IF;
  result:=result||jsonb_build_array(jsonb_build_object('client_sample_id',q.client_sample_id,'id',saved_id));
 END LOOP;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.registrar_muestras_elevacion(jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.registrar_muestras_elevacion(jsonb) TO authenticated;

-- No permitir que el emisor antiguo de sensores escriba en sesiones nuevas de este ejercicio.
CREATE OR REPLACE FUNCTION public.bloquear_sensor_en_sesion_elevacion()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.sessions s JOIN public.scaption_exercises e ON e.exercise_id=s.exercise_id WHERE s.id=NEW.session_id AND s.started_at>=e.enabled_from) THEN
  RAISE EXCEPTION 'Ejercicio 3 solo VR: usar registrar_muestras_elevacion, sin sensor_id.' USING ERRCODE='22023'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.bloquear_sensor_en_sesion_elevacion() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS sensor_no_scaption ON public.sensor_readings;
CREATE TRIGGER sensor_no_scaption BEFORE INSERT OR UPDATE ON public.sensor_readings FOR EACH ROW EXECUTE FUNCTION public.bloquear_sensor_en_sesion_elevacion();
NOTIFY pgrst,'reload schema';
COMMIT;
SELECT e.exercise_id,x.name,e.enabled_from AS nuevas_sesiones_desde FROM public.scaption_exercises e JOIN public.exercises x ON x.id=e.exercise_id;
