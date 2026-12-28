const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
function load(file) {
  const source = fs.readFileSync(path.join(__dirname, `../src/app/services/${file}.ts`), 'utf8');
  const code = ts.transpileModule(source, {compilerOptions:{module:ts.ModuleKind.CommonJS,
    target:ts.ScriptTarget.ES2022,experimentalDecorators:true}}).outputText;
  const result = {};
  new Function('require','exports',code)(name=>name==='@angular/core'
    ? {Injectable:()=>target=>target}:name==='rxjs'?require('rxjs'):{}, result);
  return result;
}
const {AuthService} = load('auth.service');
async function main() {
  const normal = {id:'k1',role:'kinesiologo',full_name:'Juan Pérez',active:true,
    account_activated:true,genero:'masculino'};
  async function scenario({missing=true,code='42703',profile=normal,error=null}={}) {
    const queries=[]; let signouts=0;
    const auth = new AuthService({client:{
      auth:{onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),signInWithPassword:async()=>({data:{user:{id:profile.id}}}),
        signOut:async()=>{signouts++}},
      from:()=>({select(fields){queries.push(fields);return {eq(key,id){
        assert.equal(key,'id'); assert.equal(id,profile.id);
        return {single:async()=> error?{data:null,error}:
          missing && fields.includes('avatar_path')
          ? {data:null,error:{code,message:'column profiles.avatar_path does not exist'}}
          : {data:{...profile,...(!missing?{avatar_path:'k1/photo.jpg'}:{})},error:null}};
      }}}}),
    }});
    let result, failure;
    try {result=await auth.iniciarSesion('usuario@example.test','test-password',['kinesiologo']);}
    catch(e){failure=e}
    return {auth,result,failure,queries,signouts};
  }
  for(const code of ['42703','PGRST204']) {
    const s=await scenario({code});
    assert.equal(s.failure,undefined);
    assert.equal(s.result.id,'k1');
    assert.equal(s.queries.length,2);
    assert.equal(s.queries[1].includes('avatar_path'),false);
    assert.equal(s.auth.fotosPerfilDisponibles,false);
    assert.equal(s.signouts,0);
  }
  const migrated=await scenario({missing:false});
  assert.equal(migrated.result.avatarPath,'k1/photo.jpg');
  assert.equal(migrated.queries.length,1);
  assert.equal(migrated.auth.fotosPerfilDisponibles,true);
  for(const profile of [{...normal,active:false},{...normal,role:'paciente'}]) {
    const s=await scenario({profile});
    assert.ok(s.failure); assert.equal(s.signouts,1);
  }
  const denied=await scenario({error:{code:'42501',message:'permission denied'}});
  assert.ok(denied.failure); assert.equal(denied.queries.length,1);
  const otherColumn=await scenario({error:{code:'42703',message:'column profiles.role does not exist'}});
  assert.ok(otherColumn.failure); assert.equal(otherColumn.queries.length,1);

  const {RehabDataService}=load('rehab-data.service');
  const selections=[];
  const service=new RehabDataService({client:{from:()=>({select(fields){
    selections.push(fields);
    return {eq(){return this},order:async()=>fields.split('exercises:')[0].includes('duration_seconds')
      ? {data:null,error:{code:'42703',message:'column assignments.duration_seconds does not exist'}}
      : {data:[{id:'a1',patient_id:'p1',series:2,repetitions:5,active:true,target_sessions:10,
        completed_sessions:1,exercises:{id:'e1',duration_seconds:30,rest_seconds:20}}],error:null}};
  }})}},{});
  const [assignment]=await service.obtenerAsignacionesPaciente('p1');
  assert.equal(selections.length,2);
  assert.equal(selections[1].split('exercises:')[1].includes('duration_seconds'),true);
  assert.equal(assignment.ejercicio.duracion,30);
  assert.equal(assignment.ejercicio.descanso,20);
  assert.equal(assignment.ejercicio.series,2);
  console.log('OK: login sin avatar_path, con migración, roles y permisos conservados; lectura de asignaciones sin columnas nuevas. Supabase simulado.');
}
main().catch(error=>{console.error(error);process.exitCode=1});
