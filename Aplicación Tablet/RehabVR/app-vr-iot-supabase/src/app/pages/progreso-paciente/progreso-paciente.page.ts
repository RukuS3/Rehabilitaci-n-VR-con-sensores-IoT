import { EstadoCargaComponent } from '../../shared/estado-carga/estado-carga.component';
import { Component, OnDestroy } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent } from '@ionic/angular/standalone';
import { NavPacienteComponent } from '../../shared/nav-paciente/nav-paciente.component';
import { HistorialDistanciaComponent } from '../../shared/lecturas-distancia/historial-distancia.component';
import { AsignacionConEjercicio, RehabDataService } from '../../services/rehab-data.service';

@Component({
  selector: 'app-progreso-paciente',
  templateUrl: './progreso-paciente.page.html',
  styleUrls: ['./progreso-paciente.page.scss'],
  imports: [EstadoCargaComponent, IonContent, RouterLink, NavPacienteComponent, HistorialDistanciaComponent],
})
export class ProgresoPacientePage implements OnDestroy {
  asignaciones: AsignacionConEjercicio[] = [];
  error = '';
  cargando = true;
  revisionDatos = 0;
  private revision = 0;
  constructor(private datos: RehabDataService) {}
  ionViewWillEnter(): void { this.revisionDatos++; void this.cargar(); }
  ngOnDestroy(): void { this.revision++; }
  get sinMeta(): boolean { return this.asignaciones.some(a => a.metaDefinida === false); }
  get sesionesCompletadas(): number { return this.asignaciones.reduce((n, a) => n + a.sesionesCompletadas, 0); }
  get sesionesPlanificadas(): number { return this.asignaciones.reduce((n, a) => n + a.sesionesAsignadas, 0); }
  get progresoPlan(): number { return this.sesionesPlanificadas ? Math.min(100, Math.round(this.sesionesCompletadas / this.sesionesPlanificadas * 100)) : 0; }
  tieneMeta(a: AsignacionConEjercicio): boolean { return a.metaDefinida !== false && a.sesionesAsignadas > 0; }
  avanceMeta(a: AsignacionConEjercicio): number { return this.tieneMeta(a) ? Math.max(0, Math.min(100, Math.round(a.sesionesCompletadas / a.sesionesAsignadas * 100))) : 0; }
  pendientesMeta(a: AsignacionConEjercicio): number { return Math.max(0, a.sesionesAsignadas - a.sesionesCompletadas); }
  tiempoTrabajo(a: AsignacionConEjercicio): number { return a.series * a.repeticiones * a.duracion; }
  tiempoDescanso(a: AsignacionConEjercicio): number { return Math.max(0, a.series - 1) * a.descanso; }
  tiempoTexto(segundos: number): string {
    if (!Number.isFinite(segundos) || segundos < 0) return 'Sin definir';
    const total = Math.round(segundos);
    return total < 60 ? total + ' s' : Math.floor(total / 60) + ' min' + (total % 60 ? ' ' + total % 60 + ' s' : '');
  }
  fechaInicio(a: AsignacionConEjercicio): string {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(a.fechaInicio)) return 'Sin fecha definida';
    return new Date(a.fechaInicio + 'T12:00:00').toLocaleDateString('es-CL');
  }
  async cargar(): Promise<void> {
    const revision = ++this.revision;
    this.cargando = true; this.error = ''; this.asignaciones = [];
    try {
      const asignaciones = await this.datos.obtenerAsignacionesPaciente();
      if (revision === this.revision) this.asignaciones = asignaciones;
    } catch {
      if (revision === this.revision) this.error = 'No se pudo cargar tu plan. Inténtalo nuevamente.';
    } finally { if (revision === this.revision) this.cargando = false; }
  }
}
