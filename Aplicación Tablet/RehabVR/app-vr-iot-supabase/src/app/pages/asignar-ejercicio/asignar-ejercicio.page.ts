import { EstadoCargaComponent } from '../../shared/estado-carga/estado-carga.component';
import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { IonContent, NavController } from '@ionic/angular/standalone';

import {
  Ejercicio,
  EstadoAsignacion,
  Paciente,
  RehabDataService,
} from '../../services/rehab-data.service';

interface FormularioAsignacion {
  pacienteId: string | null;
  ejercicioId: string | null;
  sesionesAsignadas: number | null;
  frecuencia: string;
  fechaInicio: string;
  estado: EstadoAsignacion;
  observacion: string;
  series: number | null;
  repeticiones: number | null;
  duracion: number | null;
  descanso: number | null;
}

@Component({
  selector: 'app-asignar-ejercicio',
  templateUrl: './asignar-ejercicio.page.html',
  styleUrls: ['./asignar-ejercicio.page.scss'],
  imports: [EstadoCargaComponent, IonContent, FormsModule],
})
export class AsignarEjercicioPage implements OnInit {
  cargando = true;
  errorCarga = '';
  private cargaEnCurso = false;
  recargar(): void { void this.inicializar(); }

  guardando = false;
  pacientes: Paciente[] = [];
  ejercicios: Ejercicio[] = [];

  asignacion: FormularioAsignacion = {
    pacienteId: null,
    ejercicioId: null,
    sesionesAsignadas: null,
    frecuencia: '',
    fechaInicio: this.obtenerFechaActual(),
    estado: 'Activo',
    observacion: '',
    series: null, repeticiones: null, duracion: null, descanso: null,
  };

  constructor(
    private route: ActivatedRoute,
    private navController: NavController,
    private rehabDataService: RehabDataService
  ) {}

  ngOnInit(): void {}

  ionViewWillEnter(): void {
    void this.inicializar();
  }

  obtenerNombrePaciente(): string {
    const paciente = this.pacientes.find(
      (item) => item.id === this.asignacion.pacienteId
    );

    return paciente ? paciente.nombre : 'Sin seleccionar';
  }

  obtenerNombreEjercicio(): string {
    const ejercicio = this.ejercicios.find(
      (item) => item.id === this.asignacion.ejercicioId
    );

    return ejercicio ? ejercicio.nombre : 'Sin seleccionar';
  }

  async guardarAsignacion(): Promise<void> {
    if (this.guardando) return;
    const sesionesAsignadas = Number(this.asignacion.sesionesAsignadas);

    if (!this.asignacion.pacienteId || !this.asignacion.ejercicioId) {
      window.alert('Debes seleccionar un paciente y un ejercicio.');
      return;
    }

    if (!Number.isInteger(sesionesAsignadas) || sesionesAsignadas <= 0) {
      window.alert('La cantidad de sesiones de ejercicio debe ser un entero mayor a cero.');
      return;
    }

    if (!this.asignacion.frecuencia) {
      window.alert('Debes seleccionar la frecuencia semanal.');
      return;
    }

    if (!this.asignacion.fechaInicio) {
      window.alert('Debes seleccionar una fecha de inicio.');
      return;
    }

    try {
      this.guardando = true;
      await this.rehabDataService.crearAsignacion({
        pacienteId: this.asignacion.pacienteId,
        ejercicioId: this.asignacion.ejercicioId,
        sesionesAsignadas,
        frecuencia: this.asignacion.frecuencia,
        fechaInicio: this.asignacion.fechaInicio,
        estado: this.asignacion.estado,
        observacion: this.asignacion.observacion.trim(),
        series: this.asignacion.series ?? NaN,
        repeticiones: this.asignacion.repeticiones ?? NaN,
        duracion: this.asignacion.duracion ?? NaN,
        descanso: this.asignacion.descanso ?? NaN,
      });

      window.alert('Ejercicio asignado correctamente.');

      await this.regresarAlPaciente();
    } catch (error) {
      window.alert(
        error instanceof Error
          ? error.message
          : 'No fue posible guardar la asignación.'
      );
    } finally { this.guardando = false; }
  }

  async volver(): Promise<void> {
    if (!this.guardando) await this.regresarAlPaciente();
  }

  private async regresarAlPaciente(): Promise<void> {
    const pacienteId = this.asignacion.pacienteId || this.route.snapshot.queryParamMap.get('id');
    if (pacienteId) {
      await this.navController.navigateBack(['/perfil-paciente'], {
        queryParams: { id: pacienteId }, replaceUrl: true,
      });
    } else {
      await this.navController.navigateRoot('/home-medico', { replaceUrl: true });
    }
  }

  private async inicializar(): Promise<void> {
    if (this.cargaEnCurso) return;
    this.cargaEnCurso = true; this.cargando = true; this.errorCarga = '';
    try {

    try {
      [this.pacientes, this.ejercicios] = await Promise.all([
        this.rehabDataService.obtenerPacientes(),
        this.rehabDataService.obtenerEjercicios(),
      ]);
      this.ejercicios = this.ejercicios.filter(e => e.activo);
      this.cargarPacienteDesdeRuta();
    } catch (error) {
      this.errorCarga = error instanceof Error ? error.message : 'No se pudo cargar la información. Inténtalo de nuevo.';
      console.error(error);
      this.pacientes = [];
      this.ejercicios = [];
    }
  
    } finally { this.cargaEnCurso = false; this.cargando = false; }
}

  private cargarPacienteDesdeRuta(): void {
    const pacienteId = this.route.snapshot.queryParamMap.get('id');

    if (!pacienteId) {
      return;
    }

    const pacienteExiste = this.pacientes.some(
      (paciente) => paciente.id === pacienteId
    );

    if (pacienteExiste) {
      this.asignacion.pacienteId = pacienteId;
    }
  }

  private obtenerFechaActual(): string {
    return new Date().toISOString().split('T')[0];
  }
}
