import { Component, OnInit } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { IonContent } from '@ionic/angular/standalone';

@Component({
  selector: 'app-registrar-sesion',
  templateUrl: './registrar-sesion.page.html',
  styleUrls: ['./registrar-sesion.page.scss'],
  imports: [IonContent, RouterLink],
})
export class RegistrarSesionPage implements OnInit {
  error = '';
  constructor(private router: Router, private route: ActivatedRoute) {}
  ngOnInit(): void { void this.abrirEjercicio(); }
  async abrirEjercicio(): Promise<void> {
    const asignacionId = this.route.snapshot.queryParamMap.get('asignacionId');
    try {
      const navegada = await this.router.navigate(
        [asignacionId ? '/sesion-vr' : '/mis-ejercicios'],
        { queryParams: asignacionId ? { asignacionId } : {}, replaceUrl: true },
      );
      if (!navegada) this.error = 'No se pudo abrir el ejercicio. Vuelve a Mis ejercicios.';
    } catch {
      this.error = 'No se pudo abrir el ejercicio. Vuelve a Mis ejercicios.';
    }
  }
}
