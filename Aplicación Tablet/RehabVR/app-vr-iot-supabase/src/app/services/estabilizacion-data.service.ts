import { Injectable } from '@angular/core';
import { SupabaseService } from './supabase.service';
import { RegistroEstabilizacion, MuestraEstabilizacion, validarMuestra } from '../shared/estabilizacion/estabilizacion';

@Injectable({providedIn: 'root'})
export class EstabilizacionDataService {
  constructor(private supabase: SupabaseService) {}

  async obtenerRegistro(sesionId: string, ejercicioId: string): Promise<RegistroEstabilizacion> {
    const client = this.supabase.client;
    const {data: ultima, error: limiteError} = await client.from('quad_samples').select('id')
      .eq('session_id', sesionId).eq('exercise_id', ejercicioId).order('id', {ascending: false}).limit(1);
    if (limiteError) {
      if (['42P01', 'PGRST205'].includes(limiteError.code)) return {disponible: false, muestras: [],
        aviso: 'El registro detallado de estabilización todavía no está habilitado. Se necesita la actualización de la base de datos y del visor.'};
      throw new Error('No se pudo consultar el registro de estabilización. Revisa la conexión y el acceso a la sesión.');
    }
    if (!ultima?.length) return {disponible: true, muestras: [], aviso: ''};
    const limite = Number(ultima[0].id);
    if (!Number.isSafeInteger(limite) || limite <= 0) throw new Error('Identificador de muestra inválido.');
    const muestras: MuestraEstabilizacion[] = [];
    let cursor = 0;
    while (cursor < limite) {
      const {data, error} = await client.from('quad_samples').select('*').eq('session_id', sesionId)
        .eq('exercise_id', ejercicioId).gt('id', cursor).lte('id', limite).order('id', {ascending: true}).limit(500);
      if (error || !data?.length) throw new Error('No se pudieron cargar todas las muestras. Actualiza para reintentar.');
      let siguiente = cursor;
      for (const row of data) {
        const muestra = validarMuestra(row, sesionId, ejercicioId);
        if (muestra.id <= siguiente || muestra.id > limite) throw new Error('La secuencia de muestras no es válida.');
        siguiente = muestra.id; muestras.push(muestra);
      }
      cursor = siguiente;
    }
    return {disponible: true, muestras, aviso: ''};
  }
}
