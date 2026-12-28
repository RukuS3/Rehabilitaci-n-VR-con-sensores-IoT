// Pruebas del servicio con Supabase simulado. Ejecutar: node scripts/test-tratamientos.cjs
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const ts = require('typescript');
const source = fs.readFileSync(path.join(__dirname, '../src/app/services/rehab-data.service.ts'), 'utf8');
const compiled = ts.transpileModule(source, {compilerOptions: {
  module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, experimentalDecorators: true,
}}).outputText;
const exported = {};
new Function('require', 'exports', compiled)(name => name === '@angular/core'
  ? {Injectable: () => target => target} : {}, exported);
const {RehabDataService} = exported;

async function main() {
  let actor = {id:'k1',role:'kinesiologo'};
  const exercise = {id:'e1',name:'Ejercicio base',default_series:3,default_repetitions:10,
    duration_seconds:30,rest_seconds:20,instructions:'Instrucciones generales',active:true};
  const tables = {
    profiles: [
      {id:'p1',role:'paciente',active:true,assigned_kinesiologo_id:'k1'},
      {id:'p2',role:'paciente',active:true,assigned_kinesiologo_id:'k2'},
      {id:'p3',role:'paciente',active:true,assigned_kinesiologo_id:'k1'},
    ],
    assignments: ['p1','p2','p3'].map((patient_id,i)=>({id:`a${i+1}`,patient_id,exercise_id:'e1',
      series:3,repetitions:10,duration_seconds:30,rest_seconds:20,frequency:'3 veces por semana',
      active:true,completed_sessions:2,target_sessions:10,notes:'',exercises:exercise})),
  };
  let rpcFailure = null, unconfirmed = false;
  const db = {client:{rpc(name,args) {
    assert.equal(name,'gestionar_tratamiento');
    return {async single() {
      if (rpcFailure) return {error:rpcFailure};
      if (unconfirmed) return {data:null};
      const row=tables.assignments.find(a=>a.id===args.p_assignment_id && a.patient_id===args.p_patient_id);
      if (!row || row.retired_at) return {error:{message:'No disponible'}};
      if (args.p_retirar) Object.assign(row,{active:false,retired_at:'2026-10-26T12:00:00Z'});
      else Object.assign(row,{series:args.p_series,repetitions:args.p_repetitions,duration_seconds:args.p_duration_seconds,
        rest_seconds:args.p_rest_seconds,target_sessions:args.p_target_sessions,frequency:args.p_frequency,notes:args.p_notes,
        active:args.p_target_sessions>row.completed_sessions});
      return {data:structuredClone(row)};
    }};
  },from(table) {
    const filters = []; let patch;
    const result = () => {
      const rows = (tables[table] ?? []).filter(row=>filters.every(([key,value])=>row[key]===value));
      if (patch) rows.forEach(row=>Object.assign(row,patch));
      return {data: structuredClone(rows)};
    };
    return {
      select(){return this},order(){return this},eq(key,value){filters.push([key,value]);return this},
      update(value){patch=value;return this},
      async single(){const {data}=result();return data.length===1?{data:data[0]}:{data:null,error:{message:'No row'}}},
      then(resolve,reject){return Promise.resolve(result()).then(resolve,reject)},
    };
  }}};
  const service = new RehabDataService(db,{obtenerPerfilActual:async()=>actor});
  const otherPatientsBefore = structuredClone(tables.assignments.slice(1));
  const baseBefore = structuredClone(exercise);
  const treatment = {sesionesAsignadas:10,series:2,repeticiones:5,duracion:15,descanso:40,frecuencia:' Una vez al día ',observacion:' Movimiento lento '};
  await service.actualizarTratamientoAsignado('a1','p1',treatment);
  const [patientView] = await service.obtenerAsignacionesPaciente('p1');
  assert.equal(patientView.ejercicio.series,2);
  assert.equal(patientView.ejercicio.repeticiones,5);
  assert.equal(patientView.ejercicio.duracion,15);
  assert.equal(patientView.ejercicio.descanso,40);
  assert.equal(patientView.observacion,'Movimiento lento');
  assert.equal(patientView.frecuencia,'Una vez al día');
  assert.equal(patientView.sesionesCompletadas,2);
  assert.equal(patientView.sesionesAsignadas,10);
  assert.deepEqual(tables.assignments.slice(1),otherPatientsBefore);
  assert.deepEqual(exercise,baseBefore);
  await assert.rejects(service.actualizarTratamientoAsignado('a2','p2',treatment));
  await assert.rejects(service.actualizarTratamientoAsignado('a2','p1',treatment));
  await assert.rejects(service.actualizarTratamientoAsignado('a1','p1',{...treatment,series:0}));
  await assert.rejects(service.actualizarTratamientoAsignado('a1','p1',{...treatment,repeticiones:1.5}));
  await assert.rejects(service.actualizarTratamientoAsignado('a1','p1',{...treatment,descanso:-1}));
  tables.assignments[0].active = false;
  tables.assignments[0].completed_sessions = 10;
  assert.equal((await service.obtenerAsignacionesPaciente('p1'))[0].estado,'Completado');
  await service.actualizarTratamientoAsignado('a1','p1',{...treatment,sesionesAsignadas:12});
  assert.equal(tables.assignments[0].active,true);
  assert.equal(tables.assignments[0].completed_sessions,10);
  unconfirmed=true;
  await assert.rejects(service.eliminarAsignacionPaciente('a1','p1'),/no confirmó/);
  assert.equal(tables.assignments[0].active,true);
  unconfirmed=false;rpcFailure={code:'PGRST202'};
  await assert.rejects(service.eliminarAsignacionPaciente('a1','p1'),/actualización 14/);
  rpcFailure={code:'42501',message:'Sin permiso'};
  await assert.rejects(service.actualizarTratamientoAsignado('a1','p1',treatment),/Sin permiso/);
  rpcFailure=null;
  await service.eliminarAsignacionPaciente('a1','p1');
  assert.equal((await service.obtenerAsignacionesPaciente('p1')).length,0);
  assert.equal(tables.assignments[0].completed_sessions,10);
  assert.ok(tables.assignments[0].retired_at);
  assert.equal(tables.assignments.length,3);
  await assert.rejects(service.actualizarTratamientoAsignado('a1','p1',treatment),/No disponible/);
  // Conservar pendientes antiguos: active=false no prueba que se hayan retirado.
  tables.assignments[2].active=false;
  assert.equal((await service.obtenerAsignacionesPaciente('p3'))[0].estado,'Pendiente');
  otherPatientsBefore[1].active=false;
  actor = {id:'p1',role:'paciente'};
  await assert.rejects(service.actualizarTratamientoAsignado('a1','p1',treatment));
  actor = {id:'k1',role:'kinesiologo'};
  await assert.rejects(service.actualizarEjercicio('e1',{}));
  await assert.rejects(service.crearEjercicio({}));
  await assert.rejects(service.desactivarEjercicio('e1'));
  await assert.rejects(service.activarEjercicio('e1'));
  assert.deepEqual(tables.assignments.slice(1),otherPatientsBefore);
  console.log('OK: edición individual, lectura del paciente, progreso conservado, aislamiento y rechazo de operaciones inválidas. Supabase simulado; no valida RLS real.');
}
main().catch(error=>{console.error(error);process.exitCode=1});
