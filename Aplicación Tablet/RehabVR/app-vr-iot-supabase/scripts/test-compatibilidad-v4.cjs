const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), ts = require('typescript');
function load(relative) {
  const code = ts.transpileModule(fs.readFileSync(path.join(__dirname,'../src/app',relative),'utf8'), {
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,experimentalDecorators:true}
  }).outputText;
  const exports = {};
  new Function('require','exports',code)(name=>name==='@angular/core'
    ? {Component:()=>x=>x,Injectable:()=>x=>x} : {},exports);
  return exports;
}
(async()=>{
  const {RegistrarSesionPage}=load('pages/registrar-sesion/registrar-sesion.page.ts');
  const navigations=[];
  const router={navigate:async(...args)=>{navigations.push(args);return true;}};
  const route={snapshot:{queryParamMap:{get:()=> 'assignment-exact'}}};
  const page=new RegistrarSesionPage(router,route);
  await page.abrirEjercicio();
  assert.deepEqual(navigations[0],[['/sesion-vr'],{queryParams:{asignacionId:'assignment-exact'},replaceUrl:true}]);
  route.snapshot.queryParamMap.get=()=>null;
  await page.abrirEjercicio();
  assert.deepEqual(navigations[1][0],['/mis-ejercicios']);
  router.navigate=async()=>false;
  await page.abrirEjercicio();assert.match(page.error,/No se pudo/);
  const {RehabDataService}=load('services/rehab-data.service.ts');
  const client={from:()=>assert.fail('Session start must use RPC, never direct table write'),
    rpc(name,args){assert.equal(name,'iniciar_sesion_vr');assert.equal(args.p_assignment_id,'assignment-exact');
      return {single:async()=>({error:{message:'Enciende el visor'}})};}};
  const service=new RehabDataService({client},{});
  await assert.rejects(()=>service.iniciarSesionVr('assignment-exact'),/Enciende el visor/);
  assert.equal(typeof service.registrarSesion,'undefined');
  console.log('PASS app v4: enlace antiguo conserva asignación, sin asignación lleva al catálogo; error visible y el inicio exige RPC sin fallback directo.');
})().catch(e=>{console.error(e);process.exitCode=1;});
