import React from 'react';
export default function VrControlStatus({ control }) {
  const { state, fresh, error } = control;
  let label = 'Esperando confirmación del visor. Captura en espera.';
  if (state?.status === 'completada') label = 'Sesión completada. Todas las series terminaron.';
  else if (state?.status === 'cancelada') label = 'Sesión cancelada. No cuenta como completada.';
  else if (fresh && state?.phase === 'version_anterior') label = 'Sesión anterior al protocolo. Cancélala y crea una nueva.';
  else if (fresh && state?.phase === 'descanso') label = 'Descanso entre series. Captura en espera.';
  else if (fresh && state?.capture_allowed) label = 'Trabajo en curso. Captura habilitada.';
  else if (fresh) label = 'Trabajo pausado. Revisa el visor y la postura de las manos.';
  const remaining = fresh && state?.phase === 'descanso'
    ? Math.max(0, Math.ceil((Date.parse(state.rest_until) - Date.parse(state.server_now)) / 1000))
    : Math.max(0, Math.ceil((state?.repetitions || 0) * (state?.repetition_seconds || 0) - (state?.work_seconds || 0)));
  return <div className="vr-control-status" aria-live="polite">
    <strong>{label}</strong>
    {fresh && Number.isFinite(state?.series) && <p>Serie {state.current_series} de {state.series}
      {Number.isFinite(remaining) && state.status === 'en_progreso' ? ' · ' + remaining + ' s pendientes' : ''}</p>}
    {error && <p role="alert">{error}</p>}
  </div>;
}
