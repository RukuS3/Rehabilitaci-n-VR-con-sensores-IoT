-- Consulta de solo lectura, después de SQL 21.
SELECT e.exercise_id,x.name,e.enabled_from FROM public.scaption_exercises e JOIN public.exercises x ON x.id=e.exercise_id;
SELECT session_id,exercise_id,count(*) AS muestras,min(recorded_at) AS primera,max(recorded_at) AS ultima,
 count(*) FILTER(WHERE sample_kind='repetition') AS eventos_repeticion
 FROM public.scaption_samples GROUP BY session_id,exercise_id ORDER BY ultima DESC;
SELECT * FROM public.scaption_samples ORDER BY id DESC LIMIT 20;
