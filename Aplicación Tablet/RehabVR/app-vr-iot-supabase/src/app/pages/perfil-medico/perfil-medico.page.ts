import { EstadoCargaComponent } from '../../shared/estado-carga/estado-carga.component';
import { AparienciaComponent } from '../../shared/apariencia/apariencia.component';
import { Component, OnInit } from '@angular/core';
import { IonContent } from '@ionic/angular/standalone';
import { FormsModule } from '@angular/forms';

import { AuthService, FotoKinesiologo, PerfilUsuario } from '../../services/auth.service';
import { RehabDataService, SesionConEjercicio } from '../../services/rehab-data.service';
import { NavMedicoComponent } from '../../shared/nav-medico/nav-medico.component';

@Component({
  selector: 'app-perfil-medico',
  templateUrl: './perfil-medico.page.html',
  styleUrls: ['./perfil-medico.page.scss'],
  imports: [EstadoCargaComponent, AparienciaComponent, IonContent, NavMedicoComponent, FormsModule],
})
export class PerfilMedicoPage implements OnInit {
  cargando = true;
  errorCarga = '';
  private cargaEnCurso = false;
  recargar(): void { void this.cargarDatos(); }

  perfil?: PerfilUsuario;
  pacientes = 0;
  sesiones = 0;
  ejercicios = 0;
  alertas = 0;
  fotoUrl?: string;
  subiendoFoto = false;
  mensajeFoto = '';
  errorFoto = '';
  kinesiologos: FotoKinesiologo[] = [];
  kinesiologoFotoId = '';
  fotoKinesiologoUrl?: string;
  cargandoFotoKinesiologo = false;

  get kinesiologoSeleccionado(): FotoKinesiologo | undefined {
    return this.kinesiologos.find(k => k.id === this.kinesiologoFotoId);
  }

  async seleccionarKinesiologo(): Promise<void> {
    this.mensajeFoto = '';
    this.errorFoto = '';
    this.fotoKinesiologoUrl = undefined;
    const seleccionado = this.kinesiologoSeleccionado;
    this.cargandoFotoKinesiologo = true;
    try {
      const url = await this.authService.obtenerFotoPerfil(seleccionado?.avatarPath);
      if (seleccionado?.id === this.kinesiologoFotoId) this.fotoKinesiologoUrl = url;
    } catch { this.errorFoto = 'No fue posible cargar la foto seleccionada.'; }
    finally { this.cargandoFotoKinesiologo = false; }
  }

  constructor(
    private authService: AuthService,
    private rehabDataService: RehabDataService
  ) {}

  ngOnInit(): void {}

  ionViewWillEnter(): void {
    void this.cargarDatos();
  }

  get iniciales(): string {
    return (this.perfil?.fullName ?? 'Profesional')
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((parte) => parte.charAt(0))
      .join('')
      .toUpperCase();
  }

  get fotosHabilitadas(): boolean {
    return this.authService.fotosPerfilDisponibles;
  }

  get rolTexto(): string {
    return this.perfil?.role === 'admin'
      ? 'Administrador SRD'
      : 'Kinesiólogo/a';
  }

  async cambiarFoto(evento: Event): Promise<void> {
    const input = evento.target as HTMLInputElement;
    const archivo = input.files?.[0];
    if (!archivo || this.subiendoFoto || !this.kinesiologoFotoId || this.perfil?.role !== 'admin') return;
    this.subiendoFoto = true;
    this.mensajeFoto = '';
    this.errorFoto = '';
    try {
      const actualizado = await this.authService.guardarFotoKinesiologo(archivo, this.kinesiologoFotoId);
      this.kinesiologos = this.kinesiologos.map(k => k.id === actualizado.id ? actualizado : k);
      this.fotoKinesiologoUrl = await this.authService.obtenerFotoPerfil(actualizado.avatarPath);
      this.mensajeFoto = 'Foto guardada para ' + actualizado.fullName + '.';
    } catch (error) {
      this.errorFoto = error instanceof Error ? error.message : 'No fue posible guardar la foto.';
    } finally {
      this.subiendoFoto = false;
      input.value = '';
    }
  }

  private async cargarFoto(): Promise<void> {
    try {
      this.fotoUrl = await this.authService.obtenerFotoPerfil(this.perfil?.avatarPath);
    } catch (error) {
      this.fotoUrl = undefined;
      this.errorFoto = 'No fue posible cargar la foto de perfil.';
    }
  }

  private async cargarDatos(): Promise<void> {
    if (this.cargaEnCurso) return;
    this.cargaEnCurso = true; this.cargando = true; this.errorCarga = '';
    try {

    try {
      this.perfil = (await this.authService.obtenerPerfilActual(true)) ?? undefined;
      await this.cargarFoto();
      if (this.perfil?.role === 'admin') {
        try { this.kinesiologos = await this.authService.obtenerKinesiologosParaFoto(); }
        catch (error) { this.errorFoto = error instanceof Error ? error.message : 'No fue posible cargar los kinesiólogos.'; }
      }

      const [pacientes, ejercicios] = await Promise.all([
        this.rehabDataService.obtenerPacientes(),
        this.rehabDataService.obtenerEjercicios(),
      ]);

      this.pacientes = pacientes.length;
      this.ejercicios = ejercicios.length;

      const sesionesPorPaciente = await Promise.all(
        pacientes.map((paciente) =>
          this.rehabDataService.obtenerSesionesPaciente(paciente.id)
        )
      );

      const sesiones: SesionConEjercicio[] = sesionesPorPaciente.reduce(
      (acumuladas, sesionesPaciente) =>
        acumuladas.concat(sesionesPaciente),
      [] as SesionConEjercicio[]
      );
      this.sesiones = sesiones.length;
      this.alertas = sesionesPorPaciente.filter((grupo) => {
        const ultima = grupo[0];
        return Boolean(
          ultima &&
            (ultima.errores >= 3 || ultima.precision < 75 || ultima.simetria < 85)
        );
      }).length;
    } catch (error) {
      this.errorCarga = error instanceof Error ? error.message : 'No se pudo cargar la información. Inténtalo de nuevo.';
      console.error('No fue posible cargar el perfil profesional:', error);
    }
  
    } finally { this.cargaEnCurso = false; this.cargando = false; }
}
}
