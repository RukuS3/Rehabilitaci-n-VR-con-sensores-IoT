import { ElevacionDataService } from '../../services/elevacion-data.service';
import { TestBed } from '@angular/core/testing';
import { ModalController } from '@ionic/angular/standalone';
import { esElevacionFrontal, esSesionElevacion } from './elevacion-frontal';
import { HistorialDistanciaComponent } from '../lecturas-distancia/historial-distancia.component';
import { InstruccionesEjercicioComponent } from '../instrucciones-ejercicio/instrucciones-ejercicio.component';
import { RehabDataService } from '../../services/rehab-data.service';
import { ReportesPage } from '../../pages/reportes/reportes.page';

describe('Elevación frontal exclusivamente VR', () => {
 const sesion={id:'frontal-session',ejercicioId:'frontal-exercise',ejercicio:'Elevación frontal de brazo',iniciadaEn:'2026-11-27T12:00:00Z',estado:'completada'};
 it('reconoce solo el ejercicio nuevo, sin confundir rotación o estabilización', () => {
  expect(esElevacionFrontal(' ELEVACIÓN FRONTAL DE BRAZO ')).toBeTrue();
  expect(esElevacionFrontal('Elevación Escapular')).toBeTrue();
  expect(esSesionElevacion({...sesion,ejercicio:'Elevación Escapular',registroElevacion:false})).toBeFalse();
  for(const n of ['Rotación externa - Manguito rotador','Estabilización escapular','Elevación lateral de brazo']) expect(esElevacionFrontal(n)).toBeFalse();
 });
 it('explica brazo hacia adelante, pulgar arriba y solo VR sin usar videos de banda', async () => {
  await TestBed.configureTestingModule({imports:[InstruccionesEjercicioComponent],providers:[{provide:ModalController,useValue:{dismiss:async()=>true}}]}).compileComponents();
  const f=TestBed.createComponent(InstruccionesEjercicioComponent);
  f.componentRef.setInput('ejercicio',{nombre:sesion.ejercicio,descripcion:'',indicaciones:'Pauta de prueba',series:1,repeticiones:5,duracion:10,descanso:5});
  f.detectChanges();await f.whenStable();
  expect(f.nativeElement.querySelector('video').getAttribute('src')).toBe('assets/videos/elevacion-frontal/paso-1.mp4');
  const text=f.nativeElement.textContent;
  expect(text).toContain('hacia adelante');expect(text).toContain('pulgar hacia arriba');expect(text).toContain('sin sensor externo');
  expect(text).not.toContain('Banda y sensores');
 });
 it('el historial no crea ni consulta el gráfico ultrasónico de otra sesión', async () => {
  const data={obtenerSesionesParaLecturas:async()=>[sesion],obtenerLecturasSesion:jasmine.createSpy('distancias'),obtenerSensoresEjercicio:jasmine.createSpy('sensores')};
  await TestBed.configureTestingModule({imports:[HistorialDistanciaComponent],providers:[{provide:RehabDataService,useValue:data},{provide:ElevacionDataService,useValue:{obtenerRegistro:async()=>({disponible:true,muestras:[],aviso:''})}}]}).compileComponents();
  const f=TestBed.createComponent(HistorialDistanciaComponent);f.detectChanges();await f.whenStable();f.detectChanges();
  expect(f.nativeElement.querySelector('app-elevacion-frontal')).not.toBeNull();
  expect(f.nativeElement.querySelector('app-lecturas-distancia')).toBeNull();
  expect(data.obtenerLecturasSesion).not.toHaveBeenCalled();expect(data.obtenerSensoresEjercicio).not.toHaveBeenCalled();
 });
 it('reportes no consulta distancias ni ofrece un PDF de datos inexistentes', async () => {
  const data={obtenerLecturasSesion:jasmine.createSpy('distancias'),obtenerSensoresEjercicio:jasmine.createSpy('sensores')};
  const p=new ReportesPage(data as any,{} as any,{} as any,{} as any,{obtenerRegistro:async()=>({disponible:true,muestras:[],aviso:''})} as any);
  p.sesiones=[sesion];p.sesionId=sesion.id;p.ejercicioSeleccionado=sesion.ejercicioId;
  p.asignaciones=[{ejercicioId:sesion.ejercicioId,ejercicio:{nombre:sesion.ejercicio},sesionesAsignadas:5,sesionesCompletadas:1}] as any;
  (p as any).filtroCargado=p.filtro;
  expect(p.puedeExportar).toBeFalse();expect(p.ayudaExportacion).toContain('mediciones del visor');
  await (p as any).cargarTendencia(0);
  expect(data.obtenerLecturasSesion).not.toHaveBeenCalled();expect(data.obtenerSensoresEjercicio).not.toHaveBeenCalled();
 });
});
