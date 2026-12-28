import { EstadoCargaComponent } from '../../shared/estado-carga/estado-carga.component';
import { Component } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { IonContent, NavController } from '@ionic/angular/standalone';
import { AsignacionConEjercicio, Paciente, RehabDataService, TratamientoAsignado } from '../../services/rehab-data.service';

@Component({
  selector: 'app-editar-ejercicio',
  templateUrl: './editar-ejercicio.page.html',
  styleUrls: ['./editar-ejercicio.page.scss'],
  imports: [EstadoCargaComponent, IonContent, FormsModule],
})
export class EditarEjercicioPage {
  readonly frecuencias = ['1 vez por semana', '2 veces por semana', '3 veces por semana', 'Todos los días'];
  cargando = true;
  guardando = false;
  mensajeError = '';
  paciente?: Paciente;
  asignacion?: AsignacionConEjercicio;
  formulario: TratamientoAsignado = {
    sesionesAsignadas: 1, series: 1, repeticiones: 1, duracion: 1, descanso: 0, frecuencia: '', observacion: '',
  };

  constructor(private route: ActivatedRoute, private navController: NavController,
    private rehabDataService: RehabDataService) {}

  ionViewWillEnter(): void { void this.cargarTratamiento(); }

  private async cargarTratamiento(): Promise<void> {
    this.cargando = true;
    this.mensajeError = '';
    this.paciente = undefined;
    this.asignacion = undefined;
    try {
      const asignacionId = this.route.snapshot.paramMap.get('id');
      const pacienteId = this.route.snapshot.queryParamMap.get('pacienteId');
      if (!asignacionId || !pacienteId) throw new Error('Selecciona Editar tratamiento desde el perfil de tu paciente.');
      // Solo ofrecer tratamientos de pacientes visibles para el profesional actual.
      this.paciente = (await this.rehabDataService.obtenerPacientes()).find(p => p.id === pacienteId);
      if (!this.paciente) throw new Error('El paciente no está disponible o no está asignado a tu cuenta.');
      const asignacion = (await this.rehabDataService.obtenerAsignacionesPaciente(pacienteId))
        .find(a => a.id === asignacionId && a.pacienteId === pacienteId);
      if (!asignacion) throw new Error('La asignación no está disponible o ya no está activa.');
      this.asignacion = asignacion;
      this.formulario = {
        sesionesAsignadas: asignacion.sesionesAsignadas || 1,
        series: asignacion.ejercicio.series,
        repeticiones: asignacion.ejercicio.repeticiones,
        duracion: asignacion.ejercicio.duracion,
        descanso: asignacion.ejercicio.descanso ?? 0,
        frecuencia: asignacion.frecuencia,
        observacion: asignacion.observacion,
      };
    } catch (error) {
      this.mensajeError = error instanceof Error ? error.message : 'No fue posible cargar el tratamiento.';
    } finally { this.cargando = false; }
  }

  async guardarCambios(): Promise<void> {
    if (this.guardando || this.cargando || !this.asignacion || !this.paciente) return;
    this.guardando = true;
    this.mensajeError = '';
    try {
      if (this.formulario.sesionesAsignadas < this.asignacion.sesionesCompletadas) throw new Error('El total no puede ser menor que las sesiones ya completadas.');
      await this.rehabDataService.actualizarTratamientoAsignado(this.asignacion.id, this.paciente.id, this.formulario);
      await this.regresar();
    } catch (error) {
      this.mensajeError = error instanceof Error ? error.message : 'No fue posible guardar el tratamiento.';
    } finally { this.guardando = false; }
  }

  async volver(): Promise<void> {
    if (!this.guardando) await this.regresar();
  }

  private async regresar(): Promise<void> {
    if (this.paciente) {
      await this.navController.navigateBack(['/perfil-paciente'], {
        queryParams: { id: this.paciente.id }, replaceUrl: true,
      });
    } else {
      await this.navController.navigateRoot('/home-medico', { replaceUrl: true });
    }
  }
}
