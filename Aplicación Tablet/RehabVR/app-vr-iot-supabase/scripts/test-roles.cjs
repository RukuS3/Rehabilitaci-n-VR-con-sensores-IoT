const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const ts = require('typescript');
function load(file) {
  const source = fs.readFileSync(path.join(__dirname, '../src/app/services/', file+'.ts'), 'utf8');
  const code = ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,
    target:ts.ScriptTarget.ES2022,experimentalDecorators:true}}).outputText;
  const result = {};
  new Function('require','exports',code)(name=>name==='@angular/core'?{Injectable:()=>t=>t}
    : name==='rxjs'?require('rxjs'):{},result);
  return result;
}
async function main() {
  const admin={id:'admin',role:'admin',active:true};
  const k1={id:'k1',role:'kinesiologo',full_name:'Kine Uno',active:true,avatar_path:'k1/old.jpg'};
  const k2={id:'k2',role:'kinesiologo',full_name:'Kine Dos',active:true};
  let actor=admin, failPhotoSave=false;
  const tables={profiles:[admin,k1,k2,
    {id:'p1',role:'paciente',active:true,assigned_kinesiologo_id:'k1'},
    {id:'p2',role:'paciente',active:true,assigned_kinesiologo_id:'k2'}],
    exercises:[{id:'e1',code:'01',name:'Base',category:'Movilidad',description:'General',
      default_series:99,default_repetitions:99,duration_seconds:99,rest_seconds:99,active:true}],
    assignments:[]};
  const writes=[],uploaded=[],removed=[];
  const db={client:{storage:{from:()=>({
    upload:async(p)=>{uploaded.push(p);return {}},remove:async(paths)=>{removed.push(...paths);return {}},
    createSignedUrl:async(p)=>({data:{signedUrl:'https://example.test/'+p}}),
  })},rpc(name,args){return {async single(){
    assert.equal(name,'gestionar_tratamiento');
    const row=tables.assignments.find(a=>a.id===args.p_assignment_id && a.patient_id===args.p_patient_id);
    if(!row)return {data:null,error:{message:'not found'}};
    Object.assign(row,{series:args.p_series,repetitions:args.p_repetitions,duration_seconds:args.p_duration_seconds,
      rest_seconds:args.p_rest_seconds,target_sessions:args.p_target_sessions,frequency:args.p_frequency,notes:args.p_notes});
    return {data:structuredClone(row)};
  }};},from(table){
    const filters=[];let patch,insert;
    const result=()=>{
      if(failPhotoSave && patch?.avatar_path) return {data:null,error:{message:'save failed'}};
      let rows=tables[table].filter(r=>filters.every(([k,v])=>r[k]===v));
      if(insert){const row={id:'new-'+table+'-'+tables[table].length,...insert};tables[table].push(row);rows=[row];writes.push({table,insert:structuredClone(insert)});}
      if(patch){rows.forEach(r=>Object.assign(r,patch));writes.push({table,patch:structuredClone(patch)});}
      return {data:structuredClone(rows)};
    };
    return {select(){return this},eq(k,v){filters.push([k,v]);return this},order(){return this},
      update(p){patch=p;return this},insert(p){insert=p;return this},
      async single(){const r=result();return r.error?r:r.data.length===1?{data:r.data[0]}:{data:null,error:{message:'not found'}}},
      then(resolve,reject){return Promise.resolve(result()).then(resolve,reject)}};
  }}};
  const {RehabDataService}=load('rehab-data.service');
  const service=new RehabDataService(db,{obtenerPerfilActual:async()=>actor});
  await service.crearEjercicio({nombre:'Nuevo',categoria:'Movilidad',descripcion:'Descripción'});
  const insertBase=writes.at(-1).insert;
  for(const field of ['default_series','default_repetitions','duration_seconds','rest_seconds','instructions']) assert.equal(field in insertBase,false);
  await service.actualizarEjercicio('e1',{nombre:'Nombre nuevo',categoria:'Categoría nueva',descripcion:'Descripción nueva'});
  assert.equal(tables.exercises[0].default_series,99);
  assert.equal(tables.exercises[0].duration_seconds,99);
  const assignment={pacienteId:'p1',ejercicioId:'e1',series:2,repeticiones:5,duracion:15,descanso:0,
    frecuencia:'Diaria',fechaInicio:'2026-09-14',estado:'Activo',sesionesAsignadas:10,observacion:'Lento'};
  await assert.rejects(service.crearAsignacion(assignment));
  actor=k1;
  await assert.rejects(service.crearEjercicio({nombre:'No',categoria:'No',descripcion:'No'}));
  const created=await service.crearAsignacion(assignment);
  assert.equal(created.series,2);assert.equal(created.descanso,0);
  assert.equal(tables.assignments[0].repetitions,5);
  assert.equal(tables.assignments[0].duration_seconds,15);
  await assert.rejects(service.crearAsignacion({...assignment,pacienteId:'p2'}));
  await assert.rejects(service.crearAsignacion({...assignment,series:NaN}));
  actor=k2;
  await service.crearAsignacion({...assignment,pacienteId:'p2',series:4,repeticiones:12});
  const otherBefore=structuredClone(tables.assignments[1]);
  actor=k1;
  await service.actualizarTratamientoAsignado(created.id,'p1',{...assignment,series:1});
  assert.deepEqual(tables.assignments[1],otherBefore);
  assert.equal(tables.exercises[0].default_series,99);

  const {AuthService}=load('auth.service');
  db.client.auth={onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})};
  const auth=new AuthService(db);
  auth.obtenerPerfilActual=async()=>actor;
  auth.perfilSubject.next(admin);
  const file={type:'image/png',size:100};
  await assert.rejects(auth.guardarFotoKinesiologo(file,'k1'));
  await assert.rejects(auth.obtenerKinesiologosParaFoto());
  assert.equal(uploaded.length,0);
  actor=admin;
  assert.equal((await auth.obtenerKinesiologosParaFoto()).length,2);
  const photo=await auth.guardarFotoKinesiologo(file,'k1');
  assert.match(photo.avatarPath,/^k1\/.+\.png$/);
  assert.equal(removed[0],'k1/old.jpg');
  assert.equal(auth.perfilSubject.value.id,'admin');
  assert.equal(tables.profiles.find(p=>p.id==='k2').avatar_path,undefined);
  await assert.rejects(auth.guardarFotoKinesiologo(file,'p1'));
  await assert.rejects(auth.guardarFotoKinesiologo({type:'image/svg+xml',size:100},'k1'));
  await assert.rejects(auth.guardarFotoKinesiologo({type:'image/png',size:6000000},'k1'));
  assert.equal(uploaded.length,1);
  failPhotoSave=true;
  await assert.rejects(auth.guardarFotoKinesiologo(file,'k1'));
  assert.equal(removed.at(-1),uploaded.at(-1));
  assert.equal(tables.profiles.find(p=>p.id==='k1').avatar_path,photo.avatarPath);
  console.log('OK: catálogo con tres campos, dosis elegida por kine, pacientes aislados y fotos gestionadas solo por administrador. Supabase simulado.');
}
main().catch(error=>{console.error(error);process.exitCode=1});
