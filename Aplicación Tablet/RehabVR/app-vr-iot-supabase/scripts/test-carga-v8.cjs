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



(async()=>{
 const {HomePacientePage}=load('pages/home-paciente/home-paciente.page.ts');
 let resolvePatient,calls=0;
 const deferred=new Promise(resolve=>resolvePatient=resolve);
 const data={obtenerPacienteActual:()=>{calls++;return deferred},
  obtenerAsignacionesPaciente:async()=>[],obtenerSesionesPaciente:async()=>[]};
 const page=new HomePacientePage(data);
 page.ionViewWillEnter();
 assert.equal(page.cargando,true);
 page.ionViewWillEnter();assert.equal(calls,1);
 resolvePatient({id:'p1',nombre:'Ana',genero:'femenino'});
 await new Promise(setImmediate);
 assert.equal(page.cargando,false);assert.equal(page.errorCarga,'');assert.equal(page.saludoPaciente,'Bienvenida Ana');
 data.obtenerPacienteActual=async()=>{throw Error('Sin conexión')};
 const old=console.error;console.error=()=>{};
 await page.cargarDatos();console.error=old;
 assert.equal(page.cargando,false);assert.equal(page.errorCarga,'Sin conexión');
 data.obtenerPacienteActual=async()=>({id:'p1',nombre:'Ana'});
 await page.cargarDatos();assert.equal(page.errorCarga,'');
 const {PerfilPacientePage}=load('pages/perfil-paciente/perfil-paciente.page.ts');
 const profile=new PerfilPacientePage({}, {}, {}, {eliminarAsignacionPaciente:async()=>{throw Error('Sin permiso')}});
 profile.paciente={id:'p1'};profile.asignaciones=[{id:'a1'}];
 profile.asignacionAEliminar='a1';profile.mostrarConfirmacionEliminar=true;
 console.error=()=>{};await profile.confirmarEliminacion();console.error=old;
 assert.equal(profile.asignaciones.length,1);assert.equal(profile.mostrarConfirmacionEliminar,true);
 assert.equal(profile.eliminandoAsignacion,false);assert.equal(profile.errorEliminacion,'Sin permiso');
 profile.rehabDataService.eliminarAsignacionPaciente=async(...args)=>assert.deepEqual(args,['a1','p1']);
 await profile.confirmarEliminacion();assert.equal(profile.asignaciones.length,0);assert.equal(profile.mostrarConfirmacionEliminar,false);
 console.log('PASS v8: carga real sin peticiones duplicadas, error/reintento, saludo con nombre, eliminación confirmada y conservación de vista ante fallo.');
})().catch(e=>{console.error(e);process.exitCode=1});
