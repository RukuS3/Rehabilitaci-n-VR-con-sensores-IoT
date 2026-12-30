// Adaptador para integrar en la web existente. No es un reemplazo de Sessions.jsx.
// Usa el cliente Supabase ya autenticado; no incluye claves ni crea otro cliente.
const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);
function requireId(value, label) {
  if (!uuid(value)) throw new Error('Selecciona ' + label + ' válido.');
}
function check(result, operation) {
  if (result.error) throw new Error(result.error.message || operation, { cause: result.error });
  if (!result.data) throw new Error('No se recibió confirmación. Actualiza antes de volver a intentar.');
  return result.data;
}
export async function iniciarSesionVr(supabase, asignacionId) {
  requireId(asignacionId, 'un tratamiento/asignación');
  return check(await supabase.rpc('iniciar_sesion_vr', { p_assignment_id: asignacionId }).single(), 'No se pudo iniciar.');
}
export async function cancelarSesionVr(supabase, sesionId) {
  requireId(sesionId, 'una sesión');
  return check(await supabase.rpc('cancelar_sesion_vr', { p_session_id: sesionId }).single(), 'No se pudo cancelar.');
}
export async function consultarControlVr(supabase, sesionId) {
  requireId(sesionId, 'una sesión');
  const state = check(await supabase.rpc('estado_captura_vr', { p_session_id: sesionId }), 'No se pudo consultar.');
  if (state.session_id !== sesionId) throw new Error('La respuesta no corresponde a esta sesión.');
  return state;
}

// Serial polling works without enabling Supabase Realtime publication.
export function observarControlVr(client, sessionId, onState, onError, options = {}) {
  const delay = options.delay ?? 1000;
  const now = options.now ?? Date.now;
  const schedule = options.schedule ?? setTimeout;
  const unschedule = options.unschedule ?? clearTimeout;
  let stopped = false, timer;
  async function poll() {
    const requestedAt = now();
    let terminal = false;
    try {
      const state = await consultarControlVr(client, sessionId);
      if (stopped) return;
      if (now() - requestedAt >= 3000) throw new Error('Respuesta atrasada. Esperando confirmación reciente.');
      terminal = state.status === 'completada' || state.status === 'cancelada';
      onState(state, requestedAt);
    } catch (error) {
      if (!stopped) onError(error);
    } finally {
      if (!stopped && !terminal) timer = schedule(poll, delay);
    }
  }
  void poll();
  return () => { stopped = true; if (timer !== undefined) unschedule(timer); };
}
