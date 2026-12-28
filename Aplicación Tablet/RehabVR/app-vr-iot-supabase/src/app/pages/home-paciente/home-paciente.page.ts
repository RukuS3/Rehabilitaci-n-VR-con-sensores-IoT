import { EstadoCargaComponent } from '../../shared/estado-carga/estado-carga.component';
import { saludo } from '../../shared/saludo';
import { Component, OnInit } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  IonContent,
  IonMenuButton,
} from '@ionic/angular/standalone';

import { NavPacienteComponent } from '../../shared/nav-paciente/nav-paciente.component';
import {
  AsignacionConEjercicio,
  Paciente,
  RehabDataService,
  SesionConEjercicio,
} from '../../services/rehab-data.service';

@Component({
  selector: 'app-home-paciente',
  templateUrl: './home-paciente.page.html',
  styleUrls: ['./home-paciente.page.scss'],
  imports: [EstadoCargaComponent, 
    IonContent,
    IonMenuButton,
    RouterLink,
    NavPacienteComponent,
  ],
})
export class HomePacientePage implements OnInit {
  cargando = true;
  errorCarga = '';
  private cargaEnCurso = false;
  recargar(): void { void this.cargarDatos(); }

  paciente?: Paciente;
  asignaciones: AsignacionConEjercicio[] = [];
  sesiones: SesionConEjercicio[] = [];

  constructor(private rehabDataService: RehabDataService) {}

  ngOnInit(): void {}

  ionViewWillEnter(): void {
    void this.cargarDatos();
  }

  get primerNombre(): string {
    return this.paciente?.nombre?.split(' ')[0] || 'Paciente';
  }

  get saludoPaciente(): string {
    return saludo(this.paciente?.nombre, this.paciente?.genero);
  }

  get asignacionesActivas(): AsignacionConEjercicio[] {
    return this.asignaciones.filter((item) => item.estado === 'Activo');
  }

  get ejerciciosActivos(): AsignacionConEjercicio[] {
    return this.asignacionesActivas.slice(0, 3);
  }

  get proximaAsignacion(): AsignacionConEjercicio | undefined {
    return this.asignacionesActivas[0];
  }

  get ultimaSesion(): SesionConEjercicio | undefined {
    return this.sesiones[0];
  }

  get sinMeta(): boolean { return this.asignaciones.some(a => a.metaDefinida === false); }
  get sesionesCompletadas(): number {
    return this.asignaciones.reduce(
      (total, item) => total + item.sesionesCompletadas,
      0
    );
  }

  get sesionesPlanificadas(): number {
    return this.asignaciones.reduce(
      (total, item) => total + item.sesionesAsignadas,
      0
    );
  }

  get progresoPlan(): number {
    if (this.sesionesPlanificadas <= 0) return 0;
    return Math.min(
      100,
      Math.round((this.sesionesCompletadas / this.sesionesPlanificadas) * 100)
    );
  }

  get recomendacion(): string {
    return (
      this.ultimaSesion?.observacion ||
      'Completa tu próxima rutina siguiendo las indicaciones de tu kinesiólogo.'
    );
  }

  private async cargarDatos(): Promise<void> {
    if (this.cargaEnCurso) return;
    this.cargaEnCurso = true; this.cargando = true; this.errorCarga = '';
    try {

    try {
      const paciente = await this.rehabDataService.obtenerPacienteActual();
      this.paciente = paciente ?? undefined;

      if (!paciente) {
        this.asignaciones = [];
        this.sesiones = [];
        return;
      }

      [this.asignaciones, this.sesiones] = await Promise.all([
        this.rehabDataService.obtenerAsignacionesPaciente(paciente.id),
        this.rehabDataService.obtenerSesionesPaciente(paciente.id),
      ]);
    } catch (error) {
      this.errorCarga = error instanceof Error ? error.message : 'No se pudo cargar la información. Inténtalo de nuevo.';
      console.error('No fue posible cargar el inicio del paciente:', error);
      this.asignaciones = [];
      this.sesiones = [];
    }
  
    } finally { this.cargaEnCurso = false; this.cargando = false; }
}
}
