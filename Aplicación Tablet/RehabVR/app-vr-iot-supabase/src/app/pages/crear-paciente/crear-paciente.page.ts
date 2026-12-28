import { Component } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { IonContent } from '@ionic/angular/standalone';

import {
NuevoPaciente,
Paciente,
RehabDataService,
} from '../../services/rehab-data.service';
import { NavMedicoComponent } from '../../shared/nav-medico/nav-medico.component';

@Component({
selector: 'app-crear-paciente',
templateUrl: './crear-paciente.page.html',
styleUrls: ['./crear-paciente.page.scss'],
imports: [IonContent, RouterLink, FormsModule, NavMedicoComponent],
})
export class CrearPacientePage {
formulario: NuevoPaciente = this.crearFormularioVacio();

pacienteCreado?: Paciente;
mensajeError = '';
guardando = false;

constructor(private rehabDataService: RehabDataService) {}

async guardarPaciente(): Promise<void> {
this.mensajeError = '';
this.pacienteCreado = undefined;

try {
  this.guardando = true;

  this.pacienteCreado = await this.rehabDataService.crearPaciente(
    this.formulario
  );
} catch (error) {
  this.mensajeError =
    error instanceof Error
      ? error.message
      : 'No fue posible crear el paciente.';
} finally {
  this.guardando = false;
}

}

crearOtroPaciente(): void {
this.formulario = this.crearFormularioVacio();
this.pacienteCreado = undefined;
this.mensajeError = '';
}

private crearFormularioVacio(): NuevoPaciente {
return {
nombre: '',
rut: '',
correo: '',
telefono: '',
fechaNacimiento: '',
diagnostico: '',
observacion: '',
};
}
}
