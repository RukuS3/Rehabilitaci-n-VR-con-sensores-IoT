const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const root=path.resolve(__dirname,'../src/app'),cache=new Map();
function load(rel) {
 const file=path.resolve(root,rel);if(cache.has(file))return cache.get(file);
 const exports={};cache.set(file,exports);
 const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,experimentalDecorators:true}}).outputText;
 new Function('require','exports',code)(name=>{
  if(name==='@angular/core')return {Injectable:()=>x=>x,Component:()=>x=>x,Input:()=>()=>{},Output:()=>()=>{},EventEmitter:class{emit(){}}};
  if(name==='@angular/forms')return {};
  if(name==='@capacitor/core')return {Capacitor:{getPlatform:()=> 'web'},registerPlugin:()=>({})};
  if(name.startsWith('.'))return load(path.relative(root,path.resolve(path.dirname(file),name+'.ts')));
  return require(name);
 },exports);return exports;
}
(async()=>{
 const {graficarSesion,resumirPostura,sinRegistroPostura}=load('shared/lecturas-distancia/postura.ts');
 const stamp=s=>new Date(Date.parse('2026-10-26T13:00:00Z')+1000*s).toISOString();
 const events=[{id:1,sesionId:'sesion-prueba',tipo:'monitor_started',registradaEn:stamp(0),serie:1},
 {id:2,sesionId:'sesion-prueba',tipo:'posture_loss',registradaEn:stamp(4.5),serie:1},
 {id:3,sesionId:'sesion-prueba',tipo:'posture_loss',registradaEn:stamp(14.5),serie:2}];
 const registro={disponible:true,eventos:events,aviso:''};
 const lecturas=Array.from({length:26},(_,i)=>({id:i+1,sesionId:'sesion-prueba',ejercicioId:'ejercicio-prueba',sensorId:'distancia',
 valor:20+Math.sin(i/3)*3,unidad:'cm',enRango:true,capturaValidada:true,registradaEn:stamp(i+1)}));
 lecturas.push({...lecturas[0],id:99,valor:999,capturaValidada:false});
 const graph=graficarSesion(lecturas,'distancia',registro);
 assert.equal(graph.postura.cantidad,2);assert.equal(graph.resumen.maximo<24,true);
 assert.equal(graph.grafico.trazos.length,3); // cortar también pausas cortas
 assert.equal(graph.marcasPostura[0].x,58+4.5/26*622);
 assert.equal(resumirPostura({...registro,eventos:[...events,events[1]]}).cantidad,2);
 assert.equal(resumirPostura(sinRegistroPostura()).cantidad,null);
 assert.equal(resumirPostura({disponible:true,eventos:[],aviso:''}).cantidad,null);
 assert.equal(resumirPostura({...registro,eventos:[events[0]]}).cantidad,0);
 const onlyEvents=graficarSesion([],'',registro);
 assert.equal(onlyEvents.marcasPostura.length,2);assert.equal(onlyEvents.grafico.duracion,14.5);
 assert.ok(onlyEvents.marcasPostura.every(e=>Number.isFinite(e.x)));
 // Huecos descriptivos: no inventar descansos a partir de intervalos de captura.
 const gapRows=[0,1,22,23,31].map((s,i)=>({...lecturas[0],id:200+i,registradaEn:stamp(s)}));
 const gaps=graficarSesion(gapRows,'distancia',registro);
 assert.deepEqual(gaps.huecos.map(h=>h.segundos),[21,8]);
 assert.equal(gaps.huecos[0].perdidas,2);
 assert.equal(gaps.huecos[1].perdidas,0);
 assert.equal(gaps.grafico.trazos.length,2);
 assert.equal(gaps.grafico.marcas.length,1);
 assert.equal(gaps.resumen.puntos.length,5);
 assert.ok(gaps.huecos.every(h=>h.x>=58&&h.x+h.ancho<=680.00001));
 assert.equal(graficarSesion([],'',sinRegistroPostura()).huecos.length,0);
 assert.equal(graficarSesion([0,3].map((s,i)=>({...lecturas[0],id:i,registradaEn:stamp(s)})),'distancia',sinRegistroPostura()).huecos.length,0);
 const single=graficarSesion([{...lecturas[0],registradaEn:stamp(10)}],'distancia',registro);
 assert.deepEqual(single.huecos.map(h=>h.segundos),[10,4.5]);
 assert.equal(single.resumen.recorrido,null);
 const {RehabDataService}=load('services/rehab-data.service.ts');
 const dbRows=Array.from({length:1005},(_,i)=>({id:i+1,session_id:'sesion-prueba',kind:i?'posture_loss':'monitor_started',recorded_at:stamp(i),series_index:1}));
 let fail=false,missing=false,reads=0;
 const client={from(table){assert.equal(table,'vr_session_events');let fields,lower=0;
 return {select(v){fields=v;return this;},eq(){return this;},order(){return this;},gt(_k,v){lower=v;return this;},lte(){return this;},async limit(n){
  reads++;if(missing)return{error:{code:'PGRST205'}};
  if(fail&&lower>0)return{error:{code:'network'}};
  return {data:fields==='id'?[{id:1005}]:dbRows.filter(r=>r.id>lower).slice(0,n),error:null};
 }};}};
 const service=new RehabDataService({client},{});
 assert.equal((await service.obtenerEventosPostura('sesion-prueba')).eventos.length,1005);assert.equal(reads,4);
 fail=true;const partial=await service.obtenerEventosPostura('sesion-prueba');assert.equal(partial.disponible,false);assert.equal(partial.eventos.length,0);
 missing=true;assert.equal((await service.obtenerEventosPostura('sesion-prueba')).disponible,false);
 // Usar exactamente el servicio que exporta el PDF en la tablet.
 const {ReportePdfService}=load('services/reporte-pdf.ts');
 const datos={paciente:'Paciente de prueba (datos simulados)',ejercicio:'Protracción y retracción escapular',
 sesion:{id:'sesion-prueba',ejercicioId:'ejercicio-prueba',ejercicio:'Ejercicio de prueba',estado:'completada',iniciadaEn:stamp(0)},
 sensor:'Distancia escapular',sensorId:'distancia',lecturas,registroPostura:registro,periodo:'Demostración de interfaz',asignadas:5,completadas:2,tendencia:[]};
 const pdf=new ReportePdfService().crearDocumento(datos);
 const output=process.env.REHABVR_TEST_OUTPUT||path.resolve(__dirname,'../.test-output');
 fs.mkdirSync(output,{recursive:true});
 fs.writeFileSync(path.join(output,'movimiento-postura-muestra.pdf'),Buffer.from(pdf.output('arraybuffer')));
 const sinDistancia=new ReportePdfService().crearDocumento({...datos,lecturas:[],sensorId:''});
 fs.writeFileSync(path.join(output,'solo-eventos-muestra.pdf'),Buffer.from(sinDistancia.output('arraybuffer')));
 const gapsPdf=new ReportePdfService().crearDocumento({...datos,lecturas:gapRows});
 fs.writeFileSync(path.join(output,'intervalos-muestra.pdf'),Buffer.from(gapsPdf.output('arraybuffer')));
 console.log('PASS postura: conteo por evento, duplicados, sin datos vs cero, eje común, huecos en pausas cortas, eventos sin distancia, 1005 eventos paginados, fallo parcial y SQL ausente, PDF real generado.');
})().catch(e=>{console.error(e);process.exitCode=1;});
