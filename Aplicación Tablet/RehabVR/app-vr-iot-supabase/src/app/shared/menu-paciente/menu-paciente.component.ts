import { Component, OnInit } from '@angular/core';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import {
  IonContent,
  IonIcon,
  IonMenu,
  IonMenuToggle,
  MenuController,
  NavController,
} from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import {
  helpCircleOutline,
  logOutOutline,
  notificationsOutline,
  personOutline,
  settingsOutline,
  shieldCheckmarkOutline,
} from 'ionicons/icons';

import { AuthService } from '../../services/auth.service';
import { Paciente, RehabDataService } from '../../services/rehab-data.service';

@Component({
  selector: 'app-menu-paciente',
  templateUrl: './menu-paciente.component.html',
  styleUrls: ['./menu-paciente.component.scss'],
  imports: [
    IonMenu,
    IonContent,
    IonIcon,
    IonMenuToggle,
    RouterLink,
    RouterLinkActive,
  ],
})
export class MenuPacienteComponent implements OnInit {
  paciente?: Paciente;
  cerrandoSesion = false;
  errorCierre = '';

  constructor(
    private authService: AuthService,
    private rehabDataService: RehabDataService,
    private router: Router,
    private menu: MenuController,
    private nav: NavController
  ) {
    addIcons({
      personOutline,
      notificationsOutline,
      settingsOutline,
      helpCircleOutline,
      shieldCheckmarkOutline,
      logOutOutline,
    });
  }

  ngOnInit(): void {
    void this.cargarPaciente();
  }

  get iniciales(): string {
    return (this.paciente?.nombre ?? 'Paciente')
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((parte) => parte.charAt(0))
      .join('')
      .toUpperCase();
  }

  async cerrarSesion(): Promise<void> {
    if (this.cerrandoSesion) return;
    this.cerrandoSesion = true;
    this.errorCierre = '';
    try {
      await this.authService.cerrarSesion();
      this.paciente = undefined;
      await this.menu.close('patient-menu');
      await this.nav.navigateRoot('/home', { replaceUrl: true, animated: false });
    } catch (error) {
      this.errorCierre = error instanceof Error ? error.message : 'No fue posible cerrar sesión. Inténtalo nuevamente.';
    } finally {
      this.cerrandoSesion = false;
    }
  }

  private async cargarPaciente(): Promise<void> {
    try {
      this.paciente = (await this.rehabDataService.obtenerPacienteActual()) ?? undefined;
    } catch {
      this.paciente = undefined;
    }
  }
}
