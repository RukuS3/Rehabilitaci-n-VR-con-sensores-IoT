import { ElevacionDataService } from '../../services/elevacion-data.service';
import { DatosElevacionSesion } from '../../shared/elevacion-frontal/elevacion-frontal.component';
import { TendenciaElevacion, resumirElevacion } from '../../shared/elevacion-frontal/scaption';
import { esElevacionFrontal, esSesionElevacion } from '../../shared/elevacion-frontal/elevacion-frontal';
import { ElevacionFrontalComponent } from '../../shared/elevacion-frontal/elevacion-frontal.component';
import { EstadoCargaComponent } from '../../shared/estado-carga/estado-carga.component';
import { Component, OnDestroy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { IonContent } from '@ionic/angular/standalone';
import { NavMedicoComponent } from '../../shared/nav-medico/nav-medico.component';
import { DatosLecturasSesion, LecturasDistanciaComponent } from '../../shared/lecturas-distancia/lecturas-distancia.component';
import { resumirDistancia } from '../../shared/lecturas-distancia/distancia';
import { AsignacionConEjercicio, LecturaSensorIoT, Paciente, RehabDataService, SesionParaLecturas } from '../../services/rehab-data.service';
import { ReportePdfDatos, ReportePdfService, ResumenSesionPdf } from '../../services/reporte-pdf';
import { EstabilizacionDataService } from '../../services/estabilizacion-data.service';
import { esEstabilizacion, resumirEstabilizacion, nombreFuente } from '../../shared/estabilizacion/estabilizacion';
import { DatosEstabilizacionSesion, LecturasEstabilizacionComponent } from '../../shared/estabilizacion/lecturas-estabilizacion.component';
import type { TendenciaEstabilizacion } from '../../services/reporte-estabilizacion';

@Component({ selector: 'app-reportes', templateUrl: './reportes.page.html', styleUrls: ['./reportes.page.scss'],
  imports: [ElevacionFrontalComponent,EstadoCargaComponent, IonContent, FormsModule, NavMedicoComponent, LecturasDistanciaComponent, LecturasEstabilizacionComponent] })
export class ReportesPage implements OnDestroy {
  pacientes: Paciente[] = [];
  pacienteSeleccionado = '';
  ejercicioSeleccionado = '';
  periodo = 30;
  sesiones: SesionParaLecturas[] = [];
  asignaciones: AsignacionConEjercicio[] = [];
  sesionId = '';
  cargando = false;
  exportando = false;
  error = '';
  mensaje = '';
  revisionDatos = 0;
  tendencia: ResumenSesionPdf[] = [];
  errorTendencia = '';
  cargandoTendencia = false;
  datosGrafico?: DatosLecturasSesion;
  datosEstabilizacion?: DatosEstabilizacionSesion;
  tendenciaEstabilizacion: TendenciaEstabilizacion[] = [];
  esSesionElevacion = esSesionElevacion;
  datosElevacion?: DatosElevacionSesion;
  tendenciaElevacion: TendenciaElevacion[] = [];
  get ejercicioSoloVr(): boolean { return (this.seleccionada?.ejercicioId === this.ejercicioSeleccionado && esSesionElevacion(this.seleccionada)) || esElevacionFrontal(this.ejercicios.find(e => e.id === this.ejercicioSeleccionado)?.nombre ?? this.seleccionada?.ejercicio ?? ""); }
  esEstabilizacion = esEstabilizacion;
  nombreFuente = nombreFuente;
  private revision = 0;
  private filtroCargado = '';
  constructor(private datos: RehabDataService, private pdf: ReportePdfService, private route: ActivatedRoute, private estabilizacion: EstabilizacionDataService, private elevacion: ElevacionDataService) {}
  ionViewWillEnter(): void { void this.inicializar(); }
  ionViewWillLeave(): void { this.revision++; }
  ngOnDestroy(): void { this.revision++; }
  get filtro(): string { return `${this.pacienteSeleccionado}/${this.ejercicioSeleccionado}/${this.periodo}`; }
  get paciente() { return this.pacientes.find(p => p.id === this.pacienteSeleccionado); }
  get seleccionada() { return this.sesiones.find(s => s.id === this.sesionId); }
  get ejercicios() {
    return [...new Map(this.asignaciones.map(a => [a.ejercicioId, {id:a.ejercicioId,nombre:a.ejercicio.nombre}])).values()];
  }
  get asignadas(): number { return this.asignaciones.reduce((n,a) => n+a.sesionesAsignadas,0); }
  get completadas(): number { return this.asignaciones.reduce((n,a) => n+a.sesionesCompletadas,0); }
  get sinMeta(): boolean { return this.asignaciones.some(a => a.metaDefinida === false); }
  get ejercicioEstabilizacion(): boolean { return esEstabilizacion(this.ejercicios.find(e => e.id === this.ejercicioSeleccionado)?.nombre ?? ''); }
  get puedeExportar(): boolean {
    if (this.cargando || this.cargandoTendencia || this.exportando || this.filtroCargado !== this.filtro || !this.seleccionada) return false;
    if (esSesionElevacion(this.seleccionada)) return this.datosElevacion?.estado === 'listo' && this.datosElevacion.registro.disponible && this.datosElevacion.sesionId === this.sesionId && this.datosElevacion.ejercicioId === this.seleccionada.ejercicioId;
    if (esEstabilizacion(this.seleccionada.ejercicio)) {
      const distancia = this.datosEstabilizacion?.distancia;
      return this.datosEstabilizacion?.estado === 'listo' && this.datosEstabilizacion.sesionId === this.sesionId
        && distancia?.estado === 'listo' && (!!distancia.sensorId || !distancia.lecturas.some(r => r.unidad === 'cm'));
    }
    return this.datosGrafico?.estado === 'listo' && this.datosGrafico.sesionId === this.sesionId
      && (!!this.datosGrafico.sensorId || !this.datosGrafico.lecturas.some(r => r.unidad === 'cm'));
  }
  get ayudaExportacion(): string {
    if (this.cargando || this.cargandoTendencia) return 'Espera a que termine de cargar el informe.';
    if (!this.seleccionada) return 'Selecciona una sesión para generar el informe.';
    if (esSesionElevacion(this.seleccionada)) return this.puedeExportar ? 'El PDF incluirá las mediciones del visor, repeticiones registradas y observaciones de esta sesión.' : 'Consulta las mediciones del visor de este ejercicio antes de exportar. Revisa SQL 21 si el registro no está habilitado.';
    if (esEstabilizacion(this.seleccionada.ejercicio)) {
      if (this.datosEstabilizacion?.estado === 'error') return 'No se pudieron cargar las mediciones. Actualiza las lecturas para reintentar.';
      if (this.datosEstabilizacion?.estado !== 'listo') return 'Consultando las mediciones de estabilización…';
      const distancia = this.datosEstabilizacion.distancia;
      if (distancia?.estado === 'error') return 'No se pudieron cargar las distancias del ultrasónico. Actualiza sus lecturas antes de exportar.';
      if (distancia?.estado !== 'listo') return 'Consultando las distancias del ultrasónico…';
      if (!distancia.sensorId && distancia.lecturas.some(r => r.unidad === 'cm')) return 'Selecciona el sensor ultrasónico que quieres incluir.';
      return 'El PDF incluirá las repeticiones, el apoyo, la elevación del brazo y las distancias del ultrasónico disponibles para esta sesión.';
    }
    if (this.datosGrafico?.estado === 'error') return 'No se pudieron consultar las lecturas. Pulsa Actualizar lecturas para reintentar.';
    if (!this.datosGrafico || this.datosGrafico.estado === 'cargando') return 'Consultando las lecturas de la sesión…';
    if (!this.datosGrafico.sensorId && this.datosGrafico.lecturas.some(r => r.unidad === 'cm')) return 'Selecciona el sensor que quieres incluir en el PDF.';
    return !this.datosGrafico.sensorId ? 'Puedes descargar el informe de esta sesión. Indicará que aún no tiene lecturas de distancia.' : 'El PDF incluirá las lecturas del sensor seleccionado.'; }
  fecha(value: string): string { return new Date(value).toLocaleString('es-CL'); }
  numero(value: number | null): string { return value === null ? 'Sin datos' : value.toLocaleString('es-CL', { maximumFractionDigits: 2 }); }
  altura(value: number | null): number {
    const max = Math.max(1, ...this.tendencia.map(r => r.recorrido ?? 0));
    return value === null ? 0 : value / max * 100;
  }
  private async inicializar(): Promise<void> {
    const revision = ++this.revision;
    this.cargando = true; this.error = ''; this.datosGrafico = undefined; this.datosEstabilizacion = undefined; this.datosElevacion = undefined;
    this.sesiones = []; this.asignaciones = []; this.tendencia = []; this.pacientes = [];
    try {
      const pacientes = await this.datos.obtenerPacientes();
      if (revision !== this.revision) return;
      this.pacientes = pacientes;
      const solicitado = this.route.snapshot.queryParamMap.get('pacienteId');
      const id = solicitado || this.pacienteSeleccionado || pacientes[0]?.id || '';
      if (id && !pacientes.some(p => p.id === id)) throw new Error('El paciente solicitado no está disponible para esta cuenta.');
      this.pacienteSeleccionado = id; this.ejercicioSeleccionado = '';
      await this.actualizarReporte();
    } catch (e) {
      if (revision === this.revision) { this.error = e instanceof Error ? e.message : 'No se pudo cargar el reporte.'; this.cargando = false; }
    }
  }
  async actualizarReporte(): Promise<void> {
    const revision = ++this.revision;
    const pacienteId = this.pacienteSeleccionado, ejercicioId = this.ejercicioSeleccionado, periodo = Number(this.periodo), filtro = this.filtro;
    this.cargando = true; this.cargandoTendencia = false; this.error = ''; this.errorTendencia = ''; this.mensaje = '';
    this.sesiones = []; this.sesionId = ''; this.datosGrafico = undefined; this.datosEstabilizacion = undefined; this.datosElevacion = undefined;
    this.tendencia = []; this.tendenciaEstabilizacion = []; this.tendenciaElevacion = []; this.asignaciones = [];
    if (!pacienteId) { this.cargando = false; return; }
    try {
      const [sesiones, asignaciones] = await Promise.all([this.datos.obtenerSesionesParaLecturas(pacienteId),this.datos.obtenerAsignacionesPaciente(pacienteId)]);
      if (revision !== this.revision) return;
      this.asignaciones = asignaciones;
      const limite = periodo ? Date.now()-periodo*86400000 : -Infinity;
      this.sesiones = sesiones.filter(s => (!ejercicioId || s.ejercicioId===ejercicioId) && Date.parse(s.iniciadaEn)>=limite);
      this.sesionId = this.sesiones[0]?.id ?? ''; this.filtroCargado = filtro; this.revisionDatos++;
      this.cargando = false;
      await this.cargarTendencia(revision);
    } catch { if (revision === this.revision) this.error = 'No se pudo cargar el informe completo. Inténtalo nuevamente.'; }
    finally { if (revision === this.revision) this.cargando = false; }
  }
  cambiarSesion(): void { this.datosGrafico = undefined; this.datosEstabilizacion = undefined; this.datosElevacion = undefined; this.mensaje = ''; }
  recibirElevacion(datos: DatosElevacionSesion): void {
    if (datos.sesionId === this.sesionId && datos.ejercicioId === this.seleccionada?.ejercicioId) this.datosElevacion = datos;
  }
  recibirEstabilizacion(datos: DatosEstabilizacionSesion): void {
    if (datos.sesionId !== this.sesionId || datos.ejercicioId !== this.seleccionada?.ejercicioId) return;
    this.datosEstabilizacion = datos;
  }
  recibirDatos(datos: DatosLecturasSesion): void {
    if (datos.sesionId !== this.sesionId || datos.ejercicioId !== this.seleccionada?.ejercicioId) return;
    if (datos.lecturas.some(r => r.sesionId !== this.sesionId)) return;
    this.datosGrafico = datos;
  }
  private async cargarTendencia(revision: number): Promise<void> {
    // No mezclar ejercicios ni sensores en una serie de comparación.
    if (!this.ejercicioSeleccionado) return;
    this.cargandoTendencia = true;
    try {
      const salida: ResumenSesionPdf[] = [];
      const salidaElevacion: TendenciaElevacion[] = [];
      const salidaEstabilizacion: TendenciaEstabilizacion[] = [];
      const catalogo = this.ejercicioEstabilizacion ? await this.datos.obtenerSensoresEjercicio(this.ejercicioSeleccionado) : [];
      for (const s of this.sesiones.slice(0,10).reverse()) {
        if (esSesionElevacion(s)) {
          const registro = await this.elevacion.obtenerRegistro(s.id,s.ejercicioId);
          if (revision !== this.revision) return;
          if (!registro.disponible) throw new Error(registro.aviso);
          salidaElevacion.push({sesionId:s.id,fecha:s.iniciadaEn,estado:s.estado,resumen:resumirElevacion(registro.muestras)});
          continue;
        }
        // El mismo UUID tuvo otro movimiento antes de SQL 21; no mezclarlo en esta comparación.
        if (this.ejercicioSoloVr) continue;
        if (esEstabilizacion(s.ejercicio)) {
          const [registro, lecturas] = await Promise.all([
            this.estabilizacion.obtenerRegistro(s.id, s.ejercicioId), this.datos.obtenerLecturasSesion(s.id, true)]);
          if (revision !== this.revision) return;
          if (!registro.disponible) throw new Error(registro.aviso);
          const compatibles = lecturas.filter(r => r.sesionId === s.id && r.ejercicioId === s.ejercicioId && r.unidad === 'cm');
          const distancias = [...new Set(compatibles.map(r => r.sensorId))].map(sensorId => {
            const d = resumirDistancia(compatibles, sensorId);
            return {sensorId, nombre: catalogo.find(sensor => sensor.id === sensorId)?.nombre ?? 'Sensor ultrasónico',
              minimo: d.minimo, maximo: d.maximo, variacion: d.recorrido, muestras: d.puntos.length};
          });
          const fuentes = resumirEstabilizacion(registro.muestras).fuentes;
          for (const fuente of fuentes.length ? fuentes : ['hand_tracking'] as const) {
            const resumen = resumirEstabilizacion(registro.muestras, fuente);
            salidaEstabilizacion.push({sesionId: s.id, fecha: s.iniciadaEn, estado: s.estado, fuente,
              izquierda: resumen.izquierda.maximo, derecha: resumen.derecha.maximo,
              apoyo: resumen.apoyoPorcentaje, repsIzquierda: resumen.repeticionesIzquierda,
              repsDerecha: resumen.repeticionesDerecha, muestras: resumen.muestras, distancias});
          }
          continue;
        }
        const lecturas = await this.datos.obtenerLecturasSesion(s.id, true);
        if (revision !== this.revision) return;
        const ids = [...new Set(lecturas.filter(r => r.unidad==='cm').map(r => r.sensorId))];
        for (const sensor of ids) {
          const resumen = resumirDistancia(lecturas,sensor);
          salida.push({sesionId:s.id,fecha:s.iniciadaEn,estado:s.estado,sensorId:sensor,recorrido:resumen.recorrido,muestras:resumen.puntos.length});
        }
      }
      if (revision === this.revision) { this.tendencia = salida; this.tendenciaEstabilizacion = salidaEstabilizacion; this.tendenciaElevacion = salidaElevacion; }
    } catch { if (revision === this.revision) this.errorTendencia = 'No se pudo cargar la comparación completa. Actualiza para reintentar.'; }
    finally { if (revision === this.revision) this.cargandoTendencia = false; }
  }
  async exportarInforme(): Promise<void> {
    if (!this.puedeExportar || !this.paciente || !this.seleccionada) return;
    const revision = this.revision;
    const datos: ReportePdfDatos = {
      paciente: this.paciente.nombre, ejercicio:this.seleccionada.ejercicio, sesion:this.seleccionada,
      sensor:this.datosGrafico?.nombre ?? '', sensorId:this.datosGrafico?.sensorId ?? '', lecturas:[...(this.datosGrafico?.lecturas ?? [])],
      registroPostura:this.datosGrafico?.registroPostura,
      periodo:this.periodo ? `Últimos ${this.periodo} días` : 'Todas las fechas (hasta 100 sesiones recientes)',
      asignadas:this.sinMeta ? null : this.asignadas, completadas:this.completadas,
      tendencia:[...this.tendencia],
      elevacion: esSesionElevacion(this.seleccionada) ? this.datosElevacion : undefined,
      tendenciaElevacion: [...this.tendenciaElevacion],
      estabilizacion: esEstabilizacion(this.seleccionada.ejercicio) ? this.datosEstabilizacion : undefined,
      tendenciaEstabilizacion: [...this.tendenciaEstabilizacion],
    };
    this.exportando = true; this.mensaje = '';
    try {
      const resultado = await this.pdf.generarReporte(datos);
      if (revision === this.revision) this.mensaje = resultado === 'cancelado' ? 'Guardado cancelado.' : resultado === 'guardado' ? 'PDF guardado en la ubicación seleccionada.' : 'Descarga del PDF solicitada al navegador.';
    } catch { if (revision === this.revision) this.mensaje = 'No se pudo guardar el PDF. Vuelve a intentarlo y selecciona una ubicación disponible.'; }
    finally { this.exportando = false; }
  }
}
