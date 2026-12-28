import { liberarVideo } from './video-recursos';
import { GuiaEjercicio, obtenerPasosInstrucciones, usaGuiaElevacionFrontal } from './guias-ejercicio';
import { Component, ElementRef, HostListener, Input, OnDestroy, ViewChild, inject } from '@angular/core';
import { IonContent, IonHeader, IonToolbar, ModalController } from '@ionic/angular/standalone';

export interface EjercicioInstrucciones {
  nombre: string;
  guiaInstrucciones?: GuiaEjercicio;
  descripcion: string;
  indicaciones: string;
  series: number;
  repeticiones: number;
  duracion: number;
  descanso: number;
}

@Component({
  selector: 'app-instrucciones-ejercicio',
  standalone: true,
  imports: [IonContent, IonHeader, IonToolbar],
  templateUrl: './instrucciones-ejercicio.component.html',
  styleUrls: ['./instrucciones-ejercicio.component.scss'],
})
export class InstruccionesEjercicioComponent implements OnDestroy {
  @Input({ required: true }) ejercicio!: EjercicioInstrucciones;
  @ViewChild('reproductor') reproductor?: ElementRef<HTMLVideoElement>;
  paso = 0;
  errorVideo = false;
  private readonly modal = inject(ModalController);
  private cerrando = false;

  get soloVr(): boolean { return usaGuiaElevacionFrontal(this.ejercicio.nombre, this.ejercicio.guiaInstrucciones); }
  get pasos() { return obtenerPasosInstrucciones(this.ejercicio.nombre, this.ejercicio.guiaInstrucciones); }
  get tieneVideos(): boolean { return this.pasos.length > 0; }
  get actual() { return this.pasos[this.paso]; }

  seleccionarPaso(indice: number): void {
    if (this.cerrando || indice < 0 || indice >= this.pasos.length || indice === this.paso) return;
    this.liberarReproductor();
    this.paso = indice;
    this.errorVideo = false;
  }

  reintentar(): void {
    this.errorVideo = false;
    this.reproductor?.nativeElement.load();
  }

  async cerrar(): Promise<void> {
    if (this.cerrando) return;
    this.cerrando = true;
    this.liberarReproductor();
    await this.modal.dismiss();
  }

  registrarError(event: Event): void {
    const video = event.target as HTMLVideoElement;
    // Un error tardío del archivo anterior no corresponde al paso actual.
    if (!this.cerrando && video === this.reproductor?.nativeElement && video.hasAttribute('src')) {
      this.errorVideo = true;
    }
  }

  private liberarReproductor(): void { liberarVideo(this.reproductor?.nativeElement); }
  ionViewWillLeave(): void { this.cerrando = true; this.liberarReproductor(); }

  @HostListener('document:visibilitychange')
  alCambiarVisibilidad(): void { if (document.hidden) this.pausar(); }
  @HostListener('window:pagehide')
  pausar(): void { this.reproductor?.nativeElement.pause(); }
  ngOnDestroy(): void { this.cerrando = true; this.liberarReproductor(); }
}
