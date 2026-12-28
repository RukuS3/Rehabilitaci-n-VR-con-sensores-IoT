import type { LecturaSensorIoT } from '../../services/rehab-data.service';
import { resumirDistancia, trazarDistancia } from './distancia';

export interface EventoPosturaSesion {
  id: number; sesionId: string; tipo: 'monitor_started' | 'posture_loss';
  registradaEn: string; serie: number;
}
export interface RegistroPosturaSesion { disponible: boolean; eventos: EventoPosturaSesion[]; aviso: string; }
export interface IntervaloSinLecturas {
  inicio:number; fin:number; segundos:number; desde:number; hasta:number;
  x:number; ancho:number; perdidas:number; numero:number;
}
export const sinRegistroPostura = (): RegistroPosturaSesion => ({
  disponible: false, eventos: [], aviso: 'Registro de pérdidas de postura no disponible para esta consulta.',
});

export function resumirPostura(registro: RegistroPosturaSesion) {
  const vistos = new Set<number>();
  const eventos = registro.eventos.filter(e => {
    if (!Number.isSafeInteger(e.id) || vistos.has(e.id) || !Number.isFinite(Date.parse(e.registradaEn))) return false;
    vistos.add(e.id); return true;
  }).sort((a,b) => Date.parse(a.registradaEn)-Date.parse(b.registradaEn) || a.id-b.id);
  const inicio = eventos.find(e => e.tipo === 'monitor_started');
  const perdidas = eventos.filter(e => e.tipo === 'posture_loss');
  const confirmado = registro.disponible && !!inicio;
  return { perdidas, inicio: inicio ? Date.parse(inicio.registradaEn) : null,
    cantidad: confirmado ? perdidas.length : null,
    aviso: registro.aviso || (!inicio ? 'Sin registro de eventos VR en esta sesión. No equivale a cero pérdidas de postura.' : ''),
  };
}

export function graficarSesion(lecturas: LecturaSensorIoT[], sensorId: string, registro: RegistroPosturaSesion) {
  const resumen = resumirDistancia(lecturas, sensorId);
  const postura = resumirPostura(registro);
  const tiempos = [...resumen.puntos.map(p=>p.tiempo), ...postura.perdidas.map(e=>Date.parse(e.registradaEn))];
  if (postura.inicio !== null) tiempos.push(postura.inicio);
  let inicio = Infinity, fin = -Infinity;
  for (const t of tiempos) { inicio=Math.min(inicio,t); fin=Math.max(fin,t); }
  const intervalo = tiempos.length ? {inicio, fin} : undefined;
  const grafico = trazarDistancia(resumen.puntos, intervalo, postura.perdidas.map(e=>Date.parse(e.registradaEn)));
  const marcasPostura = postura.perdidas.map(e=>({
    ...e, segundos:(Date.parse(e.registradaEn)-grafico.inicio)/1000,
    x:58+(Date.parse(e.registradaEn)-grafico.inicio)/1000/Math.max(grafico.duracion,1)*622,
  }));
  // Describir ausencia de mediciones, sin inferir duración de una pausa ni
  // descansos que no tienen un historial de inicio/fin en el protocolo actual.
  const limites = [...new Set([grafico.inicio, ...resumen.puntos.map(p=>p.tiempo),
    grafico.inicio + grafico.duracion * 1000])].sort((a,b)=>a-b);
  const huecos: IntervaloSinLecturas[] = [];
  const eventosTiempo = postura.perdidas.map(e=>Date.parse(e.registradaEn));
  let cursorEvento = 0;
  for (let i=1; i<limites.length; i++) {
    const inicio = limites[i-1], fin = limites[i], segundos = (fin-inicio)/1000;
    if (segundos <= 3) continue;
    const x = 58+(inicio-grafico.inicio)/1000/Math.max(grafico.duracion,1)*622;
    while(cursorEvento<eventosTiempo.length && eventosTiempo[cursorEvento]<inicio) cursorEvento++;
    let perdidas=0;
    while(cursorEvento<eventosTiempo.length && eventosTiempo[cursorEvento]<fin) { perdidas++; cursorEvento++; }
    huecos.push({ inicio, fin, segundos, desde:(inicio-grafico.inicio)/1000,
      hasta:(fin-grafico.inicio)/1000, x, ancho:segundos/Math.max(grafico.duracion,1)*622,
      perdidas, numero:huecos.length+1 });
  }
  return { resumen, postura, grafico, marcasPostura, huecos };
}
