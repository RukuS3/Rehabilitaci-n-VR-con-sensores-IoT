import type { LecturaSensorIoT } from '../../services/rehab-data.service';
import { trazarDistancia } from '../lecturas-distancia/distancia';

export type FuenteAngulo = 'hand_tracking' | 'imu' | 'external';
export interface MuestraEstabilizacion {
  id: number; session_id: string; exercise_id: string; client_sample_id: string;
  acquisition_run_id: string; cycle_id: string; sample_sequence: number;
  recorded_at: string; received_at: string;
  sample_kind: 'periodic' | 'repetition'; protocol_phase: 'espera' | 'trabajo' | 'descanso';
  series_index: number; exercise_phase: 'Ready' | 'Lifting' | 'Lowering' | 'Done';
  arm_side: 'left' | 'right'; angle_source: FuenteAngulo; simulated: boolean;
  arm_tracked: boolean; elevation_degrees: number | null;
  support_tracked: boolean; posture_correct: boolean | null;
  head_drift_m: number | null; face_lift_degrees: number | null;
  reps_left: number; reps_right: number;
}
export interface RegistroEstabilizacion { disponible: boolean; muestras: MuestraEstabilizacion[]; aviso: string; }

export function esEstabilizacion(nombre: string): boolean {
  const n = nombre.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  return (n.includes('estabiliz') && n.includes('escapul')) || n.includes('cuadrup') || n.includes('cuatro apoyos');
}
export function nombreFuente(fuente: FuenteAngulo): string {
  return fuente === 'imu' ? 'Ángulo aportado por IMU del brazo' : fuente === 'external' ? 'Ángulo de fuente externa sin identificar' : 'Ángulo estimado por el visor';
}

/** No convertir NULL en cero: cero grados sí es una medición posible. */
export function validarMuestra(row: any, sesionId: string, ejercicioId: string): MuestraEstabilizacion {
  const entero = (n: any, min: number, max = Number.MAX_SAFE_INTEGER) => typeof n === 'number' && Number.isSafeInteger(n) && n >= min && n <= max;
  const numero = (n: any, min: number, max: number) => n === null || (typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max);
  if (!row || row.session_id !== sesionId || row.exercise_id !== ejercicioId || !entero(row.id, 1) ||
      !entero(row.sample_sequence, 0) || !entero(row.series_index, 1) || !entero(row.reps_left, 0, 10000) || !entero(row.reps_right, 0, 10000) ||
      !['periodic', 'repetition'].includes(row.sample_kind) || !['espera', 'trabajo', 'descanso'].includes(row.protocol_phase) ||
      !['Ready', 'Lifting', 'Lowering', 'Done'].includes(row.exercise_phase) || !['left', 'right'].includes(row.arm_side) ||
      !['hand_tracking', 'imu', 'external'].includes(row.angle_source) || typeof row.simulated !== 'boolean' ||
      typeof row.arm_tracked !== 'boolean' || typeof row.support_tracked !== 'boolean' ||
      !numero(row.elevation_degrees, 0, 180) || (row.arm_tracked !== (row.elevation_degrees !== null)) ||
      (row.support_tracked ? typeof row.posture_correct !== 'boolean' : row.posture_correct !== null) ||
      !numero(row.head_drift_m, 0, 20) || !numero(row.face_lift_degrees, 0, 180) ||
      !Number.isFinite(Date.parse(row.recorded_at)) || !Number.isFinite(Date.parse(row.received_at)) ||
      !['client_sample_id', 'acquisition_run_id', 'cycle_id'].every(k => typeof row[k] === 'string' && row[k].length > 0)) {
    throw new Error('Se recibió una muestra de estabilización inválida. No se presenta un resumen parcial.');
  }
  return row;
}

export function resumirEstabilizacion(muestras: MuestraEstabilizacion[], fuente: FuenteAngulo = 'hand_tracking') {
  // No mezclar las sesiones aunque un consumidor entregue datos incorrectos.
  const sesiones = new Set(muestras.map(m => m.session_id));
  if (sesiones.size > 1) throw new Error('El resumen debe corresponder a una sola sesión.');
  const ids = new Set<string>();
  const unicas = muestras.filter(m => {
    if (ids.has(m.client_sample_id)) return false;
    ids.add(m.client_sample_id); return true;
  }).sort((a, b) => Date.parse(a.recorded_at) - Date.parse(b.recorded_at) || a.id - b.id);
  const trabajo = unicas.filter(m => !m.simulated && m.protocol_phase === 'trabajo');
  const periodicas = trabajo.filter(m => m.sample_kind === 'periodic');
  const observadas = periodicas.filter(m => m.support_tracked && m.posture_correct !== null);
  const correctas = observadas.filter(m => m.posture_correct).length;
  const ciclos = new Map<string, {izquierda: number; derecha: number}>();
  // Cada contador pertenece a un ciclo. Se usa su máximo, nunca la suma de las muestras.
  for (const m of trabajo) {
    const anterior = ciclos.get(m.cycle_id) ?? {izquierda: 0, derecha: 0};
    ciclos.set(m.cycle_id, {izquierda: Math.max(anterior.izquierda, m.reps_left), derecha: Math.max(anterior.derecha, m.reps_right)});
  }
  const fuentes = [...new Set(trabajo.map(m => m.angle_source))];
  const tiempos = trabajo.map(m => Date.parse(m.recorded_at));
  const inicio = tiempos.length ? tiempos[0] : 0, fin = tiempos.length ? tiempos[tiempos.length - 1] : 0;
  const porBrazo = (lado: 'left' | 'right') => {
    const elegidas = trabajo.filter(m => m.arm_side === lado);
    const puntos = elegidas.filter(m => m.angle_source === fuente && m.arm_tracked && m.elevation_degrees !== null)
      .map(m => ({id: m.id, tiempo: Date.parse(m.recorded_at), valor: m.elevation_degrees!}));
    let ciclo = '', origen = '';
    const cortes = trabajo.filter(m => {
      const cambio = ciclo !== m.cycle_id || origen !== m.angle_source;
      ciclo = m.cycle_id; origen = m.angle_source;
      return cambio || m.arm_side !== lado || !m.arm_tracked;
    }).map(m => Date.parse(m.recorded_at));
    const grafico = trazarDistancia(puntos, {inicio, fin}, cortes);
    return {puntos, grafico, maximo: puntos.length ? puntos.reduce((v, p) => Math.max(v, p.valor), -Infinity) : null,
      minimo: puntos.length ? puntos.reduce((v, p) => Math.min(v, p.valor), Infinity) : null};
  };
  return {trabajo, periodicas, fuentes, inicio, fin, izquierda: porBrazo('left'), derecha: porBrazo('right'),
    muestras: periodicas.length, observadas: observadas.length, correctas,
    apoyoPorcentaje: observadas.length ? correctas / observadas.length * 100 : null,
    sinSeguimientoApoyo: periodicas.length - observadas.length,
    sinSeguimientoBrazo: periodicas.filter(m => !m.arm_tracked).length,
    repeticionesIzquierda: trabajo.length ? [...ciclos.values()].reduce((n, c) => n + c.izquierda, 0) : null,
    repeticionesDerecha: trabajo.length ? [...ciclos.values()].reduce((n, c) => n + c.derecha, 0) : null,
    ciclos: ciclos.size, simuladas: unicas.filter(m => m.simulated).length,
    fueraTrabajo: unicas.filter(m => !m.simulated && m.protocol_phase !== 'trabajo').length};
}

/** Compatibilidad con el registro lógico 1 Hz que ya utiliza SRDAlignmentLogger. */
export function resumirApoyoAnterior(lecturas: LecturaSensorIoT[], sensorIds: string[]) {
  const puntos = lecturas.filter(r => sensorIds.includes(r.sensorId) && r.unidad === 'estado' &&
    (r.valor === 0 || r.valor === 1) && Number.isFinite(Date.parse(r.registradaEn)))
    .sort((a, b) => Date.parse(a.registradaEn) - Date.parse(b.registradaEn) || a.id - b.id);
  return {puntos, correctas: puntos.filter(r => r.valor === 1).length};
}
