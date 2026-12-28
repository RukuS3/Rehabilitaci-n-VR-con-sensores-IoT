export interface MuestraElevacion {
 id:number; session_id:string; exercise_id:string; client_sample_id:string; acquisition_run_id:string; cycle_id:string;
 recorded_at:string; sample_sequence:number; sample_kind:'periodic'|'repetition'; protocol_phase:'espera'|'trabajo'|'descanso';
 series_index:number; exercise_phase:string; reps_completed:number; goal_repetitions:number; goal_series:number;
 left_tracked:boolean; right_tracked:boolean; evaluation_valid:boolean; posture_correct:boolean|null; compensating:boolean|null;
 head_drift_m:number|null; left_elevation_deg:number|null; right_elevation_deg:number|null;
 left_plane_dev_deg:number|null; right_plane_dev_deg:number|null; left_extension_ratio:number|null; right_extension_ratio:number|null;
 left_thumb_dot:number|null; right_thumb_dot:number|null; max_plane_dev_deg:number; min_extension_ratio:number;
 max_asymmetry_deg:number; max_head_drift_m:number; min_thumb_up_dot:number; require_thumb_up:boolean;
}
export interface RegistroElevacion { disponible:boolean; muestras:MuestraElevacion[]; aviso:string; }
export const LIMITACION_ELEVACION='Ángulos estimados a partir de manos y hombros calibrados. La extensión usa la distancia mano–hombro y el pulgar se infiere de la palma. No son mediciones directas de codo, escápula o tronco.';
export function validarElevacion(r:any,session:string,exercise:string):MuestraElevacion {
 const fail=()=>{throw new Error('Muestra de elevación inválida o de otra sesión.');};
 if(!r||r.session_id!==session||r.exercise_id!==exercise||!Number.isSafeInteger(Number(r.id))||Number(r.id)<1||!Number.isFinite(Date.parse(r.recorded_at)))fail();
 for(const k of ['client_sample_id','acquisition_run_id','cycle_id'])if(typeof r[k]!=='string'||!r[k])fail();
 for(const k of ['sample_sequence','series_index','reps_completed','goal_repetitions','goal_series'])if(!Number.isSafeInteger(r[k])||r[k]<(k==='sample_sequence'||k==='reps_completed'?0:1))fail();
 if(!['periodic','repetition'].includes(r.sample_kind)||!['espera','trabajo','descanso'].includes(r.protocol_phase)||!['Ready','Lifting','Lowering','Done'].includes(r.exercise_phase))fail();
 for(const k of ['left_tracked','right_tracked','evaluation_valid','require_thumb_up'])if(typeof r[k]!=='boolean')fail();
 for(const k of ['posture_correct','compensating'])if(r[k]!==null&&typeof r[k]!=='boolean')fail();
 const metric=(k:string,min:number,max:number,nullable=true)=>{if(nullable&&r[k]===null)return;if(typeof r[k]!=='number'||!Number.isFinite(r[k])||r[k]<min||r[k]>max)fail();};
 metric('head_drift_m',0,20);metric('max_plane_dev_deg',0,180,false);metric('min_extension_ratio',.5,1,false);
 metric('max_asymmetry_deg',0,180,false);metric('max_head_drift_m',0,20,false);metric('min_thumb_up_dot',0,1,false);
 for(const side of ['left','right']){
  metric(side+'_elevation_deg',0,180);metric(side+'_plane_dev_deg',0,180);metric(side+'_extension_ratio',0,5);metric(side+'_thumb_dot',-1,1);
  for(const metric of ['elevation_deg','plane_dev_deg','extension_ratio'])if(r[side+'_tracked']===(r[side+'_'+metric]===null))fail();
  if(!r[side+'_tracked']&&r[side+'_thumb_dot']!==null)fail();
 }
 if(r.evaluation_valid){if(!r.left_tracked||!r.right_tracked||r.head_drift_m===null||r.compensating===null)fail();}
 else if(r.posture_correct!==null||r.compensating!==null||r.head_drift_m!==null)fail();
 if(r.sample_kind==='repetition'&&(r.protocol_phase!=='trabajo'||!r.evaluation_valid||r.reps_completed<1))fail();
 return {...r,id:Number(r.id)};
}
export function alertasElevacion(r:MuestraElevacion):string[]{
 if(!r.left_tracked||!r.right_tracked)return ['Seguimiento incompleto'];
 if(!r.evaluation_valid)return ['Postura no evaluada en esta fase'];
 const alerts:string[]=[];
 if(r.head_drift_m!>r.max_head_drift_m)alerts.push('Desplazamiento de cabeza');
 if(Math.abs(r.left_elevation_deg!-r.right_elevation_deg!)>r.max_asymmetry_deg)alerts.push('Diferencia entre brazos');
 if(r.left_plane_dev_deg!>r.max_plane_dev_deg||r.right_plane_dev_deg!>r.max_plane_dev_deg)alerts.push('Desviación de dirección');
 if(r.left_extension_ratio!<r.min_extension_ratio||r.right_extension_ratio!<r.min_extension_ratio)alerts.push('Extensión estimada insuficiente');
 if(r.require_thumb_up){
  if(r.left_thumb_dot===null||r.right_thumb_dot===null)alerts.push('Pulgar sin evaluar');
  else if(r.left_thumb_dot<r.min_thumb_up_dot||r.right_thumb_dot<r.min_thumb_up_dot)alerts.push('Orientación de palma fuera de objetivo');
 }
 return alerts.length?alerts:[r.posture_correct===true?'Sin alertas registradas':r.posture_correct===false?'Postura fuera de criterio del visor':'Postura no evaluada'];
}
export function resumirElevacion(rows:MuestraElevacion[]){
 const trabajo=rows.filter(r=>r.protocol_phase==='trabajo').sort((a,b)=>Date.parse(a.recorded_at)-Date.parse(b.recorded_at)||a.id-b.id);
 const periodic=trabajo.filter(r=>r.sample_kind==='periodic');
 const observadas=periodic.filter(r=>r.evaluation_valid&&r.posture_correct!==null);
 const maxima=(side:'left'|'right')=>{const values=trabajo.map(r=>r[side+'_elevation_deg' as 'left_elevation_deg']).filter((v):v is number=>v!==null);return values.length?Math.max(...values):null;};
 const events=new Set(trabajo.filter(r=>r.sample_kind==='repetition').map(r=>r.cycle_id+'/'+r.reps_completed));
 return {trabajo,periodic,repeticiones:trabajo.length?events.size:null,izquierda:maxima('left'),derecha:maxima('right'),
  observadas:observadas.length,correctas:observadas.filter(r=>r.posture_correct===true).length,
  incorrectas:observadas.filter(r=>r.posture_correct===false).length,sinEvaluar:periodic.length-observadas.length,
  sinSeguimiento:periodic.filter(r=>!r.left_tracked||!r.right_tracked).length};
}
// El gráfico conserva huecos >3s, pérdidas de seguimiento, descansos y reinicios de captura.
export function graficoElevacion(rows:MuestraElevacion[]){
 const sorted=[...rows].sort((a,b)=>Date.parse(a.recorded_at)-Date.parse(b.recorded_at)||a.id-b.id);
 const inicio=sorted.length?Date.parse(sorted[0].recorded_at):0;
 const duracion=sorted.length?(Date.parse(sorted[sorted.length-1].recorded_at)-inicio)/1000:0;
 const curvas=(side:'left'|'right')=>{const tramos:{x:number;y:number}[][]=[];let before:MuestraElevacion|undefined;
  for(const r of sorted){const value=r[side+'_elevation_deg' as 'left_elevation_deg'];
   if(r.protocol_phase!=='trabajo'||value===null){before=undefined;continue;}
   if(!before||r.cycle_id!==before.cycle_id||r.acquisition_run_id!==before.acquisition_run_id||r.series_index!==before.series_index||Date.parse(r.recorded_at)-Date.parse(before.recorded_at)>3000)tramos.push([]);
   tramos[tramos.length-1].push({x:45+(Date.parse(r.recorded_at)-inicio)/1000/Math.max(1,duracion)*600,y:210-value});before=r;
  }return tramos;};
 return {inicio,duracion,izquierda:curvas('left'),derecha:curvas('right')};
}
export type ResumenElevacion=ReturnType<typeof resumirElevacion>;
export interface TendenciaElevacion {sesionId:string;fecha:string;estado:string;resumen:ResumenElevacion;}
