import { addIcons } from 'ionicons';
import { eyeOutline, eyeOffOutline } from 'ionicons/icons';
import { Component } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import {
  IonButton,
  IonContent,
  IonInput,
  IonItem,
  IonIcon,
} from '@ionic/angular/standalone';

import { AuthService } from '../../services/auth.service';

@Component({
  selector: 'app-login-medico',
  templateUrl: './login-medico.page.html',
  styleUrls: ['./login-medico.page.scss'],
  imports: [IonIcon, IonContent, IonItem, IonInput, IonButton, RouterLink, FormsModule],
})
export class LoginMedicoPage {
  correo = '';
  password = '';
  mostrarPassword = false;

  ionViewWillLeave(): void {
    this.password = '';
    this.mostrarPassword = false;
  }
  mensajeError = '';
  ingresando = false;

  constructor(
    private authService: AuthService,
    private router: Router
  ) { addIcons({ eyeOutline, eyeOffOutline }); }

  async iniciarSesion(): Promise<void> {
    this.mensajeError = '';
    this.ingresando = true;

    try {
      await this.authService.iniciarSesion(
        this.correo,
        this.password,
        ['admin', 'kinesiologo']
      );

      await this.router.navigate(['/home-medico']);
    } catch (error) {
      this.mensajeError =
        error instanceof Error
          ? error.message
          : 'No fue posible iniciar sesión.';
    } finally {
      this.ingresando = false;
    }
  }
}
