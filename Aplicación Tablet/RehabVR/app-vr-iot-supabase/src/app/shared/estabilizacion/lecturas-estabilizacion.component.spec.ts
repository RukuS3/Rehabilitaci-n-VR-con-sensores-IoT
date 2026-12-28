import { ComponentFixture, TestBed } from '@angular/core/testing';
import { LecturasEstabilizacionComponent } from './lecturas-estabilizacion.component';
import { RehabDataService } from '../../services/rehab-data.service';
import { EstabilizacionDataService } from '../../services/estabilizacion-data.service';
import { MuestraEstabilizacion } from './estabilizacion';

describe('Mediciones de estabilización en tablet', () => {
  let fixture: ComponentFixture<LecturasEstabilizacionComponent>;
  let component: LecturasEstabilizacionComponent;
  let registro: jasmine.Spy;
  let lecturas: jasmine.Spy;
  const muestra = (patch: Partial<MuestraEstabilizacion> = {}): MuestraEstabilizacion => ({
    id: 1, session_id: 'sesion', exercise_id: 'ejercicio', client_sample_id: 'muestra',
    acquisition_run_id: 'inicio', cycle_id: 'ciclo', sample_sequence: 1,
    recorded_at: '2026-11-26T16:00:00Z', received_at: '2026-11-26T16:00:01Z',
    sample_kind: 'periodic', protocol_phase: 'trabajo', series_index: 1, exercise_phase: 'Lifting',
    arm_side: 'left', angle_source: 'hand_tracking', simulated: false,
    arm_tracked: true, elevation_degrees: 0, support_tracked: true, posture_correct: true,
    head_drift_m: 0, face_lift_degrees: 0, reps_left: 0, reps_right: 0, ...patch,
  });
  beforeEach(async () => {
    registro = jasmine.createSpy().and.resolveTo({disponible: true, muestras: [], aviso: ''});
    lecturas = jasmine.createSpy().and.resolveTo([]);
    await TestBed.configureTestingModule({imports: [LecturasEstabilizacionComponent], providers: [
      {provide: EstabilizacionDataService, useValue: {obtenerRegistro: registro}},
      {provide: RehabDataService, useValue: {
        obtenerLecturasSesion: lecturas,
        obtenerSensoresEjercicio: async () => [{id: 'apoyo', nombre: 'Apoyo correcto', unidad: 'estado'}],
        obtenerEventosPostura: async () => ({disponible: true, eventos: [], aviso: ''}),
      }},
    ]}).compileComponents();
    fixture = TestBed.createComponent(LecturasEstabilizacionComponent);
    component = fixture.componentInstance;
    component.sesionId = 'sesion'; component.ejercicioId = 'ejercicio';
  });
  it('muestra cero grados real y separa brazos sin inventar mediciones', async () => {
    registro.and.resolveTo({disponible: true, muestras: [muestra()], aviso: ''});
    await component.cargar(); fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('svg').length).toBe(1);
    expect(fixture.nativeElement.textContent).toContain('0°');
    expect(fixture.nativeElement.textContent).toContain('Sin ángulos registrados');
    expect(fixture.nativeElement.textContent).toContain('Ángulo estimado por el visor');
  });
  it('no convierte la pérdida de seguimiento en cero ni en apoyo incorrecto', async () => {
    registro.and.resolveTo({disponible: true, muestras: [muestra({arm_tracked: false, elevation_degrees: null,
      support_tracked: false, posture_correct: null})], aviso: ''});
    await component.cargar(); fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('svg').length).toBe(0);
    expect(component.resumen.apoyoPorcentaje).toBeNull();
    expect(fixture.nativeElement.querySelector('tbody').textContent).toContain('Sin seguimiento');
  });
  it('descarta una respuesta antigua al cambiar de sesión durante la carga', async () => {
    let resolver!: (r: unknown) => void;
    registro.and.callFake((id: string) => id === 'sesion' ? new Promise(resolve => resolver = resolve)
      : Promise.resolve({disponible: true, muestras: [muestra({session_id: 'nueva', reps_left: 2})], aviso: ''}));
    const anterior = component.cargar();
    component.sesionId = 'nueva'; await component.cargar();
    resolver({disponible: true, muestras: [muestra({reps_left: 99})], aviso: ''}); await anterior;
    expect(component.registro.muestras[0].session_id).toBe('nueva');
    expect(component.resumen.repeticionesIzquierda).toBe(2);
  });
  it('muestra errores de acceso sin presentar resultados parciales', async () => {
    registro.and.rejectWith(new Error('No se pudo consultar la sesión'));
    await component.cargar(); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role="alert"]').textContent).toContain('No se pudo');
    expect(component.registro.muestras).toEqual([]);
  });
  it('distingue migración pendiente del registro lógico anterior y excluye otras sesiones', async () => {
    registro.and.resolveTo({disponible: false, muestras: [], aviso: 'Registro detallado aún no habilitado'});
    lecturas.and.resolveTo([
      {id: 1, sesionId: 'sesion', ejercicioId: 'ejercicio', sensorId: 'apoyo', unidad: 'estado', valor: 0, registradaEn: '2026-11-26T16:00:00Z'},
      {id: 2, sesionId: 'otra', ejercicioId: 'ejercicio', sensorId: 'apoyo', unidad: 'estado', valor: 1, registradaEn: '2026-11-26T16:00:00Z'},
    ]);
    await component.cargar(); fixture.detectChanges();
    expect(component.apoyoAnterior.puntos.length).toBe(1);
    expect(component.resumen.apoyoPorcentaje).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Registro detallado aún no habilitado');
    expect(fixture.nativeElement.textContent).toContain('No confirmado');
  });
  it('actualiza desde el botón y notifica al informe al terminar', async () => {
    await component.cargar(); fixture.detectChanges();
    const emit = spyOn(component.datosCargados, 'emit');
    registro.and.resolveTo({disponible: true, muestras: [muestra()], aviso: ''});
    fixture.nativeElement.querySelector('header button').click();
    await fixture.whenStable(); fixture.detectChanges();
    expect(registro).toHaveBeenCalledTimes(2);
    expect(emit.calls.mostRecent().args[0]?.estado).toBe('listo');
    expect(component.resumen.muestras).toBe(1);
  });
  it('muestra distancia del mismo ejercicio y excluye muestras de otra sesión o ejercicio', async () => {
    const fila = (id: number, valor: number, sesionId = 'sesion', ejercicioId = 'ejercicio') => ({
      id, valor, sesionId, ejercicioId, sensorId: 'ultra', unidad: 'cm', enRango: true,
      capturaValidada: true, registradaEn: `2026-11-26T16:00:0${id}Z`});
    lecturas.and.resolveTo([fila(1,20),fila(2,22),fila(3,999,'otra'),fila(4,888,'sesion','otro')]);
    await component.cargar(); fixture.detectChanges(); await fixture.whenStable(); fixture.detectChanges();
    expect(lecturas).toHaveBeenCalledWith('sesion', true);
    expect(component.distancia?.lecturas.length).toBe(2);
    expect(component.distancia?.sensorId).toBe('ultra');
    expect(fixture.nativeElement.textContent).toContain('Distancia del sensor ultrasónico');
    expect(fixture.nativeElement.textContent).not.toContain('999');
    expect(fixture.nativeElement.textContent).not.toContain('888');
  });
  it('representa distancias sin rango como mediciones sin evaluar', async () => {
    lecturas.and.resolveTo([{id:1,valor:22,sesionId:'sesion',ejercicioId:'ejercicio',sensorId:'ultra',unidad:'cm',enRango:null,capturaValidada:true,registradaEn:'2026-11-26T16:00:01Z'}]);
    await component.cargar(); fixture.detectChanges(); await fixture.whenStable(); fixture.detectChanges();
    expect(component.distancia?.lecturas[0].enRango).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('sin evaluación de rango');
    expect(fixture.nativeElement.textContent).toContain('22 cm');
  });
  it('no incorpora al PDF un evento de distancia de otra sesión', () => {
    component.recibirDistancia({sesionId:'otra',ejercicioId:'ejercicio',estado:'listo',lecturas:[],sensorId:'',nombre:'',registroPostura:{disponible:true,eventos:[],aviso:''}});
    expect(component.distancia).toBeUndefined();
  });
});
