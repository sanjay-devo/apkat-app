import { listenAll } from '../services/listeners.js';
import { replace } from '../components/dom.js';
import { errorState, skeletonPage } from '../components/feedback.js';

/**
 * Binds a region of a view to several database paths. Shows a skeleton until
 * every path has a value, re-renders on every change, and shows an error state
 * with Retry if a listener fails (e.g. permission denied).
 * Returns the unsubscribe function.
 */
export function liveRegion(host, pathMap, render, { skeleton = skeletonPage } = {}) {
  let unsub = null;
  const start = () => {
    unsub?.();
    replace(host, skeleton());
    unsub = listenAll(pathMap, (data) => {
      try {
        render(data);
      } catch (err) {
        console.error(err);
        replace(host, errorState({ error: err, title: 'Could not display this data', onRetry: start }));
      }
    }, (err) => {
      unsub?.();
      replace(host, errorState({ error: err, onRetry: start }));
    });
  };
  start();
  return () => unsub?.();
}

/**
 * Feeds one or more tables from database paths. `toRows(data)` returns rows for
 * the main table; errors go to the table's error state with Retry.
 */
export function liveTable(table, pathMap, onData) {
  let unsub = null;
  const start = () => {
    unsub?.();
    table.setLoading();
    unsub = listenAll(pathMap, (data) => {
      try { onData(data); } catch (err) { console.error(err); table.setError(err, start); }
    }, (err) => { unsub?.(); table.setError(err, start); });
  };
  start();
  return () => unsub?.();
}
