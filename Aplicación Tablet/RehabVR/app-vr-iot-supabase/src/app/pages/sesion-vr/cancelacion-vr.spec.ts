import { SesionVrPage } from './sesion-vr.page';
import { RehabDataService } from '../../services/rehab-data.service';

describe('Cancelación VR', () => {
  const row = {id:'s1', patient_id:'p1', exercise_id:'e1', assignment_id:'a1', status:'cancelada', started_at:'2026-10-09T10:00:00Z', ended_at:'2026-10-09T10:01:00Z'};
  it('usa la función autenticada sin solicitar UPDATE general', async () => {
    const single = jasmine.createSpy().and.resolveTo({data:row,error:null});
    const rpc = jasmine.createSpy().and.returnValue({single});
    const service = new RehabDataService({client:{rpc}} as any,{obtenerPerfilActual:async()=>({id:'p1',role:'paciente'})} as any);
    const result = await service.cancelarSesionVr('s1');
    expect(rpc).toHaveBeenCalledWith('cancelar_sesion_vr_propia',{p_session_id:'s1'});
    expect(result.estado).toBe('cancelada');
  });
  it('explica que falta la migración sin afirmar que la sesión no pertenece al paciente', async () => {
    const service = new RehabDataService({client:{rpc:()=>({single:async()=>({data:null,error:{code:'PGRST202',message:'missing'}})})}} as any,{obtenerPerfilActual:async()=>({id:'p1',role:'paciente'})} as any);
    await expectAsync(service.cancelarSesionVr('s1')).toBeRejectedWithError(/09_cancelar_sesion_propia/);
  });
  it('rechaza una llamada desde otro rol antes de enviar la petición', async () => {
    const rpc = jasmine.createSpy();
    const service = new RehabDataService({client:{rpc}} as any,{obtenerPerfilActual:async()=>({id:'p1',role:'kinesiologo'})} as any);
    await expectAsync(service.cancelarSesionVr('s1')).toBeRejected(); expect(rpc).not.toHaveBeenCalled();
  });
  function pageWith(service:any) {
    const page:any = new SesionVrPage({} as any,{} as any,service);
    page.asignacion = {id:'a1'}; page.sesionVrId='s1'; page.estado='activa';
    page.sesion={id:'s1',estado:'en_progreso',iniciadaEn:row.started_at};
    return page;
  }
  it('una consulta anterior no puede reactivar una sesión cancelada', async () => {
    let resolve!:(value:any)=>void;
    const service:any={obtenerSesionVrPorId:()=>new Promise(r=>resolve=r),cancelarSesionVr:async()=>({id:'s1',estado:'cancelada',iniciadaEn:row.started_at,finalizadaEn:row.ended_at})};
    const page=pageWith(service);spyOn(window,'confirm').and.returnValue(true);
    const poll=page.consultarSesionVr(); await page.cancelarSesionVr();
    resolve({id:'s1',estado:'en_progreso',iniciadaEn:row.started_at}); await poll;
    expect(page.estado).toBe('cancelada');expect(page.segundosTranscurridos).toBe(60);expect(page.cronometro).toBeUndefined();page.ngOnDestroy();
  });
  it('respeta una sesión que el visor ya completó', async () => {
    const page=pageWith({cancelarSesionVr:async()=>({estado:'completada',iniciadaEn:row.started_at,finalizadaEn:row.ended_at})});
    spyOn(window,'confirm').and.returnValue(true);await page.cancelarSesionVr();
    expect(page.estado).toBe('finalizada');expect(page.cronometro).toBeUndefined();page.ngOnDestroy();
  });
  it('no muestra cancelada si el servidor rechaza la operación', async () => {
    const page=pageWith({cancelarSesionVr:async()=>{throw new Error('Sin permiso');},obtenerSesionVrPorId:async()=>({estado:'en_progreso',iniciadaEn:row.started_at})});
    spyOn(window,'confirm').and.returnValue(true); await page.cancelarSesionVr();
    expect(page.estado).toBe('activa');expect(page.mensajeError).toBe('Sin permiso');page.ngOnDestroy();
  });
});
