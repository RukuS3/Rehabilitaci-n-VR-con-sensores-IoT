import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { IonContent } from '@ionic/angular/standalone';

import { NavMedicoComponent } from '../../shared/nav-medico/nav-medico.component';
import {
Paciente,
RehabDataService,
SesionConEjercicio,
} from '../../services/rehab-data.service';

type FiltroEstado = 'Todas' | 'Completadas' | 'Con observación';
type EstadoVisual = 'good' | 'alert';

interface SesionMedica extends SesionConEjercicio {
pacienteNombre: string;
pacienteIniciales: string;
fechaTexto: string;
estadoVisual: EstadoVisual;
etiqueta: string;
}

@Component({
selector: 'app-sesiones-vr',
templateUrl: './sesiones-vr.page.html',
styleUrls: ['./sesiones-vr.page.scss'],
imports: [IonContent, RouterLink, FormsModule, NavMedicoComponent],
})
export class SesionesVrPage implements OnInit {
pacientes: Paciente[] = [];
sesiones: SesionMedica[] = [];

textoBusqueda = '';
pacienteSeleccionado = 'todos';
filtroEstado: FiltroEstado = 'Todas';

constructor(private rehabDataService: RehabDataService) {}

ngOnInit(): void {
void this.cargarDatos();
}

ionViewWillEnter(): void {
void this.cargarDatos();
}

get sesionesFiltradas(): SesionMedica[] {
const texto = this.textoBusqueda.trim().toLowerCase();

return this.sesiones.filter((sesion) => {
  const coincidePaciente =
    this.pacienteSeleccionado === 'todos' ||
    sesion.pacienteId === this.pacienteSeleccionado;

  const tieneObservacion =
    sesion.estado === 'Con observación' || sesion.errores >= 3;

  const coincideEstado =
    this.filtroEstado === 'Todas' ||
    (this.filtroEstado === 'Completadas' && !tieneObservacion) ||
    (this.filtroEstado === 'Con observación' && tieneObservacion);

  const coincideBusqueda =
    !texto ||
    sesion.pacienteNombre.toLowerCase().includes(texto) ||
    sesion.ejercicio.nombre.toLowerCase().includes(texto);

  return coincidePaciente && coincideEstado && coincideBusqueda;
});

}

get totalCompletadas(): number {
return this.sesiones.filter(
(sesion) =>
sesion.estado !== 'Con observación' && sesion.errores < 3
).length;
}

get totalConObservacion(): number {
return this.sesiones.filter(
(sesion) =>
sesion.estado === 'Con observación' || sesion.errores >= 3
).length;
}

get hayFiltrosActivos(): boolean {
return (
this.textoBusqueda.trim().length > 0 ||
this.pacienteSeleccionado !== 'todos' ||
this.filtroEstado !== 'Todas'
);
}

limpiarFiltros(): void {
this.textoBusqueda = '';
this.pacienteSeleccionado = 'todos';
this.filtroEstado = 'Todas';
}

private async cargarDatos(): Promise<void> {
try {
  this.pacientes = await this.rehabDataService.obtenerPacientes();

  const grupos = await Promise.all(
    this.pacientes.map(async (paciente: Paciente) => ({
      paciente,
      sesiones: await this.rehabDataService.obtenerSesionesPaciente(paciente.id),
    }))
  );

  const sesionesCargadas: SesionMedica[] = [];

  grupos.forEach(({ paciente, sesiones }) => {
    sesiones.forEach((sesion: SesionConEjercicio) => {
      const tieneObservacion =
        sesion.estado === 'Con observación' || sesion.errores >= 3;

      sesionesCargadas.push({
        ...sesion,
        pacienteNombre: paciente.nombre,
        pacienteIniciales: this.obtenerIniciales(paciente.nombre),
        fechaTexto: this.formatearFecha(sesion.fecha),
        estadoVisual: tieneObservacion ? 'alert' : 'good',
        etiqueta: tieneObservacion ? 'Con observación' : 'Completada',
      });
    });
  });

  this.sesiones = sesionesCargadas.sort((a, b) => {
    if (a.fecha === b.fecha) {
      return b.creadaEn.localeCompare(a.creadaEn);
    }

    return b.fecha.localeCompare(a.fecha);
  });
} catch (error) {
  console.error('No fue posible cargar las sesiones VR:', error);
  this.pacientes = [];
  this.sesiones = [];
}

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

private formatearFecha(fecha: string): string {
const fechaLimpia = fecha.slice(0, 10);
const [anio, mes, dia] = fechaLimpia.split('-').map(Number);

const meses = [
  'ene',
  'feb',
  'mar',
  'abr',
  'may',
  'jun',
  'jul',
  'ago',
  'sep',
  'oct',
  'nov',
  'dic',
];

if (!anio || !mes || !dia || !meses[mes - 1]) {
  return fecha;
}

return `${dia} ${meses[mes - 1]} ${anio}`;

}
}
