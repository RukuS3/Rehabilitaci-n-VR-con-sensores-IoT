import { Routes } from '@angular/router';
import { accesoGuard, adminGuard, kinesiologoGuard, medicoGuard, pacienteGuard } from './auth/auth.guard';

export const routes: Routes = [
  {
  path: 'home',
  canActivate: [accesoGuard],
  loadComponent: () =>
  import('./home/home.page').then((m) => m.HomePage),
  },
  {
  path: '',
  redirectTo: 'home',
  pathMatch: 'full',
  },
  {
  path: 'login-medico',
  canActivate: [accesoGuard],
  loadComponent: () =>
  import('./auth/login-medico/login-medico.page').then(
  (m) => m.LoginMedicoPage
  ),
  },
  {
  path: 'login-paciente',
  canActivate: [accesoGuard],
  loadComponent: () =>
  import('./auth/login-paciente/login-paciente.page').then(
  (m) => m.LoginPacientePage
  ),
  },
  {
  path: 'registro-paciente',
  loadComponent: () =>
  import('./auth/registro-paciente/registro-paciente.page').then(
  (m) => m.RegistroPacientePage
  ),
  },
  {
  path: 'home-medico',
  canActivate: [medicoGuard],
  loadComponent: () =>
  import('./pages/home-medico/home-medico.page').then(
  (m) => m.HomeMedicoPage
  ),
  },
  {
  path: 'home-paciente',
  canActivate: [pacienteGuard],
  loadComponent: () =>
  import('./pages/home-paciente/home-paciente.page').then(
  (m) => m.HomePacientePage
  ),
  },
  {
  path: 'pacientes',
  canActivate: [medicoGuard],
  loadComponent: () =>
  import('./pages/pacientes/pacientes.page').then(
  (m) => m.PacientesPage
  ),
  },
  {
  path: 'perfil-paciente',
  canActivate: [medicoGuard],
  loadComponent: () =>
  import('./pages/perfil-paciente/perfil-paciente.page').then(
  (m) => m.PerfilPacientePage
  ),
  },
  {
  path: 'perfil-medico',
  canActivate: [medicoGuard],
  loadComponent: () =>
  import('./pages/perfil-medico/perfil-medico.page').then(
  (m) => m.PerfilMedicoPage
  ),
  },
  {
  path: 'ejercicios',
  canActivate: [medicoGuard],
  loadComponent: () =>
  import('./pages/ejercicios/ejercicios.page').then(
  (m) => m.EjerciciosPage
  ),
  },
  {
  path: 'crear-ejercicio',
  canActivate: [adminGuard],
  loadComponent: () =>
  import('./pages/crear-ejercicio/crear-ejercicio.page').then(
  (m) => m.CrearEjercicioPage
  ),
  },
  {
  path: 'asignar-ejercicio',
  canActivate: [kinesiologoGuard],
  loadComponent: () =>
  import('./pages/asignar-ejercicio/asignar-ejercicio.page').then(
  (m) => m.AsignarEjercicioPage
  ),
  },
  {
  path: 'mis-ejercicios',
  canActivate: [pacienteGuard],
  loadComponent: () =>
  import('./pages/mis-ejercicios/mis-ejercicios.page').then(
  (m) => m.MisEjerciciosPage
  ),
  },
  {
  path: 'mis-sesiones',
  canActivate: [pacienteGuard],
  loadComponent: () =>
  import('./pages/mis-sesiones/mis-sesiones.page').then(
  (m) => m.MisSesionesPage
  ),
  },
  {
  path: 'reportes',
  canActivate: [medicoGuard],
  loadComponent: () =>
  import('./pages/reportes/reportes.page').then(
  (m) => m.ReportesPage
  ),
  },
  {
  path: 'progreso-paciente',
  canActivate: [pacienteGuard],
  loadComponent: () =>
  import('./pages/progreso-paciente/progreso-paciente.page').then(
  (m) => m.ProgresoPacientePage
  ),
  },
  {
  path: 'mi-perfil-paciente',
  canActivate: [pacienteGuard],
  loadComponent: () =>
  import('./pages/mi-perfil-paciente/mi-perfil-paciente.page').then(
  (m) => m.MiPerfilPacientePage
  ),
  },
  {
  path: 'registrar-sesion',
  canActivate: [pacienteGuard],
  loadComponent: () =>
  import('./pages/registrar-sesion/registrar-sesion.page').then(
  (m) => m.RegistrarSesionPage
  ),
  },
  {
  path: 'sesion-vr',
  canActivate: [pacienteGuard],
  loadComponent: () =>
  import('./pages/sesion-vr/sesion-vr.page').then(
  (m) => m.SesionVrPage
  ),
  },
  {
    path: 'sesiones-vr',
    canActivate: [medicoGuard],
    loadComponent: () => 
      import('./pages/sesiones-vr/sesiones-vr.page')
    .then( m => m.SesionesVrPage)
  },
  {
    path: 'sensores-iot',
    canActivate: [medicoGuard],
    loadComponent: () => import('./pages/sensores-iot/sensores-iot.page').then( m => m.SensoresIotPage)
  },
  {
    path: 'crear-paciente',
    canActivate: [medicoGuard],
    loadComponent: () => 
      import('./pages/crear-paciente/crear-paciente.page')
    .then( m => m.CrearPacientePage)
  },
  {
    path: 'editar-ejercicio/:id',
    canActivate: [kinesiologoGuard],
    loadComponent: () =>
      import('./pages/editar-ejercicio/editar-ejercicio.page')
        .then(m => m.EditarEjercicioPage)
  },
  {
    path: 'editar-ejercicio-base/:id',
    canActivate: [adminGuard],
    loadComponent: () => import('./pages/editar-ejercicio-base/editar-ejercicio-base.page').then(m => m.EditarEjercicioBasePage),
  },
];
