import type { LecturaSensorIoT } from '../../services/rehab-data.service';

export interface PuntoDistancia { id: number; tiempo: number; valor: number; }

// Datos descriptivos: ni in_range ni una medida en cm prueban postura o ROM.
export function resumirDistancia(lecturas: LecturaSensorIoT[], sensorId: string) {
  const seleccion = lecturas.filter(r => r.sensorId === sensorId && r.unidad === 'cm');
  const puntos: PuntoDistancia[] = seleccion
    .filter(r => r.capturaValidada !== false && Number.isFinite(r.valor) && r.valor > 0 && Number.isFinite(Date.parse(r.registradaEn)))
    .map(r => ({ id: r.id, tiempo: Date.parse(r.registradaEn), valor: r.valor }))
    .sort((a, b) => a.tiempo - b.tiempo || a.id - b.id);
  if (!puntos.length) return { puntos, descartadas: seleccion.length, minimo: null, maximo: null, recorrido: null };
  let minimo = Infinity, maximo = -Infinity;
  for (const punto of puntos) { minimo = Math.min(minimo, punto.valor); maximo = Math.max(maximo, punto.valor); }
  return { puntos, descartadas: seleccion.length - puntos.length, minimo, maximo,
    recorrido: puntos.length >= 2 ? maximo - minimo : null };
}

export function trazarDistancia(puntos: PuntoDistancia[], intervalo?: {inicio:number; fin:number}, interrupciones: number[] = []) {
  if (!puntos.length) return { trazos: [], marcas: [], minimo: 0, maximo: 1, inicio: intervalo?.inicio ?? 0, duracion: intervalo ? Math.max(0,(intervalo.fin-intervalo.inicio)/1000) : 0 };
  let inferior = Infinity, superior = -Infinity;
  for (const p of puntos) { inferior = Math.min(inferior, p.valor); superior = Math.max(superior, p.valor); }
  const margen = Math.max((superior - inferior) * .1, .5);
  const minimo = Math.max(0, inferior - margen), maximo = superior + margen;
  const inicio = intervalo?.inicio ?? puntos[0].tiempo;
  const duracion = ((intervalo?.fin ?? puntos[puntos.length - 1].tiempo) - inicio) / 1000;
  // Separar huecos >3 s para no dibujar movimiento donde no hay muestras (captura nominal 1 Hz).
  const grupos: PuntoDistancia[][] = [[]];
  const cortes = [...interrupciones].filter(Number.isFinite).sort((a,b)=>a-b);
  let corte = 0;
  for (const p of puntos) {
    const grupo = grupos[grupos.length - 1];
    const anterior = grupo.length ? grupo[grupo.length - 1].tiempo : p.tiempo;
    while (corte < cortes.length && cortes[corte] <= anterior) corte++;
    const pausa = corte < cortes.length && cortes[corte] <= p.tiempo;
    if (grupo.length && (p.tiempo - anterior > 3000 || pausa)) grupos.push([p]);
    else grupo.push(p);
  }
  const coordenada = (p: PuntoDistancia) => ({
    x: 58 + ((p.tiempo - inicio) / 1000) / Math.max(duracion, 1) * 622,
    y: 220 - (p.valor - minimo) / (maximo - minimo) * 190,
    valor: p.valor, segundos: (p.tiempo - inicio) / 1000,
  });
  // Conservar los extremos de cada bloque visual. Las estadísticas usan TODAS las muestras.
  const reducido = (grupo: PuntoDistancia[]) => {
    if (grupo.length <= 1000) return grupo;
    const salida = [grupo[0]];
    const paso = Math.ceil(grupo.length / 500);
    for (let i = 1; i < grupo.length - 1; i += paso) {
      const bloque = grupo.slice(i, Math.min(i + paso, grupo.length - 1));
      const min = bloque.reduce((a, b) => a.valor <= b.valor ? a : b);
      const max = bloque.reduce((a, b) => a.valor >= b.valor ? a : b);
      salida.push(...[min, max].sort((a, b) => a.tiempo - b.tiempo || a.id - b.id));
    }
    salida.push(grupo[grupo.length - 1]);
    return salida;
  };
  return {
    minimo, maximo, duracion, inicio,
    trazos: grupos.filter(g => g.length > 1).map(g => reducido(g).map((p, i) => {
      const c = coordenada(p); return `${i ? 'L' : 'M'}${c.x.toFixed(2)},${c.y.toFixed(2)}`;
    }).join(' ')),
    marcas: grupos.filter(g => g.length === 1).map(g => coordenada(g[0])),
  };
}
