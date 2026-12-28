import { GuiaEjercicio, usaGuiaElevacionFrontal, INDICACIONES_ELEVACION_FRONTAL } from '../../shared/instrucciones-ejercicio/guias-ejercicio';
import { liberarVideo } from '../../shared/instrucciones-ejercicio/video-recursos';
import { EstadoCargaComponent } from '../../shared/estado-carga/estado-carga.component';
import { InstruccionesEjercicioComponent } from '../../shared/instrucciones-ejercicio/instrucciones-ejercicio.component';
import { Component, OnInit } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonContent, ModalController } from '@ionic/angular/standalone';

import { NavPacienteComponent } from '../../shared/nav-paciente/nav-paciente.component';
import {
  EstadoAsignacion,
  RehabDataService,
} from '../../services/rehab-data.service';

interface EjercicioAsignado {
  id: string;
  codigo: string;
  tipo: string;
  nombre: string;
  guiaInstrucciones?: GuiaEjercicio;
  descripcion: string;
  series: number;
  repeticiones: number;
  duracion: number;
  descanso: number;
  completadas: number;
  total: number;
  estado: EstadoAsignacion;
  indicaciones: string;
  frecuencia: string;
  fechaInicio: string;
}

@Component({
  selector: 'app-mis-ejercicios',
  templateUrl: './mis-ejercicios.page.html',
  styleUrls: ['./mis-ejercicios.page.scss'],
  imports: [EstadoCargaComponent, IonContent, RouterLink, NavPacienteComponent],
})
export class MisEjerciciosPage implements OnInit {
  cargando = true;
  errorCarga = '';
  private cargaEnCurso = false;
  recargar(): void { void this.cargarAsignaciones(); }

  ejercicios: EjercicioAsignado[] = [];

  private abriendoInstrucciones = false;
  private instruccionesModal?: HTMLIonModalElement;

  constructor(private rehabDataService: RehabDataService, private modalController: ModalController) {}

  async verInstrucciones(ejercicio: EjercicioAsignado): Promise<void> {
    if (this.abriendoInstrucciones) return;
    this.abriendoInstrucciones = true;
    try {
      const modal = await this.modalController.create({
        component: InstruccionesEjercicioComponent,
        componentProps: { ejercicio },
        cssClass: 'exercise-instructions-modal',
        animated: false,
        canDismiss: async () => {
          modal.querySelectorAll('video').forEach(liberarVideo);
          return true;
        },
      });
      this.instruccionesModal = modal;
      await modal.present();
      await modal.onDidDismiss();
    } finally {
      this.instruccionesModal = undefined;
      this.abriendoInstrucciones = false;
    }
  }

  ionViewWillLeave(): void { void this.instruccionesModal?.dismiss(); }

  ngOnInit(): void {}

  ionViewWillEnter(): void {
    void this.cargarAsignaciones();
  }

  get totalSesionesAsignadas(): number {
    return this.ejercicios.reduce((total, ejercicio) => total + ejercicio.total, 0);
  }

  get totalSesionesCompletadas(): number {
    return this.ejercicios.reduce(
      (total, ejercicio) => total + ejercicio.completadas,
      0
    );
  }

  get progresoGeneral(): number {
    if (this.totalSesionesAsignadas === 0) return 0;
    return Math.round(
      (this.totalSesionesCompletadas / this.totalSesionesAsignadas) * 100
    );
  }

  calcularProgreso(ejercicio: EjercicioAsignado): number {
    if (ejercicio.total <= 0) return 0;
    return Math.round((ejercicio.completadas / ejercicio.total) * 100);
  }

  formatearFecha(fecha: string): string {
    if (!fecha) return 'Sin fecha';
    const [anio, mes, dia] = fecha.split('-');
    return `${dia}/${mes}/${anio}`;
  }

  private async cargarAsignaciones(): Promise<void> {
    if (this.cargaEnCurso) return;
    this.cargaEnCurso = true; this.cargando = true; this.errorCarga = '';
    try {

    try {
      const asignaciones = await this.rehabDataService.obtenerAsignacionesPaciente();

      this.ejercicios = asignaciones.map((asignacion) => ({
        id: asignacion.id,
        codigo: asignacion.ejercicio.codigo,
        tipo: asignacion.ejercicio.categoria,
        nombre: asignacion.ejercicio.nombre,
        guiaInstrucciones: asignacion.ejercicio.guiaInstrucciones,
        descripcion: usaGuiaElevacionFrontal(asignacion.ejercicio.nombre, asignacion.ejercicio.guiaInstrucciones)
          ? 'Elevación del brazo hacia adelante hasta la altura del hombro, con el pulgar hacia arriba. Solo VR.'
          : asignacion.ejercicio.descripcion,
        series: asignacion.ejercicio.series,
        repeticiones: asignacion.ejercicio.repeticiones,
        duracion: asignacion.ejercicio.duracion,
        descanso: asignacion.ejercicio.descanso ?? 0,
        completadas: asignacion.sesionesCompletadas,
        total: asignacion.sesionesAsignadas,
        estado: asignacion.estado,
        indicaciones: asignacion.observacion || (usaGuiaElevacionFrontal(asignacion.ejercicio.nombre, asignacion.ejercicio.guiaInstrucciones)
          ? INDICACIONES_ELEVACION_FRONTAL
          : asignacion.ejercicio.indicaciones),
        frecuencia: asignacion.frecuencia,
        fechaInicio: asignacion.fechaInicio,
      }));
    } catch (error) {
      this.errorCarga = error instanceof Error ? error.message : 'No se pudo cargar la información. Inténtalo de nuevo.';
      console.error('No fue posible cargar los ejercicios del paciente:', error);
      this.ejercicios = [];
    }
  
    } finally { this.cargaEnCurso = false; this.cargando = false; }
}
}
