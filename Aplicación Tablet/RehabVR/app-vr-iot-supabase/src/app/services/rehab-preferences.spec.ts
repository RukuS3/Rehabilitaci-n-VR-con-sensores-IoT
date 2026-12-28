import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, UrlTree } from '@angular/router';
import { ThemeService } from './theme.service';
import { AuthService } from './auth.service';
import { SupabaseService } from './supabase.service';
import { accesoGuard } from '../auth/auth.guard';
import { LoginMedicoPage } from '../auth/login-medico/login-medico.page';
import { LoginPacientePage } from '../auth/login-paciente/login-paciente.page';

describe('RehabVR: apariencia persistente', () => {
  let media: { matches: boolean; addEventListener: jasmine.Spy };
  let listener: () => void;
  beforeEach(() => {
    localStorage.removeItem('rehabvr.apariencia');
    media = { matches: false, addEventListener: jasmine.createSpy().and.callFake((_event, fn) => listener = fn) };
    spyOn(window, 'matchMedia').and.returnValue(media as unknown as MediaQueryList);
  });
  afterEach(() => {
    localStorage.removeItem('rehabvr.apariencia');
    document.documentElement.classList.remove('ion-palette-dark');
    document.documentElement.style.colorScheme = '';
  });
  it('restaura el modo oscuro al crear una nueva instancia', () => {
    new ThemeService().seleccionar('oscuro');
    const restored = new ThemeService();
    expect(restored.preferencia).toBe('oscuro');
    expect(document.documentElement.classList.contains('ion-palette-dark')).toBeTrue();
  });
  it('sigue al sistema y respeta una selección clara explícita', () => {
    const theme = new ThemeService();
    media.matches = true; listener();
    expect(document.documentElement.classList.contains('ion-palette-dark')).toBeTrue();
    theme.seleccionar('claro'); listener();
    expect(document.documentElement.classList.contains('ion-palette-dark')).toBeFalse();
  });
  it('ignora preferencias corruptas', () => {
    localStorage.setItem('rehabvr.apariencia', 'invalid');
    expect(new ThemeService().preferencia).toBe('sistema');
  });
});

describe('RehabVR: sesión al abrir la aplicación', () => {
  let perfil: any;
  let auth: any;
  beforeEach(() => {
    auth = { obtenerPerfilActual: jasmine.createSpy().and.callFake(async () => perfil) };
    TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: AuthService, useValue: auth }] });
  });
  async function destination() {
    const result = await TestBed.runInInjectionContext(() => accesoGuard({} as any, {} as any));
    return result instanceof UrlTree ? TestBed.inject(Router).serializeUrl(result) : result;
  }
  it('entra directamente al portal paciente', async () => {
    perfil = { active: true, role: 'paciente', accountActivated: true };
    expect(await destination()).toBe('/home-paciente');
  });
  it('entra directamente al portal profesional y administrador', async () => {
    for (const role of ['kinesiologo', 'admin']) {
      perfil = { active: true, role }; expect(await destination()).toBe('/home-medico');
    }
  });
  it('permite login sin sesión, con cuenta inactiva o sin activar', async () => {
    for (const value of [null, {active: false, role: 'kinesiologo'}, {active: true, role: 'paciente', accountActivated: false}]) {
      perfil = value; expect(await destination()).toBeTrue();
    }
  });
  it('maneja un fallo de red sin solicitar un cierre de sesión', async () => {
    auth.obtenerPerfilActual.and.rejectWith(new Error('offline'));
    expect(await destination()).toBeTrue();
  });
});

describe('RehabVR: restauración y cierre explícito', () => {
  let client: any;
  let onEvent: (event: string) => void;
  beforeEach(() => {
    const query: any = { select: () => query, eq: () => query, single: async () => ({ data: {id: 'test', role: 'paciente', active: true, account_activated: true}, error: null }) };
    client = {
      from: () => query,
      auth: {
        onAuthStateChange: (fn: any) => onEvent = fn,
        getSession: jasmine.createSpy().and.resolveTo({data: {session: {user: {id: 'test'}}}, error: null}),
        getUser: jasmine.createSpy().and.resolveTo({data: {user: {id: 'test'}}, error: null}),
        signOut: jasmine.createSpy().and.resolveTo({error: null}),
      },
    };
  });
  it('restaura el perfil desde una sesión guardada y lo borra al salir', async () => {
    const service = new AuthService({client} as SupabaseService);
    expect((await service.obtenerPerfilActual())?.id).toBe('test');
    await service.cerrarSesion();
    expect(client.auth.signOut).toHaveBeenCalledWith({scope: 'local'});
    client.auth.getSession.and.resolveTo({data: {session: null}, error: null});
    expect(await service.obtenerPerfilActual()).toBeNull();
  });
  it('descarta el perfil en memoria cuando Supabase informa SIGNED_OUT', async () => {
    const service = new AuthService({client} as SupabaseService);
    await service.obtenerPerfilActual(); onEvent('SIGNED_OUT');
    client.auth.getSession.and.resolveTo({data: {session: null}, error: null});
    expect(await service.obtenerPerfilActual()).toBeNull();
  });
  it('no afirma cerrar sesión cuando Supabase falla', async () => {
    const service = new AuthService({client} as SupabaseService);
    client.auth.signOut.and.resolveTo({error: new Error('offline')});
    await expectAsync(service.cerrarSesion()).toBeRejected();
  });
});

for (const page of [LoginMedicoPage, LoginPacientePage]) {
  describe(`RehabVR: contraseña en ${page.name}`, () => {
    it('inicia oculta y borra el valor y la visibilidad al salir de la pantalla', () => {
      const instance = new page({} as AuthService, {} as Router);
      expect(instance.mostrarPassword).toBeFalse();
      instance.password = 'test-only'; instance.mostrarPassword = true;
      instance.ionViewWillLeave();
      expect(instance.password).toBe(''); expect(instance.mostrarPassword).toBeFalse();
    });
  });
}
