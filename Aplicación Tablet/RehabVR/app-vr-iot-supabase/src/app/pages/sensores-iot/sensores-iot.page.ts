import { HistorialDistanciaComponent } from '../../shared/lecturas-distancia/historial-distancia.component';
import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { IonContent } from '@ionic/angular/standalone';

import { NavMedicoComponent } from '../../shared/nav-medico/nav-medico.component';
import {
  LecturaSensorIoT,
  Paciente,
  RehabDataService,
  SesionConEjercicio,
} from '../../services/rehab-data.service';

type EstadoSensor = 'connected' | 'warning' | 'offline';
type FiltroSensor = 'Todos' | 'Con datos' | 'Alertas' | 'Sin datos';

interface SensorPaciente {
  pacienteId: string;
  iniciales: string;
  pacienteNombre: string;
  nombreSensor: string;
  estado: EstadoSensor;
  etiqueta: string;
  lecturas: number;
  ultimaSincronizacion: string;
  rom: string;
  precision: string;
  simetria: string;
  mensaje: string;
}

@Component({
  selector: 'app-sensores-iot',
  templateUrl: './sensores-iot.page.html',
  styleUrls: ['./sensores-iot.page.scss'],
  imports: [HistorialDistanciaComponent, IonContent, RouterLink, FormsModule, NavMedicoComponent],
})
export class SensoresIotPage implements OnInit {
  sensores: SensorPaciente[] = [];

  pacienteLecturas = '';
  revisionDatos = 0;
  textoBusqueda = '';
  filtroSeleccionado: FiltroSensor = 'Todos';

  constructor(private rehabDataService: RehabDataService) {}

  ngOnInit(): void {
    void this.cargarSensores();
  }

  ionViewWillEnter(): void {
    this.revisionDatos++;
    void this.cargarSensores();
  }

  get sensoresFiltrados(): SensorPaciente[] {
    const texto = this.textoBusqueda.trim().toLowerCase();

    return this.sensores.filter((sensor) => {
      const coincideBusqueda =
        !texto ||
        sensor.pacienteNombre.toLowerCase().includes(texto) ||
        sensor.nombreSensor.toLowerCase().includes(texto);

      const coincideFiltro =
        this.filtroSeleccionado === 'Todos' ||
        (this.filtroSeleccionado === 'Con datos' && sensor.estado === 'connected') ||
        (this.filtroSeleccionado === 'Alertas' && sensor.estado === 'warning') ||
        (this.filtroSeleccionado === 'Sin datos' && sensor.estado === 'offline');

      return coincideBusqueda && coincideFiltro;
    });
  }

  get totalConectados(): number {
    return this.sensores.filter((sensor) => sensor.estado === 'connected').length;
  }

  get totalAlertas(): number {
    return this.sensores.filter((sensor) => sensor.estado === 'warning').length;
  }

  get totalSinConexion(): number {
    return this.sensores.filter((sensor) => sensor.estado === 'offline').length;
  }

  get hayFiltrosActivos(): boolean {
    return (
      this.textoBusqueda.trim().length > 0 ||
      this.filtroSeleccionado !== 'Todos'
    );
  }

  seleccionarFiltro(filtro: FiltroSensor): void {
    this.filtroSeleccionado = filtro;
  }

  limpiarFiltros(): void {
    this.textoBusqueda = '';
    this.filtroSeleccionado = 'Todos';
  }

  private async cargarSensores(): Promise<void> {
    try {
      const pacientes = await this.rehabDataService.obtenerPacientes();

      this.sensores = await Promise.all(
        pacientes.map(async (paciente: Paciente) => {
          const sesiones = await this.rehabDataService.obtenerSesionesPaciente(
            paciente.id
          );
          const ultimaSesion = sesiones[0];
          const lecturas = ultimaSesion
            ? await this.rehabDataService.obtenerLecturasSesion(ultimaSesion.id)
            : [];

          return this.crearSensorPaciente(paciente, sesiones, lecturas);
        })
      );
    } catch (error) {
      console.error('No fue posible cargar los datos IoT/VR:', error);
      this.sensores = [];
    }
  }

  private crearSensorPaciente(
    paciente: Paciente,
    sesiones: SesionConEjercicio[],
    lecturas: LecturaSensorIoT[]
  ): SensorPaciente {
    const ultimaSesion = sesiones[0];

    if (!ultimaSesion || lecturas.length === 0) {
      return {
        pacienteId: paciente.id,
        iniciales: this.obtenerIniciales(paciente.nombre),
        pacienteNombre: paciente.nombre,
        nombreSensor: 'IoT / VR',
        estado: 'offline',
        etiqueta: 'Sin datos',
        lecturas: 0,
        ultimaSincronizacion: ultimaSesion
          ? 'La última sesión no tiene lecturas IoT/VR'
          : 'Sin sesiones registradas',
        rom: ultimaSesion ? `${ultimaSesion.rom}°` : '--',
        precision: ultimaSesion ? `${ultimaSesion.precision}%` : '--',
        simetria: ultimaSesion ? `${ultimaSesion.simetria}%` : '--',
        mensaje:
          'Aún no se han recibido lecturas de sensores para la última sesión.',
      };
    }

    const fueraDeRango = lecturas.some((lectura) => lectura.enRango === false);
    const sinEvaluacion = lecturas.filter(l => l.unidad === 'cm' && l.enRango == null).length;
    const requiereRevision =
      fueraDeRango ||
      ultimaSesion.estado === 'Con observación' ||
      ultimaSesion.errores >= 3 ||
      ultimaSesion.precision < 75 ||
      ultimaSesion.simetria < 85;

    const estado: EstadoSensor = requiereRevision ? 'warning' : 'connected';
    const ultimaLectura = lecturas[0];

    return {
      pacienteId: paciente.id,
      iniciales: this.obtenerIniciales(paciente.nombre),
      pacienteNombre: paciente.nombre,
      nombreSensor: 'IoT / VR',
      estado,
      etiqueta: requiereRevision ? 'Revisar datos' : 'Datos recibidos',
      lecturas: lecturas.length,
      ultimaSincronizacion: this.formatearFechaHora(ultimaLectura.registradaEn),
      rom: `${ultimaSesion.rom}°`,
      precision: `${ultimaSesion.precision}%`,
      simetria: `${ultimaSesion.simetria}%`,
      mensaje: requiereRevision
        ? fueraDeRango
          ? 'La última sesión contiene una o más lecturas fuera del rango configurado.'
          : this.obtenerMensajeAlerta(ultimaSesion)
        : sinEvaluacion > 0
          ? `Datos recibidos. ${sinEvaluacion} lecturas de distancia sin evaluación de rango; no se clasifican como correctas o incorrectas.`
          : 'Las lecturas IoT/VR de la última sesión fueron recibidas correctamente.',
    };
  }

  private obtenerMensajeAlerta(sesion: SesionConEjercicio): string {
    if (sesion.errores >= 3) {
      return `Se detectaron ${sesion.errores} compensaciones durante la última sesión.`;
    }

    if (sesion.precision < 75) {
      return `La precisión fue de ${sesion.precision}%. Se recomienda revisar la ejecución.`;
    }

    return `La simetría fue de ${sesion.simetria}%. Se recomienda reforzar el control bilateral.`;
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

  private formatearFechaHora(fecha: string): string {
    const valor = new Date(fecha);
    if (Number.isNaN(valor.getTime())) return fecha;

    return valor.toLocaleString('es-CL', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
}
