import { EstadoCargaComponent } from '../../shared/estado-carga/estado-carga.component';
import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { IonContent } from '@ionic/angular/standalone';

import { NavMedicoComponent } from '../../shared/nav-medico/nav-medico.component';
import {
  AsignacionConEjercicio,
  Paciente,
  RehabDataService,
  SesionConEjercicio,
} from '../../services/rehab-data.service';

type FiltroPacientes = 'Todos' | 'Activos' | 'Alertas' | 'Sin sesiones';
type EstadoPaciente = 'good' | 'medium' | 'alert';

interface PacienteResumen {
  id: string;
  iniciales: string;
  nombre: string;
  detalle: string;
  ultimaSesionTexto: string;
  estado: EstadoPaciente;
  etiqueta: string;
  tieneAsignacionActiva: boolean;
  tienePlanFinalizado: boolean;
  tieneAlerta: boolean;
  tieneSesiones: boolean;
}

@Component({
  selector: 'app-pacientes',
  templateUrl: './pacientes.page.html',
  styleUrls: ['./pacientes.page.scss'],
  imports: [EstadoCargaComponent, IonContent, RouterLink, FormsModule, NavMedicoComponent],
})
export class PacientesPage implements OnInit {
  cargando = true;
  errorCarga = '';
  private cargaEnCurso = false;
  recargar(): void { void this.cargarPacientes(); }

  pacientes: Paciente[] = [];
  resumenesPacientes: PacienteResumen[] = [];

  textoBusqueda = '';
  filtroSeleccionado: FiltroPacientes = 'Todos';

  constructor(private rehabDataService: RehabDataService) {}

  ngOnInit(): void {}

  ionViewWillEnter(): void {
    void this.cargarPacientes();
  }

  seleccionarFiltro(filtro: FiltroPacientes): void {
    this.filtroSeleccionado = filtro;
  }

  get pacientesEnTratamiento(): PacienteResumen[] {
    const texto = this.textoBusqueda.trim().toLowerCase();

    return this.resumenesPacientes.filter((paciente) => {
      if (paciente.tienePlanFinalizado) {
        return false;
      }

      const coincideBusqueda =
        !texto ||
        paciente.nombre.toLowerCase().includes(texto) ||
        paciente.detalle.toLowerCase().includes(texto);

      if (!coincideBusqueda) {
        return false;
      }

      if (this.filtroSeleccionado === 'Activos') {
        return paciente.tieneAsignacionActiva;
      }

      if (this.filtroSeleccionado === 'Alertas') {
        return paciente.tieneAlerta;
      }

      if (this.filtroSeleccionado === 'Sin sesiones') {
        return !paciente.tieneSesiones;
      }

      return true;
    });
  }

  get pacientesFinalizados(): PacienteResumen[] {
    const texto = this.textoBusqueda.trim().toLowerCase();

    return this.resumenesPacientes.filter((paciente) => {
      if (!paciente.tienePlanFinalizado) {
        return false;
      }

      return (
        !texto ||
        paciente.nombre.toLowerCase().includes(texto) ||
        paciente.detalle.toLowerCase().includes(texto)
      );
    });
  }

  get pacientesFiltrados(): PacienteResumen[] {
    return this.pacientesEnTratamiento;
  }

  get cantidadPacientesMostrados(): number {
    return (
      this.pacientesEnTratamiento.length +
      this.pacientesFinalizados.length
    );
  }

  get etiquetaConteo(): string {
    return this.cantidadPacientesMostrados === 1
      ? 'paciente'
      : 'pacientes';
  }

  private async cargarPacientes(): Promise<void> {
    if (this.cargaEnCurso) return;
    this.cargaEnCurso = true; this.cargando = true; this.errorCarga = '';
    try {

    try {
      this.pacientes = await this.rehabDataService.obtenerPacientes();

      const resumenes = await Promise.all(
        this.pacientes.map(async (paciente: Paciente) => {
          const [sesiones, asignaciones] = await Promise.all([
            this.rehabDataService.obtenerSesionesPaciente(paciente.id),
            this.rehabDataService.obtenerAsignacionesPaciente(paciente.id),
          ]);

          return this.crearResumenPaciente(paciente, sesiones, asignaciones);
        })
      );

      this.resumenesPacientes = resumenes;
    } catch (error) {
      this.errorCarga = error instanceof Error ? error.message : 'No se pudo cargar la información. Inténtalo de nuevo.';
      console.error('No fue posible cargar los pacientes:', error);
      this.pacientes = [];
      this.resumenesPacientes = [];
    }
  
    } finally { this.cargaEnCurso = false; this.cargando = false; }
}

  private crearResumenPaciente(
    paciente: Paciente,
    sesiones: SesionConEjercicio[],
    asignaciones: AsignacionConEjercicio[]
  ): PacienteResumen {

    const ultimaSesion = sesiones[0];

    const tieneAsignacionActiva = asignaciones.some(
      (asignacion: AsignacionConEjercicio) =>
        asignacion.estado === 'Activo'
    );

    const tienePlanFinalizado =
      asignaciones.length > 0 &&
      asignaciones.every(
        (asignacion: AsignacionConEjercicio) =>
          asignacion.estado === 'Completado' ||
          asignacion.sesionesCompletadas >= asignacion.sesionesAsignadas
      );

    if (!ultimaSesion) {
      const ejercicioActivo = asignaciones.find(
        (asignacion: AsignacionConEjercicio) =>
          asignacion.estado === 'Activo'
      );

      return {
        id: paciente.id,
        iniciales: this.obtenerIniciales(paciente.nombre),
        nombre: paciente.nombre,
        detalle: ejercicioActivo
          ? `${ejercicioActivo.ejercicio.nombre} · Rutina pendiente`
          : 'Sin ejercicios asignados',
        ultimaSesionTexto: 'Aún no registra sesiones VR',
        estado: 'medium',
        etiqueta: 'Sin sesiones',
        tieneAsignacionActiva,
        tienePlanFinalizado: false,
        tieneAlerta: false,
        tieneSesiones: false,
      };
    }

    const tieneAlerta = this.esAlerta(ultimaSesion);

    if (tienePlanFinalizado) {
      return {
        id: paciente.id,
        iniciales: this.obtenerIniciales(paciente.nombre),
        nombre: paciente.nombre,
        detalle:
          `${ultimaSesion.ejercicio.nombre} · ` +
          `Plan completado · ROM: ${ultimaSesion.rom}°`,
        ultimaSesionTexto: this.obtenerTextoUltimaSesion(
          ultimaSesion.fecha
        ),
        estado: 'good',
        etiqueta: 'Finalizado',
        tieneAsignacionActiva: false,
        tienePlanFinalizado: true,
        tieneAlerta,
        tieneSesiones: true,
      };
    }

    if (tieneAlerta) {
      return {
        id: paciente.id,
        iniciales: this.obtenerIniciales(paciente.nombre),
        nombre: paciente.nombre,
        detalle:
          `${ultimaSesion.ejercicio.nombre} · ` +
          `ROM actual: ${ultimaSesion.rom}°`,
        ultimaSesionTexto: this.obtenerTextoUltimaSesion(
          ultimaSesion.fecha
        ),
        estado: 'alert',
        etiqueta: 'Alerta',
        tieneAsignacionActiva,
        tienePlanFinalizado: false,
        tieneAlerta: true,
        tieneSesiones: true,
      };
    }

    return {
      id: paciente.id,
      iniciales: this.obtenerIniciales(paciente.nombre),
      nombre: paciente.nombre,
      detalle:
        `${ultimaSesion.ejercicio.nombre} · ` +
        `ROM actual: ${ultimaSesion.rom}°`,
      ultimaSesionTexto: this.obtenerTextoUltimaSesion(
        ultimaSesion.fecha
      ),
      estado: tieneAsignacionActiva ? 'good' : 'medium',
      etiqueta: tieneAsignacionActiva ? 'Activo' : 'En seguimiento',
      tieneAsignacionActiva,
      tienePlanFinalizado: false,
      tieneAlerta: false,
      tieneSesiones: true,
    };
  }

  private esAlerta(sesion: SesionConEjercicio): boolean {
    return (
      sesion.errores >= 3 ||
      sesion.precision < 75 ||
      sesion.simetria < 85
    );
  }

  private obtenerIniciales(nombre: string): string {
    return nombre
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((parte) => parte.charAt(0))
      .join('')
      .toUpperCase();
  }

  private obtenerTextoUltimaSesion(fecha: string): string {
    const [anio, mes, dia] = fecha.split('-').map(Number);

    const fechaSesion = new Date(anio, mes - 1, dia);
    const hoy = new Date();

    hoy.setHours(0, 0, 0, 0);

    const diferencia = Math.max(
      0,
      Math.floor(
        (hoy.getTime() - fechaSesion.getTime()) /
          (1000 * 60 * 60 * 24)
      )
    );

    if (diferencia === 0) {
      return 'Última sesión: hoy';
    }

    if (diferencia === 1) {
      return 'Última sesión: ayer';
    }

    return `Última sesión: hace ${diferencia} días`;
  }
}