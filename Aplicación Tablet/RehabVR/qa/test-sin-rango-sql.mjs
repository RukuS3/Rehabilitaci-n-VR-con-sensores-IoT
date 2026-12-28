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
 if(i!==1) await db.query("INSERT INTO sensors(id,exercise_id,name,body_zone,min_value,max_value,unit) VALUES($1,$2,'Sensor de prueba','Montaje ficticio',1,100,'cm')",[sensors[i],es[i]]);
 await db.query("INSERT INTO sessions(id,patient_id,exercise_id,kinesiologo_id,started_at) VALUES($1,$2,$3,$4,clock_timestamp()-interval '10 minutes')",[sessions[i],p,es[i],k]);
}
await db.exec(read('../supabase/16_lecturas_separadas_por_ejercicio.sql'));
const sql20=read('../supabase/20_ultrasonico_antebrazo_sin_limites.sql');
await db.exec(sql20);await db.exec(sql20);
const result=await db.query('select * from sensors where exercise_id=$1',[es[1]]);
assert.equal(result.rows.length,1);const ultra=result.rows[0];
assert.equal(ultra.body_zone,'Antebrazo');assert.equal(ultra.unit,'cm');
assert.equal(ultra.min_value,null);assert.equal(ultra.max_value,null);
const original=(await db.query('select * from sensors where id=$1',[sensors[0]])).rows[0];
assert.equal(Number(original.min_value),1);assert.equal(Number(original.max_value),100);
async function user(uid,sql,args=[]){await db.exec(`SET ROLE authenticated;SELECT set_config('request.jwt.claim.sub','${uid}',false);`);try{return await db.query(sql,args);}finally{await db.exec('RESET ROLE');}}
let seq=1;
const row=(value=20,session=sessions[1],sensor=ultra.id)=>({client_reading_id:id(100+seq),session_id:session,sensor_id:sensor,value,recorded_at:new Date(Date.now()-1000).toISOString(),timestamp_source:'raspberry_serial_receive',acquisition_run_id:id(90),sample_sequence:seq++,in_range:true});
const send=async(uid,data)=>(await user(uid,'select registrar_lectura_raspberry($1::jsonb) as id',[JSON.stringify(data)])).rows[0].id;
const pending=row();const saved=await send(p,pending);assert.equal(await send(p,pending),saved);
let source=(await db.query('select * from sensor_readings where id=$1',[saved])).rows[0];
let separated=(await db.query('select * from estabilizacion_sensor_readings where id=$1',[saved])).rows[0];
assert.equal(source.in_range,null);assert.equal(separated.in_range,null);assert.equal(Number(source.value),20);
assert.equal((await user(other,'select * from estabilizacion_sensor_readings')).rows.length,0);
await assert.rejects(()=>send(other,row()),/no existe|no tiene acceso/);
await assert.rejects(()=>send(p,row(20,sessions[0],ultra.id)),/no pertenece/);
await assert.rejects(()=>db.query('update sensors set min_value=1 where id=$1',[ultra.id]),/check constraint/);
await assert.rejects(()=>db.query("update sensors set unit='grados' where id=$1",[ultra.id]),/check constraint/);
await db.query('update sensors set min_value=10,max_value=30 where id=$1',[ultra.id]);
const inside=await send(p,row(20)),outside=await send(p,row(40));
assert.equal((await db.query('select in_range from sensor_readings where id=$1',[inside])).rows[0].in_range,true);
assert.equal((await db.query('select in_range from sensor_readings where id=$1',[outside])).rows[0].in_range,false);
await db.query('update sensor_readings set capture_validated=true,in_range=true where id=$1',[saved]);
assert.equal((await db.query('select in_range from sensor_readings where id=$1',[saved])).rows[0].in_range,null);
assert.equal((await db.query('select in_range from estabilizacion_sensor_readings where id=$1',[saved])).rows[0].in_range,null);
await db.exec(sql20);
assert.equal(Number((await db.query('select min_value from sensors where id=$1',[ultra.id])).rows[0].min_value),10);
const first=await send(p,row(101,sessions[0],sensors[0]));
assert.equal((await db.query('select in_range from protraccion_sensor_readings where id=$1',[first])).rows[0].in_range,false);
// Un sensor ambiguo no se elige ni se sobrescribe.
await db.query("insert into sensors(exercise_id,name,body_zone,min_value,max_value,unit) values($1,'Segundo sensor ficticio','Prueba',1,50,'cm')",[es[1]]);
await assert.rejects(()=>db.exec(sql20),/varios sensores cm/);await db.exec('ROLLBACK');
assert.equal(Number((await db.query('select count(*) as n from sensors where exercise_id=$1',[es[1]])).rows[0].n),2);
await db.exec(read('../supabase/19_elevacion_frontal_solo_vr.sql'));
const vr=(await db.query('select exercise_id from vr_only_exercises')).rows[0].exercise_id;
await assert.rejects(()=>db.query("insert into sensors(exercise_id,name,body_zone,unit) values($1,'No permitido','Brazo','cm')",[vr]),/solo VR/);
console.log('PASS SQL20: sensor Antebrazo sin límites; RPC real + tabla separada conservan NULL; idempotencia, RLS, rangos posteriores, historial no reclasificado y ejercicio 1 intacto.');
await db.close();
