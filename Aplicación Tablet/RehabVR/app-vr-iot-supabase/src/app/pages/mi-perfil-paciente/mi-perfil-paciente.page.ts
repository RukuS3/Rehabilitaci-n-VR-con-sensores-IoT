import { EstadoCargaComponent } from '../../shared/estado-carga/estado-carga.component';
import { AparienciaComponent } from '../../shared/apariencia/apariencia.component';
import { Component, OnDestroy } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent } from '@ionic/angular/standalone';

import { NavPacienteComponent } from '../../shared/nav-paciente/nav-paciente.component';
import {
  AsignacionConEjercicio,
  Paciente,
  RehabDataService,
  SesionConEjercicio,
} from '../../services/rehab-data.service';

@Component({
  selector: 'app-mi-perfil-paciente',
  templateUrl: './mi-perfil-paciente.page.html',
  styleUrls: ['./mi-perfil-paciente.page.scss'],
  imports: [EstadoCargaComponent, AparienciaComponent, IonContent, RouterLink, NavPacienteComponent],
})
export class MiPerfilPacientePage implements OnDestroy {
  paciente?: Paciente;
  asignaciones: AsignacionConEjercicio[] = [];
  sesiones: SesionConEjercicio[] = [];

  constructor(private rehabDataService: RehabDataService) {}

  error = '';
  cargando = false;
  kine: {nombre: string; correo: string; telefono: string} | null = null;
  errorKine = '';
  private revision = 0;
  ngOnDestroy(): void { this.revision++; }
  get sinMeta(): boolean { return this.asignaciones.some(a => a.metaDefinida === false); }

  ionViewWillEnter(): void {
    void this.cargarDatos();
  }

  get iniciales(): string {
    return (this.paciente?.nombre ?? 'Paciente')
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((parte) => parte.charAt(0))
      .join('')
      .toUpperCase();
  }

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

  get ejerciciosActivos(): number {
    return this.asignaciones.filter((item) => item.estado === 'Activo').length;
  }

  get ultimaSesion(): SesionConEjercicio | undefined {
    return this.sesiones[0];
  }

  get edad(): string {
    const fecha = this.paciente?.fechaNacimiento;
    if (!fecha) return 'No registrada';

    const nacimiento = new Date(`${fecha}T00:00:00`);
    if (!Number.isFinite(nacimiento.getTime()) || nacimiento > new Date()) return 'No registrada';
    const hoy = new Date();
    let edad = hoy.getFullYear() - nacimiento.getFullYear();
    const mes = hoy.getMonth() - nacimiento.getMonth();

    if (mes < 0 || (mes === 0 && hoy.getDate() < nacimiento.getDate())) {
      edad -= 1;
    }

    return `${edad} años`;
  }

  private async cargarDatos(): Promise<void> {
    const revision = ++this.revision;
    this.paciente = undefined; this.asignaciones = []; this.sesiones = []; this.kine = null;
    this.error = ''; this.errorKine = ''; this.cargando = true;
    try {
      const paciente = await this.rehabDataService.obtenerPacienteActual();
      if (!paciente) throw new Error('No se encontró tu perfil.');
      const [asignaciones, sesiones, kine] = await Promise.all([
        this.rehabDataService.obtenerAsignacionesPaciente(paciente.id),
        this.rehabDataService.obtenerSesionesPaciente(paciente.id),
        this.rehabDataService.obtenerKinesiologoAsignado().catch(() => undefined),
      ]);
      if (revision !== this.revision) return;
      this.paciente = paciente; this.asignaciones = asignaciones; this.sesiones = sesiones;
      this.kine = kine ?? null;
      this.errorKine = kine === undefined ? 'No se pudo consultar el profesional asignado.' : '';
    } catch { if (revision === this.revision) this.error = 'No se pudo actualizar tu perfil. Vuelve a ingresar a esta pantalla.'; }
    finally { if (revision === this.revision) this.cargando = false; }
  }
}
