import {PGlite} from '@electric-sql/pglite';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const db=new PGlite();
const read=p=>fs.readFileSync(new URL(p,import.meta.url),'utf8');
const schema=p=>read('../app-vr-iot-supabase/supabase/'+p);
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
await db.exec(`CREATE ROLE authenticated;CREATE ROLE anon;CREATE SCHEMA auth;
CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,raw_user_meta_data jsonb DEFAULT '{}');
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
GRANT USAGE ON SCHEMA public,auth TO authenticated,anon;GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated,anon;`);
for(const f of ['01_srd_schema_original.sql','02_ionic_extension.sql','06_individual_patient_treatments.sql','09_cancelar_sesion_propia.sql'])
 await db.exec(schema(f).replace(/create extension if not exists "pgcrypto";/ig,''));
await db.exec(read('../supabase/prerrequisitos/10_raspberry_ingesta.sql'));
await db.exec('GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA public TO authenticated;GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;');
await db.exec(schema('11_control_vr_series.sql'));
// SQL12 exige también la función de gamificación existente en la instalación real.
// Para estas pruebas de aislamiento no se invocan pulsos ni gamificación.
const p=id(1),other=id(2),k=id(3),stranger=id(4),admin=id(9);
const es=[id(11),id(12),id(13)],sessions=[id(21),id(22),id(23)],sensors=[id(31),id(32),id(33)];
const names=['Protracción y Retracción Escapular','Estabilización escapular','Rotación externa - Manguito rotador'];
await db.exec(`INSERT INTO auth.users VALUES('${admin}','admin@example.invalid','{"role":"admin"}');SELECT set_config('request.jwt.claim.sub','${admin}',false);
INSERT INTO auth.users(id,email) VALUES('${p}','p@example.invalid'),('${other}','other@example.invalid'),('${k}','k@example.invalid'),('${stranger}','stranger@example.invalid');
UPDATE profiles SET role='kinesiologo' WHERE id IN ('${k}','${stranger}');`);
for(let i=0;i<3;i++){
 await db.query('INSERT INTO exercises(id,name) VALUES($1,$2)',[es[i],names[i]]);
 await db.query("INSERT INTO sensors(id,exercise_id,name,body_zone,min_value,max_value,unit) VALUES($1,$2,'Sensor de prueba','Montaje ficticio',1,100,'cm')",[sensors[i],es[i]]);
 await db.query("INSERT INTO sessions(id,patient_id,exercise_id,kinesiologo_id,started_at) VALUES($1,$2,$3,$4,clock_timestamp()-interval '10 minutes')",[sessions[i],p,es[i],k]);
}
await db.query("INSERT INTO sensor_readings(session_id,exercise_id,sensor_id,value,unit) VALUES($1,$2,$3,12,'cm')",[sessions[0],es[0],sensors[0]]);
const migration=read('../supabase/16_lecturas_separadas_por_ejercicio.sql');await db.exec(migration);await db.exec(migration);
const tables=['protraccion_sensor_readings','estabilizacion_sensor_readings','rotacion_externa_sensor_readings'];
const count=async table=>Number((await db.query('select count(*) as n from '+table)).rows[0].n);
assert.equal(await count(tables[0]),1);assert.equal(await count(tables[1]),0);assert.equal(await count(tables[2]),0);
async function user(uid,sql,args=[]){await db.exec(`SET ROLE authenticated;SELECT set_config('request.jwt.claim.sub','${uid}',false);`);try{return await db.query(sql,args);}finally{await db.exec('RESET ROLE');}}
let seq=0;
const reading=i=>({client_reading_id:id(100+seq),session_id:sessions[i],sensor_id:sensors[i],value:20+i,recorded_at:new Date(Date.now()-10000).toISOString(),timestamp_source:'raspberry_serial_receive',acquisition_run_id:id(90),sample_sequence:seq++});
const send=(uid,row)=>user(uid,'select registrar_lectura_raspberry($1::jsonb) as id',[JSON.stringify(row)]);
for(let i=0;i<3;i++){
 const row=reading(i);const saved=(await send(p,row)).rows[0].id;assert.equal((await send(p,row)).rows[0].id,saved);
 assert.equal((await user(p,'select tabla_lecturas_sesion($1) as t',[sessions[i]])).rows[0].t,tables[i]);
 const rows=(await user(p,'select * from '+tables[i])).rows;assert.ok(rows.every(r=>r.exercise_id===es[i]&&r.session_id===sessions[i]));
 assert.equal((await user(k,'select * from '+tables[i])).rows.length,rows.length);
 assert.equal((await user(other,'select * from '+tables[i])).rows.length,0);
 assert.equal((await user(stranger,'select * from '+tables[i])).rows.length,0);
 await assert.rejects(()=>user(p,'insert into '+tables[i]+'(id) values(99999)'),/permission denied/);
}
assert.deepEqual(await Promise.all(tables.map(count)),[2,1,1]);
await assert.rejects(()=>send(p,{...reading(1),sensor_id:sensors[0]}),/no pertenece/);
await assert.rejects(()=>send(other,reading(1)),/no existe|no tiene acceso/);
await assert.rejects(()=>user(other,'select tabla_lecturas_sesion($1)',[sessions[0]]),/no disponible/);
// Ni una escritura administrativa directa puede cruzar el ejercicio de una tabla.
const physical=(await db.query('select * from estabilizacion_sensor_readings limit 1')).rows[0];
await assert.rejects(()=>db.query('update estabilizacion_sensor_readings set exercise_id=$1 where id=$2',[es[0],physical.id]),/check constraint/);
await assert.rejects(()=>db.query('update estabilizacion_sensor_readings set session_id=$1 where id=$2',[sessions[0],physical.id]),/foreign key/);
await assert.rejects(()=>db.query('update estabilizacion_sensor_readings set sensor_id=$1 where id=$2',[sensors[0],physical.id]),/foreign key/);
// Revalidación tardía por ventana VR: el trigger del protocolo actualiza la copia.
await db.query('INSERT INTO session_protocol(session_id,series,repetitions,repetition_seconds,rest_seconds,device_id) VALUES($1,1,1,10,0,$2)',[sessions[1],id(80)]);
const timed=reading(1);const rid=(await send(p,timed)).rows[0].id;
assert.equal((await db.query('select capture_validated from estabilizacion_sensor_readings where id=$1',[rid])).rows[0].capture_validated,false);
await db.query("INSERT INTO vr_capture_windows(session_id,started_at,ended_at) VALUES($1,$2::timestamptz-interval '1 second',$2::timestamptz+interval '1 second')",[sessions[1],timed.recorded_at]);
await db.query('UPDATE sensor_readings SET capture_validated=true WHERE id=$1',[rid]);
assert.equal((await db.query('select capture_validated from estabilizacion_sensor_readings where id=$1',[rid])).rows[0].capture_validated,true);
await db.exec(migration);assert.equal(await count(tables[1]),2);
// Las lecturas lógicas antiguas no se copian como distancias.
await db.query("INSERT INTO sensors(id,exercise_id,name,body_zone,min_value,max_value,unit) VALUES($1,$2,'Apoyo correcto','Mano',0,1,'estado')",[id(40),es[1]]);
await db.query("INSERT INTO sensor_readings(session_id,exercise_id,sensor_id,value,unit) VALUES($1,$2,$3,1,'estado')",[sessions[1],es[1],id(40)]);
assert.equal(await count(tables[1]),2);
console.log('PASS SQL16: tres tablas, copia histórica, aislamiento de sesión/ejercicio/paciente, RLS, claves compuestas, reintentos, validación VR tardía y exclusión del registro lógico.');
await db.exec(read('../supabase/17_verificar_separacion.sql'));
const template=read('../supabase/18_registrar_sensor_estabilizacion_PLANTILLA.sql');
await assert.rejects(()=>db.exec(template),/completa body_zone/);
await db.exec('ROLLBACK');
const configured=template.replace('v_body_zone text := null;', "v_body_zone text := 'Montaje ficticio para prueba';")
 .replace('v_min_cm numeric := null;', 'v_min_cm numeric := 1;').replace('v_max_cm numeric := null;', 'v_max_cm numeric := 100;');
await db.exec(configured);await db.exec(configured);
assert.equal((await db.query("select count(*)::int as n from sensors where exercise_id=$1",[es[1]])).rows[0].n,3);
console.log('PASS SQL17/18: diagnóstico, plantilla detenida sin parámetros e inserción idempotente con valores ficticios.');
// El nuevo ejercicio tiene UUID independiente: la rotación previa no se reetiqueta.
const sql19=read('../supabase/19_elevacion_frontal_solo_vr.sql');
await db.exec(sql19);await db.exec(sql19);
const vr=(await db.query("select * from vr_only_exercises where exercise_kind='elevacion_frontal'")).rows[0];
assert.ok(vr.exercise_id && !es.includes(vr.exercise_id));
assert.equal((await db.query('select active from exercises where id=$1',[vr.exercise_id])).rows[0].active,false);
assert.equal((await db.query('select active from exercises where id=$1',[es[2]])).rows[0].active,false);
assert.equal((await db.query('select exercise_id from sessions where id=$1',[sessions[2]])).rows[0].exercise_id,es[2]);
assert.equal(await count(tables[2]),1);
assert.equal((await db.query('select * from exercise_data_routes where exercise_id=$1',[vr.exercise_id])).rows.length,0);
await assert.rejects(()=>db.query("insert into sensors(exercise_id,name,body_zone,min_value,max_value,unit) values($1,'No permitido','Prueba',1,100,'cm')",[vr.exercise_id]),/solo VR/);
await assert.rejects(()=>db.query('update sensor_readings set exercise_id=$1 where id=$2',[vr.exercise_id,physical.id]),/solo VR/);
await assert.rejects(()=>user(p,"insert into vr_only_exercises(exercise_id,exercise_kind) values($1,'elevacion_frontal')",[es[0]]),/permission denied/);
// El cambio no bloquea reintentos ni modifica lecturas anteriores de los ejercicios 1/2.
await send(p,reading(0));await send(p,reading(1));
// SQL16 ya no depende del nombre antiguo para poder instalarse o repetirse.
await db.query("update exercises set name='Nombre histórico anterior' where id=$1",[es[2]]);
await db.exec(migration);
assert.equal((await db.query('select count(*)::int as n from vr_only_exercises')).rows[0].n,1);
console.log('PASS SQL19: catálogo independiente e idempotente, histórico conservado, sensores/Raspberry bloqueados en elevación frontal y captura 1/2 intacta.');
await db.close();
