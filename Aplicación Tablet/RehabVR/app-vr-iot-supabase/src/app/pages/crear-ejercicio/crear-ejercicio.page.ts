import { Component } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { IonContent } from '@ionic/angular/standalone';
import { NuevoEjercicio, RehabDataService } from '../../services/rehab-data.service';

@Component({
  selector: 'app-crear-ejercicio', templateUrl: './crear-ejercicio.page.html',
  styleUrls: ['./crear-ejercicio.page.scss'], imports: [IonContent, RouterLink, FormsModule],
})
export class CrearEjercicioPage {
  guardando = false;
  mensajeError = '';
  formulario: NuevoEjercicio = { nombre: '', categoria: '', descripcion: '' };
  constructor(private router: Router, private rehabDataService: RehabDataService) {}
  async guardarEjercicio(): Promise<void> {
    if (this.guardando) return;
    this.mensajeError = '';
    if (!this.formulario.nombre.trim() || !this.formulario.categoria.trim() || !this.formulario.descripcion.trim()) {
      this.mensajeError = 'Completa nombre, categoría y descripción.';
      return;
    }
    this.guardando = true;
    try {
      await this.rehabDataService.crearEjercicio(this.formulario);
      await this.router.navigate(['/ejercicios']);
    } catch (error) {
      this.mensajeError = error instanceof Error ? error.message : 'No fue posible guardar el ejercicio base.';
    } finally { this.guardando = false; }
  }
}
