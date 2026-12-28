import { crearReporteElevacion } from './reporte-elevacion';
import type { DatosElevacionSesion } from '../shared/elevacion-frontal/elevacion-frontal.component';
import type { TendenciaElevacion } from '../shared/elevacion-frontal/scaption';
import { Injectable } from '@angular/core';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { jsPDF } from 'jspdf';
import type { LecturaSensorIoT, SesionParaLecturas } from './rehab-data.service';
import { graficarSesion, sinRegistroPostura, RegistroPosturaSesion } from '../shared/lecturas-distancia/postura';
import { crearReporteEstabilizacion, TendenciaEstabilizacion } from './reporte-estabilizacion';
import type { DatosEstabilizacionSesion } from '../shared/estabilizacion/lecturas-estabilizacion.component';

export interface ResumenSesionPdf { sesionId:string; fecha:string; estado:string; sensorId:string; recorrido:number|null; muestras:number; }
export interface ReportePdfDatos {
  elevacion?: DatosElevacionSesion; tendenciaElevacion?: TendenciaElevacion[];
  paciente:string; ejercicio:string; sesion:SesionParaLecturas; sensor:string; sensorId:string;
  lecturas:LecturaSensorIoT[]; registroPostura?:RegistroPosturaSesion; periodo:string; asignadas:number|null; completadas:number; tendencia:ResumenSesionPdf[];
  estabilizacion?: DatosEstabilizacionSesion; tendenciaEstabilizacion?: TendenciaEstabilizacion[];
}
const SavePdf = registerPlugin<{save(options:{fileName:string; base64:string}):Promise<{cancelled:boolean}>}>('SavePdf');

@Injectable({providedIn:'root'})
export class ReportePdfService {
  crearDocumento(datos:ReportePdfDatos):jsPDF {
    if (datos.elevacion) return crearReporteElevacion(datos);
    if (datos.estabilizacion) return crearReporteEstabilizacion(datos);
    const doc = new jsPDF({unit:'mm',format:'a4'});
    const {resumen,grafico,postura,marcasPostura,huecos}=graficarSesion(datos.lecturas,datos.sensorId,datos.registroPostura ?? sinRegistroPostura());
    let y = 22;
    const text = (value:string,size=10) => {
      doc.setFontSize(size);
      const lines:string[] = doc.splitTextToSize(value,174);
      for (const line of lines) {
        if (y>270) { doc.addPage(); y=22; }
        doc.text(line,18,y); y+=size*.45+1.5;
      }
      y+=2;
    };
    const numero=(n:number|null) => n===null ? 'Sin datos' : `${n.toFixed(2)} cm`;
    text('RehabVR | Informe de ejercicio',19);
    text(`Paciente: ${datos.paciente}`,12);
    text(`Ejercicio: ${datos.ejercicio}`);
    text(`Sesión: ${datos.sesion.id}`);
    text(`Inicio: ${new Date(datos.sesion.iniciadaEn).toLocaleString('es-CL')} | Estado: ${datos.sesion.estado}`);
    text(datos.sensorId ? 'Sensor: ' + datos.sensor + ' (' + datos.sensorId + ')' : 'Sensor: sin lecturas de distancia disponibles para esta sesión.');
    text(`Consulta: ${datos.periodo}. Emitido: ${new Date().toLocaleString('es-CL')}`);
    text(`Plan completo: ${datos.completadas} / ${datos.asignadas ?? 'meta incompleta'} sesiones de ejercicio. Citas con el kinesiólogo aparte.`);
    text(`Muestras representadas: ${resumen.puntos.length}. Omitidas por falta de validación, valor o fecha: ${resumen.descartadas}.`);
    const originales=datos.lecturas.filter(r=>r.sensorId===datos.sensorId&&r.unidad==='cm');
    const sinRango=originales.filter(r=>r.enRango==null).length;
    if(sinRango) text(`${sinRango} lecturas sin evaluación de rango configurado; no se clasifican como correctas o incorrectas.`,9);
    const historicas=originales.filter(r=>r.capturaValidada==null).length;
    text(!originales.length ? 'Esta sesión no tiene lecturas de distancia. El informe conserva los datos de la sesión y del plan, sin medidas de movimiento.' : historicas ? `Incluye ${historicas} muestras históricas sin verificación de postura.` : 'Solo intervalos de trabajo y postura confirmados por VR. Esto no valida calidad clínica.');
    text(`Mínima: ${numero(resumen.minimo)} | Máxima: ${numero(resumen.maximo)} | Variación: ${numero(resumen.recorrido)}`,11);
    text('Pérdidas de postura registradas: ' + (postura.cantidad === null ? 'Sin datos' : postura.cantidad),12);
    text(postura.aviso || 'Cada pausa por postura cuenta una vez. No incluye descansos, preparación ni desconexiones.',9);
    if(postura.inicio!==null) text('Registro VR desde: '+new Date(postura.inicio).toLocaleString('es-CL')+'. No describe los intervalos sin observación.',9);
    if (resumen.puntos.length || marcasPostura.length) {
    if (y+90>270) { doc.addPage(); y=22; }
    text('Movimiento y pérdidas de postura en el tiempo',11);
    text('Violeta: distancia (cm). Rojo discontinuo: pérdida de postura. Sombreado: sin lecturas.',9);
    const top=y, left=25, width=160, height=62;
    doc.setFillColor(235,239,244); doc.setTextColor(70); doc.setFontSize(8);
    for (const hueco of huecos) {
      const x=left+(hueco.x-58)/622*width, w=hueco.ancho/622*width;
      doc.setFillColor(235,239,244);
      doc.rect(x,top,w,height,'F');
      if(w>=7) doc.text(String(hueco.numero),x+w/2,top+5,{align:'center'});
    }
    doc.setDrawColor(190); doc.setTextColor(70); doc.setFontSize(8);
    for (let i=0;i<(resumen.puntos.length ? 3 : 0);i++) {
      const gy=top+i*height/2; doc.line(left,gy,left+width,gy);
      doc.text((grafico.maximo-(grafico.maximo-grafico.minimo)*i/2).toFixed(1),left-2,gy+1,{align:'right'});
    }
    doc.setDrawColor(183,35,45); doc.setLineWidth(.4); doc.setLineDashPattern([1,1],0);
    for(const marca of marcasPostura) { const mx=left+(marca.x-58)/622*width; doc.line(mx,top,mx,top+height); }
    doc.setLineDashPattern([],0);
    doc.setDrawColor(83,79,210); doc.setFillColor(83,79,210); doc.setLineWidth(.55);
    // Usar la misma reducción de extremos y huecos que el gráfico en pantalla.
    const map=(x:number,py:number)=>({x:left+(x-58)/622*width,y:top+(py-30)/190*height});
    for (const path of grafico.trazos) {
      let previo:{x:number;y:number}|undefined;
      const pattern = /[ML]([\d.]+),([\d.]+)/g;
      let m: RegExpExecArray | null;
      while ((m = pattern.exec(path)) !== null) {
        const p=map(Number(m[1]),Number(m[2]));
        if (previo) doc.line(previo.x,previo.y,p.x,p.y); previo=p;
      }
    }
    for (const marca of grafico.marcas) { const p=map(marca.x,marca.y); doc.circle(p.x,p.y,1,'F'); }
    doc.text('0 s',left,top+height+5); doc.text(`${grafico.duracion.toFixed(1)} s`,left+width,top+height+5,{align:'right'});
    doc.setTextColor(35); y=top+height+14;
    text('Inicio del eje: '+new Date(grafico.inicio).toLocaleString('es-CL')+'. Las marcas de postura no representan centímetros.',9);
    if(huecos.length) {
      text('Intervalos sin lecturas',12);
      text('El sombreado indica ausencia de mediciones representadas. Puede incluir descanso, espera de postura o falta de datos; la duración no equivale a un descanso confirmado.',9);
      for(const h of huecos) text(`${h.numero}. ${h.desde.toFixed(1)}–${h.hasta.toFixed(1)} s desde el inicio del eje | ${h.segundos.toFixed(1)} s sin lecturas`+(h.perdidas ? ` | ${h.perdidas} pérdidas de postura registradas en ese intervalo.` : '.'),9);
    }
    } else { text('Sin gráfico: no hay muestras válidas para representar.'); }
    text('Sensor sujeto al cuerpo, dirigido a pared/respaldo. La distancia puede cambiar por movimiento del tronco. No equivale a ROM articular en grados ni mide simetría escapular. Mantener colocación y referencia para comparar. Huecos mayores a 3 segundos no se unen.',9);
    if (datos.tendencia.length) {
      text('Comparación descriptiva: hasta 10 sesiones del ejercicio',13);
      for (const r of datos.tendencia) text(`${new Date(r.fecha).toLocaleString('es-CL')} | ${r.estado} | sensor ${r.sensorId.slice(0,8)} | variación ${numero(r.recorrido)} | ${r.muestras} muestras`,9);
      text('Una mayor variación no implica por sí sola mejor recuperación. Comparar el mismo sensor y condiciones.',9);
    }
    if(marcasPostura.length) {
      text('Pérdidas de postura confirmadas por el control VR',13);
      for(const e of marcasPostura) text('Serie '+e.serie+' | '+new Date(e.registradaEn).toLocaleString('es-CL'),9);
    }
    // Se incluyen los valores reales paginados; no sustituirlos por una curva sintetizada.
    if (resumen.puntos.length) text('Valores representados de la sesión seleccionada',13);
    for (const p of resumen.puntos) text(`${new Date(p.tiempo).toLocaleString('es-CL')}     ${p.valor.toFixed(2)} cm`,8);
    const pages=doc.getNumberOfPages();
    for(let page=1;page<=pages;page++) {
      doc.setPage(page); doc.setFontSize(8); doc.setTextColor(100);
      doc.text(`RehabVR | Registro descriptivo | Página ${page} de ${pages}`,18,287);
    }
    return doc;
  }
  async generarReporte(datos:ReportePdfDatos):Promise<'guardado'|'cancelado'|'navegador'> {
    const doc=this.crearDocumento(datos);
    const nombre=`RehabVR-${datos.sesion.id}-${Date.now()}.pdf`;
    if (Capacitor.getPlatform()==='android') {
      const base64=doc.output('datauristring').split(',')[1];
      const result=await SavePdf.save({fileName:nombre,base64});
      return result.cancelled ? 'cancelado' : 'guardado';
    }
    await doc.save(nombre,{returnPromise:true});
    return 'navegador';
  }
}
