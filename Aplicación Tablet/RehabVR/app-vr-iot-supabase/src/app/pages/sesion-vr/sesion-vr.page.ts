import { esElevacionFrontal } from '../../shared/elevacion-frontal/elevacion-frontal';
import { ElevacionFrontalComponent } from '../../shared/elevacion-frontal/elevacion-frontal.component';
import { LecturasDistanciaComponent } from '../../shared/lecturas-distancia/lecturas-distancia.component';
import {
  Component,
  OnDestroy,
  OnInit,
} from '@angular/core';

import {
  ActivatedRoute,
  Router,
  RouterLink,
} from '@angular/router';

import {
  IonContent,
} from '@ionic/angular/standalone';

import {
  AsignacionConEjercicio,
  RehabDataService,
  SesionVrBackend,
  ControlVr,
} from '../../services/rehab-data.service';

type EstadoVistaVr =
  | 'esperando'
  | 'activa'
  | 'finalizada'
  | 'cancelada';

@Component({
  selector: 'app-sesion-vr',
  templateUrl: './sesion-vr.page.html',
  styleUrls: ['./sesion-vr.page.scss'],
  imports: [ElevacionFrontalComponent,
    LecturasDistanciaComponent,
    IonContent,
    RouterLink,
  ],
})
export class SesionVrPage
  implements OnInit, OnDestroy {

  esElevacionFrontal = esElevacionFrontal;
  asignacion?: AsignacionConEjercicio;

  sesion?: SesionVrBackend;

  estado: EstadoVistaVr = 'esperando';

  segundosTranscurridos = 0;
  control?: ControlVr;
  controlRecibido = 0;
  get controlVigente(): boolean { return !!this.control && Date.now() - this.controlRecibido < 3000; }
  get faseTexto(): string {
    if (!this.controlVigente) return 'Esperando confirmación del visor';
    if (this.control?.phase === 'descanso') return 'Descanso entre series';
    return this.control?.capture_allowed ? 'Trabajo · captura habilitada' : 'Tiempo pausado · coloca las manos y verifica el visor';
  }
  get tiempoFaseTexto(): string {
    if (!this.control || this.control.phase === 'version_anterior') return '--:--';
    const restante = this.restanteFase;
    if (!Number.isFinite(restante)) return '--:--';
    return String(Math.floor(restante / 60)).padStart(2, '0') + ':' + String(restante % 60).padStart(2, '0');
  }
  get etiquetaTemporizador(): string {
    if (!this.controlVigente) return 'Esperando confirmación del visor. El contador no avanza sin datos recientes.';
    return this.control?.phase === 'descanso' ? 'Tiempo restante de descanso' : 'Tiempo restante de esta serie';
  }
  get restanteFase(): number {
    const c = this.control;
    if (!c) return 0;
    // No extrapolar trabajo sin otro pulso confirmado del servidor.
    if (c.phase === 'descanso' && c.rest_until) return Math.max(0, Math.ceil((Date.parse(c.rest_until)-Date.parse(c.server_now))/1000));
    return Math.max(0, Math.ceil(c.repetitions*c.repetition_seconds-c.work_seconds));
  }


  noHayAsignacion = false;

  cargando = true;

  iniciando = false;

  cancelando = false;

  mensajeError = '';

  private sesionVrId?: string;

  private monitorBackend?: ReturnType<
    typeof setInterval
  >;

  private cronometro?: ReturnType<
    typeof setInterval
  >;

  private inicioSesion = 0;
  private revisionConsulta = 0;
  private consultando = false;

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private rehabDataService: RehabDataService
  ) {}

  ngOnInit(): void {
    void this.cargarAsignacion();
  }

  ngOnDestroy(): void {
    this.revisionConsulta++;
    this.detenerMonitor();
    this.detenerCronometro();
  }

  /* ==================================
     INICIAR SESIÓN VR
     ================================== */

  async iniciarSesionVr(): Promise<void> {
    if (
      !this.asignacion ||
      this.iniciando
    ) {
      return;
    }

    this.iniciando = true;
    this.mensajeError = '';

    try {
      const nuevaSesion =
        await this.rehabDataService
          .iniciarSesionVr(
            this.asignacion.id
          );

      this.sesion =
        nuevaSesion;

      this.sesionVrId =
        nuevaSesion.id;

      this.estado =
        'activa';

      this.iniciarCronometro(
        nuevaSesion.iniciadaEn
      );

      this.iniciarMonitor();

      console.log(
        'Sesión VR creada:',
        nuevaSesion
      );

    } catch (error) {
      console.error(
        'Error al iniciar sesión VR:',
        error
      );

      this.mensajeError =
        error instanceof Error
          ? error.message
          : 'No fue posible iniciar la sesión VR.';

    } finally {
      this.iniciando = false;
    }
  }

  /* ==================================
     CANCELAR SESIÓN VR
     ================================== */

  async cancelarSesionVr(): Promise<void> {
    if (
      !this.sesionVrId ||
      this.cancelando
    ) {
      return;
    }

    const confirmar =
      window.confirm(
        '¿Deseas cancelar esta sesión VR? La sesión quedará registrada como cancelada y no contará como completada.'
      );

    if (!confirmar) {
      return;
    }

    this.cancelando = true;
    this.mensajeError = '';
    this.revisionConsulta++;
    this.detenerMonitor();
    this.detenerCronometro();

    try {
      const sesionCancelada =
        await this.rehabDataService
          .cancelarSesionVr(
            this.sesionVrId
          );

      this.sesion =
        sesionCancelada;

      this.estado = sesionCancelada.estado === 'completada' ? 'finalizada' : 'cancelada';

      this.detenerCronometro();

      this.calcularTiempoFinal(
        sesionCancelada
      );

      this.detenerMonitor();

      console.log(
        'Sesión VR cancelada:',
        sesionCancelada
      );

    } catch (error) {
      console.error(
        'Error al cancelar la sesión VR:',
        error
      );

      this.mensajeError =
        error instanceof Error
          ? error.message
          : 'No fue posible cancelar la sesión VR.';

    } finally {
      this.cancelando = false;
      if (this.estado === 'activa') {
        // Ante un fallo no afirmar que se canceló: volver a consultar al servidor.
        await this.consultarSesionVr();
        if (this.estado === 'activa') this.iniciarMonitor();
      }
    }
  }

  /* ==================================
     ACTUALIZAR
     ================================== */

  async actualizarEstado(): Promise<void> {
    await this.consultarSesionVr();
  }

  /* ==================================
     NAVEGACIÓN
     ================================== */

  volverAMisEjercicios(): void {
    void this.router.navigate([
      '/mis-ejercicios',
    ]);
  }

  /* ==================================
     TIEMPO
     ================================== */

  formatearTiempo(): string {
    const minutos =
      Math.floor(
        this.segundosTranscurridos / 60
      );

    const segundos =
      this.segundosTranscurridos % 60;

    return `${String(
      minutos
    ).padStart(
      2,
      '0'
    )}:${String(
      segundos
    ).padStart(
      2,
      '0'
    )}`;
  }

  /* ==================================
     MÉTRICAS
     ================================== */

  mostrarMetrica(
    valor: number | null,
    unidad: string
  ): string {
    if (
      valor === null ||
      valor === undefined
    ) {
      return 'Pendiente de sensor';
    }

    return `${valor}${unidad}`;
  }

  mostrarDuracion(): string {
    if (
      this.sesion?.duracionMin !== null &&
      this.sesion?.duracionMin !== undefined
    ) {
      return `${this.sesion.duracionMin} min`;
    }

    if (
      this.sesion?.iniciadaEn &&
      this.sesion?.finalizadaEn
    ) {
      const inicio =
        new Date(
          this.sesion.iniciadaEn
        ).getTime();

      const fin =
        new Date(
          this.sesion.finalizadaEn
        ).getTime();

      const minutos =
        Math.max(
          1,
          Math.ceil(
            (fin - inicio) / 60000
          )
        );

      return `${minutos} min`;
    }

    return 'Pendiente';
  }

  /* ==================================
     CARGAR ASIGNACIÓN
     ================================== */

  private async cargarAsignacion(): Promise<void> {
    const asignacionId =
      this.route.snapshot.queryParamMap.get(
        'asignacionId'
      );

    if (!asignacionId) {
      this.noHayAsignacion = true;
      this.cargando = false;
      return;
    }

    try {
      const asignaciones =
        await this.rehabDataService
          .obtenerAsignacionesPaciente();

      this.asignacion =
        asignaciones.find(
          (item) =>
            item.id === asignacionId
        );

      this.noHayAsignacion =
        !this.asignacion;

      if (!this.asignacion) {
        return;
      }

      /*
       * Si el paciente salió de la página
       * y vuelve, recuperamos una sesión
       * que siga en progreso.
       */
      const sesionActiva =
        await this.rehabDataService
          .obtenerSesionVrEnProgreso(
            this.asignacion.id,
            this.asignacion.ejercicioId
          );

      if (sesionActiva) {
        this.sesion =
          sesionActiva;

        this.sesionVrId =
          sesionActiva.id;

        this.estado =
          'activa';

        this.iniciarCronometro(
          sesionActiva.iniciadaEn
        );

        this.iniciarMonitor();

      } else {
        this.estado =
          'esperando';
      }

    } catch (error) {
      console.error(
        'No fue posible cargar la asignación:',
        error
      );

      this.mensajeError =
        error instanceof Error
          ? error.message
          : 'No fue posible cargar el ejercicio.';

      this.noHayAsignacion = true;

    } finally {
      this.cargando = false;
    }
  }

  /* ==================================
     CONSULTAR SESIÓN
     ================================== */

  private async consultarSesionVr(): Promise<void> {
    if (
      !this.asignacion ||
      !this.sesionVrId || this.cancelando || this.consultando
    ) {
      return;
    }

    const revision = this.revisionConsulta;
    const idConsultado = this.sesionVrId;
    this.consultando = true;
    try {
      const consultaIniciada = Date.now();
      const [sesion, control] = await Promise.all([
        this.rehabDataService.obtenerSesionVrPorId(idConsultado),
        this.rehabDataService.obtenerControlVr(idConsultado),
      ]);
      if (revision === this.revisionConsulta && idConsultado === this.sesionVrId) {
        this.control = control; this.controlRecibido = consultaIniciada; this.mensajeError = '';
      }

      if (revision !== this.revisionConsulta || idConsultado !== this.sesionVrId || this.cancelando) return;

      if (!sesion) {
        this.mensajeError = 'La sesión no está disponible. No se puede confirmar su estado.';
        this.sesionVrId =
          undefined;

        this.sesion =
          undefined;

        this.estado =
          'esperando';

        this.segundosTranscurridos =
          0;

        this.detenerCronometro();
        this.detenerMonitor();

        return;
      }

      const estadoAnterior =
        this.sesion?.estado;

      this.sesion =
        sesion;

      switch (sesion.estado) {

        case 'en_progreso':

          this.estado =
            'activa';

          this.iniciarCronometro(
            sesion.iniciadaEn
          );

          break;

        case 'completada':

          this.estado =
            'finalizada';

          this.detenerCronometro();

          this.calcularTiempoFinal(
            sesion
          );

          this.detenerMonitor();

          break;

        case 'cancelada':

          this.estado =
            'cancelada';

          this.detenerCronometro();

          this.calcularTiempoFinal(
            sesion
          );

          this.detenerMonitor();

          break;
      }

      if (
        estadoAnterior !==
        sesion.estado
      ) {
        console.log(
          'Estado de sesión actualizado:',
          sesion
        );
      }

    } catch (error) {
      if (revision !== this.revisionConsulta) return;
      this.control = undefined;
      this.detenerCronometro();
      console.error(
        'No fue posible consultar la sesión VR:',
        error
      );

      this.mensajeError =
        error instanceof Error
          ? error.message
          : 'No fue posible consultar la sesión VR.';
    } finally {
      this.consultando = false;
    }
  }

  /* ==================================
     MONITOR
     ================================== */

  private iniciarMonitor(): void {
    this.detenerMonitor();

    this.monitorBackend =
      setInterval(
        () => {
          void this.consultarSesionVr();
        },
        1000
      );
  }

  private detenerMonitor(): void {
    if (this.monitorBackend) {
      clearInterval(
        this.monitorBackend
      );

      this.monitorBackend =
        undefined;
    }
  }

  /* ==================================
     CRONÓMETRO
     ================================== */

  private iniciarCronometro(
    fechaInicio: string
  ): void {
    const inicio =
      new Date(
        fechaInicio
      ).getTime();

    if (
      !Number.isFinite(inicio)
    ) {
      return;
    }

    if (
      this.inicioSesion === inicio &&
      this.cronometro
    ) {
      return;
    }

    this.detenerCronometro();

    this.inicioSesion =
      inicio;

    this.actualizarTiempo();

    this.cronometro =
      setInterval(
        () => {
          this.actualizarTiempo();
        },
        1000
      );
  }

  private actualizarTiempo(): void {
    if (!this.inicioSesion) {
      return;
    }

    this.segundosTranscurridos =
      Math.max(
        0,
        Math.floor(
          (
            Date.now() -
            this.inicioSesion
          ) /
            1000
        )
      );
  }

  private calcularTiempoFinal(
    sesion: SesionVrBackend
  ): void {
    if (
      !sesion.iniciadaEn ||
      !sesion.finalizadaEn
    ) {
      return;
    }

    const inicio =
      new Date(
        sesion.iniciadaEn
      ).getTime();

    const fin =
      new Date(
        sesion.finalizadaEn
      ).getTime();

    this.segundosTranscurridos =
      Math.max(
        0,
        Math.floor(
          (fin - inicio) / 1000
        )
      );
  }

  private detenerCronometro(): void {
    if (this.cronometro) {
      clearInterval(
        this.cronometro
      );

      this.cronometro =
        undefined;
    }
  }
}