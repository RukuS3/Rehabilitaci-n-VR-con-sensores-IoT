-- RehabVR v16. Distancias de protracción/estabilización y compatibilidad histórica.
-- Aplicar en la base existente, después de las migraciones de Raspberry/protocolo.
-- sensor_readings se conserva como entrada compatible. Sus distancias se reflejan
-- transaccionalmente en una sola tabla de ejercicio. La tablet consulta esa tabla.
BEGIN;
DO $$ BEGIN
 IF to_regclass('public.sensor_readings') IS NULL OR
    to_regprocedure('public.registrar_lectura_raspberry(jsonb)') IS NULL OR
    to_regprocedure('public.estado_captura_vr(uuid)') IS NULL OR
    NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='sensor_readings' AND column_name='capture_validated') THEN
  RAISE EXCEPTION 'Faltan los prerrequisitos de Raspberry/protocolo (SQL 10 y 11/12). No se modificó la base.';
 END IF;
END $$;

-- Claves compuestas: la propia base impide vincular una sesión o sensor de otro ejercicio.
CREATE UNIQUE INDEX IF NOT EXISTS sessions_id_exercise_v15 ON public.sessions(id,exercise_id);
CREATE UNIQUE INDEX IF NOT EXISTS sensors_id_exercise_v15 ON public.sensors(id,exercise_id);

CREATE TABLE IF NOT EXISTS public.exercise_data_routes (
 exercise_id uuid PRIMARY KEY REFERENCES public.exercises(id) ON DELETE RESTRICT,
 exercise_kind text NOT NULL UNIQUE CHECK(exercise_kind IN ('protraccion','estabilizacion','rotacion_externa')),
 reading_table text NOT NULL UNIQUE CHECK(reading_table IN ('protraccion_sensor_readings','estabilizacion_sensor_readings','rotacion_externa_sensor_readings')),
 CHECK(reading_table=exercise_kind||'_sensor_readings')
);
COMMENT ON TABLE public.exercise_data_routes IS 'RehabVR v15: rutas fijas por UUID, resueltas una vez con los nombres confirmados del catálogo.';
ALTER TABLE public.exercise_data_routes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.exercise_data_routes FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.exercise_data_routes TO authenticated;
DROP POLICY IF EXISTS exercise_routes_read ON public.exercise_data_routes;
CREATE POLICY exercise_routes_read ON public.exercise_data_routes FOR SELECT TO authenticated
 USING(EXISTS(SELECT 1 FROM public.exercises e WHERE e.id=exercise_data_routes.exercise_id));

DO $setup$
DECLARE item record; eid uuid; existing_id uuid; matches integer; target text;
BEGIN
 FOR item IN SELECT * FROM (VALUES
  ('protraccion','protraccion y retraccion escapular'),
  ('estabilizacion','estabilizacion escapular'),
  ('rotacion_externa','rotacion externa - manguito rotador')
 ) AS names(kind,normalized_name) LOOP
  SELECT count(*) INTO matches FROM public.exercises
   WHERE translate(lower(btrim(name)),'áéíóúü','aeiouu')=item.normalized_name;
  -- Rotación externa solo se conserva para el catálogo/historial anterior.
  IF matches=0 AND item.kind='rotacion_externa' THEN CONTINUE; END IF;
  IF matches<>1 THEN RAISE EXCEPTION 'Se requiere un único ejercicio con nombre %, encontrados %. No se eligió un UUID automáticamente.',item.normalized_name,matches; END IF;
  SELECT id INTO eid FROM public.exercises WHERE translate(lower(btrim(name)),'áéíóúü','aeiouu')=item.normalized_name;
  SELECT exercise_id INTO existing_id FROM public.exercise_data_routes WHERE exercise_kind=item.kind;
  IF FOUND AND existing_id<>eid THEN RAISE EXCEPTION 'La ruta % ya pertenece a otro UUID. Revisar el catálogo antes de modificarla.',item.kind; END IF;
  target:=item.kind||'_sensor_readings';
  INSERT INTO public.exercise_data_routes(exercise_id,exercise_kind,reading_table) VALUES(eid,item.kind,target)
   ON CONFLICT(exercise_id) DO NOTHING;
  IF NOT EXISTS(SELECT 1 FROM public.exercise_data_routes WHERE exercise_id=eid AND exercise_kind=item.kind AND reading_table=target) THEN
   RAISE EXCEPTION 'Configuración de rutas incompatible para %.',item.kind;
  END IF;
  IF to_regclass('public.'||target) IS NOT NULL AND
     obj_description(to_regclass('public.'||target),'pg_class') IS DISTINCT FROM 'RehabVR v15: copia de distancias por ejercicio; no combinar con sensor_readings.' THEN
   RAISE EXCEPTION 'La tabla % ya existe fuera de esta migración; no se reemplazó.',target;
  END IF;
  EXECUTE format('CREATE TABLE IF NOT EXISTS public.%I (
   id bigint PRIMARY KEY REFERENCES public.sensor_readings(id) ON DELETE CASCADE,
   session_id uuid NOT NULL,
   exercise_id uuid NOT NULL REFERENCES public.exercises(id) ON DELETE RESTRICT CHECK(exercise_id=%L::uuid),
   sensor_id uuid NOT NULL,
   value numeric NOT NULL, unit text NOT NULL CHECK(unit=''cm''), in_range boolean,
   recorded_at timestamptz NOT NULL, capture_validated boolean,
   client_reading_id uuid UNIQUE, received_at timestamptz, timestamp_source text,
   acquisition_run_id uuid, sample_sequence bigint,
   FOREIGN KEY(session_id,exercise_id) REFERENCES public.sessions(id,exercise_id) ON DELETE CASCADE,
   FOREIGN KEY(sensor_id,exercise_id) REFERENCES public.sensors(id,exercise_id) ON DELETE RESTRICT
  )',target,eid);
  EXECUTE format('COMMENT ON TABLE public.%I IS %L',target,'RehabVR v15: copia de distancias por ejercicio; no combinar con sensor_readings.');
  EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON public.%I(session_id,id)',target||'_session_idx',target);
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',target);
  EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,anon,authenticated',target);
  EXECUTE format('GRANT SELECT ON public.%I TO authenticated',target);
  EXECUTE format('DROP POLICY IF EXISTS exercise_readings_read ON public.%I',target);
  EXECUTE format('CREATE POLICY exercise_readings_read ON public.%I FOR SELECT TO authenticated
   USING(EXISTS(SELECT 1 FROM public.sessions s WHERE s.id=%I.session_id AND s.exercise_id=%I.exercise_id))',target,target,target);
 END LOOP;
END $setup$;

-- No copiar una fila histórica contradictoria a un ejercicio diferente.
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.sensor_readings r JOIN public.exercise_data_routes route ON route.exercise_id=r.exercise_id
  JOIN public.sessions s ON s.id=r.session_id JOIN public.sensors t ON t.id=r.sensor_id
  WHERE r.unit='cm' AND (s.exercise_id<>r.exercise_id OR t.exercise_id<>r.exercise_id OR t.unit<>'cm')) THEN
  RAISE EXCEPTION 'Hay distancias históricas con sesión/sensor/ejercicio incompatibles. Revisar antes de separar; no se copió ni borró información.';
 END IF;
END $$;

CREATE OR REPLACE FUNCTION public.reflejar_distancia_por_ejercicio()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE target text;
BEGIN
 -- Mantener cada ID en una sola tabla si un administrador corrige una fila.
 IF TG_OP='UPDATE' AND (OLD.exercise_id IS DISTINCT FROM NEW.exercise_id OR NEW.unit<>'cm') THEN
  DELETE FROM public.protraccion_sensor_readings WHERE id=OLD.id;
  DELETE FROM public.estabilizacion_sensor_readings WHERE id=OLD.id;
  IF to_regclass('public.rotacion_externa_sensor_readings') IS NOT NULL THEN
   DELETE FROM public.rotacion_externa_sensor_readings WHERE id=OLD.id;
  END IF;
 END IF;
 IF NEW.unit<>'cm' THEN RETURN NEW; END IF;
 SELECT reading_table INTO target FROM public.exercise_data_routes WHERE exercise_id=NEW.exercise_id;
 IF NOT FOUND THEN RETURN NEW; END IF; -- Catálogo ajeno a estos tres ejercicios: conserva comportamiento anterior.
 IF NOT EXISTS(SELECT 1 FROM public.sessions s JOIN public.sensors t ON t.id=NEW.sensor_id
  WHERE s.id=NEW.session_id AND s.exercise_id=NEW.exercise_id AND t.exercise_id=NEW.exercise_id AND t.unit='cm') THEN
  RAISE EXCEPTION 'La distancia no coincide con el ejercicio de su sesión/sensor.' USING ERRCODE='22023';
 END IF;
 IF target NOT IN ('protraccion_sensor_readings','estabilizacion_sensor_readings','rotacion_externa_sensor_readings') THEN
  RAISE EXCEPTION 'Ruta de ejercicio no admitida.';
 END IF;
 EXECUTE format('INSERT INTO public.%I (
  id,session_id,exercise_id,sensor_id,value,unit,in_range,recorded_at,capture_validated,
  client_reading_id,received_at,timestamp_source,acquisition_run_id,sample_sequence)
  VALUES($1.id,$1.session_id,$1.exercise_id,$1.sensor_id,$1.value,$1.unit,$1.in_range,$1.recorded_at,$1.capture_validated,
  $1.client_reading_id,$1.received_at,$1.timestamp_source,$1.acquisition_run_id,$1.sample_sequence)
  ON CONFLICT(id) DO UPDATE SET session_id=EXCLUDED.session_id,exercise_id=EXCLUDED.exercise_id,
  sensor_id=EXCLUDED.sensor_id,value=EXCLUDED.value,unit=EXCLUDED.unit,in_range=EXCLUDED.in_range,
  recorded_at=EXCLUDED.recorded_at,capture_validated=EXCLUDED.capture_validated,
  client_reading_id=EXCLUDED.client_reading_id,received_at=EXCLUDED.received_at,
  timestamp_source=EXCLUDED.timestamp_source,acquisition_run_id=EXCLUDED.acquisition_run_id,sample_sequence=EXCLUDED.sample_sequence',target) USING NEW;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.reflejar_distancia_por_ejercicio() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS reflejar_distancia_ejercicio ON public.sensor_readings;
CREATE TRIGGER reflejar_distancia_ejercicio AFTER INSERT OR UPDATE ON public.sensor_readings
 FOR EACH ROW EXECUTE FUNCTION public.reflejar_distancia_por_ejercicio();

-- Copia inicial idempotente. Las actualizaciones de capture_validated también
-- se reflejan por el trigger cuando llegan nuevos pulsos/ventanas del visor.
DO $$ DECLARE route record; BEGIN
 FOR route IN SELECT * FROM public.exercise_data_routes LOOP
  EXECUTE format('INSERT INTO public.%I
   SELECT id,session_id,exercise_id,sensor_id,value,unit,in_range,recorded_at,capture_validated,
    client_reading_id,received_at,timestamp_source,acquisition_run_id,sample_sequence
   FROM public.sensor_readings WHERE exercise_id=$1 AND unit=''cm''
   ON CONFLICT(id) DO UPDATE SET value=EXCLUDED.value,in_range=EXCLUDED.in_range,capture_validated=EXCLUDED.capture_validated',route.reading_table)
   USING route.exercise_id;
 END LOOP;
END $$;

-- Resuelve la tabla desde la sesión visible. El cliente no decide por el nombre
-- de pantalla ni reutiliza la tabla/sensor de la sesión anterior.
CREATE OR REPLACE FUNCTION public.tabla_lecturas_sesion(p_session_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE target text;
BEGIN
 SELECT r.reading_table INTO target FROM public.sessions s JOIN public.exercise_data_routes r ON r.exercise_id=s.exercise_id
 WHERE s.id=p_session_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Sesión no disponible o sin ruta de lecturas.' USING ERRCODE='42501'; END IF;
 RETURN target;
END $$;
REVOKE ALL ON FUNCTION public.tabla_lecturas_sesion(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.tabla_lecturas_sesion(uuid) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
