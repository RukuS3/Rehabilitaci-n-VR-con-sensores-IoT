-- SOLO LECTURA. Una única fila JSON; copiar el resultado completo.
WITH comprobacion AS (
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
SELECT signature, CASE WHEN to_regprocedure(signature) IS NULL THEN 'FALTA' ELSE 'OK' END
FROM (VALUES ('public.can_manage_assigned_patient(uuid)'),
 ('public.cancelar_sesion_vr_propia(uuid)'),
 ('public.registrar_lectura_raspberry(jsonb)'),
 ('public.iniciar_sesion_vr(uuid)'),
 ('public.vr_pulso(uuid,uuid,boolean)'),
 ('public.estado_captura_vr(uuid)'),
 ('public.validate_sensor_reading()')) AS f(signature)

)
SELECT jsonb_build_object(
 'faltantes',coalesce((SELECT jsonb_agg(requisito ORDER BY requisito) FROM comprobacion WHERE estado='FALTA'),'[]'::jsonb),
 'columnas_y_funciones_revisadas',(SELECT count(*) FROM comprobacion),
 'politicas_sesiones',coalesce((SELECT jsonb_agg(jsonb_build_object('nombre',policyname,'tipo',permissive,'operacion',cmd,'usando',qual,'verificacion',with_check))
   FROM pg_policies WHERE schemaname='public' AND tablename='sessions'),'[]'::jsonb),
 'triggers_sesiones',coalesce((SELECT jsonb_agg(jsonb_build_object('nombre',tgname,'habilitado',tgenabled,'definicion',pg_get_triggerdef(oid)))
   FROM pg_trigger WHERE tgrelid=to_regclass('public.sessions') AND NOT tgisinternal),'[]'::jsonb),
 'recompensas_instaladas',to_regclass('public.patient_rewards') IS NOT NULL,
 'correccion_12_presente',to_regprocedure('public.cancelar_sesion_vr(uuid)') IS NOT NULL
) AS diagnostico;
