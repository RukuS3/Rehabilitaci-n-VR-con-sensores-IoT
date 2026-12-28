import { ThemeService } from './services/theme.service';
import { Component } from '@angular/core';
import { IonApp, IonRouterOutlet } from '@ionic/angular/standalone';
import { MenuPacienteComponent } from './shared/menu-paciente/menu-paciente.component';

@Component({
  selector: 'app-root',
  templateUrl: 'app.component.html',
  imports: [IonApp, IonRouterOutlet, MenuPacienteComponent],
})
export class AppComponent {
  constructor(theme: ThemeService) {}
}