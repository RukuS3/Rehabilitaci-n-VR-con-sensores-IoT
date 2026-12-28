import { esSesionElevacion } from '../elevacion-frontal/elevacion-frontal';
import { ElevacionFrontalComponent } from '../elevacion-frontal/elevacion-frontal.component';
import { EstadoCargaComponent } from '../estado-carga/estado-carga.component';
import { Component, Input, OnChanges, OnInit, OnDestroy, SimpleChanges } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RehabDataService, SesionParaLecturas } from '../../services/rehab-data.service';
import { LecturasDistanciaComponent } from './lecturas-distancia.component';
import { LecturasEstabilizacionComponent } from '../estabilizacion/lecturas-estabilizacion.component';
import { esEstabilizacion } from '../estabilizacion/estabilizacion';

@Component({
  selector: 'app-historial-distancia', standalone: true,
  imports: [ElevacionFrontalComponent, EstadoCargaComponent, FormsModule, LecturasDistanciaComponent, LecturasEstabilizacionComponent],
  template: `
    <section class="history">
      <h2>Lecturas por sesión</h2>
      <p>Consulta hasta las 100 sesiones más recientes, incluidas las que siguen en progreso y las canceladas.</p>
      <button type="button" [disabled]="cargando" (click)="cargar()">{{ cargando ? 'Cargando…' : 'Actualizar sesiones' }}</button>
      @if (error) { <p role="alert">{{ error }}</p> }
      @else if (cargando) { <app-estado-carga mensaje="Cargando sesiones…"></app-estado-carga> }
      @else if (!sesiones.length) { <p>Todavía no hay sesiones para consultar.</p> }
      @else if (sesiones.length) {
        <label>Sesión
          <select [(ngModel)]="sesionId">
            @for (s of sesiones; track s.id) { <option [value]="s.id">{{ etiqueta(s) }}</option> }
          </select>
        </label>
      }
    </section>
    @if (seleccionada; as s) {
      @if (esSesionElevacion(s)) {
        <app-elevacion-frontal [sesionId]="s.id" [ejercicioId]="s.ejercicioId" [actualizacion]="revisionDatos" [enVivo]="s.estado === 'en_progreso'" />
      } @else if (esEstabilizacion(s.ejercicio)) {
        <app-lecturas-estabilizacion [sesionId]="s.id" [ejercicioId]="s.ejercicioId" [actualizacion]="revisionDatos" />
      } @else {
        <app-lecturas-distancia [sesionId]="s.id" [ejercicioId]="s.ejercicioId" [actualizacion]="revisionDatos" />
      }
    }
  `,
  styleUrls: ['./historial-distancia.component.scss'],
})
export class HistorialDistanciaComponent implements OnInit, OnChanges, OnDestroy {
  esSesionElevacion = esSesionElevacion;
  esEstabilizacion = esEstabilizacion;
  @Input() pacienteId = '';
  @Input() actualizacion = 0;
  sesiones: SesionParaLecturas[] = [];
  sesionId = '';
  cargando = false;
  error = '';
  revisionDatos = 0;
  private revision = 0;
  constructor(private datos: RehabDataService) {}
  ngOnInit(): void { void this.cargar(); }
  ngOnChanges(changes: SimpleChanges): void {
    if (Object.values(changes).some(c => !c.firstChange)) void this.cargar();
  }
  ngOnDestroy(): void { this.revision++; }
  get seleccionada() { return this.sesiones.find(s => s.id === this.sesionId); }
  etiqueta(s: SesionParaLecturas): string {
    const estados: Record<string, string> = { en_progreso: 'En progreso', completada: 'Completada', cancelada: 'Cancelada' };
    const fecha = Number.isFinite(Date.parse(s.iniciadaEn)) ? new Date(s.iniciadaEn).toLocaleString('es-CL') : 'Sin fecha';
    return `${fecha} · ${s.ejercicio} · ${estados[s.estado] ?? s.estado}`;
  }
  async cargar(): Promise<void> {
    const revision = ++this.revision;
    const anterior = this.sesionId;
    this.sesiones = []; this.sesionId = ''; this.error = ''; this.cargando = true;
    try {
      const sesiones = await this.datos.obtenerSesionesParaLecturas(this.pacienteId || undefined);
      if (revision !== this.revision) return;
      this.sesiones = sesiones;
      this.sesionId = sesiones.some(s => s.id === anterior) ? anterior : sesiones[0]?.id ?? '';
      this.revisionDatos++;
    } catch {
      if (revision === this.revision) this.error = 'No se pudieron cargar las sesiones. Revisa la conexión e inténtalo nuevamente.';
    } finally { if (revision === this.revision) this.cargando = false; }
  }
}
