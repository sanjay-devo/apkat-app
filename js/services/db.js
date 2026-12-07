import { db } from '../config/firebase.js';
import { ref, update, push, get, serverTimestamp } from '../vendor/firebase-database.js';
import { ROOT } from './paths.js';

/** Server-side timestamp placeholder, resolved by the database on write. */
export const SERVER_TIME = () => serverTimestamp();

/** Generates a chronologically sortable unique key under `path` without writing. */
export function newKey(path) {
  return push(ref(db, path)).key;
}

/** Converts an absolute contract path ('deviceManagement/users/u1') to one relative to ROOT. */
export function rel(path) {
  return path.startsWith(`${ROOT}/`) ? path.slice(ROOT.length + 1) : path;
}

/**
 * Atomic multi-location write. Keys are paths relative to ROOT. Either every
 * location is written or none is: each admin action and its audit log entry are
 * committed together, so an action can never succeed without being logged.
 */
export function atomicUpdate(changes) {
  return update(ref(db, ROOT), changes);
}

/** Splits a very large delete into chunks (each chunk is still atomic). */
export async function chunkedUpdate(changes, size = 500) {
  const entries = Object.entries(changes);
  for (let i = 0; i < entries.length; i += size) {
    await atomicUpdate(Object.fromEntries(entries.slice(i, i + size)));
  }
}

export async function readOnce(path) {
  const snap = await get(ref(db, path));
  return snap.val();
}
