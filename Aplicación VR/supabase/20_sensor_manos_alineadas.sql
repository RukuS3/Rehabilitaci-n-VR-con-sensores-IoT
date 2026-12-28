-- =====================================================================
-- RehabVR · sensor logico "Manos alineadas" (registro 1 Hz desde el visor)
--
-- Lo necesita el componente SRDAlignmentLogger del Meta Quest 3S, que graba
-- una muestra por segundo con el estado de alineacion de las manos para
-- cruzarlo despues con las distancias que sube la Raspberry.
--
-- Ejecutar en Supabase SQL Editor (corre como postgres: ignora RLS).
-- Es ADITIVO: no borra sensores, lecturas ni policies.
--
-- AVISO SOBRE EL LIMITE DE 3 SENSORES
-- El trigger limit_exercise_sensors prohibe un cuarto sensor por ejercicio.
-- Con este diseno el ejercicio queda EXACTAMENTE lleno:
--   1. "Postura correcta VR"  estado  1-1   -> logro puntual (ya existe)
--   2. "Distancia escapular"  cm      a-b   -> Raspberry/Arduino ultrasonico
--   3. "Manos alineadas"      estado  0-1   -> este, 1 muestra/segundo
-- No queda sitio para un cuarto. Si el equipo quiere anadir algo mas,
-- hay que decidir cual se retira ANTES, no durante una prueba.
-- =====================================================================


-- ---------------------------------------------------------------------
-- PASO 1 - Diagnostico (solo lectura). Ejecutar primero SIEMPRE.
-- Muestra cuantos sensores ocupa ya el ejercicio y cuales son.
-- ---------------------------------------------------------------------
select e.name                 as ejercicio,
       e.id                   as exercise_id,
       count(s.id)            as sensores_usados,
       3 - count(s.id)        as espacio_libre,
       string_agg(s.name || ' [' || s.unit || ' ' || s.min_value || '-' || s.max_value || ']',
                  ' | ' order by s.created_at) as detalle
from public.exercises e
left join public.sensors s on s.exercise_id = e.id
where e.name = 'Protracción y Retracción Escapular'
group by e.id, e.name;


-- ---------------------------------------------------------------------
-- PASO 2 - Crear el sensor. Idempotente: repetirlo no duplica nada.
-- Solo se ejecuta si queda espacio; si el ejercicio ya tiene 3 sensores
-- el trigger abortara con un mensaje claro y no se perdera nada.
--
-- Rango 0-1 a proposito: 0 = manos no alineadas, 1 = alineadas.
-- El visor escribe in_range = true solo cuando vale 1, de modo que el
-- panel web pinta en rojo los segundos en que se perdio la alineacion.
-- Si un trigger de validacion de la base exige que in_range coincida con
-- min/max, desactivar "markMisalignedOutOfRange" en el componente Unity.
-- ---------------------------------------------------------------------
insert into public.sensors (exercise_id, name, body_zone, unit, min_value, max_value)
select e.id, 'Manos alineadas', 'Brazos', 'estado', 0, 1
from public.exercises e
where e.name = 'Protracción y Retracción Escapular'
  and not exists (select 1 from public.sensors s
                  where s.exercise_id = e.id
                    and lower(s.name) = 'manos alineadas');


-- ---------------------------------------------------------------------
-- PASO 3 - Verificacion. Deben aparecer los tres sensores del ejercicio.
-- ---------------------------------------------------------------------
select s.name, s.unit, s.min_value, s.max_value, s.body_zone
from public.sensors s
join public.exercises e on e.id = s.exercise_id
where e.name = 'Protracción y Retracción Escapular'
order by s.created_at;


-- ---------------------------------------------------------------------
-- CONSULTA DE CRUCE - la que justifica todo esto.
-- Une, segundo a segundo, la distancia medida por la Raspberry con el
-- estado de alineacion que grabo el visor. Si la columna "alineadas"
-- sale NULL de forma masiva, los relojes de los dos equipos no estan
-- sincronizados: revisar NTP en la Raspberry antes de hacer graficos.
-- ---------------------------------------------------------------------
-- select date_trunc('second', d.recorded_at) as segundo,
--        d.value  as distancia_cm,
--        a.value  as alineadas
-- from public.sensor_readings d
-- join public.sensors sd on sd.id = d.sensor_id and sd.unit = 'cm'
-- left join public.sensor_readings a
--        on a.session_id = d.session_id
--       and date_trunc('second', a.recorded_at) = date_trunc('second', d.recorded_at)
-- left join public.sensors sa
--        on sa.id = a.sensor_id and lower(sa.name) = 'manos alineadas'
-- where d.session_id = 'UUID-DE-LA-SESION'
-- order by segundo;
