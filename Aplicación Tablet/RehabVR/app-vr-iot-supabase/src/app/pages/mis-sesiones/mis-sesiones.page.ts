import { EstadoCargaComponent } from '../../shared/estado-carga/estado-carga.component';
import { Component, OnInit } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent } from '@ionic/angular/standalone';

import { NavPacienteComponent } from '../../shared/nav-paciente/nav-paciente.component';
import {
  AsignacionConEjercicio,
  RehabDataService,
  SesionConEjercicio,
} from '../../services/rehab-data.service';

@Component({
  selector: 'app-mis-sesiones',
  templateUrl: './mis-sesiones.page.html',
  styleUrls: ['./mis-sesiones.page.scss'],
  imports: [EstadoCargaComponent, IonContent, RouterLink, NavPacienteComponent],
})
export class MisSesionesPage implements OnInit {
  cargando = true;
  errorCarga = '';
  private cargaEnCurso = false;
  recargar(): void { void this.cargarDatos(); }

  sesiones: SesionConEjercicio[] = [];
  asignaciones: AsignacionConEjercicio[] = [];

  constructor(private rehabDataService: RehabDataService) {}

  ngOnInit(): void {}

  ionViewWillEnter(): void {
    void this.cargarDatos();
  }

  get ultimaSesion(): SesionConEjercicio | undefined {
    return this.sesiones[0];
  }

  get proximaAsignacion(): AsignacionConEjercicio | undefined {
    return this.asignaciones.find(
      (asignacion) => asignacion.estado === 'Activo'
    );
  }

  get sinMeta(): boolean { return this.asignaciones.some(a => a.metaDefinida === false); }
  get sesionesCompletadas(): number {
    return this.asignaciones.reduce(
      (total, asignacion) => total + asignacion.sesionesCompletadas,
      0
    );
  }

  get sesionesPlanificadas(): number {
    return this.asignaciones.reduce(
      (total, asignacion) => total + asignacion.sesionesAsignadas,
      0
    );
  }

  get tiempoAcumulado(): number {
    return this.sesiones.reduce(
      (total, sesion) => total + sesion.duracionMin,
      0
    );
  }

  get mejorRom(): number {
    if (this.sesiones.length === 0) {
      return 0;
    }

    return Math.max(...this.sesiones.map((sesion) => sesion.rom));
  }

  get precisionPromedio(): number {
    if (this.sesiones.length === 0) {
      return 0;
    }

    const totalPrecision = this.sesiones.reduce(
      (total, sesion) => total + sesion.precision,
      0
    );

    return Math.round(totalPrecision / this.sesiones.length);
  }

  formatearTiempo(minutosTotales: number): string {
    if (minutosTotales <= 0) {
      return '0 min';
    }

    const horas = Math.floor(minutosTotales / 60);
    const minutos = minutosTotales % 60;

    if (horas === 0) {
      return `${minutos} min`;
    }

    return `${horas} h ${minutos} min`;
  }

  obtenerDia(fecha: string): string {
    return fecha.split('-')[2] || '--';
  }

  obtenerMes(fecha: string): string {
    const mes = Number(fecha.split('-')[1]);

    const meses = [
      'ENE',
      'FEB',
      'MAR',
      'ABR',
      'MAY',
      'JUN',
      'JUL',
      'AGO',
      'SEP',
      'OCT',
      'NOV',
      'DIC',
    ];

    return meses[mes - 1] || '---';
  }

  formatearFechaCompleta(fecha: string): string {
    const [anio, mes, dia] = fecha.split('-');

    return `${dia}/${mes}/${anio}`;
  }

  private async cargarDatos(): Promise<void> {
    if (this.cargaEnCurso) return;
    this.cargaEnCurso = true; this.cargando = true; this.errorCarga = '';
    try {

    try {
      [this.asignaciones, this.sesiones] = await Promise.all([
        this.rehabDataService.obtenerAsignacionesPaciente(),
        this.rehabDataService.obtenerSesionesPaciente(),
      ]);
    } catch (error) {
      this.errorCarga = error instanceof Error ? error.message : 'No se pudo cargar la información. Inténtalo de nuevo.';
      console.error('No fue posible cargar las sesiones del paciente:', error);
      this.asignaciones = [];
      this.sesiones = [];
    }
  
    } finally { this.cargaEnCurso = false; this.cargando = false; }
}
}
