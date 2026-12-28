const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const root = path.join(__dirname, '../src/app');
const cache = new Map();
function load(relative) {
  const file = path.resolve(root, relative);
  if (cache.has(file)) return cache.get(file);
  const exports = {}; cache.set(file, exports);
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, experimentalDecorators: true,
  }}).outputText;
  new Function('require', 'exports', code)(name => {
    if (name === '@angular/core') return { Component: () => t => t, Injectable: () => t => t, Input: () => () => {}, Output: () => () => {}, EventEmitter: class { emit() {} } };
    if (name === 'jspdf') return require('jspdf');
    if (name === 'rxjs') return require('rxjs');
    if (name === 'ionicons') return { addIcons() {} };
    if (name.startsWith('.')) return load(path.relative(root, path.resolve(path.dirname(file), name + '.ts')));
    return {};
  }, exports);
  return exports;
}
const { RehabDataService } = load('services/rehab-data.service.ts');
const t = Date.parse('2026-11-27T12:00:00Z');
const dbrow = (id, session, exercise, value=20) => ({id,session_id:session,exercise_id:exercise,sensor_id:'ultra',value,unit:'cm',in_range:true,capture_validated:true,recorded_at:new Date(t+id*1000).toISOString()});
function clientFor(table, options={}) {
 const calls=[];
 const data=[...Array.from({length:1201},(_,i)=>dbrow(i+1,'quad-session','quad-exercise')),dbrow(9000,'different-session','quad-exercise',999)];
 return {calls, rpc:async(name,args)=>{
   assert.equal(name,'tabla_lecturas_sesion');assert.deepEqual(args,{p_session_id:'quad-session'});
   return options.rpcError ? {data:null,error:options.rpcError}:{data:table,error:null};
 },from(name){
   calls.push(name);assert.equal(name,table);
   let fields,ascending=true,lower=0,upper=Infinity;const filters=[];
   return {select(s){fields=s;return this},eq(k,v){assert.equal(k,'session_id');assert.equal(v,'quad-session');filters.push(r=>r[k]===v);return this},
    gt(k,v){lower=v;return this},lte(k,v){upper=v;return this},order(k,o){ascending=o.ascending;return this},async limit(n){
      const rows=data.filter(r=>filters.every(f=>f(r))&&r.id>lower&&r.id<=upper).sort((a,b)=>ascending?a.id-b.id:b.id-a.id).slice(0,Math.min(n,200));
      if(options.truncated&&lower>0) return {data:[],error:null};
      return {data:fields==='id'?rows.map(r=>({id:r.id})):rows,error:null};
    }};
 }};
}
(async()=>{
 for(const table of ['protraccion_sensor_readings','estabilizacion_sensor_readings','rotacion_externa_sensor_readings']){
   const client=clientFor(table), service=new RehabDataService({client},{});
   const rows=await service.obtenerLecturasSesion('quad-session',true);
   assert.equal(rows.length,1201);assert.ok(rows.every(r=>r.sesionId==='quad-session'&&r.valor===20));
   assert.equal(client.calls.length,8);assert.ok(!client.calls.includes('sensor_readings'));
 }
 for(const route of ['sensor_readings','quad_samples',null,'malicious_table']){
   const client=clientFor(route);
   await assert.rejects(()=>new RehabDataService({client},{}).obtenerLecturasSesion('quad-session',true),/tabla de distancia válida/);
   assert.equal(client.calls.length,0);
 }
 for(const error of [{code:'PGRST202'},{code:'42501'}]){
   const client=clientFor('estabilizacion_sensor_readings',{rpcError:error});
   await assert.rejects(()=>new RehabDataService({client},{}).obtenerLecturasSesion('quad-session',true));
   assert.equal(client.calls.length,0);
 }
 await assert.rejects(()=>new RehabDataService({client:clientFor('estabilizacion_sensor_readings',{truncated:true})},{}).obtenerLecturasSesion('quad-session',true),/todas las lecturas/);
 const {crearReporteEstabilizacion}=load('services/reporte-estabilizacion.ts');
 const {resumirApoyoAnterior}=load('shared/estabilizacion/estabilizacion.ts');
 const posture={disponible:true,eventos:[],aviso:''};
 const ultra=(id,valor,patch={})=>({id,sesionId:'quad-session',ejercicioId:'quad-exercise',sensorId:'ultra',valor,unidad:'cm',enRango:null,capturaValidada:true,registradaEn:new Date(t+id*1000).toISOString(),...patch});
 const samples=[1,2,3,4,5,6].map(id=>({id,session_id:'quad-session',exercise_id:'quad-exercise',client_sample_id:'sample-'+id,acquisition_run_id:'run',cycle_id:'cycle',sample_sequence:id,recorded_at:new Date(t+id*1000).toISOString(),received_at:new Date(t+id*1000+100).toISOString(),sample_kind:'periodic',protocol_phase:'trabajo',series_index:1,exercise_phase:'Lifting',arm_side:id<4?'left':'right',angle_source:'hand_tracking',simulated:false,arm_tracked:true,elevation_degrees:id*10,support_tracked:true,posture_correct:id!==3,head_drift_m:0,face_lift_degrees:10,reps_left:id<4?1:2,reps_right:id<4?0:1}));
 const datos={paciente:'Paciente de prueba (datos ficticios)',ejercicio:'Estabilización escapular',sesion:{id:'quad-session',ejercicioId:'quad-exercise',iniciadaEn:new Date(t).toISOString(),estado:'completada'},periodo:'Prueba de separación v15',asignadas:10,completadas:2,estabilizacion:{sesionId:'quad-session',ejercicioId:'quad-exercise',fuente:'hand_tracking',registro:{disponible:true,muestras:samples,aviso:''},registroPostura:posture,apoyoAnterior:resumirApoyoAnterior([],[]),distancia:{estado:'listo',sesionId:'quad-session',ejercicioId:'quad-exercise',nombre:'Ultrasónico de prueba',sensorId:'ultra',registroPostura:posture,lecturas:[ultra(1,20),ultra(2,25),ultra(4,23),ultra(9,24,{capturaValidada:null}),ultra(10,40,{capturaValidada:false}),ultra(11,999,{sesionId:'other'}),ultra(12,888,{ejercicioId:'other'}),ultra(13,777,{sensorId:'other'})]}}};
 const doc=crearReporteEstabilizacion(datos), pdf=doc.output();
 assert.ok(pdf.includes('25 cm'));assert.ok(pdf.includes('20 cm'));assert.ok(pdf.includes('5 cm'));
 for(const value of ['999 cm','888 cm','777 cm','40 cm']) assert.ok(!pdf.includes(value));
 assert.ok(pdf.includes('sin evaluaci'));assert.ok(pdf.includes('hist'));assert.ok(doc.getNumberOfPages()>=2);
 if(process.env.REHAB_QA_PDF) fs.writeFileSync(process.env.REHAB_QA_PDF,Buffer.from(doc.output('arraybuffer')));
 datos.estabilizacion.distancia.ejercicioId='other';
 assert.throws(()=>crearReporteEstabilizacion(datos),/no corresponden/);
 console.log('PASS v15: tres rutas de tabla, 1201 muestras paginadas, filtro por sesión, errores sin fallback, PDF VR + ultrasónico aislado por sesión/ejercicio/sensor.');
})().catch(e=>{console.error(e);process.exitCode=1;});
