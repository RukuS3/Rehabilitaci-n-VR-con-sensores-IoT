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
 const {SesionVrPage}=load('pages/sesion-vr/sesion-vr.page.ts');
 const page=new SesionVrPage({}, {}, {}),realNow=Date.now;let now=10000;Date.now=()=>now;
 try{
  assert.equal(page.tiempoFaseTexto,'--:--');
  page.control={session_id:'s',phase:'trabajo',capture_allowed:true,repetitions:6,repetition_seconds:4,work_seconds:8,current_series:1,series:2};page.controlRecibido=now;
  assert.equal(page.tiempoFaseTexto,'00:16');
  page.control.capture_allowed=false;now+=1500;assert.equal(page.tiempoFaseTexto,'00:16');assert.match(page.faseTexto,/pausado/);
  now+=20000;assert.equal(page.tiempoFaseTexto,'00:16');assert.match(page.etiquetaTemporizador,/Esperando/);
  page.control={...page.control,work_seconds:10,capture_allowed:true};page.controlRecibido=now;assert.equal(page.tiempoFaseTexto,'00:14');
  page.control={...page.control,phase:'descanso',capture_allowed:false,rest_until:'2026-10-24T12:00:45Z',server_now:'2026-10-24T12:00:00Z'};
  assert.equal(page.tiempoFaseTexto,'00:45');assert.match(page.etiquetaTemporizador,/descanso/);
  page.control.server_now='2026-10-24T12:00:02Z';assert.equal(page.tiempoFaseTexto,'00:43');
  page.control={...page.control,phase:'espera',current_series:2,work_seconds:0};assert.equal(page.tiempoFaseTexto,'00:24');
 }finally{Date.now=realNow;}
 const {ProgresoPacientePage}=load('pages/progreso-paciente/progreso-paciente.page.ts'),progress=new ProgresoPacientePage({});
 const a={sesionesAsignadas:2,sesionesCompletadas:1},b={sesionesAsignadas:3,sesionesCompletadas:3};
 progress.asignaciones=[a,b];assert.equal(progress.sesionesPlanificadas,5);
 assert.equal(progress.avanceMeta(a),50);assert.equal(progress.pendientesMeta(a),1);
 assert.equal(progress.avanceMeta(b),100);assert.equal(progress.pendientesMeta(b),0);assert.equal(progress.tieneMeta({...a,metaDefinida:false}),false);
 const {ReportesPage}=load('pages/reportes/reportes.page.ts'),{LecturasDistanciaComponent}=load('shared/lecturas-distancia/lecturas-distancia.component.ts');
 let delivered,failed=false,reads=[];
 const report=new ReportesPage({},{generarReporte:async data=>{delivered=data;return 'guardado'}},{});
 report.pacientes=[{id:'p',nombre:'Paciente de prueba'}];report.pacienteSeleccionado='p';
 report.sesiones=[{id:'s',ejercicioId:'e',ejercicio:'Escapular',estado:'cancelada',iniciadaEn:'2026-10-24T12:00:00Z'}];report.sesionId='s';report.filtroCargado=report.filtro;
 const chart=new LecturasDistanciaComponent({obtenerLecturasSesion:async()=>{if(failed)throw Error('offline');return reads},obtenerSensoresEjercicio:async()=>[]});
 chart.sesionId='s';chart.ejercicioId='e';chart.datosCargados={emit:data=>report.recibirDatos(data)};
 assert.equal(report.puedeExportar,false);
 await chart.cargar();assert.equal(report.puedeExportar,true);assert.match(report.ayudaExportacion,/no tiene lecturas/);
 await report.exportarInforme();assert.equal(delivered.sesion.id,'s');assert.deepEqual(delivered.lecturas,[]);assert.match(report.mensaje,/guardado/);
 failed=true;await chart.cargar();assert.equal(report.puedeExportar,false);assert.match(report.ayudaExportacion,/reintentar/);
 failed=false;await chart.cargar();
 report.sesionId='new';report.sesiones.push({...report.sesiones[0],id:'new'});report.cambiarSesion();
 report.recibirDatos({sesionId:'s',ejercicioId:'e',estado:'listo',lecturas:[],sensorId:'',nombre:''});
 assert.equal(report.datosGrafico,undefined);assert.equal(report.puedeExportar,false);
 report.sesionId='s';
 reads=[{id:1,sesionId:'s',ejercicioId:'e',sensorId:'u1',unidad:'cm',valor:20,registradaEn:'2026-10-24T12:00:01Z',capturaValidada:true},{id:2,sesionId:'s',ejercicioId:'e',sensorId:'u2',unidad:'cm',valor:22,registradaEn:'2026-10-24T12:00:02Z',capturaValidada:true}];
 await chart.cargar();assert.equal(report.puedeExportar,false);chart.seleccionarSensor('u1');assert.equal(report.puedeExportar,true);
 const {ReportePdfService}=load('services/reporte-pdf.ts'),pdf=new ReportePdfService();
 const empty={...delivered,asignadas:5,completadas:1,tendencia:[]},out=path.resolve(process.env.REHABVR_TEST_OUTPUT || path.join(__dirname,'../.test-output'));
 fs.mkdirSync(out,{recursive:true});
 const doc=pdf.crearDocumento(empty);fs.writeFileSync(path.join(out,'informe-sin-lecturas.pdf'),Buffer.from(doc.output('arraybuffer')));
 assert.match(doc.output(),/sin lecturas de distancia/);
 assert.equal(await pdf.generarReporte(empty),'guardado');assert.ok(saved.base64.startsWith('JVBER'));
 saveResult={cancelled:true};assert.equal(await pdf.generarReporte(empty),'cancelado');
 console.log('PASS tablet v5: contador por fase sin avance local, pausa/descanso/reanudación; metas reales 2+3; PDF sin lecturas, fallos y eventos atrasados aislados; selección de sensor y guardado nativo simulado.');
})().catch(e=>{console.error(e);process.exitCode=1;});
