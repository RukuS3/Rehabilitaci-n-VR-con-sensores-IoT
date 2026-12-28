const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const ts = require('typescript');
function page(folder, name) {
  const source = fs.readFileSync(path.join(__dirname, `../src/app/pages/${folder}/${folder}.page.ts`),'utf8');
  const code = ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,
    target:ts.ScriptTarget.ES2022,experimentalDecorators:true}}).outputText;
  const exports = {};
  new Function('require','exports',code)(name => name === '@angular/core'
    ? {Component:()=>target=>target} : {}, exports);
  return exports[name];
}
async function main() {
  const Profile = page('perfil-paciente','PerfilPacientePage');
  const Assign = page('asignar-ejercicio','AsignarEjercicioPage');
  const calls=[];
  const nav={navigateRoot:async(url,options)=>{calls.push({type:'root',url,options});return true},
    navigateBack:async(url,options)=>{calls.push({type:'back',url,options});return true}};
  const route={snapshot:{paramMap:{get:()=>null},queryParamMap:{get:key=>key==='id'?'p1':null}}};
  let assignments=[];
  const data={obtenerPacientes:async()=>[{id:'p1',nombre:'Paciente de prueba'}],
    obtenerAsignacionesPaciente:async()=>assignments,obtenerSesionesPaciente:async()=>[],
    crearAsignacion:async()=>{assignments=[{id:'a1',estado:'Activo',ejercicio:{nombre:'Base'}}]}};
  const profile=new Profile(route,{obtenerPerfilActual:async()=>({role:'kinesiologo'})},nav,data);
  const form=new Assign(route,nav,data);
  profile.ionViewWillEnter();
  await new Promise(setImmediate);
  assert.equal(profile.asignaciones.length,0);
  form.asignacion.pacienteId='p1';
  await form.volver();
  assert.equal(calls.at(-1).type,'back');
  assert.equal(calls.at(-1).options.queryParams.id,'p1');
  assert.equal(calls.at(-1).options.replaceUrl,true);
  await profile.volver();
  assert.equal(calls.at(-1).type,'root');
  assert.equal(calls.at(-1).url,'/home-medico');
  // Guardar regresa por la misma ruta de salida que cancelar.
  global.window={alert:()=>{}};
  Object.assign(form.asignacion,{ejercicioId:'e1',sesionesAsignadas:5,frecuencia:'Diaria',
    fechaInicio:'2026-09-14',series:2,repeticiones:5,duracion:15,descanso:0});
  await form.guardarAsignacion();
  assert.equal(calls.at(-1).type,'back');
  assert.equal(form.guardando,false);
  profile.ionViewWillEnter();
  await new Promise(setImmediate);
  assert.equal(profile.asignaciones.length,1);
  await profile.volver();
  assert.equal(calls.at(-1).url,'/home-medico');
  // Acceso directo sin paciente: salida al inicio en lugar de perfil?id=null.
  const direct=new Assign({snapshot:{queryParamMap:{get:()=>null}}},nav,data);
  await direct.volver();
  assert.equal(calls.at(-1).type,'root');
  form.guardando=true;
  const before=calls.length;
  await form.volver();
  assert.equal(calls.length,before);
  const Editor = page('editar-ejercicio','EditarEjercicioPage');
  const editRoute={snapshot:{paramMap:{get:()=> 'asignacion-123'},queryParamMap:{get:()=> 'p1'}}};
  const saves=[];
  const editData={
    obtenerPacientes:async()=>[{id:'p1',nombre:'Paciente de prueba'}],
    obtenerAsignacionesPaciente:async()=>[{id:'asignacion-123',pacienteId:'p1',ejercicioId:'base-456',
      estado:'Activo',frecuencia:'Diaria',observacion:'Lento',ejercicio:{series:3,repeticiones:8,duracion:15,descanso:20}}],
    actualizarTratamientoAsignado:async(...args)=>saves.push(args),
  };
  const editor=new Editor(editRoute,nav,editData);
  editor.ionViewWillEnter(); await new Promise(setImmediate);
  assert.equal(editor.formulario.series,3);
  await editor.volver(); assert.equal(saves.length,0);
  assert.equal(calls.at(-1).options.queryParams.id,'p1');
  editor.formulario.series=5;
  await editor.guardarCambios();
  assert.equal(saves[0][0],'asignacion-123');
  assert.equal(saves[0][1],'p1');
  assert.equal(saves[0][2].series,5);
  assert.equal(calls.at(-1).type,'back');
  editData.actualizarTratamientoAsignado=async()=>{throw new Error('No se pudo guardar');};
  const callCount=calls.length;
  await editor.guardarCambios();
  assert.equal(calls.length,callCount);
  assert.equal(editor.mensajeError,'No se pudo guardar');
  assert.equal(editor.formulario.series,5);
  const foreign=new Editor(editRoute,nav,{...editData,obtenerPacientes:async()=>[]});
  foreign.ionViewWillEnter();await new Promise(setImmediate);
  assert.equal(foreign.asignacion,undefined);
  assert.ok(foreign.mensajeError);
  console.log('OK: navegación, recarga del perfil y editor independiente; guarda por ID de asignación, conserva cambios al fallar y rechaza pacientes ajenos.');
}
main().catch(error=>{console.error(error);process.exitCode=1});
