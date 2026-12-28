import { jsPDF } from 'jspdf';
import type { ReportePdfDatos } from './reporte-pdf';
import { FuenteAngulo, nombreFuente, resumirEstabilizacion } from '../shared/estabilizacion/estabilizacion';
import { resumirPostura } from '../shared/lecturas-distancia/postura';
import { graficarSesion } from '../shared/lecturas-distancia/postura';

export interface TendenciaEstabilizacion {
  sesionId: string; fecha: string; estado: string; fuente: FuenteAngulo;
  izquierda: number | null; derecha: number | null; apoyo: number | null;
  repsIzquierda: number | null; repsDerecha: number | null; muestras: number;
  distancias?: {sensorId: string; nombre: string; minimo: number | null; maximo: number | null; variacion: number | null; muestras: number}[];
}

export function crearReporteEstabilizacion(datos: ReportePdfDatos): jsPDF {
  const registro = datos.estabilizacion!;
  const resumen = resumirEstabilizacion(registro.registro.muestras, registro.fuente);
  const postura = resumirPostura(registro.registroPostura);
  const doc = new jsPDF({unit: 'mm', format: 'a4'});
  let y = 22;
  const espacio = (alto: number) => { if (y + alto > 270) { doc.addPage(); y = 22; } };
  const texto = (value: string, size = 10) => {
    doc.setFontSize(size); doc.setTextColor(35);
    for (const line of doc.splitTextToSize(value, 174)) { espacio(size * .45 + 2); doc.text(line, 18, y); y += size * .45 + 2; }
    y += 2;
  };
  const numero = (n: number | null, unidad = '') => n === null ? 'Sin datos' : n.toLocaleString('es-CL', {maximumFractionDigits: 1}) + unidad;
  texto('RehabVR | Estabilización escapular', 18);
  texto('Paciente: ' + datos.paciente, 12); texto('Ejercicio: ' + datos.ejercicio);
  texto('Sesión: ' + datos.sesion.id);
  texto('Inicio: ' + new Date(datos.sesion.iniciadaEn).toLocaleString('es-CL') + ' | Estado: ' + datos.sesion.estado);
  texto('Consulta: ' + datos.periodo + '. Emitido: ' + new Date().toLocaleString('es-CL'));
  texto(`Plan completo: ${datos.completadas} / ${datos.asignadas ?? 'meta incompleta'} sesiones de ejercicio.`);
  texto(nombreFuente(registro.fuente), 12);
  texto('El ángulo corresponde a la elevación del brazo. No representa directamente ROM escapular ni porcentaje de recuperación.', 9);
  if (registro.registro.aviso) texto(registro.registro.aviso);
  texto('Repeticiones informadas I / D: ' + numero(resumen.repeticionesIzquierda) + ' / ' + numero(resumen.repeticionesDerecha));
  texto('Muestras con apoyo estable: ' + numero(resumen.apoyoPorcentaje, '%') + ` (${resumen.correctas}/${resumen.observadas} observadas).`);
  texto(`Muestras periódicas: ${resumen.muestras}. Sin seguimiento del apoyo: ${resumen.sinSeguimientoApoyo}. Sin ángulo: ${resumen.sinSeguimientoBrazo}.`);
  texto(`Ciclos de conteo: ${resumen.ciclos}. Se usa el máximo de cada contador por ciclo; no se suman lecturas repetidas. Porcentaje calculado sobre muestras observadas, no segundos.`, 9);
  if (!resumen.trabajo.length) {
    texto('No hay mediciones detalladas de trabajo registradas para esta sesión.');
    if (registro.apoyoAnterior.puntos.length) texto(`Registro anterior: ${registro.apoyoAnterior.correctas} de ${registro.apoyoAnterior.puntos.length} muestras con Apoyo correcto. No distingue pérdida de seguimiento ni fase y no contiene ángulos/repeticiones.`);
  }
  for (const [titulo, brazo] of [['Brazo izquierdo', resumen.izquierda], ['Brazo derecho', resumen.derecha]] as const) {
    espacio(100); texto(titulo, 12);
    texto(`Elevación mínima: ${numero(brazo.minimo, '°')} | Máxima: ${numero(brazo.maximo, '°')} | ${brazo.puntos.length} muestras.`);
    if (!brazo.puntos.length) continue;
    const top = y, left = 25, width = 160, height = 55, g = brazo.grafico;
    doc.setFontSize(8); doc.setTextColor(70); doc.setDrawColor(190);
    for (let i = 0; i < 3; i++) {
      const gy = top + i * height / 2; doc.line(left, gy, left + width, gy);
      doc.text((g.maximo - (g.maximo - g.minimo) * i / 2).toFixed(1) + '°', left - 2, gy + 1, {align: 'right'});
    }
    const punto = (x: number, py: number) => ({x: left + (x - 58) / 622 * width, y: top + (py - 30) / 190 * height});
    doc.setDrawColor(83,79,210); doc.setFillColor(83,79,210); doc.setLineWidth(.55);
    for (const path of g.trazos) {
      let previo: {x: number; y: number} | undefined;
      const pattern = /[ML]([\d.]+),([\d.]+)/g;
      let m: RegExpExecArray | null;
      while ((m = pattern.exec(path)) !== null) {
        const p = punto(Number(m[1]), Number(m[2]));
        if (previo) doc.line(previo.x, previo.y, p.x, p.y); previo = p;
      }
    }
    for (const m of g.marcas) { const p = punto(m.x, m.y); doc.circle(p.x, p.y, 1, 'F'); }
    doc.text('0 s', left, top + height + 5); doc.text(g.duracion.toFixed(1) + ' s', left + width, top + height + 5, {align: 'right'});
    y = top + height + 14;
  }
  texto('Las curvas se interrumpen ante pérdida de seguimiento, cambio de brazo, origen o ciclo y huecos superiores a 3 segundos. Los datos ausentes no se reemplazan por cero.', 9);
  texto('Pérdidas de postura registradas: ' + numero(postura.cantidad));
  if (postura.aviso) texto(postura.aviso, 9);
  const distancia = registro.distancia;
  if (distancia?.estado === 'listo') {
    if (distancia.sesionId !== datos.sesion.id || distancia.ejercicioId !== datos.sesion.ejercicioId) {
      throw new Error('Las distancias no corresponden a la sesión del informe.');
    }
    espacio(55);
    texto('Sensor ultrasónico | Distancia en centímetros', 13);
    const originales = distancia.lecturas.filter(r => r.sesionId === datos.sesion.id && r.ejercicioId === datos.sesion.ejercicioId);
    const lectura = graficarSesion(originales, distancia.sensorId, distancia.registroPostura);
    const d = lectura.resumen, g = lectura.grafico;
    const sinRango = originales.filter(r => r.sensorId === distancia.sensorId && r.unidad === 'cm' && r.enRango == null).length;
    if (sinRango) texto(`${sinRango} lecturas sin evaluación de rango configurado; no se clasifican como correctas o incorrectas.`, 9);
    texto('Sensor: ' + (distancia.nombre || 'Sin lecturas de distancia'));
    texto(`Mínima: ${numero(d.minimo, ' cm')} | Máxima: ${numero(d.maximo, ' cm')} | Variación: ${numero(d.recorrido, ' cm')} | ${d.puntos.length} lecturas.`);
    texto('Mediciones de la misma sesión, obtenidas por Raspberry. No se convierten en ángulos ni porcentaje de recuperación. La comparación requiere conservar montaje y referencia.', 9);
    const historicas = originales.filter(r => r.sensorId === distancia.sensorId && r.unidad === 'cm' && r.capturaValidada == null).length;
    if (historicas) texto(`Incluye ${historicas} muestras históricas sin verificación de postura.`, 9);
    if (d.puntos.length) {
      espacio(80); const top=y,left=28,width=155,height=50;
      doc.setFontSize(8); doc.setLineWidth(.2); doc.setDrawColor(190); doc.setTextColor(70);
      for(let i=0;i<3;i++){const gy=top+i*height/2; doc.line(left,gy,left+width,gy); doc.text(numero(g.maximo-(g.maximo-g.minimo)*i/2),left-2,gy+1,{align:'right'});}
      const point=(x:number,py:number)=>({x:left+(x-58)/622*width,y:top+(py-30)/190*height});
      doc.setDrawColor(16,120,100);doc.setFillColor(16,120,100);doc.setLineWidth(.5);
      for(const path of g.trazos){let before:{x:number;y:number}|undefined;const re=/[ML]([\d.]+),([\d.]+)/g;let m:RegExpExecArray|null;
        while((m=re.exec(path))!==null){const p=point(Number(m[1]),Number(m[2]));if(before)doc.line(before.x,before.y,p.x,p.y);before=p;}}
      for(const mark of g.marcas){const p=point(mark.x,mark.y);doc.circle(p.x,p.y,1,'F');}
      doc.text('cm',left,top-3);doc.text('0 s',left,top+height+5);doc.text(numero(g.duracion)+' s',left+width,top+height+5,{align:'right'});
      y=top+height+14;
      texto('Inicio del eje: '+new Date(g.inicio).toLocaleString('es-CL')+'. Los huecos de captura se conservan.',9);
    }
    if(d.descartadas) texto(`${d.descartadas} lecturas excluidas por falta de confirmación de captura o valor/fecha inválidos.`,9);
  }
  texto(`Excluidas: ${resumen.simuladas} muestras de simulación y ${resumen.fueraTrabajo} de espera/descanso.`, 9);
  if (datos.tendenciaEstabilizacion?.length) {
    texto('Comparación de sesiones', 13);
    for (const r of datos.tendenciaEstabilizacion) {
      texto(`${new Date(r.fecha).toLocaleString('es-CL')} | ${r.estado} | ${nombreFuente(r.fuente)}\nMáxima I/D: ${numero(r.izquierda, '°')} / ${numero(r.derecha, '°')} | Apoyo: ${numero(r.apoyo, '%')} | Reps. I/D: ${numero(r.repsIzquierda)} / ${numero(r.repsDerecha)}.`, 9);
      for(const d of r.distancias ?? []) texto(`${d.nombre}: mínima ${numero(d.minimo,' cm')}, máxima ${numero(d.maximo,' cm')}, variación ${numero(d.variacion,' cm')}; ${d.muestras} lecturas.`,9);
    }
  }
  texto('Comparar el mismo brazo, origen, colocación y calibración. Una mayor elevación o porcentaje de apoyo no acredita por sí solo recuperación clínica.', 9);
  const filas = resumen.trabajo.filter(m => m.angle_source === registro.fuente);
  if (filas.length) texto('Detalle: hasta las últimas 200 muestras del origen seleccionado', 12);
  for (const m of filas.slice(-200)) texto(`${new Date(m.recorded_at).toLocaleString('es-CL')} | ${m.arm_side === 'left' ? 'I' : 'D'} | ${m.arm_tracked ? numero(m.elevation_degrees, '°') : 'Sin seguimiento'} | Apoyo: ${!m.support_tracked ? 'Sin seguimiento' : m.posture_correct ? 'estable' : 'fuera de condición'} | Reps. ${m.reps_left}/${m.reps_right}`, 8);
  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page); doc.setFontSize(8); doc.setTextColor(100);
    doc.text(`RehabVR | Registro descriptivo | Página ${page} de ${pages}`, 18, 287);
  }
  return doc;
}
