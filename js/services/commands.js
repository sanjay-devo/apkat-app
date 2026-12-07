import { auth } from '../config/firebase.js';
import { PATHS, COMMAND_STATUS, COMMAND_TYPE, COMMAND_TYPE_LABELS, LOG_ACTIONS } from './paths.js';
import { atomicUpdate, newKey, rel, SERVER_TIME } from './db.js';
import { logChange } from './logs.js';
import { serverNow } from './connection.js';

/**
 * Permission Request System. A command is a request delivered to the user's
 * device; it never changes an Android permission itself.
 *
 * Lifecycle: PENDING -> DELIVERED -> USER_APPROVED | USER_DENIED | EXPIRED | CANCELLED
 *  - Admin: create (PENDING), cancel (PENDING/DELIVERED -> CANCELLED), expire overdue.
 *  - Device: PENDING -> DELIVERED, then USER_APPROVED / USER_DENIED, or EXPIRED.
 * The Android app reports the resulting permission status separately in
 * users/{uid}/permissions/{permissionId}/deviceStatus.
 */
export const MAX_EXPIRY_HOURS = 720;

export function createCommand({ uid, type, entry, message = '', expiresInHours = 72 }) {
  if (!Object.values(COMMAND_TYPE).includes(type)) throw new Error('Unknown request type.');
  const hours = Math.min(MAX_EXPIRY_HOURS, Math.max(1, Math.round(Number(expiresInHours) || 72)));
  const path = PATHS.userCommands(uid);
  const id = newKey(path);
  const user = auth.currentUser;
  const record = {
    type,
    permissionId: entry.permissionId,
    status: COMMAND_STATUS.PENDING,
    requestedBy: user.uid,
    requestedByEmail: user.email || '',
    createdAt: SERVER_TIME(),
    updatedAt: SERVER_TIME(),
    expiresAt: serverNow() + hours * 3600 * 1000,
  };
  const text = String(message || '').trim().slice(0, 500);
  if (text) record.message = text;
  return atomicUpdate({
    [`${rel(path)}/${id}`]: record,
    ...logChange(LOG_ACTIONS.COMMAND_CREATED, {
      targetUid: uid,
      summary: `${COMMAND_TYPE_LABELS[type]}: "${entry.name}" (expires in ${hours}h)`,
      details: { commandId: id, permissionId: entry.permissionId, type },
    }),
  }).then(() => id);
}

export function cancelCommand(cmd, permissionName = cmd.permissionId) {
  const base = rel(PATHS.command(cmd.uid, cmd.id));
  return atomicUpdate({
    [`${base}/status`]: COMMAND_STATUS.CANCELLED,
    [`${base}/cancelledAt`]: SERVER_TIME(),
    [`${base}/cancelledBy`]: auth.currentUser.uid,
    [`${base}/updatedAt`]: SERVER_TIME(),
    ...logChange(LOG_ACTIONS.COMMAND_CANCELLED, {
      targetUid: cmd.uid,
      summary: `Cancelled ${COMMAND_TYPE_LABELS[cmd.type] || cmd.type} for "${permissionName}"`,
      details: { commandId: cmd.id, permissionId: cmd.permissionId },
    }),
  });
}

/** Marks overdue PENDING/DELIVERED commands as EXPIRED (rules require expiresAt <= now). */
export function expireCommands(cmds) {
  if (!cmds.length) return Promise.resolve(0);
  const changes = {};
  for (const c of cmds) {
    const base = rel(PATHS.command(c.uid, c.id));
    changes[`${base}/status`] = COMMAND_STATUS.EXPIRED;
    changes[`${base}/updatedAt`] = SERVER_TIME();
  }
  Object.assign(changes, logChange(LOG_ACTIONS.COMMAND_EXPIRED, {
    summary: `Marked ${cmds.length} overdue request${cmds.length === 1 ? '' : 's'} as expired`,
    details: { count: cmds.length },
  }));
  return atomicUpdate(changes).then(() => cmds.length);
}
