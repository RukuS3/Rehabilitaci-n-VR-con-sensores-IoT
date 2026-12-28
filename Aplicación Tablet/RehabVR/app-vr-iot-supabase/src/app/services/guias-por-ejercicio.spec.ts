import { RehabDataService } from './rehab-data.service';
import { obtenerPasosInstrucciones, PASOS_ELEVACION_FRONTAL } from '../shared/instrucciones-ejercicio/guias-ejercicio';

describe('Guías vinculadas por UUID, independientes del nombre visible', () => {
 function crearServicio(rutas:any, soloVr:any, nombres=['Nombre cambiado 1','Nombre cambiado 2','Elevación Escapular']) {
  const filas=nombres.map((name,i)=>({id:`asignacion-${i+1}`,exercise_id:`ejercicio-${i+1}`,patient_id:'paciente',target_sessions:5,completed_sessions:0,active:true,exercises:{id:`ejercicio-${i+1}`,name,default_series:2,default_repetitions:8},notes:''}));
  const consultas:any[]=[];
  const client={from:(tabla:string)=>{
   if(tabla==='assignments')return {select(){return this;},eq(){return this;},order:async()=>({data:filas,error:null})};
   return {select(){return this;},in:async(col:string,ids:string[])=>{
    consultas.push({tabla,col,ids});
    const resultado=tabla==='exercise_data_routes'?rutas:tabla==='vr_only_exercises'?soloVr:{data:[],error:null};
    if(resultado instanceof Error)throw resultado;
    return resultado;
   }};
  }};
  return {servicio:new RehabDataService({client} as any,{} as any),consultas,filas};
 }
 const rutas=[{exercise_id:'ejercicio-1',exercise_kind:'protraccion'},{exercise_id:'ejercicio-2',exercise_kind:'estabilizacion'},{exercise_id:'ejercicio-3',exercise_kind:'rotacion_externa'}];
 it('resuelve los tres ejercicios por ID y conserva las guías después de un cambio arbitrario de nombre',async()=>{
  const {servicio,consultas,filas}=crearServicio({data:rutas,error:null},{data:[],error:null});
  let resultado=await servicio.obtenerAsignacionesPaciente('paciente');
  expect(resultado.map(a=>a.ejercicio.guiaInstrucciones)).toEqual(['protraccion','estabilizacion','elevacion_frontal']);
  filas[2].exercises.name='Título personalizado sin palabras clave';
  resultado=await servicio.obtenerAsignacionesPaciente('paciente');
  expect(resultado[2].ejercicio.nombre).toBe(filas[2].exercises.name);
  expect(resultado[2].ejercicioId).toBe('ejercicio-3');
  expect(resultado[2].id).toBe('asignacion-3');
  expect(obtenerPasosInstrucciones(resultado[2].ejercicio.nombre,resultado[2].ejercicio.guiaInstrucciones)).toBe(PASOS_ELEVACION_FRONTAL);
  expect(consultas.every(q=>q.col==='exercise_id'&&q.ids.length===3)).toBeTrue();
 });
 it('reconoce el tercer ejercicio creado como solo VR por su UUID',async()=>{
  const {servicio}=crearServicio({data:rutas.slice(0,2),error:null},{data:[{exercise_id:'ejercicio-3',exercise_kind:'elevacion_frontal'}],error:null});
  const r=await servicio.obtenerAsignacionesPaciente('paciente');
  expect(r[2].ejercicio.guiaInstrucciones).toBe('elevacion_frontal');
 });
 it('la ausencia de metadatos no impide ver las asignaciones ni el alias confirmado',async()=>{
  const {servicio}=crearServicio({data:null,error:{code:'42P01'}},new Error('Sin metadatos'));
  const r=await servicio.obtenerAsignacionesPaciente('paciente');
  expect(r.length).toBe(3);expect(r[2].ejercicio.guiaInstrucciones).toBeUndefined();
  expect(obtenerPasosInstrucciones(r[2].ejercicio.nombre,r[2].ejercicio.guiaInstrucciones)).toBe(PASOS_ELEVACION_FRONTAL);
 });
 it('ignora filas ajenas y no elige arbitrariamente entre tipos contradictorios para un UUID',async()=>{
  const {servicio}=crearServicio({data:rutas,error:null},{data:[{exercise_id:'ejercicio-1',exercise_kind:'elevacion_frontal'},{exercise_id:'ajeno',exercise_kind:'elevacion_frontal'}],error:null});
  const r=await servicio.obtenerAsignacionesPaciente('paciente');
  expect(r[0].ejercicio.guiaInstrucciones).toBeUndefined();
  expect(r[1].ejercicio.guiaInstrucciones).toBe('estabilizacion');
  expect(r[2].ejercicio.guiaInstrucciones).toBe('elevacion_frontal');
 });
});
