-- RehabQuad: registro descriptivo de estabilización escapular.
-- Aditivo: no reemplaza sensor_readings, sesiones, pulsos ni políticas anteriores.
-- Ejecutar en SQL Editor. La misma sesión une visor, tablet y sensor.
BEGIN;
DO $$ BEGIN
 IF to_regclass('public.sessions') IS NULL OR to_regclass('public.profiles') IS NULL THEN
  RAISE EXCEPTION 'Faltan las tablas sessions y profiles de RehabVR.';
 END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.quad_samples (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 session_id uuid NOT NULL REFERENCES public.sessions(id) ON DELETE CASCADE,
 exercise_id uuid NOT NULL REFERENCES public.exercises(id) ON DELETE RESTRICT,
 client_sample_id uuid NOT NULL UNIQUE,
 acquisition_run_id uuid NOT NULL,
 cycle_id uuid NOT NULL,
 sample_sequence bigint NOT NULL CHECK(sample_sequence >= 0),
 recorded_at timestamptz NOT NULL,
 received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 sample_kind text NOT NULL CHECK(sample_kind IN ('periodic','repetition')),
 protocol_phase text NOT NULL CHECK(protocol_phase IN ('espera','trabajo','descanso')),
 series_index integer NOT NULL CHECK(series_index > 0),
 exercise_phase text NOT NULL CHECK(exercise_phase IN ('Ready','Lifting','Lowering','Done')),
 arm_side text NOT NULL CHECK(arm_side IN ('left','right')),
 angle_source text NOT NULL CHECK(angle_source IN ('hand_tracking','imu','external')),
 simulated boolean NOT NULL,
 arm_tracked boolean NOT NULL,
 elevation_degrees double precision CHECK(elevation_degrees >= 0 AND elevation_degrees <= 180),
 support_tracked boolean NOT NULL,
 posture_correct boolean,
 head_drift_m double precision CHECK(head_drift_m >= 0 AND head_drift_m <= 20),
 face_lift_degrees double precision CHECK(face_lift_degrees >= 0 AND face_lift_degrees <= 180),
 reps_left integer NOT NULL CHECK(reps_left BETWEEN 0 AND 10000),
 reps_right integer NOT NULL CHECK(reps_right BETWEEN 0 AND 10000),
 UNIQUE(session_id,acquisition_run_id,sample_sequence),
 CHECK((arm_tracked AND elevation_degrees IS NOT NULL) OR (NOT arm_tracked AND elevation_degrees IS NULL)),
 CHECK((support_tracked AND posture_correct IS NOT NULL) OR (NOT support_tracked AND posture_correct IS NULL))
);
CREATE INDEX IF NOT EXISTS quad_samples_session_time ON public.quad_samples(session_id,recorded_at,id);
COMMENT ON TABLE public.quad_samples IS 'Telemetría descriptiva de RehabQuad. Elevación de brazo estimada por manos o aportada por fuente IMU; no mide por sí sola ROM escapular ni recuperación clínica.';
COMMENT ON COLUMN public.quad_samples.cycle_id IS 'UUID renovado cuando RehabQuad reinicia sus contadores; evita perder o sumar dos veces repeticiones por reinicios.';
COMMENT ON COLUMN public.quad_samples.recorded_at IS 'Hora UTC de captura, sincronizada con el reloj del protocolo VR. received_at es la llegada al servidor.';

ALTER TABLE public.quad_samples ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.quad_samples FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.quad_samples TO authenticated;
DROP POLICY IF EXISTS quad_samples_read ON public.quad_samples;
CREATE POLICY quad_samples_read ON public.quad_samples FOR SELECT TO authenticated
 USING(EXISTS(SELECT 1 FROM public.sessions s WHERE s.id=quad_samples.session_id));

-- La función es la única vía de escritura del cliente. Verifica identidad,
-- ejercicio, fechas y duplicados. Nunca recibe RUT ni una service_role key.
CREATE OR REPLACE FUNCTION public.registrar_muestras_estabilizacion(p_samples jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE p jsonb; q public.quad_samples%ROWTYPE; previous public.quad_samples%ROWTYPE;
 s public.sessions%ROWTYPE; exercise_name text; canonical jsonb; result jsonb := '[]'::jsonb;
 saved_id bigint; required_keys text[] := ARRAY['session_id','client_sample_id','acquisition_run_id','cycle_id',
 'sample_sequence','recorded_at','sample_kind','protocol_phase','series_index','exercise_phase','arm_side',
 'angle_source','simulated','arm_tracked','elevation_degrees','support_tracked','posture_correct','reps_left','reps_right'];
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=auth.uid() AND active AND role::text='paciente') THEN
  RAISE EXCEPTION 'El emisor debe iniciar sesión como paciente activo.' USING ERRCODE='42501';
 END IF;
 IF jsonb_typeof(p_samples) IS DISTINCT FROM 'array' THEN
  RAISE EXCEPTION 'p_samples debe ser un arreglo JSON.' USING ERRCODE='22023';
 END IF;
 IF jsonb_array_length(p_samples) NOT BETWEEN 1 AND 100 THEN
  RAISE EXCEPTION 'El lote debe contener entre 1 y 100 muestras.' USING ERRCODE='22023';
 END IF;
 FOR p IN SELECT value FROM jsonb_array_elements(p_samples) LOOP
  IF jsonb_typeof(p) IS DISTINCT FROM 'object' OR NOT(p ?& required_keys) THEN
   RAISE EXCEPTION 'Muestra incompleta: consulta el contrato de RehabQuad.' USING ERRCODE='22023';
  END IF;
  IF EXISTS(SELECT 1 FROM jsonb_object_keys(p) AS k WHERE k <> ALL(required_keys || ARRAY['head_drift_m','face_lift_degrees'])) THEN
   RAISE EXCEPTION 'La muestra contiene campos desconocidos.' USING ERRCODE='22023';
  END IF;
  IF coalesce(p->>'recorded_at','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,6})?(Z|[+-][0-9]{2}:[0-9]{2})$' THEN
   RAISE EXCEPTION 'recorded_at debe incluir fecha, hora y zona horaria ISO8601.' USING ERRCODE='22023';
  END IF;
  q := jsonb_populate_record(NULL::public.quad_samples,p);
  SELECT * INTO s FROM public.sessions WHERE id=q.session_id AND patient_id=auth.uid() FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Sesión no disponible para este paciente.' USING ERRCODE='42501'; END IF;
  SELECT translate(lower(name),'áéíóúü','aeiouu') INTO exercise_name FROM public.exercises WHERE id=s.exercise_id;
  IF NOT (exercise_name ~ 'estabiliz.*escapul' OR exercise_name ~ 'cuadrup' OR exercise_name LIKE '%cuatro apoyos%') THEN
   RAISE EXCEPTION 'La sesión no corresponde a estabilización escapular/cuadrupedia.' USING ERRCODE='22023';
  END IF;
  q.exercise_id := s.exercise_id;
  canonical := to_jsonb(q)-'id'-'received_at';
  SELECT * INTO previous FROM public.quad_samples WHERE client_sample_id=q.client_sample_id;
  IF FOUND THEN
   IF to_jsonb(previous)-'id'-'received_at' IS DISTINCT FROM canonical THEN
    RAISE EXCEPTION 'Un UUID de muestra no puede reutilizarse con otros datos.' USING ERRCODE='22023';
   END IF;
   result := result || jsonb_build_array(jsonb_build_object('client_sample_id',q.client_sample_id,'id',previous.id));
   CONTINUE;
  END IF;
  IF q.recorded_at < s.started_at OR q.recorded_at > clock_timestamp()+interval '5 seconds' THEN
   RAISE EXCEPTION 'Hora de captura fuera de la sesión o adelantada; comprueba el reloj del visor.' USING ERRCODE='22023';
  END IF;
  IF s.status::text NOT IN ('en_progreso','completada','cancelada') OR
     (s.status::text <> 'en_progreso' AND s.ended_at IS NULL) OR
     (s.ended_at IS NOT NULL AND q.recorded_at > s.ended_at) THEN
   RAISE EXCEPTION 'No se aceptan muestras capturadas después del cierre.' USING ERRCODE='22023';
  END IF;
  INSERT INTO public.quad_samples(session_id,exercise_id,client_sample_id,acquisition_run_id,cycle_id,sample_sequence,
   recorded_at,sample_kind,protocol_phase,series_index,exercise_phase,arm_side,angle_source,simulated,arm_tracked,
   elevation_degrees,support_tracked,posture_correct,head_drift_m,face_lift_degrees,reps_left,reps_right)
  VALUES(q.session_id,s.exercise_id,q.client_sample_id,q.acquisition_run_id,q.cycle_id,q.sample_sequence,
   q.recorded_at,q.sample_kind,q.protocol_phase,q.series_index,q.exercise_phase,q.arm_side,q.angle_source,q.simulated,q.arm_tracked,
   q.elevation_degrees,q.support_tracked,q.posture_correct,q.head_drift_m,q.face_lift_degrees,q.reps_left,q.reps_right)
  ON CONFLICT(client_sample_id) DO NOTHING RETURNING id INTO saved_id;
  IF saved_id IS NULL THEN
   SELECT * INTO previous FROM public.quad_samples WHERE client_sample_id=q.client_sample_id;
   IF to_jsonb(previous)-'id'-'received_at' IS DISTINCT FROM canonical THEN
    RAISE EXCEPTION 'Conflicto entre muestras con el mismo UUID.' USING ERRCODE='22023';
   END IF;
   saved_id := previous.id;
  END IF;
  result := result || jsonb_build_array(jsonb_build_object('client_sample_id',q.client_sample_id,'id',saved_id));
 END LOOP;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.registrar_muestras_estabilizacion(jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.registrar_muestras_estabilizacion(jsonb) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
