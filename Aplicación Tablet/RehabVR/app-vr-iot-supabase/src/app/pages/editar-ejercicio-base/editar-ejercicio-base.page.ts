import { EstadoCargaComponent } from '../../shared/estado-carga/estado-carga.component';
import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { IonContent } from '@ionic/angular/standalone';
import { NuevoEjercicio, RehabDataService } from '../../services/rehab-data.service';

@Component({
  selector: 'app-editar-ejercicio-base', templateUrl: './editar-ejercicio-base.page.html',
  styleUrls: ['./editar-ejercicio-base.page.scss'], imports: [EstadoCargaComponent, IonContent, RouterLink, FormsModule],
})
export class EditarEjercicioBasePage implements OnInit {
  guardando = false;
  cargando = true;
  disponible = false;
  mensajeError = '';
  ejercicioId = '';
  formulario: NuevoEjercicio = { nombre: '', categoria: '', descripcion: '' };
  constructor(private route: ActivatedRoute, private router: Router, private rehabDataService: RehabDataService) {}
  ngOnInit(): void { void this.cargar(); }
  private async cargar(): Promise<void> {
    try {
      this.ejercicioId = this.route.snapshot.paramMap.get('id') ?? '';
      const ejercicio = (await this.rehabDataService.obtenerEjercicios()).find(e => e.id === this.ejercicioId);
      if (!ejercicio) throw new Error('No se encontró el ejercicio base.');
      this.formulario = { nombre: ejercicio.nombre, categoria: ejercicio.categoria, descripcion: ejercicio.descripcion };
      this.disponible = true;
    } catch (error) { this.mensajeError = error instanceof Error ? error.message : 'No fue posible cargar el ejercicio.'; }
    finally { this.cargando = false; }
  }
  async guardarCambios(): Promise<void> {
    if (this.guardando || !this.disponible) return;
    this.mensajeError = '';
    if (!this.formulario.nombre.trim() || !this.formulario.categoria.trim() || !this.formulario.descripcion.trim()) {
      this.mensajeError = 'Completa nombre, categoría y descripción.';
      return;
    }
    this.guardando = true;
    try {
      await this.rehabDataService.actualizarEjercicio(this.ejercicioId, this.formulario);
      await this.router.navigate(['/ejercicios']);
    } catch (error) { this.mensajeError = error instanceof Error ? error.message : 'No fue posible guardar el ejercicio.'; }
    finally { this.guardando = false; }
  }
}
