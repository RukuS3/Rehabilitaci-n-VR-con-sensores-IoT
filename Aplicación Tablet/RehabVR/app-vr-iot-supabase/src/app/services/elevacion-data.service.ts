import { Injectable } from '@angular/core';
import { SupabaseService } from './supabase.service';
import { RegistroElevacion, MuestraElevacion, validarElevacion } from '../shared/elevacion-frontal/scaption';
@Injectable({providedIn:'root'})
export class ElevacionDataService {
 constructor(private supabase:SupabaseService){}
 async obtenerRegistro(sesionId:string,ejercicioId:string):Promise<RegistroElevacion>{
  const c=this.supabase.client;
  const no=(aviso:string)=>({disponible:false,muestras:[],aviso});
  const {data:registry,error:re}=await c.from('scaption_exercises').select('exercise_id,enabled_from').eq('exercise_id',ejercicioId).maybeSingle();
  if(re){if(['42P01','PGRST205'].includes(re.code))return no('Falta habilitar el registro del ejercicio 3 en Supabase (SQL 21).');throw new Error('No se pudo verificar el registro del ejercicio.');}
  if(!registry)return no('Este ejercicio no está registrado como elevación del visor.');
  const {data:session,error:se}=await c.from('sessions').select('id,exercise_id,started_at').eq('id',sesionId).eq('exercise_id',ejercicioId).maybeSingle();
  if(se||!session)throw new Error('No se pudo acceder a la sesión seleccionada.');
  if(!Number.isFinite(Date.parse(registry.enabled_from))||!Number.isFinite(Date.parse(session.started_at)))throw new Error('Fecha de habilitación o sesión inválida.');
  if(Date.parse(session.started_at)<Date.parse(registry.enabled_from))return no('Sesión anterior a la habilitación del ejercicio 3. Conserva su historial original. Para probar el visor, inicia una sesión nueva.');
  const {data:top,error:te}=await c.from('scaption_samples').select('id').eq('session_id',sesionId).eq('exercise_id',ejercicioId).order('id',{ascending:false}).limit(1);
  if(te)throw new Error('No se pudieron consultar las mediciones del visor. Revisa SQL 21 y el acceso a la sesión.');
  const limite=top?.length?Number(top[0].id):0;if(!Number.isSafeInteger(limite)||limite<0)throw new Error('Identificador inválido.');
  let cursor=0;const muestras:MuestraElevacion[]=[];
  while(cursor<limite){
   const {data,error}=await c.from('scaption_samples').select('*').eq('session_id',sesionId).eq('exercise_id',ejercicioId).gt('id',cursor).lte('id',limite).order('id',{ascending:true}).limit(500);
   if(error||!data?.length)throw new Error('La consulta quedó incompleta. Actualiza para reintentar.');
   for(const row of data){const m=validarElevacion(row,sesionId,ejercicioId);if(m.id<=cursor||m.id>limite)throw new Error('Secuencia de muestras inválida.');muestras.push(m);cursor=m.id;}
  }
  return {disponible:true,muestras,aviso:''};
 }
}
