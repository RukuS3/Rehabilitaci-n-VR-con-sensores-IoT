import { jsPDF } from 'jspdf';
import type { ReportePdfDatos } from './reporte-pdf';
import { resumirElevacion, graficoElevacion, alertasElevacion, LIMITACION_ELEVACION } from '../shared/elevacion-frontal/scaption';
export function crearReporteElevacion(datos:ReportePdfDatos):jsPDF {
 const registro=datos.elevacion!;
 if(registro.estado!=='listo'||!registro.registro.disponible||registro.sesionId!==datos.sesion.id||registro.ejercicioId!==datos.sesion.ejercicioId||registro.registro.muestras.some(r=>r.session_id!==datos.sesion.id||r.exercise_id!==datos.sesion.ejercicioId))throw new Error('Las mediciones no corresponden al informe.');
 const doc=new jsPDF({unit:'mm',format:'a4'});let y=22;
 const espacio=(height:number)=>{if(y+height>275){doc.addPage();y=22;}};
 const text=(value:string,size=10)=>{doc.setFontSize(size);doc.setTextColor(35);for(const line of doc.splitTextToSize(value,174)){espacio(size*.45+2);doc.text(line,18,y);y+=size*.45+2;}y+=2;};
 const num=(n:number|null)=>n===null?'Sin datos':n.toFixed(1);
 const r=resumirElevacion(registro.registro.muestras),g=graficoElevacion(registro.registro.muestras);
 text('RehabVR | Elevación de brazos · Solo visor',17);text('Paciente: '+datos.paciente,12);text('Ejercicio: '+datos.ejercicio);
 text('Sesión: '+datos.sesion.id);text('Inicio: '+new Date(datos.sesion.iniciadaEn).toLocaleString('es-CL')+' | '+datos.sesion.estado);
 text('Emitido: '+new Date().toLocaleString('es-CL'));text(LIMITACION_ELEVACION,9);
 text('Repeticiones registradas durante trabajo: '+num(r.repeticiones),12);
 text('El visor reconoce una repetición al mantener el objetivo. No confirma un descenso completo. Se cuentan eventos distintos, sin sumar el contador de cada muestra.',9);
 text(`Máxima estimada izquierda / derecha: ${num(r.izquierda)} / ${num(r.derecha)} grados.`);
 text(`Postura: ${r.correctas} muestras dentro del criterio, ${r.incorrectas} fuera del criterio y ${r.sinEvaluar} sin evaluar. ${r.sinSeguimiento} con seguimiento incompleto. No son segundos ni errores independientes.`);
 if(!r.trabajo.length)text('No hay mediciones de trabajo registradas para esta sesión.');
 if(r.izquierda!==null||r.derecha!==null){
  espacio(88);text('Elevación durante trabajo: izquierda violeta / derecha verde',11);const top=y;
  doc.setDrawColor(190);doc.setFontSize(8);
  for(const t of [0,90,180]){const py=top+(180-t)/180*60;doc.line(28,py,185,py);doc.text(String(t)+'°',18,py+1);}
  for(const [segments,color] of [[g.izquierda,[117,107,228]],[g.derecha,[9,152,134]]] as const){doc.setDrawColor(color[0],color[1],color[2]);doc.setFillColor(color[0],color[1],color[2]);doc.setLineWidth(.5);
   for(const segment of segments){let prev:{x:number;y:number}|undefined;for(const p of segment){const q={x:28+(p.x-45)/600*157,y:top+(p.y-30)/180*60};if(prev)doc.line(prev.x,prev.y,q.x,q.y);else if(segment.length===1)doc.circle(q.x,q.y,.8,'F');prev=q;}}
  }
  doc.text('0 s',28,top+66);doc.text(num(g.duracion)+' s',185,top+66,{align:'right'});y=top+75;
  text('Se interrumpen las curvas ante pérdida de datos, descansos, cambio de ciclo o captura y huecos mayores a 3 segundos.',9);
 }
 if(datos.tendenciaElevacion?.length){text('Comparación descriptiva de sesiones nuevas',12);for(const t of datos.tendenciaElevacion)text(`${new Date(t.fecha).toLocaleString('es-CL')} | ${t.estado} | Máx. I/D: ${num(t.resumen.izquierda)}/${num(t.resumen.derecha)} grados | Repeticiones: ${num(t.resumen.repeticiones)}`,9);text('Las condiciones y calibración pueden cambiar. La elevación no equivale a porcentaje de recuperación.',9);}
 if(r.trabajo.length){text('Muestras de trabajo de la sesión',12);for(const m of r.trabajo)text(`${new Date(m.recorded_at).toLocaleTimeString('es-CL')} | Serie ${m.series_index} | I/D ${num(m.left_elevation_deg)}/${num(m.right_elevation_deg)} grados | ${m.sample_kind==='repetition'?'Repetición':'Periódica'} | ${alertasElevacion(m).join('; ')}`,8);}
 return doc;
}
