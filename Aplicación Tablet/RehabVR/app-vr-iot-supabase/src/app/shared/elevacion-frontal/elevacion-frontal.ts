import type { SesionParaLecturas } from '../../services/rehab-data.service';
export function esElevacionFrontal(nombre: string): boolean {
 const n=nombre.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim().replace(/\s+/g,' ');
 return ['elevacion frontal de brazo','elevacion escapular'].includes(n);
}
// El UUID y la fecha de habilitación prevalecen sobre el nombre editable.
export function esSesionElevacion(s: SesionParaLecturas): boolean {
 return s.registroElevacion ?? esElevacionFrontal(s.ejercicio);
}
