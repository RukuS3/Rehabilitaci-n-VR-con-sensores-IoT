import { Component } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { IonIcon } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import {
  peopleOutline,
  barbellOutline,
  home,
  documentTextOutline,
  personOutline,
} from 'ionicons/icons';

@Component({
  selector: 'app-nav-medico',
  standalone: true,
  templateUrl: './nav-medico.component.html',
  styleUrls: ['./nav-medico.component.scss'],
  imports: [IonIcon, RouterLink, RouterLinkActive],
})
export class NavMedicoComponent {
  constructor() {
    addIcons({
      peopleOutline,
      barbellOutline,
      home,
      documentTextOutline,
      personOutline,
    });
  }
}