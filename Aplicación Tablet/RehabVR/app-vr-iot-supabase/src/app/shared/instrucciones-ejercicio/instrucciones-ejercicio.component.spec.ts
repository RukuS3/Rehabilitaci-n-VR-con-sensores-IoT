import { TestBed, ComponentFixture } from '@angular/core/testing';
import { ModalController } from '@ionic/angular/standalone';
import { InstruccionesEjercicioComponent } from './instrucciones-ejercicio.component';
import { tieneGuiaEscapular, obtenerPasosInstrucciones, PASOS_ESTABILIZACION, PASOS_ELEVACION_FRONTAL } from './guias-ejercicio';

describe('Guía de instrucciones', () => {
  let fixture: ComponentFixture<InstruccionesEjercicioComponent>;
  let component: InstruccionesEjercicioComponent;
  let dismiss: jasmine.Spy;
  beforeEach(async () => {
    dismiss = jasmine.createSpy().and.resolveTo(true);
    await TestBed.configureTestingModule({imports: [InstruccionesEjercicioComponent], providers: [{provide: ModalController, useValue: {dismiss}}]}).compileComponents();
    fixture = TestBed.createComponent(InstruccionesEjercicioComponent);
    component = fixture.componentInstance;
    component.ejercicio = {nombre: 'Protracción y Retracción escapular', descripcion: 'Ejercicio asignado', indicaciones: 'Indicación personalizada', series: 2, repeticiones: 8, duracion: 20, descanso: 30};
    fixture.detectChanges();
  });
  it('abre con sensores, controles nativos y sin reproducción automática', () => {
    const video: HTMLVideoElement = fixture.nativeElement.querySelector('video');
    expect(video.getAttribute('src')).toContain('sensores.mp4');
    expect(video.controls).toBeTrue(); expect(video.autoplay).toBeFalse();
    expect(fixture.nativeElement.textContent).toContain('Indicación personalizada');
  });
  it('pausa el video anterior al pasar a la postura', () => {
    const video = fixture.nativeElement.querySelector('video');
    const pause = spyOn(video, 'pause');
    component.seleccionarPaso(1); fixture.detectChanges();
    expect(pause).toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('video').getAttribute('src')).toContain('postura.mp4');
    component.seleccionarPaso(2); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('video').getAttribute('src')).toContain('movimiento.mp4');
  });
  it('pausa al cerrar y descarta la ventana', async () => {
    const pause = spyOn(fixture.nativeElement.querySelector('video'), 'pause');
    fixture.nativeElement.querySelector('button[aria-label="Cerrar instrucciones"]').click();
    await fixture.whenStable(); expect(pause).toHaveBeenCalled(); expect(dismiss).toHaveBeenCalled();
  });
  it('muestra una alternativa y permite reintentar si falla el archivo', () => {
    const video = fixture.nativeElement.querySelector('video');
    video.dispatchEvent(new Event('error')); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role="alert"]').textContent).toContain('No fue posible');
    const load = spyOn(video, 'load'); component.reintentar();
    expect(load).toHaveBeenCalled(); expect(component.errorVideo).toBeFalse();
  });
  it('no muestra esta demostración para ejercicios diferentes', () => {
    component.ejercicio = {...component.ejercicio, nombre: 'Flexión de rodilla'}; fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('video')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Indicación personalizada');
  });
  it('tolera acentos y mayúsculas sin asociar otros movimientos escapulares', () => {
    expect(tieneGuiaEscapular('RETRACCIÓN ESCAPULAR')).toBeTrue();
    expect(tieneGuiaEscapular('protraccion escapular')).toBeTrue();
    expect(tieneGuiaEscapular('Elevación escapular')).toBeFalse();
    expect(tieneGuiaEscapular('Retracción cervical')).toBeFalse();
  });
  it('detiene el video cuando se destruye la ventana y limita los pasos', () => {
    const pause = spyOn(fixture.nativeElement.querySelector('video'), 'pause');
    component.seleccionarPaso(-1); expect(component.paso).toBe(0);
    component.seleccionarPaso(99); expect(component.paso).toBe(0);
    component.ngOnDestroy(); expect(pause).toHaveBeenCalled();
  });
  it('no precarga ni inicia decodificación al abrir la guía', () => {
    const video: HTMLVideoElement = fixture.nativeElement.querySelector('video');
    expect(video.preload).toBe('none'); expect(video.muted).toBeTrue();
  });
  it('descarga el archivo anterior antes de cambiar de paso', () => {
    const video: HTMLVideoElement = fixture.nativeElement.querySelector('video');
    const load = spyOn(video, 'load');
    component.seleccionarPaso(1);
    expect(video.hasAttribute('src')).toBeFalse(); expect(load).toHaveBeenCalledTimes(1);
    fixture.detectChanges();
    video.dispatchEvent(new Event('error'));
    expect(component.errorVideo).toBeFalse();
  });
  it('libera al salir del modal por cualquier vía y es idempotente', () => {
    const video: HTMLVideoElement = fixture.nativeElement.querySelector('video');
    const load = spyOn(video, 'load');
    component.ionViewWillLeave(); component.ngOnDestroy();
    expect(video.hasAttribute('src')).toBeFalse(); expect(load).toHaveBeenCalledTimes(1);
  });
  it('tolera cambios repetidos conservando solo un reproductor con fuente', () => {
    for (let i = 0; i < 30; i++) {
      const anterior: HTMLVideoElement = fixture.nativeElement.querySelector('video');
      component.seleccionarPaso((component.paso + 1) % 3); fixture.detectChanges();
      expect(anterior.hasAttribute('src')).toBeFalse();
      expect(fixture.nativeElement.querySelectorAll('video[src]').length).toBe(1);
    }
  });
  it('cierra una sola vez ante pulsaciones repetidas', async () => {
    await Promise.all([component.cerrar(), component.cerrar()]);
    expect(dismiss).toHaveBeenCalledTimes(1);
    expect(fixture.nativeElement.querySelector('video').hasAttribute('src')).toBeFalse();
  });

  it('reconoce los nombres de las guías nuevas con acentos, espacios y signos', () => {
    expect(obtenerPasosInstrucciones('  ESTABILIZACIÓN  ESCAPULAR ')).toBe(PASOS_ESTABILIZACION);
    for (const nombre of ['Rotación externa - manguito rotador', 'ROTACIÓN EXTERNA / MANGUITO ROTADOR', 'Rotacion externa de hombro', 'Rotación externa', 'Manguito rotador', 'Elevación Escapular']) {
      expect(obtenerPasosInstrucciones(nombre)).toBe(PASOS_ELEVACION_FRONTAL);
    }
    for (const nombre of ['Rotación interna de hombro', 'Rotación externa de cadera', 'Estabilización lumbar']) {
      expect(obtenerPasosInstrucciones(nombre)).toEqual([]);
    }
  });

  for (const [nombre, carpeta] of [
    ['Estabilización escapular', 'estabilizacion-escapular'],
    ['Rotación externa - Manguito rotador', 'elevacion-frontal'],
    ['Elevación frontal de brazo', 'elevacion-frontal'],
    ['Elevación Escapular', 'elevacion-frontal'],
  ]) {
    it(`muestra en orden los tres videos de ${nombre} y libera los anteriores`, async () => {
      component.ejercicio = {...component.ejercicio, nombre}; fixture.detectChanges();
      for (let paso = 0; paso < 3; paso++) {
        const anterior: HTMLVideoElement = fixture.nativeElement.querySelector('video');
        component.seleccionarPaso(paso); fixture.detectChanges();
        const video: HTMLVideoElement = fixture.nativeElement.querySelector('video');
        expect(video.getAttribute('src')).toBe(`assets/videos/${carpeta}/paso-${paso + 1}.mp4`);
        expect(video.getAttribute('poster')).toBe(`assets/videos/${carpeta}/paso-${paso + 1}.jpg`);
        expect(video.preload).toBe('none'); expect(video.autoplay).toBeFalse();
        expect(fixture.nativeElement.querySelectorAll('video[src]').length).toBe(1);
        expect(fixture.nativeElement.textContent).toContain('Indicación personalizada');
        expect(fixture.nativeElement.textContent).toContain('Audio opcional');
        if (paso > 0) expect(anterior.hasAttribute('src')).toBeFalse();
      }
      const ultimo = fixture.nativeElement.querySelector('video');
      await component.cerrar(); expect(ultimo.hasAttribute('src')).toBeFalse();
      expect(dismiss).toHaveBeenCalledTimes(1);
    });
  }

  it('navega desde los botones de la guía y vuelve al ejercicio al terminar', async () => {
    component.ejercicio = {...component.ejercicio, nombre: 'Estabilización escapular'}; fixture.detectChanges();
    const boton = (texto: string): HTMLButtonElement => [...fixture.nativeElement.querySelectorAll('button')]
      .find((element: any) => element.textContent.includes(texto));
    expect(boton('Anterior').disabled).toBeTrue();
    boton('Siguiente paso').click(); fixture.detectChanges(); expect(component.paso).toBe(1);
    boton('Anterior').click(); fixture.detectChanges(); expect(component.paso).toBe(0);
    fixture.nativeElement.querySelectorAll('.steps button')[2].click(); fixture.detectChanges();
    expect(component.paso).toBe(2);
    boton('Volver al ejercicio').click(); await fixture.whenStable();
    expect(dismiss).toHaveBeenCalledTimes(1);
  });

  it('conserva la guía de estabilización por ID aunque cambie el título', () => {
    component.ejercicio = {...component.ejercicio, nombre:'Mi rutina renombrada', guiaInstrucciones:'estabilizacion'};
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('video').getAttribute('src')).toContain('estabilizacion-escapular/paso-1.mp4');
    expect(component.soloVr).toBeFalse();
  });
  it('el UUID del ejercicio 1 tiene prioridad sobre un nombre de otra guía', () => {
    component.ejercicio = {...component.ejercicio, nombre:'Elevación Escapular', guiaInstrucciones:'protraccion'};
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('video').getAttribute('src')).toContain('escapular/sensores.mp4');
    expect(component.soloVr).toBeFalse();
  });

});
