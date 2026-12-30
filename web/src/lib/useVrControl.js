import { useEffect, useRef, useState } from 'react';
import { supabase } from './supabase';
import { observarControlVr } from './rehabvr-sesiones.mjs';

export function useVrControl(sessionId, onTerminal) {
  const [snapshot, setSnapshot] = useState(null);
  const [error, setError] = useState('');
  const [now, setNow] = useState(Date.now);
  const terminal = useRef(onTerminal);
  terminal.current = onTerminal;
  useEffect(() => {
    setSnapshot(null); setError('');
    if (!sessionId) return undefined;
    const stop = observarControlVr(supabase, sessionId, (state, received) => {
      setSnapshot({ state, received }); setError(''); setNow(Date.now());
      if (state.status === 'completada' || state.status === 'cancelada') terminal.current?.(state);
    }, failure => { setSnapshot(null); setError(failure.message || 'No se pudo confirmar la sesión.'); });
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => { stop(); clearInterval(timer); };
  }, [sessionId]);
  const state = snapshot && sessionId && snapshot.state.session_id === sessionId ? snapshot.state : null;
  const fresh = !!state && now - snapshot.received < 3000;
  return { state, fresh, error };
}
