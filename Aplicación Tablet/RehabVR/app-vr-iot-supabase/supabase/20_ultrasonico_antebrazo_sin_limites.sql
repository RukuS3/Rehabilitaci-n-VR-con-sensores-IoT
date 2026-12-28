-- RehabVR v17. Registro del ultrasónico en antebrazo, ejercicio 2.
-- Ejecutar después de SQL 16. Sustituye al SQL 18 para este registro.
-- No requiere inventar límites ni copiar los del ejercicio 1.
BEGIN;
DO $$ BEGIN
 IF to_regclass('public.exercise_data_routes') IS NULL OR
    to_regprocedure('public.registrar_lectura_raspberry(jsonb)') IS NULL THEN
  RAISE EXCEPTION 'Faltan SQL 16 o la ingesta Raspberry (SQL 10). No se modificó la base.';
 END IF;
END $$;

-- Los dos límites pueden estar pendientes únicamente para sensores de distancia.
-- Los sensores existentes con rango mantienen exactamente sus valores.
ALTER TABLE public.sensors ALTER COLUMN min_value DROP NOT NULL;
ALTER TABLE public.sensors ALTER COLUMN max_value DROP NOT NULL;
ALTER TABLE public.sensor_readings ALTER COLUMN in_range DROP NOT NULL;
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.sensors'::regclass AND conname='sensor_range_pair_v17') THEN
  ALTER TABLE public.sensors ADD CONSTRAINT sensor_range_pair_v17 CHECK (
   (min_value IS NOT NULL AND max_value IS NOT NULL) OR
   (unit='cm' AND min_value IS NULL AND max_value IS NULL)
  );
 END IF;
END $$;
COMMENT ON COLUMN public.sensors.min_value IS 'Límite inferior configurado. NULL junto a max_value: distancia aún sin evaluación de rango; no equivale a cero.';
COMMENT ON COLUMN public.sensors.max_value IS 'Límite superior configurado. NULL junto a min_value: distancia aún sin evaluación de rango.';
COMMENT ON COLUMN public.sensor_readings.in_range IS 'true/false: comparación con límites configurados; NULL: rango no evaluado. No representa calidad clínica ni captura VR validada.';
-- El RPC y el trigger existentes calculan value BETWEEN min_value AND max_value.
-- Ambos NULL producen in_range=NULL; no se cambia autenticación, RLS o protocolo VR.

-- Evaluar el rango al registrar/corregir el valor. Un pulso VR tardío no
-- reclasifica una lectura histórica con límites definidos después de capturarla.
CREATE OR REPLACE FUNCTION public.validate_sensor_reading()
RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
DECLARE session_exercise uuid; sensor_exercise uuid; sensor_min numeric;
 sensor_max numeric; sensor_unit text;
BEGIN
 SELECT exercise_id INTO session_exercise FROM public.sessions WHERE id=NEW.session_id;
 IF session_exercise IS NULL THEN RAISE EXCEPTION 'La sesión indicada no existe'; END IF;
 SELECT exercise_id,min_value,max_value,unit INTO sensor_exercise,sensor_min,sensor_max,sensor_unit
 FROM public.sensors WHERE id=NEW.sensor_id;
 IF sensor_exercise IS NULL THEN RAISE EXCEPTION 'El sensor indicado no existe'; END IF;
 IF sensor_exercise IS DISTINCT FROM session_exercise THEN
  RAISE EXCEPTION 'El sensor no corresponde al ejercicio de la sesión';
 END IF;
 NEW.exercise_id:=session_exercise; NEW.unit:=sensor_unit;
 IF TG_OP='UPDATE' AND NEW.session_id IS NOT DISTINCT FROM OLD.session_id
   AND NEW.sensor_id IS NOT DISTINCT FROM OLD.sensor_id AND NEW.value IS NOT DISTINCT FROM OLD.value THEN
  NEW.in_range:=OLD.in_range;
 ELSE NEW.in_range:=NEW.value BETWEEN sensor_min AND sensor_max;
 END IF;
 RETURN NEW;
END $$;

DO $$
DECLARE eid uuid; sid uuid; n integer;
BEGIN
 SELECT exercise_id INTO eid FROM public.exercise_data_routes
 WHERE exercise_kind='estabilizacion' AND reading_table='estabilizacion_sensor_readings';
 IF eid IS NULL THEN RAISE EXCEPTION 'Falta la ruta de Estabilización escapular. Revisa SQL 16.'; END IF;
 LOCK TABLE public.sensors IN SHARE ROW EXCLUSIVE MODE;
 SELECT count(*) INTO n FROM public.sensors WHERE exercise_id=eid AND unit='cm';
 IF n>1 THEN
  RAISE EXCEPTION 'Hay varios sensores cm en estabilización. Revisa sus UUID con SQL 17; no se creó otro ni se eligió uno automáticamente.';
 ELSIF n=1 THEN
  SELECT id INTO sid FROM public.sensors WHERE exercise_id=eid AND unit='cm';
  RAISE NOTICE 'Ya existe un sensor cm para estabilización: %. Se conserva su ubicación y configuración; revisa el resultado.',sid;
 ELSE
  IF (SELECT count(*) FROM public.sensors WHERE exercise_id=eid)>=3 THEN
   RAISE EXCEPTION 'El ejercicio ya tiene tres sensores. Revisa el catálogo; no se eliminó ninguno.';
  END IF;
  INSERT INTO public.sensors(exercise_id,name,body_zone,min_value,max_value,unit)
   VALUES(eid,'Ultrasónico - Estabilización escapular','Antebrazo',NULL,NULL,'cm') RETURNING id INTO sid;
  RAISE NOTICE 'Sensor de antebrazo registrado sin límites: %.',sid;
 END IF;
END $$;
NOTIFY pgrst,'reload schema';
COMMIT;

SELECT s.id AS sensor_id,s.exercise_id,e.name AS ejercicio,s.name AS sensor,
 s.body_zone AS ubicacion,s.unit AS unidad,s.min_value AS minimo_cm,s.max_value AS maximo_cm,
 CASE WHEN s.min_value IS NULL AND s.max_value IS NULL THEN 'Pendiente de configurar; se guardan distancias sin clasificar el rango'
 ELSE 'Rango existente conservado' END AS configuracion_rango
FROM public.sensors s JOIN public.exercise_data_routes r ON r.exercise_id=s.exercise_id
JOIN public.exercises e ON e.id=s.exercise_id
WHERE r.exercise_kind='estabilizacion' AND s.unit='cm';
