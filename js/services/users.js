import { auth } from '../config/firebase.js';
import { PATHS, LOG_ACTIONS } from './paths.js';
import { atomicUpdate, rel, SERVER_TIME } from './db.js';
import { logChange } from './logs.js';

/**
 * Admin writes for user records. Admins can ONLY:
 *  - toggle a per-user app feature flag (featureEnabled) for a permission, and
 *  - delete a user's data (account deletion).
 * Device-reported fields (deviceStatus, consent, telemetry, presence...) are
 * writable only by the device user under the Security Rules.
 */
export function setFeatureEnabled(uid, entry, enabled) {
  const base = rel(PATHS.userPermission(uid, entry.permissionId));
  const on = enabled === true;
  return atomicUpdate({
    [`${base}/featureEnabled`]: on,
    [`${base}/featureUpdatedAt`]: SERVER_TIME(),
    [`${base}/featureUpdatedBy`]: auth.currentUser.uid,
    ...logChange(on ? LOG_ACTIONS.FEATURE_ENABLED : LOG_ACTIONS.FEATURE_DISABLED, {
      targetUid: uid,
      summary: `${on ? 'Enabled' : 'Disabled'} the app feature linked to "${entry.name}"`,
      details: { permissionId: entry.permissionId },
    }),
  });
}

/**
 * Deletes everything stored for a user: profile, device, permission states,
 * consent, telemetry, history and commands. Optionally their audit-log scope.
 * The deletion itself is recorded in the system audit log (UID only, no PII).
 * The Firebase Authentication account is not removed here (that needs the Admin SDK).
 */
export function deleteUserData(uid, { includeLogs = false } = {}) {
  const changes = {
    [rel(PATHS.user(uid))]: null,
    [rel(PATHS.userCommands(uid))]: null,
  };
  if (includeLogs) changes[rel(PATHS.userLogs(uid))] = null;
  Object.assign(changes, logChange(LOG_ACTIONS.USER_DATA_DELETED, {
    summary: `Deleted all stored data for user ${uid}${includeLogs ? ' including audit logs' : ''}`,
    details: { uid, includeLogs },
  }));
  return atomicUpdate(changes);
}
