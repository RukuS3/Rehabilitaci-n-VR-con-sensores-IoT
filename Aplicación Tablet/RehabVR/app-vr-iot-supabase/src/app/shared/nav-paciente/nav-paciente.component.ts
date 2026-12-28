import { Component } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { IonIcon } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import {
  barbellOutline,
  calendarOutline,
  home,
  analyticsOutline,
  personOutline,
} from 'ionicons/icons';

@Component({
  selector: 'app-nav-paciente',
  standalone: true,
  templateUrl: './nav-paciente.component.html',
  styleUrls: ['./nav-paciente.component.scss'],
  imports: [IonIcon, RouterLink, RouterLinkActive],
})
export class NavPacienteComponent {
  constructor() {
    addIcons({
      barbellOutline,
      calendarOutline,
      home,
      analyticsOutline,
      personOutline,
    });
  }
}