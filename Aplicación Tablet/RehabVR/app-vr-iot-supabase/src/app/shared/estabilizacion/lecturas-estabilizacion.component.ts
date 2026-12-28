import { Component, EventEmitter, Input, OnChanges, OnDestroy, Output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { EstadoCargaComponent } from '../estado-carga/estado-carga.component';
import { RehabDataService, LecturaSensorIoT } from '../../services/rehab-data.service';
import { EstabilizacionDataService } from '../../services/estabilizacion-data.service';
import { FuenteAngulo, RegistroEstabilizacion, nombreFuente, resumirApoyoAnterior, resumirEstabilizacion } from './estabilizacion';
import { RegistroPosturaSesion, resumirPostura, sinRegistroPostura } from '../lecturas-distancia/postura';
import { DatosLecturasSesion, LecturasDistanciaComponent } from '../lecturas-distancia/lecturas-distancia.component';

export interface DatosEstabilizacionSesion {
  sesionId: string; ejercicioId: string; estado: 'cargando' | 'listo' | 'error';
  registro: RegistroEstabilizacion; fuente: FuenteAngulo; registroPostura: RegistroPosturaSesion;
  apoyoAnterior: ReturnType<typeof resumirApoyoAnterior>;
  distancia?: DatosLecturasSesion;
}

@Component({selector: 'app-lecturas-estabilizacion', standalone: true, imports: [FormsModule, EstadoCargaComponent, LecturasDistanciaComponent],
  templateUrl: './lecturas-estabilizacion.component.html', styleUrls: ['../lecturas-distancia/lecturas-distancia.component.scss', './lecturas-estabilizacion.component.scss']})
export class LecturasEstabilizacionComponent implements OnChanges, OnDestroy {
  @Input({required: true}) sesionId = '';
  @Input({required: true}) ejercicioId = '';
  @Input() actualizacion = 0;
  @Output() datosCargados = new EventEmitter<DatosEstabilizacionSesion>();
  registro: RegistroEstabilizacion = {disponible: false, muestras: [], aviso: ''};
  registroPostura = sinRegistroPostura();
  postura = resumirPostura(this.registroPostura);
  fuente: FuenteAngulo = 'hand_tracking';
  resumen = resumirEstabilizacion([]);
  apoyoAnterior = resumirApoyoAnterior([], []);
  cargando = false; error = ''; actualizadaEn = ''; pagina = 0;
  private revision = 0;
  revisionDistancia = 0;
  distancia?: DatosLecturasSesion;
  nombreFuente = nombreFuente;
  constructor(private datos: RehabDataService, private estabilizacion: EstabilizacionDataService) {}
  ngOnChanges(): void { void this.cargar(); }
  ngOnDestroy(): void { this.revision++; }
  async cargar(): Promise<void> {
    const revision = ++this.revision;
    this.distancia = undefined; this.revisionDistancia++;
    this.cargando = true; this.error = ''; this.pagina = 0; this.actualizadaEn = '';
    this.registro = {disponible: false, muestras: [], aviso: ''};
    this.resumen = resumirEstabilizacion([]); this.apoyoAnterior = resumirApoyoAnterior([], []);
    this.registroPostura = sinRegistroPostura(); this.postura = resumirPostura(this.registroPostura); this.emitir();
    if (!this.sesionId || !this.ejercicioId) { this.cargando = false; this.emitir(); return; }
    try {
      const [registro, lecturas, sensores, postura] = await Promise.all([
        this.estabilizacion.obtenerRegistro(this.sesionId, this.ejercicioId),
        this.datos.obtenerLecturasSesion(this.sesionId), this.datos.obtenerSensoresEjercicio(this.ejercicioId),
        this.datos.obtenerEventosPostura(this.sesionId),
      ]);
      if (revision !== this.revision) return;
      this.registro = registro; this.registroPostura = postura; this.postura = resumirPostura(postura);
      const ids = sensores.filter(s => s.unidad === 'estado' && s.nombre.trim().toLowerCase() === 'apoyo correcto').map(s => s.id);
      const compatibles: LecturaSensorIoT[] = lecturas.filter(r => r.sesionId === this.sesionId && r.ejercicioId === this.ejercicioId);
      this.apoyoAnterior = resumirApoyoAnterior(compatibles, ids);
      const fuentes = registro.muestras.filter(m => !m.simulated && m.protocol_phase === 'trabajo').map(m => m.angle_source);
      if (!fuentes.includes(this.fuente)) this.fuente = fuentes[0] ?? 'hand_tracking';
      this.resumen = resumirEstabilizacion(registro.muestras, this.fuente);
      this.actualizadaEn = new Date().toLocaleTimeString('es-CL');
    } catch (e) {
      if (revision === this.revision) this.error = e instanceof Error ? e.message : 'No se pudieron cargar las mediciones. Actualiza para reintentar.';
    } finally { if (revision === this.revision) { this.cargando = false; this.emitir(); } }
  }
  cambiarFuente(): void { this.pagina = 0; this.resumen = resumirEstabilizacion(this.registro.muestras, this.fuente); this.emitir(); }
  recibirDistancia(datos: DatosLecturasSesion): void {
    if (datos.sesionId !== this.sesionId || datos.ejercicioId !== this.ejercicioId ||
        datos.lecturas.some(m => m.sesionId !== this.sesionId || m.ejercicioId !== this.ejercicioId)) return;
    this.distancia = datos; this.emitir();
  }
  private emitir(): void {
    this.datosCargados.emit({sesionId: this.sesionId, ejercicioId: this.ejercicioId,
      estado: this.cargando ? 'cargando' : this.error ? 'error' : 'listo', registro: this.registro, fuente: this.fuente,
      registroPostura: this.registroPostura, apoyoAnterior: this.apoyoAnterior, distancia: this.distancia});
  }
  numero(n: number | null): string { return n === null ? 'Sin datos' : n.toLocaleString('es-CL', {maximumFractionDigits: 1}); }
  fecha(t: number | string): string { return new Date(t).toLocaleString('es-CL'); }
  get brazos() { return [{nombre: 'Brazo izquierdo', ...this.resumen.izquierda}, {nombre: 'Brazo derecho', ...this.resumen.derecha}]; }
  get filas() { return this.resumen.trabajo.filter(m => m.angle_source === this.fuente).slice(this.pagina * 20, this.pagina * 20 + 20); }
  get paginas(): number { return Math.ceil(this.resumen.trabajo.filter(m => m.angle_source === this.fuente).length / 20); }
}
