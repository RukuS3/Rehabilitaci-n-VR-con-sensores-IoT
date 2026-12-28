import { EstadoCargaComponent } from '../../shared/estado-carga/estado-carga.component';
import { saludo } from '../../shared/saludo';
import { Component, OnInit } from '@angular/core';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import {
  IonContent,
  IonHeader,
  IonIcon,
  IonItem,
  IonList,
  IonMenu,
  IonMenuButton,
  IonMenuToggle,
  IonToolbar,
  MenuController,
  NavController,
} from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import {
  addCircleOutline,
  analyticsOutline,
  barbellOutline,
  homeOutline,
  logOutOutline,
  medkitOutline,
  peopleOutline,
} from 'ionicons/icons';

import { NavMedicoComponent } from '../../shared/nav-medico/nav-medico.component';
import { AuthService, PerfilUsuario } from '../../services/auth.service';
import {
  Paciente,
  RehabDataService,
  SesionConEjercicio,
} from '../../services/rehab-data.service';

interface PuntoRom {
  id: string;
  label: string;
  rom: number;
  altura: number;
}

type EstadoPaciente = 'good' | 'medium' | 'alert';

interface PacienteReciente {
  id: string;
  iniciales: string;
  nombre: string;
  detalle: string;
  ultimaSesionTexto: string;
  estado: EstadoPaciente;
  etiqueta: string;
  sesionesRealizadas: number;
  fechaOrden: string;
}

interface AlertaDashboard {
  id: string;
  pacienteId: string;
  iniciales: string;
  paciente: string;
  titulo: string;
  descripcion: string;
  fechaTexto: string;
  fechaOrden: string;
  tipo: 'medium' | 'alert';
}

@Component({
  selector: 'app-home-medico',
  standalone: true,
  templateUrl: './home-medico.page.html',
  styleUrls: ['./home-medico.page.scss'],
  imports: [EstadoCargaComponent, 
    IonContent,
    IonMenu,
    IonHeader,
    IonToolbar,
    IonList,
    IonItem,
    IonMenuButton,
    IonMenuToggle,
    IonIcon,
    RouterLink,
    RouterLinkActive,
    NavMedicoComponent,
  ],
})
export class HomeMedicoPage implements OnInit {
  cargando = true;
  errorCarga = '';
  private cargaEnCurso = false;
  recargar(): void { void this.cargarDashboard(); }

  private readonly metaRom = 180;
  private sesionesPorPaciente = new Map<string, SesionConEjercicio[]>();

  pacientes: Paciente[] = [];
  sesionesTotales: SesionConEjercicio[] = [];
  pacientesRecientes: PacienteReciente[] = [];
  alertasRecientes: AlertaDashboard[] = [];
  puntosRom: PuntoRom[] = [];
  pacienteDestacado?: PacienteReciente;
  medico: PerfilUsuario | null = null;
  cerrandoSesion = false;
  errorCierre = '';

  constructor(
    private rehabDataService: RehabDataService,
    private authService: AuthService,
    private router: Router,
    private menu: MenuController,
    private nav: NavController
  ) {
    addIcons({
      homeOutline,
      peopleOutline,
      barbellOutline,
      addCircleOutline,
      analyticsOutline,
      medkitOutline,
      logOutOutline,
    });
  }

  ngOnInit(): void {}

  ionViewWillEnter(): void {
    void this.cargarDashboard();
  }

  async cerrarSesion(): Promise<void> {
    if (this.cerrandoSesion) return;
    this.cerrandoSesion = true;
    this.errorCierre = '';
    try {
      await this.authService.cerrarSesion();
      await this.menu.close('doctor-menu');
      await this.nav.navigateRoot('/home', { replaceUrl: true, animated: false });
    } catch (error) {
      this.errorCierre = error instanceof Error ? error.message : 'No fue posible cerrar sesión. Inténtalo nuevamente.';
    } finally {
      this.cerrandoSesion = false;
    }
  }

  get pacientesActivos(): number {
    return this.pacientes.length;
  }

  get saludoMedico(): string {
    return saludo(this.medico?.fullName, this.medico?.genero, this.medico?.role === 'kinesiologo');
  }

  get sesionesRealizadas(): number {
    return this.sesionesTotales.length;
  }

  get romPromedio(): number {
    return this.calcularPromedio('rom');
  }

  get precisionPromedio(): number {
    return this.calcularPromedio('precision');
  }

  get cantidadAlertas(): number {
    return this.alertasRecientes.length;
  }

  get tituloGrafico(): string {
    return this.pacienteDestacado
      ? `Evolución de ${this.pacienteDestacado.nombre}`
      : 'Evolución del paciente';
  }

  private async cargarDashboard(): Promise<void> {
    if (this.cargaEnCurso) return;
    this.cargaEnCurso = true; this.cargando = true; this.errorCarga = '';
    try {

    try {
      /*
       * Forzamos una lectura fresca de profiles para que el Home
       * reciba genero aunque el usuario hubiese iniciado sesión
       * antes de agregar ese campo a Supabase.
       */
      const perfilActual =
        await this.authService.obtenerPerfilActual(true);

      this.medico =
        perfilActual && ['kinesiologo', 'admin'].includes(perfilActual.role)
          ? perfilActual
          : null;

      this.pacientes =
        await this.rehabDataService.obtenerPacientes();

      const resultados = await Promise.all(
        this.pacientes.map(async (paciente) => ({
          paciente,
          sesiones: await this.rehabDataService.obtenerSesionesPaciente(paciente.id),
        }))
      );

      this.sesionesPorPaciente.clear();
      this.sesionesTotales = [];

      const resumenes = resultados.map(({ paciente, sesiones }) => {
        this.sesionesPorPaciente.set(paciente.id, sesiones);
        this.sesionesTotales.push(...sesiones);
        return this.crearResumenPaciente(paciente, sesiones);
      });

      this.pacientesRecientes = [...resumenes]
        .sort((a, b) => {
          if (a.fechaOrden === b.fechaOrden) {
            return b.sesionesRealizadas - a.sesionesRealizadas;
          }
          return b.fechaOrden.localeCompare(a.fechaOrden);
        })
        .slice(0, 3);

      this.pacienteDestacado = [...resumenes].sort((a, b) => {
        if (a.sesionesRealizadas === b.sesionesRealizadas) {
          return b.fechaOrden.localeCompare(a.fechaOrden);
        }
        return b.sesionesRealizadas - a.sesionesRealizadas;
      })[0];

      this.alertasRecientes = this.crearAlertasRecientes();
      this.actualizarGrafico();
    } catch (error) {
      this.errorCarga = error instanceof Error ? error.message : 'No se pudo cargar la información. Inténtalo de nuevo.';
      console.error('No fue posible cargar el dashboard médico:', error);
      this.pacientes = [];
      this.sesionesTotales = [];
      this.pacientesRecientes = [];
      this.alertasRecientes = [];
      this.puntosRom = [];
      this.pacienteDestacado = undefined;
      this.medico = null;
    }
  
    } finally { this.cargaEnCurso = false; this.cargando = false; }
}

  private actualizarGrafico(): void {
    if (!this.pacienteDestacado) {
      this.puntosRom = [];
      return;
    }

    const sesiones = [
      ...(this.sesionesPorPaciente.get(this.pacienteDestacado.id) ?? []),
    ]
      .slice(0, 5)
      .reverse();

    this.puntosRom = sesiones.map((sesion, indice) => ({
      id: sesion.id,
      label: `S${indice + 1}`,
      rom: sesion.rom,
      altura: Math.min(
        100,
        Math.max(14, Math.round((sesion.rom / this.metaRom) * 100))
      ),
    }));
  }

  private crearResumenPaciente(
    paciente: Paciente,
    sesiones: SesionConEjercicio[]
  ): PacienteReciente {
    const ultimaSesion = sesiones[0];

    if (!ultimaSesion) {
      return {
        id: paciente.id,
        iniciales: this.obtenerIniciales(paciente.nombre),
        nombre: paciente.nombre,
        detalle: 'Sin sesiones VR registradas',
        ultimaSesionTexto: 'Pendiente de iniciar rutina',
        estado: 'medium',
        etiqueta: 'Pendiente',
        sesionesRealizadas: 0,
        fechaOrden: '',
      };
    }

    let estado: EstadoPaciente = 'medium';
    let etiqueta = 'En seguimiento';

    if (ultimaSesion.errores >= 3) {
      estado = 'alert';
      etiqueta = 'Alerta';
    } else if (ultimaSesion.precision >= 85 && ultimaSesion.simetria >= 85) {
      estado = 'good';
      etiqueta = 'Bueno';
    }

    return {
      id: paciente.id,
      iniciales: this.obtenerIniciales(paciente.nombre),
      nombre: paciente.nombre,
      detalle: `${ultimaSesion.ejercicio.nombre} · ${ultimaSesion.rom}° ROM`,
      ultimaSesionTexto: this.obtenerTextoUltimaSesion(ultimaSesion.fecha),
      estado,
      etiqueta,
      sesionesRealizadas: sesiones.length,
      fechaOrden: ultimaSesion.fecha,
    };
  }

  private crearAlertasRecientes(): AlertaDashboard[] {
    const alertas: AlertaDashboard[] = [];

    this.pacientes.forEach((paciente) => {
      const ultimaSesion = (this.sesionesPorPaciente.get(paciente.id) ?? [])[0];
      if (!ultimaSesion) return;

      let titulo = '';
      let descripcion = '';
      let tipo: 'medium' | 'alert' = 'medium';

      if (ultimaSesion.errores >= 3) {
        titulo = 'Compensaciones detectadas';
        descripcion = `${ultimaSesion.ejercicio.nombre} registró ${ultimaSesion.errores} errores en su última sesión.`;
        tipo = 'alert';
      } else if (ultimaSesion.precision < 75) {
        titulo = 'Precisión bajo el objetivo';
        descripcion = `${paciente.nombre} alcanzó ${ultimaSesion.precision}% de precisión. Se recomienda revisar la ejecución del movimiento.`;
      } else if (ultimaSesion.simetria < 85) {
        titulo = 'Simetría corporal baja';
        descripcion = `${paciente.nombre} registró ${ultimaSesion.simetria}% de simetría. Se recomienda reforzar el control bilateral.`;
      } else {
        return;
      }

      alertas.push({
        id: ultimaSesion.id,
        pacienteId: paciente.id,
        iniciales: this.obtenerIniciales(paciente.nombre),
        paciente: paciente.nombre,
        titulo,
        descripcion,
        fechaTexto: this.obtenerTextoUltimaSesion(ultimaSesion.fecha),
        fechaOrden: ultimaSesion.fecha,
        tipo,
      });
    });

    return alertas
      .sort((a, b) => b.fechaOrden.localeCompare(a.fechaOrden))
      .slice(0, 3);
  }

  private calcularPromedio(metrica: 'rom' | 'precision'): number {
    if (this.sesionesTotales.length === 0) return 0;

    const total = this.sesionesTotales.reduce(
      (acumulado, sesion) => acumulado + sesion[metrica],
      0
    );

    return Math.round(total / this.sesionesTotales.length);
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
      Math.floor((hoy.getTime() - fechaSesion.getTime()) / (1000 * 60 * 60 * 24))
    );

    if (diferencia === 0) return 'Hoy';
    if (diferencia === 1) return 'Ayer';
    return `Hace ${diferencia} días`;
  }
}
