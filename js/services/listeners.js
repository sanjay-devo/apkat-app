import { db } from '../config/firebase.js';
import { ref, onValue } from '../vendor/firebase-database.js';

/**
 * Shared listener manager.
 *
 * One Firebase `onValue` listener per path, no matter how many views or
 * components subscribe. Subscribers are reference-counted; the underlying
 * listener stays warm for a short grace period after the last subscriber leaves
 * so moving between views does not re-download data. Late subscribers get the
 * cached value immediately.
 */
const GRACE_MS = 20000;
const entries = new Map();

function deliver(fn, value) {
  if (typeof fn !== 'function') return;
  try { fn(value); } catch (err) { console.error('[listeners] subscriber threw', err); }
}

function start(path) {
  const entry = { path, subs: new Set(), hasValue: false, value: null, stop: null, timer: null };
  entries.set(path, entry);
  entry.stop = onValue(
    ref(db, path),
    (snap) => {
      entry.value = snap.val();
      entry.hasValue = true;
      for (const s of [...entry.subs]) deliver(s.onValue, entry.value);
    },
    (err) => {
      // The SDK cancels the listener on error (e.g. permission denied).
      entry.stop = null;
      if (entries.get(path) === entry) entries.delete(path);
      for (const s of [...entry.subs]) deliver(s.onError, err);
    },
  );
  return entry;
}

/**
 * Subscribe to a path. Returns an idempotent unsubscribe function.
 * Re-subscribing after an error starts a fresh listener (this is how "Retry" works).
 */
export function listen(path, onValueCb, onErrorCb) {
  const entry = entries.get(path) || start(path);
  if (entry.timer) { clearTimeout(entry.timer); entry.timer = null; }
  const sub = { onValue: onValueCb, onError: onErrorCb };
  entry.subs.add(sub);
  if (entry.hasValue) queueMicrotask(() => { if (entry.subs.has(sub)) deliver(onValueCb, entry.value); });
  let active = true;
  return () => {
    if (!active) return;
    active = false;
    entry.subs.delete(sub);
    if (entry.subs.size === 0 && entries.get(path) === entry) {
      entry.timer = setTimeout(() => {
        if (entry.subs.size === 0 && entries.get(path) === entry) {
          entry.stop?.();
          entries.delete(path);
        }
      }, GRACE_MS);
    }
  };
}

/**
 * Subscribe to several paths; `onAll` fires once every path has a value and on
 * every change after that. `onError(err, key)` fires per failing path.
 */
export function listenAll(pathMap, onAll, onError) {
  const keys = Object.keys(pathMap);
  const values = {};
  const ready = new Set();
  const unsubs = keys.map((key) => listen(
    pathMap[key],
    (value) => {
      values[key] = value;
      ready.add(key);
      if (ready.size === keys.length) onAll({ ...values });
    },
    (err) => onError?.(err, key),
  ));
  return () => unsubs.forEach((u) => u());
}

/** Stops every listener immediately (used on sign-out). */
export function stopAllListeners() {
  for (const entry of entries.values()) {
    if (entry.timer) clearTimeout(entry.timer);
    entry.subs.clear();
    entry.stop?.();
  }
  entries.clear();
}

export function listenerStats() {
  return { count: entries.size, paths: [...entries.keys()] };
}
