const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const root=path.join(__dirname,'../src/app'),cache=new Map();
let platform='android',saveResult={cancelled:false},saved;
const native={save:async value=>{saved=value;return saveResult;}};
function load(file){file=path.resolve(root,file);if(cache.has(file))return cache.get(file);const exports={};cache.set(file,exports);
 const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,experimentalDecorators:true}}).outputText;
 new Function('require','exports',code)(name=>{
  if(name==='@angular/core')return {Component:()=>t=>t,Injectable:()=>t=>t,Input:()=>()=>{},Output:()=>()=>{},EventEmitter:class{emit(){}}};
  if(name==='@capacitor/core')return{Capacitor:{getPlatform:()=>platform},registerPlugin:()=>native};
  if(name==='jspdf')return require('jspdf');
  if(name.startsWith('.'))return load(path.relative(root,path.resolve(path.dirname(file),name+'.ts')));
  return{};
 },exports);return exports;
}


const {saludo}=load('shared/saludo.ts');
assert.equal(saludo('Ana','femenino'),'Bienvenida Ana');
assert.equal(saludo('Lucas','masculino'),'Bienvenido Lucas');
assert.equal(saludo('Alex',null),'Hola Alex');
assert.equal(saludo('Ana','femenino',true),'Bienvenida Ana');
assert.equal(saludo('Lucas','masculino',true),'Bienvenido Lucas');
assert.equal(saludo(null,null,true),'Hola');
const {HomePacientePage}=load('pages/home-paciente/home-paciente.page.ts');
const patient=new HomePacientePage({});
patient.paciente={nombre:'Paciente de prueba',genero:'femenino'};
assert.equal(patient.saludoPaciente,'Bienvenida Paciente de prueba');
const {HomeMedicoPage}=load('pages/home-medico/home-medico.page.ts');
const doctor=Object.create(HomeMedicoPage.prototype);
doctor.medico={fullName:'Profesional de prueba',genero:'masculino',role:'kinesiologo'};
assert.equal(doctor.saludoMedico,'Bienvenido Profesional de prueba');
doctor.medico.genero='femenino';assert.equal(doctor.saludoMedico,'Bienvenida Profesional de prueba');
doctor.medico.genero=null;assert.equal(doctor.saludoMedico,'Hola Profesional de prueba');
const {ProgresoPacientePage}=load('pages/progreso-paciente/progreso-paciente.page.ts');
const progress=new ProgresoPacientePage({});
const a={series:2,repeticiones:6,duracion:4,descanso:15,sesionesAsignadas:2,sesionesCompletadas:1,fechaInicio:'2026-10-24'};
const b={...a,series:3,sesionesAsignadas:4};
progress.asignaciones=[a,b];
assert.equal(progress.sesionesPlanificadas,6);
progress.asignaciones=[a,{...b,sesionesAsignadas:3}];assert.equal(progress.sesionesPlanificadas,5);
assert.equal(progress.tiempoTrabajo(a),48);assert.equal(progress.tiempoDescanso(a),15);
assert.equal(progress.tiempoTexto(progress.tiempoTrabajo(a)+progress.tiempoDescanso(a)),'1 min 3 s');
assert.equal(progress.tiempoDescanso({...a,series:1}),0);
assert.equal(progress.tiempoTrabajo(b)+progress.tiempoDescanso(b),102);
assert.equal(progress.tiempoTexto(NaN),'Sin definir');
assert.equal(progress.fechaInicio({...a,fechaInicio:''}),'Sin fecha definida');
console.log('PASS v6: saludos según perfil y alternativa neutral; total de sesiones variable; duración de series y descansos sin descanso final; metas sin fecha.');
