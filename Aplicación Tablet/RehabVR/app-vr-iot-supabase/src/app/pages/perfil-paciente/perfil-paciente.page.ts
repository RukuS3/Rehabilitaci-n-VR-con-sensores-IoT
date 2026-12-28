import { EstadoCargaComponent } from '../../shared/estado-carga/estado-carga.component';
import { HistorialDistanciaComponent } from '../../shared/lecturas-distancia/historial-distancia.component';
import {
  Component,
} from '@angular/core';



import {
  ActivatedRoute,
  RouterLink,
} from '@angular/router';
import { AuthService } from '../../services/auth.service';

import {
  IonContent,
  IonModal,
  NavController,
} from '@ionic/angular/standalone';

import {
  AsignacionConEjercicio,
  Paciente,
  RehabDataService,
  SesionConEjercicio,

} from '../../services/rehab-data.service';

@Component({
  selector: 'app-perfil-paciente',
  templateUrl: './perfil-paciente.page.html',
  styleUrls: ['./perfil-paciente.page.scss'],
  imports: [EstadoCargaComponent, 
    HistorialDistanciaComponent,
    IonContent,
    IonModal,

    RouterLink,
  ],
})
export class PerfilPacientePage {

  paciente?: Paciente;
  puedeGestionarTratamiento = false;

  asignaciones: AsignacionConEjercicio[] = [];

  sesiones: SesionConEjercicio[] = [];
  get totalAsignado(): number { return this.asignaciones.reduce((n,a) => n+a.sesionesAsignadas,0); }
  get totalCompletado(): number { return this.asignaciones.reduce((n,a) => n+a.sesionesCompletadas,0); }
  get sinMeta(): boolean { return this.asignaciones.some(a => a.metaDefinida === false); }

  cargando = true;

  mensajeError = '';

  promedioRom = 0;

  promedioPrecision = 0;

  promedioSimetria = 0;


  /* ==================================
     MODAL ELIMINAR EJERCICIO
     ================================== */

  mostrarConfirmacionEliminar = false;

  asignacionAEliminar: string | null = null;

  nombreEjercicioAEliminar = '';

  eliminandoAsignacion = false;

  errorEliminacion = '';

  constructor(
    private route: ActivatedRoute,
    private authService: AuthService,
    private navController: NavController,
    private rehabDataService: RehabDataService
  ) {}


  ionViewWillEnter(): void {


    void this.cargarPerfil();
  }


  /* ==================================
     VOLVER
     ================================== */

  async volver(): Promise<void> {
    await this.navController.navigateRoot('/home-medico', { replaceUrl: true });
  }


  /* ==================================
     CARGAR PERFIL
     ================================== */

  private async cargarPerfil(): Promise<void> {

    this.cargando = true;

    this.mensajeError = '';

    try {
      this.puedeGestionarTratamiento = (await this.authService.obtenerPerfilActual())?.role === 'kinesiologo';

      const pacienteId =
        this.route.snapshot.paramMap.get('id') ??
        this.route.snapshot.paramMap.get('pacienteId') ??
        this.route.snapshot.queryParamMap.get('id') ??
        this.route.snapshot.queryParamMap.get('pacienteId');


      if (!pacienteId) {
        throw new Error(
          'No se recibió el identificador del paciente.'
        );
      }


      const pacientes =
        await this.rehabDataService
          .obtenerPacientes();


      const paciente =
        pacientes.find(
          (item) =>
            item.id === pacienteId
        );


      if (!paciente) {
        throw new Error(
          'No se encontró el paciente seleccionado.'
        );
      }


      this.paciente = paciente;


      const [
        asignaciones,
        sesiones,
      ] = await Promise.all([

        this.rehabDataService
          .obtenerAsignacionesPaciente(
            paciente.id
          ),

        this.rehabDataService
          .obtenerSesionesPaciente(
            paciente.id
          ),

      ]);


      this.asignaciones =
        asignaciones;


      this.sesiones = sesiones;


      this.calcularResumen();

    } catch (error) {

      console.error(
        'Error al cargar perfil:',
        error
      );


      this.paciente = undefined;

      this.asignaciones = [];

      this.sesiones = [];


      this.mensajeError =
        error instanceof Error
          ? error.message
          : 'No fue posible cargar el perfil del paciente.';

    } finally {

      this.cargando = false;

    }
  }


  /* ==================================
     MÉTRICAS
     ================================== */

  private calcularResumen(): void {

    if (
      this.sesiones.length === 0
    ) {

      this.promedioRom = 0;

      this.promedioPrecision = 0;

      this.promedioSimetria = 0;

      return;
    }


    const totalRom =
      this.sesiones.reduce(
        (total, sesion) =>
          total + Number(
            sesion.rom ?? 0
          ),
        0
      );


    const totalPrecision =
      this.sesiones.reduce(
        (total, sesion) =>
          total + Number(
            sesion.precision ?? 0
          ),
        0
      );


    const totalSimetria =
      this.sesiones.reduce(
        (total, sesion) =>
          total + Number(
            sesion.simetria ?? 0
          ),
        0
      );


    this.promedioRom =
      Math.round(
        totalRom /
        this.sesiones.length
      );


    this.promedioPrecision =
      Math.round(
        totalPrecision /
        this.sesiones.length
      );


    this.promedioSimetria =
      Math.round(
        totalSimetria /
        this.sesiones.length
      );
  }


  /* ==================================
     ABRIR MODAL ELIMINAR
     ================================== */

  confirmarEliminarAsignacion(
    asignacionId: string,
    nombreEjercicio: string
  ): void {

    console.log(
      'Abriendo modal para:',
      asignacionId,
      nombreEjercicio
    );


    this.asignacionAEliminar =
      asignacionId;


    this.nombreEjercicioAEliminar =
      nombreEjercicio;


    this.errorEliminacion = '';


    this.mostrarConfirmacionEliminar =
      true;
  }


  /* ==================================
     CERRAR MODAL
     ================================== */

  cancelarEliminacion(): void {

    if (this.eliminandoAsignacion) {
      return;
    }


    this.mostrarConfirmacionEliminar =
      false;


    this.asignacionAEliminar = null;


    this.nombreEjercicioAEliminar = '';


    this.errorEliminacion = '';
  }


  modalCerrado(): void {

    if (!this.eliminandoAsignacion) {

      this.mostrarConfirmacionEliminar =
        false;

    }
  }


  /* ==================================
     ELIMINAR ASIGNACIÓN
     ================================== */

  async confirmarEliminacion(): Promise<void> {

    if (
      !this.paciente || !this.asignacionAEliminar ||
      this.eliminandoAsignacion
    ) {
      return;
    }


    const asignacionId =
      this.asignacionAEliminar;


    this.eliminandoAsignacion = true;

    this.errorEliminacion = '';


    try {

      await this.rehabDataService
        .eliminarAsignacionPaciente(
          asignacionId, this.paciente!.id
        );


      /*
       * Lo quitamos inmediatamente
       * de la lista visible.
       */

      this.asignaciones =
        this.asignaciones.filter(
          (asignacion) =>
            asignacion.id !== asignacionId
        );


      this.mostrarConfirmacionEliminar =
        false;


      this.asignacionAEliminar = null;


      this.nombreEjercicioAEliminar = '';


      console.log(
        'Asignación eliminada correctamente'
      );

    } catch (error) {

      console.error(
        'Error al eliminar asignación:',
        error
      );


      this.errorEliminacion =
        error instanceof Error
          ? error.message
          : 'No fue posible eliminar el ejercicio asignado.';

    } finally {

      this.eliminandoAsignacion = false;

    }
  }
}
