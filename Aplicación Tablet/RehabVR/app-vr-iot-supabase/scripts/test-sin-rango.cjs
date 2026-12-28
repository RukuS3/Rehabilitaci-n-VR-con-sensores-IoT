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
const {RehabDataService}=load('services/rehab-data.service.ts');
const {SensoresIotPage}=load('pages/sensores-iot/sensores-iot.page.ts');
const {resumirDistancia}=load('shared/lecturas-distancia/distancia.ts');
(async()=>{
 const row={id:1,session_id:'s',exercise_id:'e',sensor_id:'ultra',value:22,unit:'cm',in_range:null,capture_validated:true,recorded_at:'2026-11-27T12:00:00Z'};
 const service=new RehabDataService({client:{}},{});
 const sample=service.mapearLectura(row);
 assert.equal(sample.enRango,null);assert.equal(service.mapearLectura({...row,in_range:false}).enRango,false);
 assert.equal(service.mapearLectura({...row,in_range:true}).enRango,true);
 const points=[sample,{...sample,id:2,valor:30,registradaEn:'2026-11-27T12:00:01Z'}];
 assert.equal(resumirDistancia(points,'ultra').minimo,22);assert.equal(resumirDistancia(points,'ultra').recorrido,8);
 const page=new SensoresIotPage({});
 const paciente={id:'p',nombre:'Prueba ficticia'},sesiones=[{rom:0,precision:100,simetria:100,errores:0,estado:'Completada'}];
 let card=page.crearSensorPaciente(paciente,sesiones,points);
 assert.equal(card.estado,'connected');assert.ok(card.mensaje.includes('sin evaluación de rango'));
 card=page.crearSensorPaciente(paciente,sesiones,[{...sample,enRango:false}]);
 assert.equal(card.estado,'warning');assert.ok(card.mensaje.includes('fuera del rango'));
 const catalog=new RehabDataService({client:{from(){return{select(){return this},eq(){return this},async order(){return{data:[{id:'ultra',exercise_id:'e',name:'Ultrasónico',body_zone:'Antebrazo',unit:'cm',min_value:null,max_value:null}],error:null}}}}}},{});
 const sensors=await catalog.obtenerSensoresEjercicio('e');assert.equal(sensors[0].minimo,null);assert.equal(sensors[0].maximo,null);
 let payload;
 const writes=new RehabDataService({client:{from(){let inserted=false;return{select(){return this},eq(){return this},insert(p){payload=p;inserted=true;return this},async single(){return{data:inserted?{...row,...payload}:{id:'ultra',exercise_id:'e',min_value:null,max_value:null,unit:'cm'},error:null}}}}}},{});
 await writes.registrarLecturaSensor('s','e','ultra',22);assert.equal(payload.in_range,null);
 console.log('PASS v17: NULL preservado en catálogo/lectura/escritura, distancia graficada, ausencia de rango sin falsa alerta y false real conservado.');
})().catch(e=>{console.error(e);process.exitCode=1;});
