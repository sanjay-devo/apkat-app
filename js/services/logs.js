import { auth } from '../config/firebase.js';
import { PATHS, SYSTEM_LOG_SCOPE } from './paths.js';
import { newKey, rel, SERVER_TIME, atomicUpdate } from './db.js';

/**
 * Builds an audit-log entry as a multi-path fragment, to be merged into the same
 * atomicUpdate as the action it records. Entries are append-only in the rules.
 * Details may only hold flat primitives (string/number/boolean).
 */
export function logChange(action, { targetUid = '', summary = '', details = null } = {}) {
  const user = auth.currentUser;
  if (!user) throw new Error('Not signed in.');
  const scope = targetUid || SYSTEM_LOG_SCOPE;
  const path = PATHS.userLogs(scope);
  const id = newKey(path);
  const entry = {
    action,
    actorUid: user.uid,
    actorEmail: user.email || '',
    summary: String(summary || '').slice(0, 500),
    timestamp: SERVER_TIME(),
  };
  if (targetUid) entry.targetUid = targetUid;
  const clean = sanitizeDetails(details);
  if (clean) entry.details = clean;
  return { [`${rel(path)}/${id}`]: entry };
}

/** Writes a standalone audit entry (for actions with no other data change, e.g. sign-in). */
export function logActivity(action, opts) {
  return atomicUpdate(logChange(action, opts));
}

function sanitizeDetails(details) {
  if (!details || typeof details !== 'object') return null;
  const out = {};
  for (const [k, v] of Object.entries(details)) {
    if (!/^[A-Za-z0-9_]{1,40}$/.test(k) || v == null) continue;
    if (typeof v === 'string') out[k] = v.slice(0, 300);
    else if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
    else if (typeof v === 'boolean') out[k] = v;
  }
  return Object.keys(out).length ? out : null;
}
