-- RehabVR v16: nuevo tercer ejercicio, exclusivamente VR.
-- No renombra ni reasigna sesiones históricas de rotación externa.
-- Ejecutar después de SQL 16. No crea datos ni un protocolo ficticio de Unity.
BEGIN;
DO $$ BEGIN
 IF to_regclass('public.exercise_data_routes') IS NULL THEN
  RAISE EXCEPTION 'Ejecuta SQL 16 antes de SQL 19.';
 END IF;
END $$;
CREATE TABLE IF NOT EXISTS public.vr_only_exercises (
 exercise_id uuid PRIMARY KEY REFERENCES public.exercises(id) ON DELETE RESTRICT,
 exercise_kind text NOT NULL UNIQUE CHECK(exercise_kind='elevacion_frontal')
);
ALTER TABLE public.vr_only_exercises ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vr_only_exercises FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.vr_only_exercises TO authenticated;
DROP POLICY IF EXISTS vr_only_exercises_read ON public.vr_only_exercises;
CREATE POLICY vr_only_exercises_read ON public.vr_only_exercises FOR SELECT TO authenticated
 USING(EXISTS(SELECT 1 FROM public.exercises e WHERE e.id=vr_only_exercises.exercise_id));
DO $$
DECLARE eid uuid; n integer;
BEGIN
 SELECT exercise_id INTO eid FROM public.vr_only_exercises WHERE exercise_kind='elevacion_frontal';
 IF eid IS NULL THEN
  SELECT count(*) INTO n FROM public.exercises WHERE name='Elevación frontal de brazo';
  IF n>1 THEN RAISE EXCEPTION 'Hay varios ejercicios con el nombre Elevación frontal de brazo; no se eligió uno al azar.'; END IF;
  SELECT id INTO eid FROM public.exercises WHERE name='Elevación frontal de brazo';
  IF eid IS NOT NULL AND (EXISTS(SELECT 1 FROM public.sensors WHERE exercise_id=eid) OR EXISTS(SELECT 1 FROM public.sessions WHERE exercise_id=eid)) THEN
   RAISE EXCEPTION 'El ejercicio existente ya tiene sensores o sesiones. Revisar antes de cambiar su modalidad.';
  END IF;
  IF eid IS NULL THEN
   INSERT INTO public.exercises(name,description,instructions,active)
    VALUES('Elevación frontal de brazo',
     'Elevación del brazo hacia adelante hasta la altura del hombro, con el brazo recto y el pulgar hacia arriba. Ejercicio exclusivamente VR.',
     'Comienza con el brazo abajo y el pulgar hacia arriba. Eleva el brazo recto hacia adelante hasta la altura del hombro. Realiza las series y repeticiones indicadas por tu kinesiólogo. Este ejercicio utiliza únicamente el visor VR, sin sensor externo.',false)
    RETURNING id INTO eid;
  END IF;
  -- No ofrecerlo al visor antiguo: activar solo después de integrar su módulo Unity.
  UPDATE public.exercises SET active=false WHERE id=eid;
  INSERT INTO public.vr_only_exercises VALUES(eid,'elevacion_frontal');
 END IF;
 IF EXISTS(SELECT 1 FROM public.sensors WHERE exercise_id=eid) OR
    EXISTS(SELECT 1 FROM public.exercise_data_routes WHERE exercise_id=eid) THEN
  RAISE EXCEPTION 'Elevación frontal no puede tener sensores ni ruta de distancia.';
 END IF;
 -- La versión anterior queda disponible como historial, fuera del catálogo activo.
 -- Las asignaciones anteriores no se transfieren: son tratamientos diferentes.
 UPDATE public.exercises SET active=false
 WHERE translate(lower(btrim(name)),'áéíóúü','aeiouu')='rotacion externa - manguito rotador' AND id<>eid;
END $$;
CREATE OR REPLACE FUNCTION public.rechazar_sensor_en_ejercicio_solo_vr()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM public.vr_only_exercises WHERE exercise_id=NEW.exercise_id) THEN
  RAISE EXCEPTION 'Este ejercicio utiliza solo VR; no admite sensores externos ni lecturas de Raspberry.' USING ERRCODE='22023';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.rechazar_sensor_en_ejercicio_solo_vr() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS rechazar_sensor_ejercicio_solo_vr ON public.sensors;
CREATE TRIGGER rechazar_sensor_ejercicio_solo_vr BEFORE INSERT OR UPDATE ON public.sensors
 FOR EACH ROW EXECUTE FUNCTION public.rechazar_sensor_en_ejercicio_solo_vr();
DROP TRIGGER IF EXISTS rechazar_lectura_ejercicio_solo_vr ON public.sensor_readings;
CREATE TRIGGER rechazar_lectura_ejercicio_solo_vr BEFORE INSERT OR UPDATE ON public.sensor_readings
 FOR EACH ROW EXECUTE FUNCTION public.rechazar_sensor_en_ejercicio_solo_vr();
NOTIFY pgrst,'reload schema';
COMMIT;
SELECT e.id AS exercise_id,e.name AS ejercicio,e.active AS activo,'Solo VR' AS modalidad
FROM public.exercises e JOIN public.vr_only_exercises v ON v.exercise_id=e.id;
