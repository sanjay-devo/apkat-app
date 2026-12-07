import { auth } from '../config/firebase.js';
import { PATHS, LOG_ACTIONS, SCHEMA_VERSION } from './paths.js';
import { atomicUpdate, chunkedUpdate, readOnce, rel, SERVER_TIME } from './db.js';
import { listen } from './listeners.js';
import { logChange } from './logs.js';
import { serverNow } from './connection.js';
import { planRetention } from '../lib/model.js';

export const DEFAULT_SETTINGS = Object.freeze({
  dataRetentionDays: 365,
  defaultCommandExpiryHours: 72,
});

let cached = { ...DEFAULT_SETTINGS, schemaVersion: null, updatedAt: null, updatedBy: '' };

export function normalizeSettings(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const int = (v, d, min, max) => (Number.isInteger(v) && v >= min && v <= max ? v : d);
  return {
    dataRetentionDays: int(r.dataRetentionDays, DEFAULT_SETTINGS.dataRetentionDays, 1, 3650),
    defaultCommandExpiryHours: int(r.defaultCommandExpiryHours, DEFAULT_SETTINGS.defaultCommandExpiryHours, 1, 720),
    schemaVersion: typeof r.schemaVersion === 'number' ? r.schemaVersion : null,
    updatedAt: typeof r.updatedAt === 'number' ? r.updatedAt : null,
    updatedBy: typeof r.updatedBy === 'string' ? r.updatedBy : '',
  };
}

export const getSettings = () => cached;

/** App-level subscription that keeps the settings cache current. */
export function syncSettings(onChange) {
  return listen(PATHS.systemSettings(), (raw) => {
    cached = normalizeSettings(raw);
    onChange?.(cached);
  });
}

export function saveSettings(values) {
  const base = rel(PATHS.systemSettings());
  const changes = {
    [`${base}/dataRetentionDays`]: values.dataRetentionDays,
    [`${base}/defaultCommandExpiryHours`]: values.defaultCommandExpiryHours,
    [`${base}/schemaVersion`]: SCHEMA_VERSION,
    [`${base}/updatedAt`]: SERVER_TIME(),
    [`${base}/updatedBy`]: auth.currentUser.uid,
  };
  return atomicUpdate({
    ...changes,
    ...logChange(LOG_ACTIONS.SETTINGS_UPDATED, {
      summary: `Updated settings: retention ${values.dataRetentionDays} days, request expiry ${values.defaultCommandExpiryHours}h`,
      details: { dataRetentionDays: values.dataRetentionDays, defaultCommandExpiryHours: values.defaultCommandExpiryHours },
    }),
  });
}

/** Computes what a retention cleanup would delete, without deleting anything. */
export async function previewRetention(days) {
  const [logsRaw, commandsRaw, usersRaw] = await Promise.all([
    readOnce(PATHS.activityLogs()), readOnce(PATHS.commands()), readOnce(PATHS.users()),
  ]);
  const now = serverNow();
  return planRetention({ logsRaw, commandsRaw, usersRaw, cutoff: now - days * 864e5, now });
}

/** Deletes logs, finished commands and device history older than `days`. */
export async function runRetentionCleanup(days) {
  const { changes, counts } = await previewRetention(days);
  const total = counts.logs + counts.commands + counts.history;
  if (total > 0) await chunkedUpdate(changes);
  await atomicUpdate(logChange(LOG_ACTIONS.RETENTION_CLEANUP, {
    summary: `Retention cleanup (${days} days): removed ${counts.logs} logs, ${counts.commands} requests, ${counts.history} history entries`,
    details: { days, logs: counts.logs, commands: counts.commands, history: counts.history },
  }));
  return counts;
}
