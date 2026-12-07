import { listen } from './listeners.js';
import { PATHS } from './paths.js';

let serverOffset = 0;

/** Current time on the database server's clock (corrects local clock skew). */
export function serverNow() {
  return Date.now() + serverOffset;
}

/**
 * Watches `.info/connected` and the browser's online state.
 * Calls onChange(true|false). A short startup grace avoids flashing the
 * offline banner before the first connection is established.
 */
export function startConnectionMonitor(onChange) {
  let everConnected = false;
  let rtdbConnected = false;
  let startupTimer = null;
  let last = null;

  const emit = (value) => {
    if (value === last) return;
    last = value;
    onChange(value);
  };
  const evaluate = () => {
    if (!navigator.onLine) { emit(false); return; }
    if (rtdbConnected) { emit(true); return; }
    if (everConnected) emit(false);
  };

  const unOffset = listen(PATHS.serverTimeOffset, (v) => { serverOffset = typeof v === 'number' ? v : 0; });
  const unConn = listen(PATHS.connected, (v) => {
    rtdbConnected = v === true;
    if (rtdbConnected) { everConnected = true; clearTimeout(startupTimer); }
    else if (!everConnected && !startupTimer) startupTimer = setTimeout(() => { if (!rtdbConnected) emit(false); }, 5000);
    evaluate();
  });
  window.addEventListener('online', evaluate);
  window.addEventListener('offline', evaluate);

  return () => {
    clearTimeout(startupTimer);
    unOffset();
    unConn();
    window.removeEventListener('online', evaluate);
    window.removeEventListener('offline', evaluate);
  };
}
