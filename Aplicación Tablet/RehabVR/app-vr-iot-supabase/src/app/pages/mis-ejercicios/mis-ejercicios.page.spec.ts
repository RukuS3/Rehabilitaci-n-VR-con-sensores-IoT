import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ModalController } from '@ionic/angular/standalone';
import { MisEjerciciosPage } from './mis-ejercicios.page';
import { RehabDataService } from '../../services/rehab-data.service';
import { obtenerPasosInstrucciones, PASOS_ELEVACION_FRONTAL } from '../../shared/instrucciones-ejercicio/guias-ejercicio';
import { esSesionElevacion } from '../../shared/elevacion-frontal/elevacion-frontal';

describe('Instrucciones desde el ejercicio 3 con nombre anterior', () => {
 let fixture: ComponentFixture<MisEjerciciosPage>;
 let crear: jasmine.Spy;
 let asignacion: any;
 beforeEach(async () => {
  asignacion = {id:'asignacion-original', ejercicio:{nombre:'Rotación externa - Manguito rotador',descripcion:'Con banda elástica',indicaciones:'Ponte junto a la banda elástica',series:2,repeticiones:8,duracion:20,descanso:30},observacion:'',sesionesCompletadas:0,sesionesAsignadas:5,estado:'Activo',fechaInicio:'2026-11-28'};
  crear=jasmine.createSpy('create').and.resolveTo({present:async()=>{},onDidDismiss:async()=>{}});
  await TestBed.configureTestingModule({imports:[MisEjerciciosPage],providers:[provideRouter([]),{provide:RehabDataService,useValue:{obtenerAsignacionesPaciente:async()=>[asignacion]}},{provide:ModalController,useValue:{create:crear}}]}).compileComponents();
  fixture=TestBed.createComponent(MisEjerciciosPage);
  fixture.componentInstance.ionViewWillEnter(); fixture.detectChanges(); await fixture.whenStable(); fixture.detectChanges();
 });
 it('el botón de la tarjeta existente envía el ejercicio original a la guía de los tres videos nuevos',async()=>{
  expect(fixture.nativeElement.textContent).toContain('Rotación externa - Manguito rotador');
  expect(fixture.nativeElement.textContent).not.toContain('banda elástica');
  fixture.nativeElement.querySelector('.instructions-button').click();await fixture.whenStable();
  const ejercicio=crear.calls.mostRecent().args[0].componentProps.ejercicio;
  expect(ejercicio.id).toBe('asignacion-original');
  expect(obtenerPasosInstrucciones(ejercicio.nombre, ejercicio.guiaInstrucciones)).toBe(PASOS_ELEVACION_FRONTAL);
  expect(ejercicio.indicaciones).toContain('hacia adelante');
  expect(esSesionElevacion({ejercicio:ejercicio.nombre,registroElevacion:false} as any)).toBeFalse(); // No reclasificar mediciones históricas.
 });
 it('conserva una observación específica del kinesiólogo',async()=>{
  asignacion.observacion='Realizar únicamente el lado indicado en consulta.';
  fixture.componentInstance.recargar();await fixture.whenStable();fixture.detectChanges();
  expect(fixture.componentInstance.ejercicios[0].indicaciones).toBe(asignacion.observacion);
 });
 it('mantiene los videos del tercero al renombrarlo',async()=>{
  asignacion.ejercicio.nombre='Elevación Escapular';
  asignacion.ejercicio.guiaInstrucciones='elevacion_frontal';
  fixture.componentInstance.recargar();await fixture.whenStable();fixture.detectChanges();
  fixture.nativeElement.querySelector('.instructions-button').click();await fixture.whenStable();
  const e=crear.calls.mostRecent().args[0].componentProps.ejercicio;
  expect(e.nombre).toBe('Elevación Escapular');
  expect(e.guiaInstrucciones).toBe('elevacion_frontal');
  expect(obtenerPasosInstrucciones(e.nombre,e.guiaInstrucciones)).toBe(PASOS_ELEVACION_FRONTAL);
 });

});
