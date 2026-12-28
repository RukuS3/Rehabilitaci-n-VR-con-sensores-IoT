import { EstadoCargaComponent } from '../estado-carga/estado-carga.component';
import { Component, EventEmitter, Output, Input, OnChanges, OnDestroy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { LecturaSensorIoT, RehabDataService } from '../../services/rehab-data.service';
import { graficarSesion, resumirPostura, sinRegistroPostura, RegistroPosturaSesion } from './postura';

export interface DatosLecturasSesion {
  sesionId: string; ejercicioId: string; estado: 'cargando' | 'listo' | 'error';
  lecturas: LecturaSensorIoT[]; sensorId: string; nombre: string; registroPostura: RegistroPosturaSesion;
}

@Component({
  selector: 'app-lecturas-distancia',
  standalone: true,
  imports: [EstadoCargaComponent, FormsModule],
  templateUrl: './lecturas-distancia.component.html',
  styleUrls: ['./lecturas-distancia.component.scss'],
})
export class LecturasDistanciaComponent implements OnChanges, OnDestroy {
  @Input({ required: true }) sesionId = '';
  @Input({ required: true }) ejercicioId = '';
  @Input() actualizacion = 0;
  @Input() titulo = 'Movimiento y postura';
  @Output() datosCargados = new EventEmitter<DatosLecturasSesion>();
  cargando = false;
  error = '';
  actualizadaEn = '';
  sensores: { id: string; nombre: string }[] = [];
  sensorId = '';
  registroPostura = sinRegistroPostura();
  resumen = graficarSesion([], '', this.registroPostura).resumen;
  grafico = graficarSesion([], '', this.registroPostura).grafico;
  postura = resumirPostura(this.registroPostura);
  marcasPostura: ReturnType<typeof graficarSesion>['marcasPostura'] = [];
  huecos: ReturnType<typeof graficarSesion>['huecos'] = [];
  pagina = 0;
  private lecturas: LecturaSensorIoT[] = [];
  private revision = 0;

  constructor(private datos: RehabDataService) {}
  ngOnChanges(): void { void this.cargar(); }
  ngOnDestroy(): void { this.revision++; }

  async cargar(): Promise<void> {
    const revision = ++this.revision;
    const sensorAnterior = this.sensorId;
    this.error = '';
    this.cargando = true;
    this.actualizadaEn = '';
    this.lecturas = [];
    this.registroPostura = sinRegistroPostura();
    this.sensores = [];
    this.seleccionarSensor('');
    if (!this.sesionId || !this.ejercicioId) { this.cargando = false; return; }
    this.cargando = true;
    try {
      const [lecturas, catalogo, registro] = await Promise.all([
        this.datos.obtenerLecturasSesion(this.sesionId, true),
        this.datos.obtenerSensoresEjercicio(this.ejercicioId),
        this.datos.obtenerEventosPostura(this.sesionId),
      ]);
      if (revision !== this.revision) return;
      this.registroPostura = registro;
      this.lecturas = lecturas.filter(r => r.sesionId === this.sesionId && r.ejercicioId === this.ejercicioId);
      const ids = [...new Set(this.lecturas.filter(r => r.unidad === 'cm').map(r => r.sensorId))];
      this.sensores = ids.map((id, i) => ({ id, nombre: catalogo.find(s => s.id === id)?.nombre ?? `Sensor de distancia ${i + 1}` }));
      this.seleccionarSensor(ids.includes(sensorAnterior) ? sensorAnterior : ids.length === 1 ? ids[0] : '');
      this.actualizadaEn = new Date().toLocaleTimeString('es-CL');
    } catch (error) {
      if (revision === this.revision) this.error = error instanceof Error ? error.message : 'No se pudieron cargar las lecturas. Revisa la conexión e inténtalo nuevamente.';
    } finally {
      if (revision === this.revision) { this.cargando = false; this.emitirDatos(); }
    }
  }

  seleccionarSensor(id: string): void {
    this.sensorId = id;
    this.pagina = 0;
    const combinado = graficarSesion(this.lecturas, id, this.registroPostura);
    this.resumen = combinado.resumen; this.grafico = combinado.grafico;
    this.postura = combinado.postura; this.marcasPostura = combinado.marcasPostura;
    this.huecos = combinado.huecos;
    this.emitirDatos();
  }
  private emitirDatos(): void {
    this.datosCargados.emit({ sesionId: this.sesionId, ejercicioId: this.ejercicioId,
      estado: this.cargando ? 'cargando' : this.error ? 'error' : 'listo',
      lecturas: this.lecturas, sensorId: this.sensorId, registroPostura: this.registroPostura,
      nombre: this.sensores.find(s => s.id === this.sensorId)?.nombre ?? '' });
  }
  numero(valor: number | null): string { return valor === null ? '—' : valor.toLocaleString('es-CL', { maximumFractionDigits: 2 }); }
  fecha(valor: number): string { return new Date(valor).toLocaleString('es-CL'); }
  get sinEvaluacionRango(): number { return this.lecturas.filter(r => r.sensorId === this.sensorId && r.unidad === 'cm' && r.enRango == null).length; }
  get historicas(): number { return this.lecturas.filter(r => r.sensorId === this.sensorId && r.unidad === 'cm' && r.capturaValidada == null).length; }
  get filas() { return this.resumen.puntos.slice(this.pagina * 20, (this.pagina + 1) * 20); }
  get paginas(): number { return Math.ceil(this.resumen.puntos.length / 20); }
}
