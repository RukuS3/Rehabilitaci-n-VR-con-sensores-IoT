import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';

import { AuthService } from '../services/auth.service';

export const medicoGuard: CanActivateFn = async () => {
  const authService = inject(AuthService);
  const router = inject(Router);

  try {
    const perfil = await authService.obtenerPerfilActual();

    if (
      perfil?.active &&
      (perfil.role === 'admin' || perfil.role === 'kinesiologo')
    ) {
      return true;
    }
  } catch {
    // La redirección se realiza abajo.
  }

  return router.createUrlTree(['/login-medico']);
};

export const pacienteGuard: CanActivateFn = async () => {
  const authService = inject(AuthService);
  const router = inject(Router);

  try {
    const perfil = await authService.obtenerPerfilActual();

    if (
      perfil?.active &&
      perfil.role === 'paciente' &&
      perfil.accountActivated
    ) {
      return true;
    }
  } catch {
    // La redirección se realiza abajo.
  }

  return router.createUrlTree(['/login-paciente']);
};

export const adminGuard: CanActivateFn = async () => {
  const authService = inject(AuthService);
  const router = inject(Router);
  try {
    const perfil = await authService.obtenerPerfilActual();
    if (perfil?.active && perfil.role === 'admin') return true;
  } catch { /* Redirigir al catálogo. */ }
  return router.createUrlTree(['/ejercicios']);
};

export const kinesiologoGuard: CanActivateFn = async () => {
  const authService = inject(AuthService);
  const router = inject(Router);
  try {
    const perfil = await authService.obtenerPerfilActual();
    if (perfil?.active && perfil.role === 'kinesiologo') return true;
  } catch { /* Redirigir al catálogo. */ }
  return router.createUrlTree(['/ejercicios']);
};

// Supabase restores its persisted session before deciding the initial destination.
export const accesoGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  try {
    const perfil = await auth.obtenerPerfilActual();
    if (!perfil?.active) return true;
    if (perfil.role === 'paciente' && perfil.accountActivated) {
      return router.createUrlTree(['/home-paciente']);
    }
    if (perfil.role === 'admin' || perfil.role === 'kinesiologo') {
      return router.createUrlTree(['/home-medico']);
    }
  } catch {
    // A temporary network failure must not erase the persisted session.
  }
  return true;
};
