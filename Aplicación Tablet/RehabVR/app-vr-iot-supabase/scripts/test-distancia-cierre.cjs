const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const root = path.join(__dirname, '../src/app');
const cache = new Map();
function load(relative) {
  const file = path.resolve(root, relative);
  if (cache.has(file)) return cache.get(file);
  const exports = {}; cache.set(file, exports);
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, experimentalDecorators: true,
  }}).outputText;
  new Function('require', 'exports', code)(name => {
    if (name === '@angular/core') return { Component: () => t => t, Injectable: () => t => t, Input: () => () => {}, Output: () => () => {}, EventEmitter: class { emit() {} } };
    if (name === 'rxjs') return require('rxjs');
    if (name === 'ionicons') return { addIcons() {} };
    if (name.startsWith('.')) return load(path.relative(root, path.resolve(path.dirname(file), name + '.ts')));
    return {};
  }, exports);
  return exports;
}
const deferred = () => { let resolve; const promise = new Promise(r => resolve = r); return { promise, resolve }; };
const sample = (id, value, second, sensorId = 'ultra') => ({ id, sesionId: 'session-a', ejercicioId: 'exercise-a', sensorId,
  valor: value, unidad: sensorId === 'ultra' ? 'cm' : 'estado', enRango: true, registradaEn: new Date(1000 * second).toISOString() });
(async () => {
  const { resumirDistancia, trazarDistancia } = load('shared/lecturas-distancia/distancia.ts');
  const rows = [sample(1, 20, 0), sample(2, 30, 1), sample(3, 1, 2, 'manos'), sample(4, 0, 3), sample(5, NaN, 4), sample(6, 25, 8)];
  const summary = resumirDistancia(rows, 'ultra');
  assert.equal(summary.minimo, 20); assert.equal(summary.maximo, 30); assert.equal(summary.recorrido, 10);
  assert.equal(summary.puntos.length, 3); assert.equal(summary.descartadas, 2);
  assert.equal(resumirDistancia([], 'ultra').recorrido, null);
  assert.equal(resumirDistancia([rows[0]], 'ultra').recorrido, null);
  assert.equal(resumirDistancia([rows[0], sample(10, 20, 1)], 'ultra').recorrido, 0);
  const plot = trazarDistancia(summary.puntos);
  assert.equal(plot.trazos.length, 1); assert.equal(plot.marcas.length, 1); assert.equal(plot.duracion, 8);
  const lots = Array.from({length: 5001}, (_, i) => ({id:i, valor:i === 2777 ? 99 : 10, tiempo:1000*i}));
  assert.ok(!trazarDistancia(lots).trazos[0].includes('NaN'));
  const { RehabDataService } = load('services/rehab-data.service.ts');
  const database = Array.from({length: 1205}, (_, i) => ({ id:i+1, session_id:'session-a', exercise_id:'exercise-a', sensor_id:'ultra', value:20, unit:'cm', in_range:true, recorded_at:new Date(1000*i).toISOString() }));
  let queries = 0, failPage = false;
  const client = { from(table) {
    assert.equal(table, 'sensor_readings');
    let fields, lower = 0, upper = Infinity;
    return { select(f){ fields=f; return this; }, eq(key, value){assert.equal(key,'session_id'); assert.equal(value,'session-a'); return this;},
      order(){return this;}, gt(_key,v){lower=v;return this;}, lte(_key,v){upper=v;return this;},
      async limit(n){ queries++;
        if (fields === 'id') return {data:[{id:1205}],error:null};
        if (failPage && lower > 0) return {data:null,error:{message:'offline'}};
        return {data:database.filter(r=>r.id>lower&&r.id<=upper).slice(0,Math.min(n,200)),error:null};
      }};
  }};
  const service = new RehabDataService({client}, {});
  assert.equal((await service.obtenerLecturasSesion('session-a')).length, 1205);
  assert.equal(queries, 8);
  failPage = true;
  await assert.rejects(() => service.obtenerLecturasSesion('session-a'), /todas las lecturas/);
  const { AuthService } = load('services/auth.service.ts');
  let authCallback;
  const pendingProfile = deferred();
  const authClient = { auth: {
    onAuthStateChange(fn){authCallback=fn;},
    getSession:async()=>({data:{session:{}}}), getUser:async()=>({data:{user:{id:'patient'}}}),
    signOut:async()=>{authCallback('SIGNED_OUT');return {error:null};},
  }, from(){return {select(){return this;},eq(){return this;},single:()=>pendingProfile.promise};} };
  const auth = new AuthService({client:authClient});
  const pending = auth.obtenerPerfilActual();
  await new Promise(resolve=>setImmediate(resolve));
  await auth.cerrarSesion();
  pendingProfile.resolve({data:{id:'patient',role:'paciente',active:true},error:null});
  assert.equal(await pending, null);
  const { MenuPacienteComponent } = load('shared/menu-paciente/menu-paciente.component.ts');
  const signingOut = deferred(); let signouts=0, menuCloses=0, navigations=0;
  const menu = new MenuPacienteComponent({cerrarSesion(){signouts++;return signingOut.promise;}}, {}, {},
    {close:async(id)=>{assert.equal(id,'patient-menu');menuCloses++;}},
    {navigateRoot:async(route)=>{assert.equal(route,'/home');navigations++;}});
  const first = menu.cerrarSesion(); await menu.cerrarSesion();
  assert.equal(signouts,1); assert.equal(navigations,0);
  signingOut.resolve(); await first;
  assert.equal(menuCloses,1); assert.equal(navigations,1); assert.equal(menu.cerrandoSesion,false);
  const failed = new MenuPacienteComponent({cerrarSesion:async()=>{throw new Error('Sin conexión');}}, {}, {},
    {close:async()=>assert.fail('Must not close after failure')}, {navigateRoot:async()=>assert.fail('Must not navigate after failure')});
  await failed.cerrarSesion(); assert.equal(failed.errorCierre,'Sin conexión'); assert.equal(failed.cerrandoSesion,false);
  const { LecturasDistanciaComponent } = load('shared/lecturas-distancia/lecturas-distancia.component.ts');
  const firstRead = deferred();
  const chart = new LecturasDistanciaComponent({
    obtenerLecturasSesion:id=>id==='session-a'?firstRead.promise:Promise.resolve([{...sample(20,42,10),sesionId:'session-b'}]),
    obtenerSensoresEjercicio:async()=>[{id:'ultra',nombre:'Distancia escapular'}],
    obtenerEventosPostura:async()=>({disponible:true,eventos:[],aviso:''}),
  });
  chart.ejercicioId='exercise-a'; chart.sesionId='session-a'; const old = chart.cargar();
  chart.sesionId='session-b'; await chart.cargar(); firstRead.resolve(rows); await old;
  assert.equal(chart.resumen.minimo,42); assert.equal(chart.resumen.puntos.length,1);
  console.log('OK: unidades separadas; datos inválidos/vacíos; cero vs ausencia; huecos; paginación >1000 y error parcial; logout y respuesta atrasada; doble pulsación; cambio de sesión. Supabase simulado.');
})().catch(e=>{console.error(e);process.exitCode=1;});
