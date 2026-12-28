import type { GuiaEjercicio } from '../shared/instrucciones-ejercicio/guias-ejercicio';
import type { RegistroPosturaSesion, EventoPosturaSesion } from '../shared/lecturas-distancia/postura';
import { Injectable } from '@angular/core';
import { RealtimeChannel } from '@supabase/supabase-js';

import { AuthService } from './auth.service';
import { SupabaseService } from './supabase.service';

/* ==================================
   EJERCICIOS
   ================================== */

export interface Ejercicio {
  id: string;
  guiaInstrucciones?: GuiaEjercicio;
  codigo: string;
  nombre: string;
  categoria: string;
  series: number;
  repeticiones: number;
  duracion: number;
  descanso?: number;
  descripcion: string;
  indicaciones: string;
  erroresComunes?: string;
  creadoEn: string;
  activo: boolean;
}

export type NuevoEjercicio = Pick<Ejercicio, 'nombre' | 'categoria' | 'descripcion'>;

/* ==================================
   PACIENTES / USUARIOS
   ================================== */

export type GeneroUsuario =
  | 'masculino'
  | 'femenino'
  | null;

export interface PerfilUsuarioActual {
  id: string;
  nombre: string;
  correo: string;
  rol: string;
  genero: GeneroUsuario;
}

export interface Paciente {
  id: string;
  nombre: string;
  rut?: string;
  correo?: string;
  telefono?: string;
  fechaNacimiento?: string;
  genero: GeneroUsuario;
  diagnostico?: string;
  observacion?: string;
  codigoActivacion?: string;
  cuentaActiva?: boolean;
  kinesioId?: string;
  creadoEn?: string;
}

export interface NuevoPaciente {
  nombre: string;
  rut: string;
  correo: string;
  telefono?: string;
  fechaNacimiento?: string;
  diagnostico?: string;
  observacion?: string;
}

export interface ActivacionCuentaPaciente {
  identificador: string;
  codigoActivacion: string;
  nuevaPassword: string;
  confirmarPassword: string;
}

/* ==================================
   ASIGNACIONES
   ================================== */

export type EstadoAsignacion =
  | 'Activo'
  | 'Pendiente'
  | 'Completado';

export interface NuevaAsignacion {
  pacienteId: string;
  ejercicioId: string;
  sesionesAsignadas: number;
  metaDefinida?: boolean;
  frecuencia: string;
  fechaInicio: string;
  estado: EstadoAsignacion;
  observacion: string;
  series: number;
  repeticiones: number;
  duracion: number;
  descanso: number;
}

export interface TratamientoAsignado {
  sesionesAsignadas: number;
  series: number;
  repeticiones: number;
  duracion: number;
  descanso: number;
  frecuencia: string;
  observacion: string;
}

export interface AsignacionEjercicio
  extends NuevaAsignacion {
  id: string;
  sesionesCompletadas: number;
  creadaEn: string;
}

export interface AsignacionConEjercicio
  extends AsignacionEjercicio {
  ejercicio: Ejercicio;
}

/* ==================================
   SESIONES
   ================================== */

   

export interface NuevaSesion {
  pacienteId?: string;
  asignacionId: string;
  fecha: string;
  duracionMin: number;
  rom: number;
  precision: number;
  simetria: number;
  errores: number;
  observacion: string;
}

export type EstadoSesion =
  | 'Completada'
  | 'Con observación';

export interface SesionRehabilitacion
  extends Omit<NuevaSesion, 'pacienteId'> {
  id: string;
  pacienteId: string;
  ejercicioId: string;
  estado: EstadoSesion;
  creadaEn: string;
}

export interface SesionConEjercicio
  extends SesionRehabilitacion {
  ejercicio: Ejercicio;
}



/* ==================================
   SESIÓN VR / API
   ================================== */

/*
 * Representa exactamente la sesión
 * que está creando y actualizando
 * la API del sistema VR.
 */
export type EstadoSesionVrBackend =
  | 'en_progreso'
  | 'completada'
  | 'cancelada';

export interface ControlVr {
  session_id: string; status: string; phase: string; series: number; repetitions: number;
  repetition_seconds: number; rest_seconds: number; current_series: number; work_seconds: number;
  capture_allowed: boolean; updated_at: string; server_now: string; rest_until: string | null;
}

export interface SesionVrBackend {
  id: string;

  pacienteId: string;
  ejercicioId: string;

  asignacionId:
    | string
    | null;

  estado: EstadoSesionVrBackend;

  iniciadaEn: string;

  finalizadaEn:
    | string
    | null;

  duracionMin:
    | number
    | null;

  rom:
    | number
    | null;

  precision:
    | number
    | null;

  simetria:
    | number
    | null;

  errores:
    | number
    | null;

  observacion: string;
}

/* ==================================
   SENSORES IoT
   ================================== */

export interface SensorIoT {
  id: string;
  ejercicioId: string;
  nombre: string;
  zonaCorporal: string;
  minimo: number | null;
  maximo: number | null;
  unidad: string;
}

export interface SesionParaLecturas {
  registroElevacion?: boolean;
  id: string;
  ejercicioId: string;
  ejercicio: string;
  iniciadaEn: string;
  estado: string;
}

export interface LecturaSensorIoT {
  id: number;
  sesionId: string;
  ejercicioId: string;
  sensorId: string;
  valor: number;
  unidad: string;
  enRango: boolean | null;
  registradaEn: string;
  capturaValidada?: boolean | null;
}

/* ==================================
   SERVICIO
   ================================== */

@Injectable({
  providedIn: 'root',
})
export class RehabDataService {

  constructor(
    private supabase: SupabaseService,
    private authService: AuthService
  ) {}

  /* ==================================
     EJERCICIOS
     ================================== */

  async obtenerEjercicios(): Promise<Ejercicio[]> {
    const { data, error } =
      await this.supabase.client
        .from('exercises')
        .select(`
          id,
          code,
          name,
          category,
          default_series,
          default_repetitions,
          duration_seconds,
          rest_seconds,
          description,
          instructions,
          common_errors,
          created_at,
          active
        `)
        .order(
          'active',
          {
            ascending: false,
          }
        )
        .order(
          'created_at',
          {
            ascending: true,
          }
        );

    if (error) {
      throw new Error(
        `No fue posible cargar los ejercicios: ${error.message}`
      );
    }

    return (data ?? []).map(
      (ejercicio) => ({
        id:
          ejercicio.id,

        codigo:
          ejercicio.code ??
          ejercicio.id
            ?.slice(0, 2)
            ?.toUpperCase() ??
          '--',

        nombre:
          ejercicio.name ??
          'Ejercicio',

        categoria:
          ejercicio.category ??
          'Rehabilitación',

        series:
          Number(
            ejercicio.default_series ??
            3
          ),

        repeticiones:
          Number(
            ejercicio.default_repetitions ??
            10
          ),

        duracion:
          Number(
            ejercicio.duration_seconds ??
            10
          ),

        descanso:
          Number(
            ejercicio.rest_seconds ??
            0
          ),

        descripcion:
          ejercicio.description ??
          '',

        indicaciones:
          ejercicio.instructions ??
          '',

        erroresComunes:
          ejercicio.common_errors ??
          '',

        creadoEn:
          ejercicio.created_at ??
          new Date().toISOString(),

        activo:
          ejercicio.active !== false,
      })
    );
  }

  async crearEjercicio(
    datos: NuevoEjercicio
  ): Promise<Ejercicio> {
    await this.comprobarAdministradorCatalogo();
    const nombre =
      datos.nombre.trim();

    if (!nombre) {
      throw new Error(
        'El nombre del ejercicio es obligatorio.'
      );
    }

    const perfil =
      await this.authService.obtenerPerfilActual();

    if (
      !perfil ||
      ![
        'admin',
        'kinesiologo',
      ].includes(perfil.role)
    ) {
      throw new Error(
        'No tienes permisos para crear ejercicios.'
      );
    }

    const codigo =
      await this.generarCodigoEjercicio();

    const { data, error } =
      await this.supabase.client
        .from('exercises')
        .insert({
          name:
            nombre,

          description:
            datos.descripcion.trim() ||
            null,

          active:
            true,

          created_by:
            perfil.id,

          updated_at:
            new Date().toISOString(),

          code:
            codigo,

          category:
            datos.categoria.trim() ||
            'Rehabilitación',

        })
        .select(`
          id,
          code,
          name,
          category,
          default_series,
          default_repetitions,
          duration_seconds,
          rest_seconds,
          description,
          instructions,
          common_errors,
          created_at,
          active
        `)
        .single();

    if (
      error ||
      !data
    ) {
      throw new Error(
        error?.message ||
        'No fue posible crear el ejercicio.'
      );
    }

    return this.mapearEjercicio(
      data
    );
  }

  async actualizarEjercicio(
    id: string,
    datos: NuevoEjercicio
  ): Promise<Ejercicio> {
    await this.comprobarAdministradorCatalogo();
    const nombre =
      datos.nombre.trim();

    if (!id) {
      throw new Error(
        'No se recibió el identificador del ejercicio.'
      );
    }

    if (!nombre) {
      throw new Error(
        'El nombre del ejercicio es obligatorio.'
      );
    }

    const perfil =
      await this.authService.obtenerPerfilActual();

    if (
      !perfil ||
      ![
        'admin',
        'kinesiologo',
      ].includes(perfil.role)
    ) {
      throw new Error(
        'No tienes permisos para modificar ejercicios.'
      );
    }

    const {
      data,
      error,
    } = await this.supabase.client
      .from('exercises')
      .update({
        name:
          nombre,

        category:
          datos.categoria.trim() ||
          'Rehabilitación',

        description:
          datos.descripcion.trim() ||
          null,

        updated_at:
          new Date().toISOString(),
      })
      .eq(
        'id',
        id
      )
      .select(`
        id,
        code,
        name,
        category,
        default_series,
        default_repetitions,
        duration_seconds,
        rest_seconds,
        description,
        instructions,
        common_errors,
        created_at,
        active
      `)
      .single();

    if (
      error ||
      !data
    ) {
      throw new Error(
        error?.message ||
        'No fue posible actualizar el ejercicio.'
      );
    }

    return this.mapearEjercicio(
      data
    );
  }

  async desactivarEjercicio(
    id: string
  ): Promise<void> {
    await this.comprobarAdministradorCatalogo();
    const { error } =
      await this.supabase.client
        .from('exercises')
        .update({
          active:
            false,

          updated_at:
            new Date().toISOString(),
        })
        .eq(
          'id',
          id
        );

    if (error) {
      throw new Error(
        `No fue posible desactivar el ejercicio: ${error.message}`
      );
    }
  }

  async activarEjercicio(
    id: string
  ): Promise<void> {
    await this.comprobarAdministradorCatalogo();
    const { error } =
      await this.supabase.client
        .from('exercises')
        .update({
          active:
            true,

          updated_at:
            new Date().toISOString(),
        })
        .eq(
          'id',
          id
        );

    if (error) {
      throw new Error(
        `No fue posible activar el ejercicio: ${error.message}`
      );
    }
  }

  /* ==================================
     PACIENTES
     ================================== */

  async obtenerPacientes(): Promise<Paciente[]> {
    const perfil = await this.authService.obtenerPerfilActual();
    if (!perfil || !['admin', 'kinesiologo'].includes(perfil.role)) {
      throw new Error('No tienes permisos para consultar pacientes.');
    }

    let consulta = this.supabase.client
        .from('profiles')
        .select(`
          id,
          full_name,
          email,
          phone,
          rut,
          birth_date,
          diagnosis,
          clinical_notes,
          activation_code,
          account_activated,
          assigned_kinesiologo_id,
          created_at,
          genero
        `)
        .eq(
          'role',
          'paciente'
        )
        .eq(
          'active',
          true
        )
        .order(
          'created_at',
          {
            ascending: false,
          }
        );

    if (perfil.role === 'kinesiologo') {
      consulta = consulta.eq('assigned_kinesiologo_id', perfil.id);
    }
    const { data, error } = await consulta;

    if (error) {
      throw new Error(
        `No fue posible cargar los pacientes: ${error.message}`
      );
    }

    return (data ?? []).map(
      (row) =>
        this.mapearPaciente(row)
    );
  }

async obtenerPacienteActual(): Promise<Paciente | null> {
  const perfil =
    await this.authService.obtenerPerfilActual();

  if (
    !perfil ||
    perfil.role !== 'paciente'
  ) {
    return null;
  }

    const { data, error } =
      await this.supabase.client
        .from('profiles')
        .select(`
          id,
          full_name,
          email,
          phone,
          rut,
          birth_date,
          genero,
          diagnosis,
          clinical_notes,
          activation_code,
          account_activated,
          assigned_kinesiologo_id,
          created_at
        `)
        .eq(
          'id',
          perfil.id
        )
        .single();

    if (
      error ||
      !data
    ) {
      throw new Error(
        'No fue posible cargar tu perfil de paciente.'
      );
    }

    return this.mapearPaciente(
      data
    );
  }

  async crearPaciente(
    datos: NuevoPaciente
  ): Promise<Paciente> {
    const nombre =
      this.formatearNombre(
        datos.nombre
      );

    const rut =
      datos.rut.trim();

    const correo =
      datos.correo
        .trim()
        .toLowerCase();

    if (!nombre) {
      throw new Error(
        'El nombre completo del paciente es obligatorio.'
      );
    }

    if (!rut) {
      throw new Error(
        'El RUT del paciente es obligatorio.'
      );
    }

    if (!correo) {
      throw new Error(
        'El correo electrónico es obligatorio.'
      );
    }

    const { data, error } =
      await this.supabase.client.functions.invoke(
        'create-patient',
        {
          body: {
            full_name:
              nombre,

            rut,

            email:
              correo,

            phone:
              datos.telefono?.trim() ||
              null,

            birth_date:
              datos.fechaNacimiento ||
              null,

            diagnosis:
              datos.diagnostico?.trim() ||
              null,

            clinical_notes:
              datos.observacion?.trim() ||
              null,
          },
        }
      );

    const functionError =
      await this.extraerErrorFuncion(
        data,
        error
      );

    if (functionError) {
      throw new Error(
        functionError
      );
    }

    if (!data?.patient) {
      throw new Error(
        'Supabase no devolvió la ficha del paciente creado.'
      );
    }

    return this.mapearPaciente(
      data.patient
    );
  }

  async activarCuentaPaciente(
    datos: ActivacionCuentaPaciente
  ): Promise<Paciente> {
    const identificador =
      datos.identificador.trim();

    const codigo =
      datos.codigoActivacion
        .trim()
        .toUpperCase();

    if (!identificador) {
      throw new Error(
        'Ingresa el RUT o correo registrado.'
      );
    }

    if (!codigo) {
      throw new Error(
        'Ingresa el código de activación.'
      );
    }

    if (
      !datos.nuevaPassword ||
      datos.nuevaPassword.length < 6
    ) {
      throw new Error(
        'La contraseña debe tener al menos 6 caracteres.'
      );
    }

    if (
      datos.nuevaPassword !==
      datos.confirmarPassword
    ) {
      throw new Error(
        'Las contraseñas no coinciden.'
      );
    }

    const { data, error } =
      await this.supabase.client.functions.invoke(
        'activate-patient',
        {
          body: {
            identifier:
              identificador,

            activation_code:
              codigo,

            new_password:
              datos.nuevaPassword,
          },
        }
      );

    const functionError =
      await this.extraerErrorFuncion(
        data,
        error
      );

    if (functionError) {
      throw new Error(
        functionError
      );
    }

    if (!data?.patient) {
      throw new Error(
        'No fue posible obtener la cuenta activada.'
      );
    }

    return this.mapearPaciente(
      data.patient
    );
  }

  async eliminarPaciente(
    pacienteId: string
  ): Promise<void> {
    const { error } =
      await this.supabase.client
        .from('profiles')
        .update({
          active:
            false,
        })
        .eq(
          'id',
          pacienteId
        )
        .eq(
          'role',
          'paciente'
        );

    if (error) {
      throw new Error(
        `No fue posible desactivar al paciente: ${error.message}`
      );
    }
  }

  /* ==================================
     ASIGNACIONES
     ================================== */

  async crearAsignacion(
    datos: NuevaAsignacion
  ): Promise<AsignacionEjercicio> {
    await this.comprobarAccesoPaciente(datos.pacienteId);
    this.validarTratamiento(datos);
    if (
      !datos.pacienteId ||
      !datos.ejercicioId
    ) {
      throw new Error(
        'Debes seleccionar un paciente y un ejercicio.'
      );
    }

    if (
      !Number.isInteger(datos.sesionesAsignadas) || datos.sesionesAsignadas <= 0
    ) {
      throw new Error(
        'La cantidad de sesiones debe ser mayor a cero.'
      );
    }

    const perfil =
      await this.authService.obtenerPerfilActual();

    if (
      !perfil ||
      ![
        'admin',
        'kinesiologo',
      ].includes(perfil.role)
    ) {
      throw new Error(
        'No tienes permisos para asignar ejercicios.'
      );
    }

    const {
      data: paciente,
      error: pacienteError,
    } =
      await this.supabase.client
        .from('profiles')
        .select(`
          id,
          assigned_kinesiologo_id
        `)
        .eq(
          'id',
          datos.pacienteId
        )
        .eq(
          'role',
          'paciente'
        )
        .single();

    if (
      pacienteError ||
      !paciente
    ) {
      throw new Error(
        'El paciente seleccionado no existe o no está disponible.'
      );
    }

    const {
      data: ejercicio,
      error: ejercicioError,
    } =
      await this.supabase.client
        .from('exercises')
        .select(`
          id,
          default_series,
          default_repetitions
        `)
        .eq(
          'id',
          datos.ejercicioId
        )
        .eq(
          'active',
          true
        )
        .single();

    if (
      ejercicioError ||
      !ejercicio
    ) {
      throw new Error(
        'El ejercicio seleccionado no existe o está desactivado.'
      );
    }

    const kinesioId =
      perfil.role ===
      'kinesiologo'
        ? perfil.id
        : paciente.assigned_kinesiologo_id ??
          null;

    const activa =
      datos.estado ===
      'Activo';

    const { data, error } =
      await this.supabase.client
        .from('assignments')
        .insert({
          patient_id:
            datos.pacienteId,

          exercise_id:
            datos.ejercicioId,

          kinesiologo_id:
            kinesioId,

          series: datos.series,
          repetitions: datos.repeticiones,
          duration_seconds: datos.duracion,
          rest_seconds: datos.descanso,

          frequency:
            datos.frecuencia,

          start_date:
            datos.fechaInicio ||
            null,

          active:
            activa,

          target_sessions:
            datos.sesionesAsignadas,

          completed_sessions:
            0,

          notes:
            datos.observacion ||
            null,
        })
        .select(`
          id,
          patient_id,
          exercise_id,
          target_sessions,
          completed_sessions,
          frequency,
          start_date,
          active,
          notes,
          created_at
        `)
        .single();

    if (
      error ||
      !data
    ) {
      throw new Error(
        error?.message ||
        'No fue posible guardar la asignación.'
      );
    }

    return {
      id:
        data.id,

      pacienteId:
        data.patient_id,

      series: datos.series,
      repeticiones: datos.repeticiones,
      duracion: datos.duracion,
      descanso: datos.descanso,

      ejercicioId:
        data.exercise_id,

      sesionesAsignadas:
        Number(
          data.target_sessions ??
          datos.sesionesAsignadas
        ),

      sesionesCompletadas:
        Number(
          data.completed_sessions ??
          0
        ),

      frecuencia:
        data.frequency ??
        datos.frecuencia,

      fechaInicio:
        data.start_date ??
        datos.fechaInicio,

      estado:
        this.calcularEstadoAsignacion(
          Boolean(
            data.active
          ),
          Number(
            data.completed_sessions ??
            0
          ),
          Number(
            data.target_sessions ??
            datos.sesionesAsignadas
          )
        ),

      observacion:
        data.notes ??
        '',

      creadaEn:
        data.created_at,
    };
  }

  /** Usa metadatos existentes por UUID, sin cambiar rutas de captura ni sesiones. */
  private async obtenerGuiasDeEjercicios(ids: string[]): Promise<Map<string, GuiaEjercicio>> {
    const solicitados = new Set(ids.filter(Boolean));
    const guias = new Map<string, GuiaEjercicio>();
    if (!solicitados.size) return guias;
    const tipos: Record<string, GuiaEjercicio> = {
      protraccion: 'protraccion', estabilizacion: 'estabilizacion',
      rotacion_externa: 'elevacion_frontal', elevacion_frontal: 'elevacion_frontal',
    };
    const resultados = await Promise.all(
      ['exercise_data_routes', 'vr_only_exercises', 'scaption_exercises'].map(async (tabla) => {
        try {
          const { data, error } = await this.supabase.client.from(tabla)
            .select('exercise_id, exercise_kind').in('exercise_id', [...solicitados]);
          // Las asignaciones siguen disponibles si faltan estos metadatos.
          return error ? [] : data ?? [];
        } catch { return []; }
      })
    );
    const conflictos = new Set<string>();
    for (const resultado of resultados) {
      for (const fila of resultado) {
        if (!solicitados.has(fila.exercise_id)) continue;
        const guia = tipos[fila.exercise_kind];
        if (!guia || conflictos.has(fila.exercise_id)) continue;
        const anterior = guias.get(fila.exercise_id);
        if (anterior && anterior !== guia) {
          guias.delete(fila.exercise_id); conflictos.add(fila.exercise_id);
        } else guias.set(fila.exercise_id, guia);
      }
    }
    return guias;
  }

  async obtenerAsignacionesPaciente(
    pacienteId?: string
  ): Promise<AsignacionConEjercicio[]> {
    const id =
      pacienteId ||
      (
        await this.obtenerPacienteActualId()
      );

    const campos = `
          id,
          patient_id,
          exercise_id,
          series,
          repetitions,
          duration_seconds,
          rest_seconds,
          frequency,
          start_date,
          active,
          retired_at,
          target_sessions,
          completed_sessions,
          notes,
          created_at,

          exercises:exercise_id(
            id,
            code,
            name,
            category,
            default_series,
            default_repetitions,
            duration_seconds,
            rest_seconds,
            description,
            instructions,
            common_errors,
            created_at,
            active
          )
        `;
    const consultar = (seleccion: string) => this.supabase.client
      .from('assignments').select(seleccion).eq('patient_id', id)
      .order('created_at', { ascending: false });
    let seleccion = campos;
    let { data, error } = await consultar(seleccion);
    if (error && ['42703', 'PGRST204'].includes(error.code) && /\bretired_at\b/.test(error.message)) {
      seleccion = seleccion.replace('retired_at,', '');
      ({ data, error } = await consultar(seleccion));
    }
    if (error && ['42703', 'PGRST204'].includes(error.code) &&
        /\b(duration_seconds|rest_seconds)\b/.test(error.message)) {
      // Quitar solo las columnas nuevas de assignments, conservando las
      // homónimas de la relación exercises para mostrar los valores base.
      ({ data, error } = await consultar(seleccion
        .replace('duration_seconds,', '').replace('rest_seconds,', '')));
    }

    if (error) {
      throw new Error(
        `No fue posible cargar las asignaciones: ${error.message}`
      );
    }

    const guias = await this.obtenerGuiasDeEjercicios((data ?? []).map((row: any) => row.exercise_id));

    return (data ?? [])
      // Retirar es distinto de completar o dejar pendiente una pauta.
      // No inferir bajas antiguas a partir de active: también se usa para pendientes.
      .filter((row: any) => !row.retired_at)
      .map(
        (row: any) => {
          const ejercicioRaw =
            this.extraerRelacion(
              row.exercises
            );

          if (!ejercicioRaw) {
            return null;
          }

          const ejercicio =
            this.mapearEjercicio(
              ejercicioRaw
            );

          ejercicio.guiaInstrucciones = guias.get(row.exercise_id);

          ejercicio.series =
            Number(
              row.series ??
              ejercicio.series
            );

          ejercicio.repeticiones =
            Number(
              row.repetitions ??
              ejercicio.repeticiones
            );

          const completadas =
            Number(row.completed_sessions ?? 0);

          ejercicio.duracion = Number(row.duration_seconds ?? ejercicio.duracion);
          ejercicio.descanso = Number(row.rest_seconds ?? ejercicio.descanso ?? 0);

          const tieneMeta =
            row.target_sessions !==
              null &&
            row.target_sessions !==
              undefined;

          const total = tieneMeta ? Number(row.target_sessions) : 0;

          const estado:
            EstadoAsignacion =
            tieneMeta
              ? this.calcularEstadoAsignacion(
                  Boolean(
                    row.active
                  ),
                  completadas,
                  total
                )
              : Boolean(
                  row.active
                )
                ? 'Activo'
                : 'Pendiente';

          return {
            id:
              row.id,

            series: ejercicio.series,
            repeticiones: ejercicio.repeticiones,
            duracion: ejercicio.duracion,
            descanso: ejercicio.descanso ?? 0,

            pacienteId:
              row.patient_id,

            ejercicioId:
              row.exercise_id,

            sesionesAsignadas: total,
            metaDefinida: tieneMeta,

            sesionesCompletadas:
              completadas,

            frecuencia:
              row.frequency ??
              '',

            fechaInicio:
              row.start_date ??
              '',

            estado,

            observacion:
              row.notes ??
              '',

            creadaEn:
              row.created_at,

            ejercicio,
          } as AsignacionConEjercicio;
        }
      )
      .filter(
        (
          item
        ): item is AsignacionConEjercicio =>
          item !== null
      );
  }

  async obtenerPerfilUsuarioActual():
  Promise<PerfilUsuarioActual | null> {

  const perfil =
    await this.authService.obtenerPerfilActual();

  if (!perfil) {
    return null;
  }

  const { data, error } =
    await this.supabase.client
      .from('profiles')
      .select(`
        id,
        full_name,
        email,
        role,
        genero
      `)
      .eq(
        'id',
        perfil.id
      )
      .maybeSingle();

  if (error) {
    throw new Error(
      `No fue posible cargar el perfil del usuario: ${error.message}`
    );
  }

  if (!data) {
    return null;
  }

  return {
    id:
      data.id,

    nombre:
      data.full_name ??
      '',

    correo:
      data.email ??
      '',

    rol:
      data.role ??
      '',

    genero:
      this.normalizarGenero(
        data.genero
      ),
  };
}

  async actualizarTratamientoAsignado(
    asignacionId: string, pacienteId: string, datos: TratamientoAsignado
  ): Promise<void> {
    this.validarTratamiento(datos);
    await this.comprobarAccesoPaciente(pacienteId);
    await this.guardarGestionTratamiento(asignacionId, pacienteId, false, datos);
  }

  private async guardarGestionTratamiento(asignacionId: string, pacienteId: string,
    retirar: boolean, datos?: TratamientoAsignado): Promise<void> {
    const { data, error } = await this.supabase.client.rpc('gestionar_tratamiento', {
      p_assignment_id: asignacionId, p_patient_id: pacienteId, p_retirar: retirar,
      ...(datos ? {
        p_series: datos.series, p_repetitions: datos.repeticiones,
        p_duration_seconds: datos.duracion, p_rest_seconds: datos.descanso,
        p_target_sessions: datos.sesionesAsignadas, p_frequency: datos.frecuencia.trim(),
        p_notes: datos.observacion.trim(),
      } : {}),
    }).single();
    if (error) {
      throw new Error(['PGRST202', '42883'].includes(error.code)
        ? 'Falta aplicar la actualización 14 de tratamientos en Supabase. No se guardó ningún cambio.'
        : error.message || 'No se pudo guardar el tratamiento.');
    }
    const confirmacion = data as Record<string, unknown> | null;
    if (!confirmacion || confirmacion['id'] !== asignacionId || confirmacion['patient_id'] !== pacienteId ||
        (retirar && (!confirmacion['retired_at'] || confirmacion['active'] !== false)) ||
        (!retirar && (confirmacion['series'] !== datos!.series || confirmacion['repetitions'] !== datos!.repeticiones ||
          confirmacion['duration_seconds'] !== datos!.duracion || confirmacion['rest_seconds'] !== datos!.descanso ||
          confirmacion['target_sessions'] !== datos!.sesionesAsignadas ||
          confirmacion['frequency'] !== datos!.frecuencia.trim() || confirmacion['notes'] !== datos!.observacion.trim()))) {
      throw new Error('El servidor no confirmó el cambio. Actualiza la vista e inténtalo nuevamente.');
    }
  }

  private validarTratamiento(datos: TratamientoAsignado): void {
    if ([datos.series, datos.repeticiones, datos.duracion, datos.sesionesAsignadas].some(v => !Number.isInteger(v) || v <= 0) ||
        !Number.isInteger(datos.descanso) || datos.descanso < 0 || !datos.frecuencia.trim()) {
      throw new Error('Ingresa series, repeticiones y duración enteras mayores a cero, descanso desde cero y frecuencia.');
    }
  }

  private async comprobarAdministradorCatalogo(): Promise<void> {
    const perfil = await this.authService.obtenerPerfilActual();
    if (perfil?.role !== 'admin') {
      throw new Error('Los ejercicios base los administra el administrador. Edita el tratamiento desde el perfil de tu paciente.');
    }
  }

  private async comprobarAccesoPaciente(pacienteId: string): Promise<void> {
    const perfil = await this.authService.obtenerPerfilActual();
    if (!perfil || perfil.role !== 'kinesiologo') {
      throw new Error('No tienes permisos para modificar tratamientos.');
    }
    let consulta = this.supabase.client.from('profiles').select('id')
      .eq('id', pacienteId).eq('role', 'paciente').eq('active', true);
    if (perfil.role === 'kinesiologo') consulta = consulta.eq('assigned_kinesiologo_id', perfil.id);
    const { data, error } = await consulta.single();
    if (error || !data) throw new Error('El paciente no está asignado a tu cuenta o está inactivo.');
  }

  async eliminarAsignacionPaciente(asignacionId: string, pacienteId: string): Promise<void> {
    await this.comprobarAccesoPaciente(pacienteId);
    await this.guardarGestionTratamiento(asignacionId, pacienteId, true);
  }

  /* ==================================
     SESIONES
     ================================== */

async iniciarSesionVr(asignacionId: string): Promise<SesionVrBackend> {
  const { data, error } = await this.supabase.client.rpc('iniciar_sesion_vr', { p_assignment_id: asignacionId }).single();
  if (error) throw new Error(error.code === 'PGRST202' || error.code === '42883'
    ? 'Falta actualizar el control VR en Supabase (migración 11).'
    : error.message);
  if (!data) throw new Error('No se recibió confirmación del inicio. Actualiza el estado.');
  return this.mapearSesionVr(data);
}

async obtenerControlVr(sesionId: string): Promise<ControlVr> {
  const { data, error } = await this.supabase.client.rpc('estado_captura_vr', { p_session_id: sesionId });
  if (error || !data || data.session_id !== sesionId) throw new Error('No se pudo confirmar el control VR. El sensor debe permanecer en espera.');
  return data as ControlVr;
}

async obtenerKinesiologoAsignado(): Promise<{ nombre: string; correo: string; telefono: string } | null> {
  const { data, error } = await this.supabase.client.rpc('mi_kinesiologo_asignado');
  if (error) throw new Error('No se pudo consultar el profesional asignado.');
  return data?.[0] ?? null;
}

async cancelarSesionVr(sesionId: string): Promise<SesionVrBackend> {
  await this.obtenerPacienteActualId();
  // La función valida auth.uid() y modifica únicamente estado y fecha de cierre.
  const { data, error } = await this.supabase.client
    .rpc('cancelar_sesion_vr_propia', { p_session_id: sesionId })
    .single();

  if (error) {
    if (error.code === 'PGRST202' || error.code === '42883') {
      throw new Error('Falta habilitar la cancelación en Supabase. Ejecuta la actualización 09_cancelar_sesion_propia.sql.');
    }
    throw new Error(`No se confirmó la cancelación de la sesión VR: ${error.message}`);
  }
  if (!data) throw new Error('No se recibió confirmación de cancelación. Actualiza el estado y vuelve a intentar.');
  return this.mapearSesionVr(data);
}

async obtenerSesionVrEnProgreso(
  asignacionId: string,
  ejercicioId: string
): Promise<SesionVrBackend | null> {
  const pacienteId =
    await this.obtenerPacienteActualId();

  /*
   * Primero buscamos la sesión activa
   * utilizando la asignación exacta.
   */
  const { data, error } =
    await this.supabase.client
      .from('sessions')
      .select(`
        id,
        patient_id,
        exercise_id,
        assignment_id,
        status,
        started_at,
        ended_at,
        duration_min,
        rom,
        precision,
        symmetry,
        errors,
        observation
      `)
      .eq('patient_id', pacienteId)
      .eq('assignment_id', asignacionId)
      .eq('status', 'en_progreso')
      .order('started_at', {
        ascending: false,
      })
      .limit(1)
      .maybeSingle();

  if (error) {
    throw new Error(
      `No fue posible consultar la sesión VR: ${error.message}`
    );
  }

  if (data) {
    return this.mapearSesionVr(data);
  }

  /*
   * Respaldo temporal:
   * si la API VR aún no guarda assignment_id,
   * buscamos por paciente + ejercicio.
   */
  const {
    data: fallback,
    error: fallbackError,
  } = await this.supabase.client
    .from('sessions')
    .select(`
      id,
      patient_id,
      exercise_id,
      assignment_id,
      status,
      started_at,
      ended_at,
      duration_min,
      rom,
      precision,
      symmetry,
      errors,
      observation
    `)
    .eq('patient_id', pacienteId)
    .eq('exercise_id', ejercicioId)
    .eq('status', 'en_progreso')
    .order('started_at', {
      ascending: false,
    })
    .limit(1)
    .maybeSingle();

  if (fallbackError) {
    throw new Error(
      `No fue posible consultar la sesión VR: ${fallbackError.message}`
    );
  }

  if (!fallback) {
    return null;
  }

  return this.mapearSesionVr(fallback);
}

async obtenerSesionVrPorId(
  sesionId: string
): Promise<SesionVrBackend | null> {
  const pacienteId =
    await this.obtenerPacienteActualId();

  const { data, error } =
    await this.supabase.client
      .from('sessions')
      .select(`
        id,
        patient_id,
        exercise_id,
        assignment_id,
        status,
        started_at,
        ended_at,
        duration_min,
        rom,
        precision,
        symmetry,
        errors,
        observation
      `)
      .eq('id', sesionId)
      .eq('patient_id', pacienteId)
      .maybeSingle();

  if (error) {
    throw new Error(
      `No fue posible actualizar la sesión VR: ${error.message}`
    );
  }

  if (!data) {
    return null;
  }

  return this.mapearSesionVr(data);
}

  async obtenerSesionesPaciente(
    pacienteId?: string
  ): Promise<SesionConEjercicio[]> {
    const id =
      pacienteId ||
      (
        await this.obtenerPacienteActualId()
      );

    const { data, error } =
      await this.supabase.client
        .from('sessions')
        .select(`
          id,
          patient_id,
          exercise_id,
          assignment_id,
          status,
          started_at,
          ended_at,
          session_date,
          duration_min,
          rom,
          precision,
          symmetry,
          errors,
          observation,
          clinical_status,

          exercises:exercise_id(
            id,
            code,
            name,
            category,
            default_series,
            default_repetitions,
            duration_seconds,
            rest_seconds,
            description,
            instructions,
            common_errors,
            created_at,
            active
          )
        `)
        .eq(
          'patient_id',
          id
        )
        .eq(
          'status',
          'completada'
        )
        .order(
          'started_at',
          {
            ascending: false,
          }
        );

    if (error) {
      throw new Error(
        `No fue posible cargar las sesiones: ${error.message}`
      );
    }

    return (data ?? [])
      .map(
        (row: any) => {
          const ejercicioRaw =
            this.extraerRelacion(
              row.exercises
            );

          if (!ejercicioRaw) {
            return null;
          }

          return {
            ...this.mapearSesion(
              row
            ),

            ejercicio:
              this.mapearEjercicio(
                ejercicioRaw
              ),
          } as SesionConEjercicio;
        }
      )
      .filter(
        (
          item
        ): item is SesionConEjercicio =>
          item !== null
      );
  }

  /* ==================================
     SENSORES IoT / VR
     ================================== */

  async obtenerSensoresEjercicio(
    ejercicioId: string
  ): Promise<SensorIoT[]> {
    const { data, error } =
      await this.supabase.client
        .from('sensors')
        .select(`
          id,
          exercise_id,
          name,
          body_zone,
          min_value,
          max_value,
          unit
        `)
        .eq(
          'exercise_id',
          ejercicioId
        )
        .order(
          'created_at',
          {
            ascending: true,
          }
        );

    if (error) {
      throw new Error(
        `No fue posible cargar los sensores: ${error.message}`
      );
    }

    return (data ?? []).map(
      (row) => ({
        id:
          row.id,

        ejercicioId:
          row.exercise_id,

        nombre:
          row.name,

        zonaCorporal:
          row.body_zone,

        minimo: row.min_value == null ? null : Number(row.min_value),
        maximo: row.max_value == null ? null : Number(row.max_value),

        unidad:
          row.unit,
      })
    );
  }

  async obtenerSesionesParaLecturas(pacienteId?: string): Promise<SesionParaLecturas[]> {
    const id = pacienteId || await this.obtenerPacienteActualId();
    const { data, error } = await this.supabase.client.from('sessions')
      .select('id, exercise_id, started_at, status, exercises:exercise_id(name)')
      .eq('patient_id', id).order('started_at', { ascending: false })
      .order('id', { ascending: false }).limit(100);
    if (error) throw new Error('No fue posible cargar las sesiones del sensor. Inténtalo nuevamente.');
    const ids = [...new Set((data ?? []).map((row:any) => row.exercise_id))];
    const cortes = new Map<string,number>();
    if (ids.length) {
      const {data: registros, error: registroError} = await this.supabase.client.from('scaption_exercises')
        .select('exercise_id,enabled_from').in('exercise_id',ids);
      if (registroError && !['42P01','PGRST205'].includes(registroError.code)) throw new Error('No se pudo verificar el tipo de las sesiones.');
      for (const r of registros ?? []) {
        const fecha=Date.parse(r.enabled_from); if (!Number.isFinite(fecha)) throw new Error('Fecha de habilitación inválida.');
        cortes.set(r.exercise_id,fecha);
      }
    }
    return (data ?? []).map((row: any) => ({
      id: row.id, ejercicioId: row.exercise_id,
      ejercicio: this.extraerRelacion(row.exercises)?.name ?? 'Ejercicio',
      iniciadaEn: row.started_at, estado: row.status,
      registroElevacion: cortes.has(row.exercise_id) ? Date.parse(row.started_at) >= cortes.get(row.exercise_id)! : undefined,
    }));
  }

  async obtenerEventosPostura(sesionId: string): Promise<RegistroPosturaSesion> {
    const eventos: EventoPosturaSesion[] = [];
    try {
      const {data:ultima,error:ultimoError}=await this.supabase.client.from('vr_session_events')
        .select('id').eq('session_id',sesionId).order('id',{ascending:false}).limit(1);
      if (ultimoError) throw ultimoError;
      const limite=ultima?.length ? Number(ultima[0].id) : 0;
      if (!Number.isSafeInteger(limite) || limite<0) throw new Error('Identificador inválido');
      let cursor=0;
      while(cursor<limite) {
        const {data,error}=await this.supabase.client.from('vr_session_events')
          .select('id,session_id,kind,recorded_at,series_index').eq('session_id',sesionId)
          .gt('id',cursor).lte('id',limite).order('id',{ascending:true}).limit(500);
        if(error) throw error;
        if(!data?.length) throw new Error('Consulta incompleta');
        for(const row of data) {
          if(row.session_id!==sesionId || !['monitor_started','posture_loss'].includes(row.kind) ||
             !Number.isSafeInteger(Number(row.id)) || !Number.isFinite(Date.parse(row.recorded_at))) throw new Error('Evento inválido');
          eventos.push({id:Number(row.id),sesionId:row.session_id,tipo:row.kind,registradaEn:row.recorded_at,serie:row.series_index});
        }
        const siguiente=Number(data[data.length-1].id);
        if(siguiente<=cursor) throw new Error('Secuencia inválida');
        cursor=siguiente;
      }
      return {disponible:true,eventos,aviso:''};
    } catch(error:any) {
      const falta=error?.code==='42P01'||error?.code==='PGRST205';
      return {disponible:false,eventos:[],aviso:falta
        ? 'Registro de postura pendiente de habilitar (SQL 13 y visor actualizado). El gráfico de distancia sigue disponible.'
        : 'No se pudieron consultar todos los eventos de postura. Actualiza para reintentar; no se muestra un conteo parcial.'};
    }
  }

  async obtenerLecturasSesion(sesionId: string, separarPorEjercicio = false): Promise<LecturaSensorIoT[]> {
    let tabla = 'sensor_readings';
    if (separarPorEjercicio) {
      const {data, error} = await this.supabase.client.rpc('tabla_lecturas_sesion', {p_session_id: sesionId});
      if (error) throw new Error(error.code === 'PGRST202'
        ? 'Falta habilitar las tablas por ejercicio (SQL 16).'
        : 'No se pudo verificar la tabla correspondiente a esta sesión.');
      if (!['protraccion_sensor_readings', 'estabilizacion_sensor_readings', 'rotacion_externa_sensor_readings'].includes(data)) {
        throw new Error('La sesión no tiene una tabla de distancia válida.');
      }
      tabla = data;
    }
    // Fijar un límite por ID permite paginar sin desplazar filas cuando llegan
    // muestras nuevas. Actualizar vuelve a consultar el límite de la sesión.
    const { data: ultima, error: ultimoError } = await this.supabase.client
      .from(tabla).select('id').eq('session_id', sesionId)
      .order('id', { ascending: false }).limit(1);
    if (ultimoError) throw new Error('No fue posible cargar las lecturas del sensor. Inténtalo nuevamente.');
    if (!ultima?.length) return [];
    const limite = Number(ultima[0].id);
    if (!Number.isSafeInteger(limite) || limite <= 0) throw new Error('No se pudo verificar el identificador de la última lectura.');
    const lecturas: LecturaSensorIoT[] = [];
    let cursor = 0;
    while (cursor < limite) {
      const { data, error } = await this.supabase.client.from(tabla)
        .select('id, session_id, exercise_id, sensor_id, value, unit, in_range, recorded_at, capture_validated')
        .eq('session_id', sesionId).gt('id', cursor).lte('id', limite)
        .order('id', { ascending: true }).limit(500);
      if (error) throw new Error('No se pudieron cargar todas las lecturas. Inténtalo nuevamente.');
      if (!data?.length) throw new Error('No se recibieron todas las lecturas de la sesión. Actualiza para reintentar.');
      const siguiente = Number(data[data.length - 1].id);
      if (!Number.isSafeInteger(siguiente) || siguiente <= cursor) {
        throw new Error('No se pudo verificar la secuencia de lecturas.');
      }
      lecturas.push(...data.map(row => this.mapearLectura(row)));
      cursor = siguiente;
    }
    return lecturas.sort((a, b) => Date.parse(b.registradaEn) - Date.parse(a.registradaEn) || b.id - a.id);
  }

  async registrarLecturaSensor(
    sesionId: string,
    ejercicioId: string,
    sensorId: string,
    valor: number
  ): Promise<LecturaSensorIoT> {
    const {
      data: sensor,
      error: sensorError,
    } =
      await this.supabase.client
        .from('sensors')
        .select(`
          id,
          exercise_id,
          min_value,
          max_value,
          unit
        `)
        .eq(
          'id',
          sensorId
        )
        .eq(
          'exercise_id',
          ejercicioId
        )
        .single();

    if (
      sensorError ||
      !sensor
    ) {
      throw new Error(
        'El sensor seleccionado no pertenece al ejercicio.'
      );
    }

    const enRango = sensor.min_value == null || sensor.max_value == null
      ? null : valor >= Number(sensor.min_value) && valor <= Number(sensor.max_value);

    const { data, error } =
      await this.supabase.client
        .from('sensor_readings')
        .insert({
          session_id:
            sesionId,

          exercise_id:
            ejercicioId,

          sensor_id:
            sensorId,

          value:
            valor,

          unit:
            sensor.unit,

          in_range:
            enRango,
        })
        .select(`
          id,
          session_id,
          exercise_id,
          sensor_id,
          value,
          unit,
          in_range,
          recorded_at
        `)
        .single();

    if (
      error ||
      !data
    ) {
      throw new Error(
        error?.message ||
        'No fue posible guardar la lectura del sensor.'
      );
    }

    return this.mapearLectura(
      data
    );
  }

  escucharLecturasSesion(
    sesionId: string,
    callback: (
      lectura: LecturaSensorIoT
    ) => void
  ): RealtimeChannel {
    return this.supabase.client
      .channel(
        `rehabvr-session-${sesionId}`
      )
      .on(
        'postgres_changes',
        {
          event:
            'INSERT',

          schema:
            'public',

          table:
            'sensor_readings',

          filter:
            `session_id=eq.${sesionId}`,
        },
        (payload) =>
          callback(
            this.mapearLectura(
              payload.new
            )
          )
      )
      .subscribe();
  }

  async dejarDeEscuchar(
    channel: RealtimeChannel
  ): Promise<void> {
    await this.supabase.client.removeChannel(
      channel
    );
  }

  /* ==================================
     VALIDACIONES Y MAPEOS
     ================================== */

  private validarMetricasSesion(
    datos: NuevaSesion
  ): void {
    if (!datos.fecha) {
      throw new Error(
        'Debes seleccionar la fecha de la sesión.'
      );
    }

    if (
      !Number.isFinite(
        datos.duracionMin
      ) ||
      datos.duracionMin <= 0
    ) {
      throw new Error(
        'La duración debe ser mayor a cero.'
      );
    }

    if (
      !Number.isFinite(
        datos.rom
      ) ||
      datos.rom < 0 ||
      datos.rom > 180
    ) {
      throw new Error(
        'El ROM debe estar entre 0° y 180°.'
      );
    }

    if (
      !Number.isFinite(
        datos.precision
      ) ||
      datos.precision < 0 ||
      datos.precision > 100
    ) {
      throw new Error(
        'La precisión debe estar entre 0% y 100%.'
      );
    }

    if (
      !Number.isFinite(
        datos.simetria
      ) ||
      datos.simetria < 0 ||
      datos.simetria > 100
    ) {
      throw new Error(
        'La simetría debe estar entre 0% y 100%.'
      );
    }

    if (
      !Number.isFinite(
        datos.errores
      ) ||
      datos.errores < 0
    ) {
      throw new Error(
        'La cantidad de errores no puede ser negativa.'
      );
    }
  }

  private async obtenerPacienteActualId(): Promise<string> {
    const perfil =
      await this.authService.obtenerPerfilActual();

    if (
      !perfil ||
      perfil.role !== 'paciente'
    ) {
      throw new Error(
        'Debes iniciar sesión como paciente para continuar.'
      );
    }

    return perfil.id;
  }

  private mapearEjercicio(
    row: any
  ): Ejercicio {
    return {
      id:
        row.id,

      codigo:
        row.code ??
        row.id
          ?.slice(0, 2)
          ?.toUpperCase() ??
        '--',

      nombre:
        row.name ??
        'Ejercicio',

      categoria:
        row.category ??
        'Rehabilitación',

      series:
        Number(
          row.default_series ??
          3
        ),

      repeticiones:
        Number(
          row.default_repetitions ??
          10
        ),

      duracion:
        Number(
          row.duration_seconds ??
          10
        ),

      descanso:
        Number(
          row.rest_seconds ??
          0
        ),

      descripcion:
        row.description ??
        '',

      indicaciones:
        row.instructions ??
        '',

      erroresComunes:
        row.common_errors ??
        '',

      creadoEn:
        row.created_at ??
        new Date().toISOString(),

      activo:
        row.active !== false,
    };
  }

  private mapearPaciente(
  row: any
): Paciente {
  return {
    id:
      row.id,

    nombre:
      row.full_name ??
      'Paciente',

    rut:
      row.rut ??
      undefined,

    correo:
      row.email ??
      undefined,

    telefono:
      row.phone ??
      undefined,

    fechaNacimiento:
      row.birth_date ??
      undefined,

    genero:
      row.genero === 'masculino' ||
      row.genero === 'femenino'
        ? row.genero
        : null,

    diagnostico:
      row.diagnosis ??
      undefined,

    observacion:
      row.clinical_notes ??
      undefined,

    codigoActivacion:
      row.activation_code ??
      undefined,

    cuentaActiva:
      row.account_activated !== false,

    kinesioId:
      row.assigned_kinesiologo_id ??
      undefined,

    creadoEn:
      row.created_at ??
      undefined,
  };
}

  private mapearSesion(
    row: any
  ): SesionRehabilitacion {
    const fecha =
      row.session_date ??
      String(
        row.started_at ??
        ''
      ).slice(
        0,
        10
      );

    const duracion =
      Number(
        row.duration_min ??
        this.calcularDuracion(
          row.started_at,
          row.ended_at
        )
      );

    const errores =
      Number(
        row.errors ??
        0
      );

    return {
      id:
        row.id,

      pacienteId:
        row.patient_id,

      asignacionId:
        row.assignment_id ??
        '',

      ejercicioId:
        row.exercise_id,

      fecha,

      duracionMin:
        duracion,

      rom:
        Number(
          row.rom ??
          0
        ),

      precision:
        Number(
          row.precision ??
          0
        ),

      simetria:
        Number(
          row.symmetry ??
          0
        ),

      errores,

      observacion:
        row.observation ??
        '',

      estado:
        row.clinical_status ===
          'Con observación' ||
        errores >= 3
          ? 'Con observación'
          : 'Completada',

      creadaEn:
        row.started_at ??
        new Date().toISOString(),
    };
  }

  /*
   * NUEVO:
   *
   * Convierte una fila real de sessions
   * al formato que utiliza sesion-vr.page.ts.
   */
  private mapearSesionVr(
    row: any
  ): SesionVrBackend {
    return {
      id:
        row.id,

      pacienteId:
        row.patient_id,

      ejercicioId:
        row.exercise_id,

      asignacionId:
        row.assignment_id ??
        null,

      estado:
        row.status as EstadoSesionVrBackend,

      iniciadaEn:
        row.started_at,

      finalizadaEn:
        row.ended_at ??
        null,

      duracionMin:
        row.duration_min !==
          null &&
        row.duration_min !==
          undefined
          ? Number(
              row.duration_min
            )
          : null,

      rom:
        row.rom !==
          null &&
        row.rom !==
          undefined
          ? Number(
              row.rom
            )
          : null,

      precision:
        row.precision !==
          null &&
        row.precision !==
          undefined
          ? Number(
              row.precision
            )
          : null,

      simetria:
        row.symmetry !==
          null &&
        row.symmetry !==
          undefined
          ? Number(
              row.symmetry
            )
          : null,

      errores:
        row.errors !==
          null &&
        row.errors !==
          undefined
          ? Number(
              row.errors
            )
          : null,

      observacion:
        row.observation ??
        '',
    };
  }

  private mapearLectura(
    row: any
  ): LecturaSensorIoT {
    return {
      id:
        Number(
          row.id
        ),

      sesionId:
        row.session_id,

      ejercicioId:
        row.exercise_id,

      sensorId:
        row.sensor_id,

      valor:
        Number(
          row.value
        ),

      unidad:
        row.unit,

      enRango: typeof row.in_range === 'boolean' ? row.in_range : null,

      registradaEn: row.recorded_at,
      capturaValidada: row.capture_validated ?? null,
    };
  }

  private calcularEstadoAsignacion(
    activa: boolean,
    completadas: number,
    total: number
  ): EstadoAsignacion {
    if (
      total > 0 &&
      completadas >= total
    ) {
      return 'Completado';
    }

    return activa
      ? 'Activo'
      : 'Pendiente';
  }

  private calcularDuracion(
    inicio?: string,
    fin?: string
  ): number {
    if (
      !inicio ||
      !fin
    ) {
      return 0;
    }

    const diff =
      new Date(
        fin
      ).getTime() -
      new Date(
        inicio
      ).getTime();

    return Math.max(
      0,
      Math.round(
        diff /
        60000
      )
    );
  }

  private obtenerFechaLocal(): string {
  const hoy =
    new Date();

  const anio =
    hoy.getFullYear();

  const mes =
    String(
      hoy.getMonth() + 1
    ).padStart(
      2,
      '0'
    );

  const dia =
    String(
      hoy.getDate()
    ).padStart(
      2,
      '0'
    );

  return `${anio}-${mes}-${dia}`;
}

  private extraerRelacion(
    valor: any
  ): any | null {
    if (!valor) {
      return null;
    }

    return Array.isArray(
      valor
    )
      ? valor[0] ??
        null
      : valor;
  }

  private async generarCodigoEjercicio(): Promise<string> {
    const { data } =
      await this.supabase.client
        .from('exercises')
        .select(
          'code'
        )
        .order(
          'created_at',
          {
            ascending: true,
          }
        );

    const maximo =
      (
        data ??
        []
      ).reduce(
        (
          max,
          row
        ) => {
          const numero =
            Number(
              row.code
            );

          return Number.isFinite(
            numero
          )
            ? Math.max(
                max,
                numero
              )
            : max;
        },
        0
      );

    return String(
      maximo +
      1
    ).padStart(
      2,
      '0'
    );
  }

  private normalizarGenero(
    valor: unknown
  ): GeneroUsuario {
    const genero = String(
      valor ?? ''
    )
      .trim()
      .toLowerCase();

    return genero === 'masculino' ||
      genero === 'femenino'
      ? genero
      : null;
  }

  private formatearNombre(
    valor: string
  ): string {
    return valor
      .trim()
      .toLocaleLowerCase(
        'es-CL'
      )
      .split(
        /\s+/
      )
      .filter(
        Boolean
      )
      .map(
        (palabra) =>
          palabra
            .charAt(0)
            .toLocaleUpperCase(
              'es-CL'
            ) +
          palabra.slice(
            1
          )
      )
      .join(
        ' '
      );
  }

  private async extraerErrorFuncion(
    data: any,
    error: any
  ): Promise<string | null> {
    if (
      data?.error
    ) {
      return String(
        data.error
      );
    }

    const context =
      error?.context;

    if (
      context &&
      typeof context.clone ===
        'function' &&
      typeof context.json ===
        'function'
    ) {
      try {
        const parsed =
          await context
            .clone()
            .json();

        if (
          parsed?.error
        ) {
          return String(
            parsed.error
          );
        }
      } catch {
        // Continúa con el mensaje estándar de Supabase.
      }
    }

    return error?.message
      ? String(
          error.message
        )
      : null;
  }
}
