import { Component } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import {
IonButton,
IonContent,
IonInput,
IonItem,
} from '@ionic/angular/standalone';

import {
ActivacionCuentaPaciente,
RehabDataService,
} from '../../services/rehab-data.service';

@Component({
selector: 'app-registro-paciente',
templateUrl: './registro-paciente.page.html',
styleUrls: ['./registro-paciente.page.scss'],
imports: [
IonContent,
IonItem,
IonInput,
IonButton,
RouterLink,
FormsModule,
],
})
export class RegistroPacientePage {
formulario: ActivacionCuentaPaciente = {
identificador: '',
codigoActivacion: '',
nuevaPassword: '',
confirmarPassword: '',
};

mensajeError = '';
mensajeExito = '';
activando = false;

constructor(
private rehabDataService: RehabDataService,
private router: Router
) {}

async activarCuenta(): Promise<void> {
this.mensajeError = '';
this.mensajeExito = '';

try {
  this.activando = true;

  const paciente = await this.rehabDataService.activarCuentaPaciente(
    this.formulario
  );

  this.mensajeExito =
    `Cuenta activada para ${paciente.nombre}. ` +
    'Serás enviado a iniciar sesión.';

  setTimeout(() => {
    this.router.navigate(['/login-paciente']);
  }, 1200);
} catch (error) {
  this.activando = false;

  this.mensajeError =
    error instanceof Error
      ? error.message
      : 'No fue posible activar la cuenta.';
}

}
}
