import { EstadoCargaComponent } from '../../shared/estado-carga/estado-carga.component';
import {
  Component,
  OnDestroy,
  OnInit,
} from '@angular/core';
import { AuthService } from '../../services/auth.service';

import {
  NavigationEnd,
  Router,
  RouterLink,
} from '@angular/router';

import {
  FormsModule,
} from '@angular/forms';

import {
  IonContent,
} from '@ionic/angular/standalone';

import {
  filter,
  Subscription,
} from 'rxjs';

import {
  NavMedicoComponent,
} from '../../shared/nav-medico/nav-medico.component';

import {
  Ejercicio,
  RehabDataService,
} from '../../services/rehab-data.service';

@Component({
  selector: 'app-ejercicios',
  templateUrl: './ejercicios.page.html',
  styleUrls: ['./ejercicios.page.scss'],
  imports: [EstadoCargaComponent, 
    IonContent,
    RouterLink,
    FormsModule,
    NavMedicoComponent,
  ],
})
export class EjerciciosPage
  implements OnInit, OnDestroy {

  ejercicios: Ejercicio[] = [];

  busqueda = '';

  cargando = false;
  esAdministrador = false;

  private routerSubscription?: Subscription;

  constructor(
    private rehabDataService: RehabDataService,
    private authService: AuthService,
    private router: Router
  ) {}

  ngOnInit(): void {
    void this.cargarEjercicios();

    this.routerSubscription =
      this.router.events
        .pipe(
          filter(
            (
              event
            ): event is NavigationEnd =>
              event instanceof NavigationEnd
          )
        )
        .subscribe((event) => {
          const url =
            event.urlAfterRedirects
              .split('?')[0];

          if (url === '/ejercicios') {
            void this.cargarEjercicios();
          }
        });
  }

  ngOnDestroy(): void {
    this.routerSubscription?.unsubscribe();
  }

  ionViewWillEnter(): void {
    void this.cargarEjercicios();
  }

  /* ==================================
     BUSCADOR
     ================================== */

  get ejerciciosFiltrados(): Ejercicio[] {
    const termino =
      this.normalizarTexto(
        this.busqueda
      );

    if (!termino) {
      return this.ejercicios;
    }

    return this.ejercicios.filter(
      (ejercicio) => {
        const nombre =
          this.normalizarTexto(
            ejercicio.nombre
          );

        const codigo =
          this.normalizarTexto(
            ejercicio.codigo
          );

        const categoria =
          this.normalizarTexto(
            ejercicio.categoria
          );

        return (
          nombre.includes(termino) ||
          codigo.includes(termino) ||
          categoria.includes(termino)
        );
      }
    );
  }

  async desactivarEjercicio(
    id: string
  ): Promise<void> {
    const confirmar =
      window.confirm(
        '¿Seguro que deseas desactivar este ejercicio? ' +
        'Ya no estará disponible para nuevas asignaciones, ' +
        'pero se conservará su historial.'
      );

    if (!confirmar) {
      return;
    }

    try {
      await this.rehabDataService
        .desactivarEjercicio(id);

      const ejercicio =
        this.ejercicios.find(
          (item) =>
            item.id === id
        );

      if (ejercicio) {
        ejercicio.activo = false;
      }

      await this.cargarEjercicios();

      window.alert(
        'Ejercicio desactivado correctamente.'
      );

    } catch (error) {
      window.alert(
        error instanceof Error
          ? error.message
          : 'No fue posible desactivar el ejercicio.'
      );
    }
  }

  async activarEjercicio(
    id: string
  ): Promise<void> {
    const confirmar =
      window.confirm(
        '¿Deseas volver a activar este ejercicio?'
      );

    if (!confirmar) {
      return;
    }

    try {
      await this.rehabDataService
        .activarEjercicio(id);

      const ejercicio =
        this.ejercicios.find(
          (item) =>
            item.id === id
        );

      if (ejercicio) {
        ejercicio.activo = true;
      }

      await this.cargarEjercicios();

      window.alert(
        'Ejercicio activado correctamente.'
      );

    } catch (error) {
      window.alert(
        error instanceof Error
          ? error.message
          : 'No fue posible activar el ejercicio.'
      );
    }
  }

  private async cargarEjercicios(): Promise<void> {
    if (this.cargando) {
      return;
    }

    this.cargando = true;

    try {
      this.esAdministrador = (await this.authService.obtenerPerfilActual())?.role === 'admin';
      const ejercicios =
        await this.rehabDataService
          .obtenerEjercicios();

      this.ejercicios = [
        ...ejercicios,
      ];

    } catch (error) {
      console.error(
        'Error al cargar ejercicios:',
        error
      );

      this.ejercicios = [];

    } finally {
      this.cargando = false;
    }
  }

  private normalizarTexto(
    valor: string | null | undefined
  ): string {
    return String(valor ?? '')
      .normalize('NFD')
      .replace(
        /[\u0300-\u036f]/g,
        ''
      )
      .toLowerCase()
      .trim();
  }
}
