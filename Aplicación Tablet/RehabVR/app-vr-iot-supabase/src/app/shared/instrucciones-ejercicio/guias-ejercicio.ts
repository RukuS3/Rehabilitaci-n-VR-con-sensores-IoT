import { esElevacionFrontal } from '../elevacion-frontal/elevacion-frontal';

export type GuiaEjercicio = 'protraccion' | 'estabilizacion' | 'elevacion_frontal';

export interface PasoInstrucciones {
  titulo: string;
  subtitulo: string;
  /** Ruta relativa a assets/videos, sin extensión. También identifica la miniatura. */
  archivo: string;
  texto: string;
  clave: string;
  conAudio: boolean;
}

export const PASOS_ESCAPULARES: readonly PasoInstrucciones[] = [
  { titulo: 'Sensor', subtitulo: 'Prepara el dispositivo', archivo: 'escapular/sensores', texto: 'Observa la ubicación del sensor ultrasónico en la zona escapular. Sigue las indicaciones de tu kinesiólogo para colocarlo y fijarlo.', clave: 'El sensor debe permanecer sujeto durante el movimiento.', conAudio: false },
  { titulo: 'Postura', subtitulo: 'Encuentra tu posición', archivo: 'escapular/postura', texto: 'De pie frente a la pared, apoya las palmas a la altura de los hombros. Mantén los brazos extendidos, sin hiperextender los codos, y los hombros relajados.', clave: 'Mantén las manos apoyadas y los pies estables.', conAudio: false },
  { titulo: 'Movimiento', subtitulo: 'Protracción y retracción', archivo: 'escapular/movimiento', texto: 'Observa cómo las escápulas se separan en la protracción y se acercan en la retracción. Realiza el movimiento lentamente, según las indicaciones de tu kinesiólogo.', clave: 'El ángulo de los codos se mantiene: el movimiento ocurre en las escápulas.', conAudio: false },
];

// Orden del material entregado: 1.mp4, 2.mp4 y 3.mp4.
export const PASOS_ESTABILIZACION: readonly PasoInstrucciones[] = [
  { titulo: 'Postura', subtitulo: 'Posición inicial', archivo: 'estabilizacion-escapular/paso-1', texto: 'Observa la referencia de la posición inicial con las manos y las rodillas apoyadas en la colchoneta.', clave: 'Sigue la postura y las adaptaciones indicadas por tu kinesiólogo.', conAudio: true },
  { titulo: 'Sensores', subtitulo: 'Referencia de los sensores', archivo: 'estabilizacion-escapular/paso-2', texto: 'Este video muestra una referencia visual de dispositivos en la espalda y el brazo.', clave: 'La ubicación y la fijación de los sensores deben corresponder al equipo utilizado en tu sesión.', conAudio: true },
  { titulo: 'Movimiento', subtitulo: 'Estabilización escapular', archivo: 'estabilizacion-escapular/paso-3', texto: 'Observa la demostración del movimiento con apoyo en la colchoneta. Puedes pausar el video o repetirlo para revisar la secuencia.', clave: 'Realiza la variante y las repeticiones indicadas en tu pauta personalizada.', conAudio: true },
];

// Material actual del ejercicio 3: archivos 1, 2 y 3 entregados el 28/11/2026.
export const PASOS_ELEVACION_FRONTAL: readonly PasoInstrucciones[] = [
  { titulo: 'Preparación', subtitulo: 'Prepara el visor', archivo: 'elevacion-frontal/paso-1', texto: 'Observa la presentación con el visor y los pulgares hacia arriba. Este ejercicio utiliza el visor VR, sin sensor externo.', clave: 'Para comenzar, coloca el brazo abajo siguiendo tu pauta personalizada.', conAudio: true },
  { titulo: 'Movimiento', subtitulo: 'Elevación del brazo', archivo: 'elevacion-frontal/paso-2', texto: 'Mira la secuencia de subida y bajada. La indicación para este ejercicio es elevar el brazo recto hacia adelante hasta la altura del hombro, con el pulgar hacia arriba.', clave: 'El video es una referencia visual: no reproduzcas la apertura lateral ni la flexión de codos que aparecen en la demostración.', conAudio: true },
  { titulo: 'Repaso', subtitulo: 'Revisa la secuencia', archivo: 'elevacion-frontal/paso-3', texto: 'Revisa esta segunda demostración y pausa el video cuando lo necesites. Mantén como referencia la elevación hacia adelante y las indicaciones de tu kinesiólogo.', clave: 'El recorrido mostrado abre los brazos hacia los lados; para este ejercicio, sigue la pauta de brazo recto hacia adelante.', conAudio: true },
];

function normalizarNombre(nombre: string): string {
  return nombre.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').trim();
}

export function tieneGuiaEscapular(nombre: string): boolean {
  const texto = normalizarNombre(nombre);
  return texto.includes('escapul') && (texto.includes('protrac') || texto.includes('retrac'));
}

// Compatibilidad de la GUÍA con el nombre que aún conserva el catálogo.
// No usar este alias para reclasificar sesiones ni rutas de mediciones históricas.
export function esNombreAnteriorEjercicioTres(nombre: string): boolean {
  const texto = normalizarNombre(nombre);
  return texto === 'rotacion externa' || texto === 'manguito rotador' ||
    (texto.includes('rotacion externa') && (texto.includes('manguito rotador') || texto.includes('hombro')));
}

export function usaGuiaElevacionFrontal(nombre: string, guia?: GuiaEjercicio): boolean {
  // La asociación por UUID tiene prioridad sobre cualquier nombre editable.
  if (guia) return guia === 'elevacion_frontal';
  // Alias confirmado por Lucas para el mismo tercer ejercicio, solo en su guía.
  return normalizarNombre(nombre) === 'elevacion escapular' ||
    esElevacionFrontal(nombre) || esNombreAnteriorEjercicioTres(nombre);
}

export const INDICACIONES_ELEVACION_FRONTAL = 'Comienza con el brazo abajo y el pulgar hacia arriba. Eleva el brazo recto hacia adelante hasta la altura del hombro. Sigue las series y repeticiones indicadas por tu kinesiólogo. Este ejercicio utiliza el visor VR, sin sensor externo.';

export function obtenerPasosInstrucciones(nombre: string, guia?: GuiaEjercicio): readonly PasoInstrucciones[] {
  if (guia === 'protraccion') return PASOS_ESCAPULARES;
  if (guia === 'estabilizacion') return PASOS_ESTABILIZACION;
  if (guia === 'elevacion_frontal') return PASOS_ELEVACION_FRONTAL;
  const texto = normalizarNombre(nombre);
  if (usaGuiaElevacionFrontal(nombre)) return PASOS_ELEVACION_FRONTAL;
  if (tieneGuiaEscapular(nombre)) return PASOS_ESCAPULARES;
  if ((texto.includes('estabilizacion') && texto.includes('escapular')) || texto.includes('cuadrup') || texto.includes('cuatro apoyos')) return PASOS_ESTABILIZACION;
  return [];
}
