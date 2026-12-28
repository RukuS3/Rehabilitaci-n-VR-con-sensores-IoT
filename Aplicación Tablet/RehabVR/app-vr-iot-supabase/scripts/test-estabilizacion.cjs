const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const root = path.join(__dirname, '../src/app');
const cache = new Map();
function load(file) {
  file = path.resolve(root, file);
  if (cache.has(file)) return cache.get(file);
  const exports = {}; cache.set(file, exports);
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,experimentalDecorators:true}}).outputText;
  new Function('require','exports',code)(name => {
    if (name === '@angular/core') return {Injectable:()=>t=>t};
    if (name === 'jspdf') return require('jspdf');
    if (name.startsWith('.')) return load(path.relative(root,path.resolve(path.dirname(file),name+'.ts')));
    return {};
  },exports);
  return exports;
}
const {resumirEstabilizacion,validarMuestra,esEstabilizacion,resumirApoyoAnterior} = load('shared/estabilizacion/estabilizacion.ts');
const t = Date.parse('2026-11-26T16:00:00Z');
const sample = (id, patch={}) => ({id,session_id:'session',exercise_id:'exercise',client_sample_id:'sample-'+id,
 acquisition_run_id:'run',cycle_id:'cycle',sample_sequence:id,recorded_at:new Date(t+id*1000).toISOString(),
 received_at:new Date(t+id*1000+500).toISOString(),sample_kind:'periodic',protocol_phase:'trabajo',series_index:1,
 exercise_phase:'Lifting',arm_side:'left',angle_source:'hand_tracking',simulated:false,arm_tracked:true,elevation_degrees:30,
 support_tracked:true,posture_correct:true,head_drift_m:0,face_lift_degrees:10,reps_left:0,reps_right:0,...patch});
const rows=[sample(1,{elevation_degrees:0}),sample(2,{elevation_degrees:60,reps_left:1}),
 sample(3,{arm_tracked:false,elevation_degrees:null,support_tracked:false,posture_correct:null}),
 sample(4,{elevation_degrees:80,reps_left:2,posture_correct:false}),
 sample(5,{sample_kind:'repetition',elevation_degrees:90,reps_left:3}),
 sample(6,{arm_side:'right',elevation_degrees:45,reps_left:3,reps_right:1}),
 sample(7,{angle_source:'imu',elevation_degrees:100,reps_left:3,reps_right:1}),
 sample(8,{protocol_phase:'descanso',elevation_degrees:180,reps_left:99}),
 sample(9,{simulated:true,elevation_degrees:180,reps_left:99}),
 sample(10,{cycle_id:'cycle2',elevation_degrees:25,reps_left:1,reps_right:1}),
 sample(15,{cycle_id:'cycle2',elevation_degrees:50,reps_left:2,reps_right:2})];
rows.forEach(row=>validarMuestra(row,'session','exercise'));
const summary=resumirEstabilizacion([...rows,rows[1]]);
assert.equal(summary.repeticionesIzquierda,5); assert.equal(summary.repeticionesDerecha,3);
assert.equal(summary.muestras,8); assert.equal(summary.observadas,7); assert.equal(summary.correctas,6);
assert.equal(summary.simuladas,1); assert.equal(summary.fueraTrabajo,1);
assert.equal(summary.izquierda.minimo,0); assert.equal(summary.izquierda.maximo,90);
assert.equal(summary.derecha.maximo,45); assert.equal(summary.sinSeguimientoBrazo,1);
assert.equal(resumirEstabilizacion(rows,'imu').izquierda.maximo,100);
assert.equal(resumirEstabilizacion([]).apoyoPorcentaje,null);
assert.equal(resumirEstabilizacion([]).repeticionesIzquierda,null);
assert.equal(resumirEstabilizacion([sample(1,{arm_tracked:false,elevation_degrees:null})]).izquierda.maximo,null);
assert.ok(summary.izquierda.grafico.trazos.length >= 2);
assert.ok(summary.izquierda.grafico.marcas.length >= 2);
assert.throws(()=>resumirEstabilizacion([sample(1),sample(2,{session_id:'other'})]));
for (const patch of [{elevation_degrees:null},{elevation_degrees:NaN},{elevation_degrees:'0'},
 {arm_tracked:false,elevation_degrees:45},{reps_left:-1},{simulated:null},{angle_source:'unknown'},
 {exercise_id:'wrong'},{session_id:'wrong'},{support_tracked:false,posture_correct:false}])
 assert.throws(()=>validarMuestra(sample(1,patch),'session','exercise'));
for(const name of ['Estabilización escapular','CUADRUPEDIA','Cuatro apoyos']) assert.equal(esEstabilizacion(name),true);
assert.equal(esEstabilizacion('Rotación externa'),false);
assert.equal(esEstabilizacion('Protracción escapular'),false);
const legacy=resumirApoyoAnterior([{id:1,sensorId:'s',unidad:'estado',valor:1,registradaEn:new Date(t).toISOString()},
 {id:2,sensorId:'s',unidad:'estado',valor:0,registradaEn:new Date(t+1000).toISOString()},
 {id:3,sensorId:'s',unidad:'cm',valor:1,registradaEn:new Date(t+2000).toISOString()}],['s']);
assert.equal(legacy.puntos.length,2); assert.equal(legacy.correctas,1);

const {EstabilizacionDataService}=load('services/estabilizacion-data.service.ts');
function mockClient(data, options={}) {
 return {from(table) {
  assert.equal(table,'quad_samples'); const filters=[]; let fields,ascending,limit;
  return {select(s){fields=s;return this},eq(k,v){filters.push(r=>r[k]===v);return this},
   gt(k,v){filters.push(r=>r[k]>v);return this},lte(k,v){filters.push(r=>r[k]<=v);return this},
   order(k,o){ascending=o.ascending;return this},limit(n){limit=n;return this},
   then(resolve,reject) {
    if(options.error) return Promise.resolve({data:null,error:options.error}).then(resolve,reject);
    const sorted=data.filter(r=>filters.every(f=>f(r))).sort((a,b)=>ascending?a.id-b.id:b.id-a.id).slice(0,limit);
    return Promise.resolve({data:options.incomplete&&fields==='*'?[]:fields==='id'?sorted.map(r=>({id:r.id})):sorted,error:null}).then(resolve,reject);
   }};
 }};
}
(async()=>{
 const many=Array.from({length:1101},(_,i)=>sample(i+1));
 const service=new EstabilizacionDataService({client:mockClient([...many,sample(1200,{session_id:'other'})])});
 assert.equal((await service.obtenerRegistro('session','exercise')).muestras.length,1101);
 assert.equal((await new EstabilizacionDataService({client:mockClient([],{error:{code:'PGRST205'}})}).obtenerRegistro('session','exercise')).disponible,false);
 await assert.rejects(()=>new EstabilizacionDataService({client:mockClient([],{error:{code:'42501'}})}).obtenerRegistro('session','exercise'));
 await assert.rejects(()=>new EstabilizacionDataService({client:mockClient(many,{incomplete:true})}).obtenerRegistro('session','exercise'));
 const {crearReporteEstabilizacion}=load('services/reporte-estabilizacion.ts');
 const doc=crearReporteEstabilizacion({paciente:'Paciente de prueba',ejercicio:'Estabilización escapular',
  sesion:{id:'session',iniciadaEn:new Date(t).toISOString(),estado:'completada'},periodo:'Prueba local',asignadas:10,completadas:2,
  estabilizacion:{fuente:'hand_tracking',registro:{disponible:true,muestras:rows,aviso:''},registroPostura:{disponible:true,eventos:[],aviso:''},apoyoAnterior:legacy},tendenciaEstabilizacion:[]});
 const out=process.env.REHAB_QA_PDF;
 if(out) fs.writeFileSync(out,Buffer.from(doc.output('arraybuffer')));
 assert.ok(doc.getNumberOfPages() >= 2);
 console.log('PASS tablet: valores cero/ausentes, aislamiento, fuentes y brazos separados, conteo por ciclo, duplicados, simulación/descanso excluidos, cortes de gráfico, paginación completa, errores y PDF de estabilización.');
})().catch(e=>{console.error(e);process.exitCode=1;});
