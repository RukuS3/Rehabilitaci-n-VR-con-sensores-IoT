import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

import { SupabaseService } from './supabase.service';

export type RolUsuario = 'admin' | 'kinesiologo' | 'paciente';
export type GeneroUsuario = 'masculino' | 'femenino' | null;

export interface FotoKinesiologo {
  id: string;
  fullName: string;
  avatarPath?: string;
}

export interface PerfilUsuario {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  role: RolUsuario;
  active: boolean;
  accountActivated: boolean;
  genero: GeneroUsuario;
  avatarPath?: string;
  assignedKinesiologoId?: string;
  rut?: string;
  birthDate?: string;
  diagnosis?: string;
  clinicalNotes?: string;
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  fotosPerfilDisponibles = true;
  private revisionAutenticacion = 0;
  private readonly perfilSubject =
    new BehaviorSubject<PerfilUsuario | null>(null);

  readonly perfil$ = this.perfilSubject.asObservable();

  constructor(private supabase: SupabaseService) {
    this.supabase.client.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') {
        this.revisionAutenticacion++;
        this.perfilSubject.next(null);
      }
    });
  }

  async iniciarSesion(
    correo: string,
    password: string,
    rolesPermitidos: RolUsuario[]
  ): Promise<PerfilUsuario> {
    const email = correo.trim().toLowerCase();

    if (!email || !password) {
      throw new Error('Ingresa tu correo y contraseña.');
    }

    const { data, error } =
      await this.supabase.client.auth.signInWithPassword({
        email,
        password,
      });

    if (error || !data.user) {
      throw new Error('Correo o contraseña incorrectos.');
    }

    try {
      const perfil = await this.cargarPerfil(data.user.id);

      if (!perfil.active) {
        throw new Error('Esta cuenta se encuentra desactivada.');
      }

      if (!rolesPermitidos.includes(perfil.role)) {
        throw new Error('Esta cuenta no tiene acceso a este portal.');
      }

      if (
        perfil.role === 'paciente' &&
        !perfil.accountActivated
      ) {
        throw new Error(
          'Debes activar tu cuenta antes de iniciar sesión.'
        );
      }

      this.perfilSubject.next(perfil);
      return perfil;
    } catch (errorPerfil) {
      await this.supabase.client.auth.signOut();
      this.perfilSubject.next(null);
      throw errorPerfil;
    }
  }

  async obtenerPerfilActual(
    forzar = false
  ): Promise<PerfilUsuario | null> {
    if (!forzar && this.perfilSubject.value) {
      return this.perfilSubject.value;
    }

    const revision = this.revisionAutenticacion;
    const { data: stored, error: sessionError } = await this.supabase.client.auth.getSession();
    if (sessionError) throw sessionError;
    if (!stored.session) {
      this.perfilSubject.next(null);
      return null;
    }

    const { data, error } =
      await this.supabase.client.auth.getUser();

    if (error || !data.user) {
      this.perfilSubject.next(null);
      return null;
    }

    const perfil = await this.cargarPerfil(data.user.id);
    // Una consulta iniciada antes de salir no debe restaurar un perfil antiguo.
    if (revision !== this.revisionAutenticacion) return null;
    this.perfilSubject.next(perfil);
    return perfil;
  }

  async obtenerUsuarioId(): Promise<string> {
    const perfil = await this.obtenerPerfilActual();

    if (!perfil) {
      throw new Error('No existe una sesión iniciada.');
    }

    return perfil.id;
  }

  async cerrarSesion(): Promise<void> {
    const { error } = await this.supabase.client.auth.signOut({ scope: 'local' });
    if (error) throw new Error('No fue posible cerrar sesión. Inténtalo nuevamente.');
    this.revisionAutenticacion++;
    this.perfilSubject.next(null);
  }

  async obtenerFotoPerfil(ruta?: string): Promise<string | undefined> {
    if (!ruta) return undefined;
    const { data, error } = await this.supabase.client.storage
      .from('profile-photos').createSignedUrl(ruta, 3600);
    if (error) throw new Error('No fue posible cargar la foto de perfil.');
    return data.signedUrl;
  }

  async obtenerKinesiologosParaFoto(): Promise<FotoKinesiologo[]> {
    const actor = await this.obtenerPerfilActual();
    if (actor?.role !== 'admin') throw new Error('Solo el administrador puede gestionar fotos.');
    const consulta = (campos: string) => this.supabase.client.from('profiles')
      .select(campos).eq('role', 'kinesiologo').order('full_name');
    let { data, error } = await consulta('id, full_name, avatar_path');
    if (error && ['42703', 'PGRST204'].includes(error.code) && /avatar_path/.test(error.message)) {
      this.fotosPerfilDisponibles = false;
      ({ data, error } = await consulta('id, full_name'));
    }
    if (error) throw new Error('No fue posible cargar los kinesiólogos.');
    return (data ?? []).map((row: any) => ({id: row.id, fullName: row.full_name, avatarPath: row.avatar_path ?? undefined}));
  }

  async guardarFotoKinesiologo(archivo: File, kinesiologoId: string): Promise<FotoKinesiologo> {
    const actor = await this.obtenerPerfilActual();
    if (actor?.role !== 'admin') throw new Error('Solo el administrador puede cambiar la foto de un kinesiólogo.');
    if (!this.fotosPerfilDisponibles) throw new Error('Las fotos todavía no están habilitadas en esta base de datos.');
    const extensiones: Record<string, string> = {
      'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp',
    };
    const extension = extensiones[archivo.type];
    if (!extension || archivo.size === 0 || archivo.size > 5 * 1024 * 1024) {
      throw new Error('Selecciona una imagen JPG, PNG o WebP de hasta 5 MB.');
    }
    const { data: destino, error: errorDestino } = await this.supabase.client.from('profiles')
      .select('id, full_name, avatar_path').eq('id', kinesiologoId).eq('role', 'kinesiologo').single();
    if (errorDestino || !destino) throw new Error('No se encontró el kinesiólogo seleccionado.');
    const bucket = this.supabase.client.storage.from('profile-photos');
    const ruta = kinesiologoId + '/' + crypto.randomUUID() + '.' + extension;
    const { error: errorSubida } = await bucket.upload(ruta, archivo, {contentType: archivo.type, upsert: false});
    if (errorSubida) throw new Error('No fue posible subir la foto. Inténtalo nuevamente.');
    const { data, error } = await this.supabase.client.from('profiles')
      .update({avatar_path: ruta}).eq('id', kinesiologoId).eq('role', 'kinesiologo').select('id').single();
    if (error || !data) {
      await bucket.remove([ruta]);
      throw new Error('No fue posible guardar la foto del kinesiólogo.');
    }
    if (destino.avatar_path) await bucket.remove([destino.avatar_path]);
    // Mantener la sesión del administrador; no reemplazarla por el perfil editado.
    return {id: destino.id, fullName: destino.full_name, avatarPath: ruta};
  }

  private async cargarPerfil(
    userId: string
  ): Promise<PerfilUsuario> {
    const campos = `
        id,
        full_name,
        email,
        phone,
        role,
        active,
        account_activated,
        genero,
        avatar_path,
        assigned_kinesiologo_id,
        rut,
        birth_date,
        diagnosis,
        clinical_notes
      `;
    let { data, error } = await this.supabase.client.from('profiles')
      .select(campos).eq('id', userId).single();

    // La foto es opcional: una base anterior a la migración no debe impedir
    // autenticar al usuario. No reintentar errores de permisos ni de sesión.
    this.fotosPerfilDisponibles = true;
    if (error && ['42703', 'PGRST204'].includes(error.code) &&
        /\bavatar_path\b/.test(error.message)) {
      this.fotosPerfilDisponibles = false;
      ({ data, error } = await this.supabase.client.from('profiles')
        .select(campos.replace('avatar_path,', ''))
        .eq('id', userId).single());
    }

    if (error || !data) {
      throw new Error('No fue posible cargar el perfil de usuario.');
    }

    const generoRaw = String(data.genero ?? '')
      .trim()
      .toLowerCase();

    const genero: GeneroUsuario =
      generoRaw === 'masculino' || generoRaw === 'femenino'
        ? generoRaw
        : null;

    return {
      id: data.id,
      fullName: data.full_name,
      email: data.email ?? '',
      phone: data.phone ?? '',
      role: data.role as RolUsuario,
      active: Boolean(data.active),
      accountActivated: data.account_activated !== false,
      genero,
      avatarPath: data.avatar_path ?? undefined,
      assignedKinesiologoId:
        data.assigned_kinesiologo_id ?? undefined,
      rut: data.rut ?? undefined,
      birthDate: data.birth_date ?? undefined,
      diagnosis: data.diagnosis ?? undefined,
      clinicalNotes: data.clinical_notes ?? undefined,
    };
  }
}
