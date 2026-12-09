/**
 * Pure data model: normalises raw Realtime Database snapshots into the shapes
 * views render, and computes derived values. No DOM and no Firebase imports, so
 * everything here is unit-tested in tests/model.test.js.
 *
 * Nothing in this file names a specific permission: permissions are always
 * read from the registry and keyed by permissionId.
 */
import {
  DEVICE_STATUS, COMMAND_STATUS, ACTIVE_COMMAND_STATUSES, SYSTEM_LOG_SCOPE,
  PERMISSION_TYPES, RISK_LEVELS, PERMISSION_ID_PATTERN, CONSENT_STATUS,
} from '../services/paths.js';

const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const str = (v) => (typeof v === 'string' ? v : v == null ? '' : String(v));
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/* ------------------------------------------------------------------ users */

export function normalizeUser(uid, raw) {
  const r = obj(raw);
  const p = obj(r.profile);
  const d = obj(r.device);
  const pr = obj(r.presence);
  const c = obj(r.consent);
  return {
    uid,
    name: str(p.name),
    email: str(p.email),
    phone: str(p.phone),
    createdAt: num(p.createdAt),
    updatedAt: num(p.updatedAt),
    device: {
      deviceId: str(d.deviceId),
      manufacturer: str(d.manufacturer),
      model: str(d.model),
      androidVersion: str(d.androidVersion),
      sdkInt: num(d.sdkInt),
      appVersion: str(d.appVersion),
      appVersionCode: num(d.appVersionCode),
      registeredAt: num(d.registeredAt),
      updatedAt: num(d.updatedAt),
      hasFcmToken: typeof d.fcmToken === 'string' && d.fcmToken.length > 0,
      fcmTokenUpdatedAt: num(d.fcmTokenUpdatedAt),
    },
    hasDevice: str(d.deviceId).length > 0,
    online: pr.online === true,
    lastActive: num(pr.lastActive),
    permissions: obj(r.permissions),
    consent: {
      telemetryGranted: obj(c.telemetry).granted === true,
      telemetryUpdatedAt: num(obj(c.telemetry).updatedAt),
      termsAcceptedAt: num(c.termsAcceptedAt),
      privacyPolicyVersion: str(c.privacyPolicyVersion),
    },
    telemetry: obj(r.telemetry),
    locationSharing: obj(r.locationSharing),
    appUsage: obj(r.appUsage),
    contacts: obj(r.contacts),
    phoneInfo: obj(r.phoneInfo),
    bluetoothInfo: obj(r.bluetoothInfo),
    sharedData: obj(r.sharedData),
    dataSharingSettings: obj(r.dataSharingSettings),
    history: obj(r.history),
  };
}

export function normalizeUsers(raw) {
  return Object.entries(obj(raw)).map(([uid, v]) => normalizeUser(uid, v));
}

/**
 * Device users sign in anonymously from app 1.0.2 on, so email is often empty: fall back to
 * phone, then the user ID.
 */
export function displayName(user) {
  return user?.name || user?.email || user?.phone || user?.uid || 'Unknown user';
}

/** Secondary contact line for a user: email, else phone, else ''. */
export function contactLine(user) {
  return user?.email || user?.phone || '';
}

/** App versionCode from which the Android app uses Firebase Anonymous Authentication (1.0.2). */
export const ANONYMOUS_AUTH_MIN_APP_VERSION_CODE = 3;

/**
 * How the device user signs in, inferred from the app version their device reported:
 * 'anonymous' (app 1.0.2+), 'email' (app 1.0.1 and earlier) or 'unknown' (no device yet).
 */
export function authMethod(user) {
  const code = user?.device?.appVersionCode;
  if (typeof code !== 'number') return 'unknown';
  return code >= ANONYMOUS_AUTH_MIN_APP_VERSION_CODE ? 'anonymous' : 'email';
}

export const AUTH_METHOD_LABELS = { anonymous: 'Anonymous (app 1.0.2+)', email: 'Email/Password (app ≤ 1.0.1)', unknown: '—' };

export function presenceLabel(user) {
  if (!user.hasDevice) return 'No device';
  return user.online ? 'Online' : 'Offline';
}

/** Per-permission state for one user. Unreported permissions count as NOT_REQUESTED. */
export function permissionState(user, permissionId) {
  const s = obj(user?.permissions?.[permissionId]);
  const reported = typeof s.deviceStatus === 'string' && s.deviceStatus in DEVICE_STATUS;
  return {
    deviceStatus: reported ? s.deviceStatus : DEVICE_STATUS.NOT_REQUESTED,
    reported,
    consent: typeof s.consent === 'string' && s.consent in CONSENT_STATUS ? s.consent : CONSENT_STATUS.NOT_ASKED,
    featureEnabled: s.featureEnabled === true,
    featureSet: typeof s.featureEnabled === 'boolean',
    updatedAt: num(s.updatedAt),
    featureUpdatedAt: num(s.featureUpdatedAt),
  };
}

/** Whether a registry entry applies to the user's Android SDK level (unknown SDK = assume yes). */
export function isSupportedOnDevice(entry, user) {
  const sdk = user?.device?.sdkInt;
  if (typeof sdk !== 'number') return true;
  if (entry.minSdk && sdk < entry.minSdk) return false;
  if (entry.maxSdk && sdk > entry.maxSdk) return false;
  return true;
}

/* --------------------------------------------------------------- registry */

export function normalizeRegistryEntry(id, v) {
  const e = obj(v);
  return {
    permissionId: id,
    name: str(e.name) || id,
    description: str(e.description),
    category: str(e.category) || 'Uncategorized',
    androidPermission: str(e.androidPermission),
    permissionType: str(e.permissionType) || 'OTHER',
    icon: str(e.icon),
    enabled: e.enabled === true,
    archived: e.archived === true,
    requiresSpecialSettings: e.requiresSpecialSettings === true,
    riskLevel: str(e.riskLevel) || 'MEDIUM',
    displayOrder: num(e.displayOrder) ?? 9999,
    minSdk: num(e.minSdk),
    maxSdk: num(e.maxSdk),
    dataModuleId: str(e.dataModuleId),
    supportedCapabilities: str(e.supportedCapabilities),
    dataSchema: obj(e.dataSchema),
    consentRequired: e.consentRequired !== false,
    collectionMode: str(e.collectionMode),
    retentionPolicy: str(e.retentionPolicy),
    androidImplementation: str(e.androidImplementation),
    createdAt: num(e.createdAt),
    updatedAt: num(e.updatedAt),
  };
}

export const byDisplayOrder = (a, b) => (a.displayOrder - b.displayOrder) || a.name.localeCompare(b.name);

export function normalizeRegistry(raw) {
  return Object.entries(obj(raw))
    .filter(([, v]) => v && typeof v === 'object')
    .map(([id, v]) => normalizeRegistryEntry(id, v))
    .sort(byDisplayOrder);
}

export const isActiveEntry = (e) => e.enabled && !e.archived;
export const activeRegistry = (list) => list.filter(isActiveEntry);

export function registryStatus(e) {
  if (e.archived) return 'ARCHIVED';
  return e.enabled ? 'ACTIVE' : 'DISABLED';
}

export function registryById(list) {
  return new Map(list.map((e) => [e.permissionId, e]));
}

export function slugify(value) {
  const s = String(value || '').toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '')
    .trim().replace(/[\s-]+/g, '_').replace(/^[^a-z]+/, '').slice(0, 64);
  return s;
}

/**
 * Validates registry form values against the same constraints as database.rules.json.
 * Returns { field: message } (empty object when valid).
 */
export function validateRegistryEntry(values, { isNew = false, existingIds = new Set() } = {}) {
  const errors = {};
  const id = str(values.permissionId).trim();
  if (isNew) {
    if (!PERMISSION_ID_PATTERN.test(id)) errors.permissionId = 'Use 2–64 characters: lowercase letters, digits, underscores; start with a letter.';
    else if (existingIds.has(id)) errors.permissionId = 'A permission with this ID already exists.';
  }
  const name = str(values.name).trim();
  if (!name) errors.name = 'Name is required.';
  else if (name.length > 80) errors.name = 'Keep the name under 80 characters.';
  if (str(values.description).length > 500) errors.description = 'Keep the description under 500 characters.';
  if (str(values.category).length > 40) errors.category = 'Keep the category under 40 characters.';
  if (str(values.androidPermission).length > 200) errors.androidPermission = 'Too long (200 characters max).';
  if (values.permissionType && !PERMISSION_TYPES.includes(values.permissionType)) errors.permissionType = 'Unknown type.';
  if (values.riskLevel && !RISK_LEVELS.includes(values.riskLevel)) errors.riskLevel = 'Unknown risk level.';
  if (str(values.icon).length > 40) errors.icon = 'Icon name too long.';
  if (str(values.dataModuleId).length > 64 || (values.dataModuleId && !/^[a-z][a-z0-9_]{1,63}$/.test(values.dataModuleId))) errors.dataModuleId = 'Use a lowercase module ID (letters, digits and underscores).';
  if (str(values.supportedCapabilities).length > 500) errors.supportedCapabilities = 'Keep capabilities under 500 characters.';
  if (str(values.collectionMode).length > 40) errors.collectionMode = 'Keep collection mode under 40 characters.';
  if (str(values.retentionPolicy).length > 300) errors.retentionPolicy = 'Keep retention policy under 300 characters.';
  if (str(values.androidImplementation).length > 500) errors.androidImplementation = 'Keep implementation notes under 500 characters.';
  if (values.dataSchema) {
    try {
      const parsed = typeof values.dataSchema === 'string' ? JSON.parse(values.dataSchema) : values.dataSchema;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || !Array.isArray(parsed.fields)) errors.dataSchema = 'Schema must be a JSON object containing a fields array.';
    } catch { errors.dataSchema = 'Enter valid JSON for the data schema.'; }
  }
  for (const k of ['minSdk', 'maxSdk']) {
    const v = values[k];
    if (v !== '' && v != null && (!Number.isInteger(Number(v)) || Number(v) < 1 || Number(v) > 100)) errors[k] = 'Enter an API level between 1 and 100.';
  }
  if (!errors.minSdk && !errors.maxSdk && values.minSdk && values.maxSdk && Number(values.minSdk) > Number(values.maxSdk)) {
    errors.maxSdk = 'Max SDK must be greater than or equal to min SDK.';
  }
  const order = values.displayOrder;
  if (order !== '' && order != null && (!Number.isFinite(Number(order)) || Number(order) < 0 || Number(order) > 100000)) {
    errors.displayOrder = 'Enter a number between 0 and 100000.';
  }
  return errors;
}

/** Converts form values into the stored record shape (timestamps added by the service). */
export function toRegistryRecord(values) {
  const numOrNull = (v) => (v === '' || v == null ? null : Number(v));
  return {
    permissionId: str(values.permissionId).trim(),
    name: str(values.name).trim(),
    description: str(values.description).trim(),
    category: str(values.category).trim() || 'Uncategorized',
    androidPermission: str(values.androidPermission).trim(),
    permissionType: values.permissionType || 'OTHER',
    icon: str(values.icon).trim(),
    enabled: values.enabled === true,
    archived: values.archived === true,
    requiresSpecialSettings: values.requiresSpecialSettings === true,
    riskLevel: values.riskLevel || 'MEDIUM',
    displayOrder: numOrNull(values.displayOrder) ?? 0,
    minSdk: numOrNull(values.minSdk),
    maxSdk: numOrNull(values.maxSdk),
    dataModuleId: str(values.dataModuleId).trim(),
    supportedCapabilities: str(values.supportedCapabilities).trim(),
    dataSchema: values.dataSchema ? (typeof values.dataSchema === 'string' ? JSON.parse(values.dataSchema) : values.dataSchema) : null,
    consentRequired: values.consentRequired !== false,
    collectionMode: str(values.collectionMode).trim(),
    retentionPolicy: str(values.retentionPolicy).trim(),
    androidImplementation: str(values.androidImplementation).trim(),
  };
}

/** Splits a seed/import list into entries missing from the registry and entries already present. */
export function planSeed(existingRaw, seedList) {
  const existing = obj(existingRaw);
  const missing = [];
  const present = [];
  const invalid = [];
  for (const item of Array.isArray(seedList) ? seedList : []) {
    const errs = validateRegistryEntry(item, { isNew: true });
    if (Object.keys(errs).length) { invalid.push({ item, errors: errs }); continue; }
    (Object.prototype.hasOwnProperty.call(existing, item.permissionId) ? present : missing).push(item);
  }
  return { missing, present, invalid };
}

/** Accepts an array of entries or a { permissionId: entry } map (as exported). */
export function parseRegistryImport(json) {
  const data = typeof json === 'string' ? JSON.parse(json) : json;
  const list = Array.isArray(data) ? data
    : Array.isArray(data?.permissions) ? data.permissions
      : Object.entries(obj(data)).map(([id, v]) => ({ permissionId: id, ...obj(v) }));
  return list.filter((x) => x && typeof x === 'object');
}

/** New displayOrder values for moving one entry up (-1) or down (+1). Returns { id: order } or null. */
export function planMove(list, permissionId, direction) {
  const ordered = list.filter((e) => !e.archived).sort(byDisplayOrder);
  const i = ordered.findIndex((e) => e.permissionId === permissionId);
  const j = i + direction;
  if (i < 0 || j < 0 || j >= ordered.length) return null;
  const swapped = ordered.slice();
  [swapped[i], swapped[j]] = [swapped[j], swapped[i]];
  const changes = {};
  swapped.forEach((e, idx) => {
    const order = (idx + 1) * 10;
    if (e.displayOrder !== order) changes[e.permissionId] = order;
  });
  return changes;
}

/* --------------------------------------------------------------- commands */

export function normalizeCommand(uid, id, v) {
  const c = obj(v);
  return {
    id,
    uid,
    type: str(c.type),
    permissionId: str(c.permissionId),
    message: str(c.message),
    status: str(c.status) || COMMAND_STATUS.PENDING,
    requestedBy: str(c.requestedBy),
    requestedByEmail: str(c.requestedByEmail),
    createdAt: num(c.createdAt),
    updatedAt: num(c.updatedAt),
    expiresAt: num(c.expiresAt),
    deliveredAt: num(c.deliveredAt),
    respondedAt: num(c.respondedAt),
    cancelledAt: num(c.cancelledAt),
    cancelledBy: str(c.cancelledBy),
  };
}

export function flattenCommands(raw) {
  const out = [];
  for (const [uid, cmds] of Object.entries(obj(raw))) {
    for (const [id, v] of Object.entries(obj(cmds))) out.push(normalizeCommand(uid, id, v));
  }
  return out.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

export function userCommandsList(uid, raw) {
  return Object.entries(obj(raw)).map(([id, v]) => normalizeCommand(uid, id, v))
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

/** Status the admin should see: an active command past expiresAt shows as EXPIRED. */
export function effectiveCommandStatus(cmd, now) {
  if (ACTIVE_COMMAND_STATUSES.includes(cmd.status) && cmd.expiresAt && cmd.expiresAt <= now) return COMMAND_STATUS.EXPIRED;
  return cmd.status;
}

export const isCommandActive = (cmd, now) => ACTIVE_COMMAND_STATUSES.includes(effectiveCommandStatus(cmd, now));

/** Active commands whose stored status still says PENDING/DELIVERED but are past expiry. */
export const overdueCommands = (cmds, now) => cmds.filter((c) => ACTIVE_COMMAND_STATUSES.includes(c.status) && c.expiresAt && c.expiresAt <= now);

/** Latest active command per permissionId for one user's command list. */
export function activeCommandsByPermission(cmds, now) {
  const map = new Map();
  for (const c of cmds) {
    if (!isCommandActive(c, now)) continue;
    const prev = map.get(c.permissionId);
    if (!prev || (c.createdAt || 0) > (prev.createdAt || 0)) map.set(c.permissionId, c);
  }
  return map;
}

/* ------------------------------------------------------------------- logs */

export function flattenLogs(raw) {
  const out = [];
  for (const [scope, logs] of Object.entries(obj(raw))) {
    for (const [id, v] of Object.entries(obj(logs))) {
      const l = obj(v);
      if (!l.action) continue;
      out.push({
        id,
        scope,
        action: str(l.action),
        actorUid: str(l.actorUid),
        actorEmail: str(l.actorEmail),
        summary: str(l.summary),
        targetUid: str(l.targetUid) || (scope === SYSTEM_LOG_SCOPE ? '' : scope),
        timestamp: num(l.timestamp),
        details: obj(l.details),
      });
    }
  }
  return out.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
}

export function userHistoryList(user) {
  return Object.entries(obj(user?.history)).map(([id, v]) => {
    const h = obj(v);
    return { id, type: str(h.type), permissionId: str(h.permissionId), from: str(h.from), to: str(h.to), at: num(h.at) };
  }).sort((a, b) => (b.at || 0) - (a.at || 0));
}

/* --------------------------------------------------------------- overview */

export function computeOverview({ users, registry, commands, now }) {
  const active = activeRegistry(registry);
  const devices = users.filter((u) => u.hasDevice);
  const online = devices.filter((u) => u.online).length;
  let granted = 0;
  let denied = 0;
  const perPermission = active.map((entry) => {
    const counts = { GRANTED: 0, DENIED: 0, NOT_REQUESTED: 0, UNAVAILABLE: 0 };
    for (const u of devices) counts[permissionState(u, entry.permissionId).deviceStatus]++;
    granted += counts.GRANTED;
    denied += counts.DENIED;
    return { entry, counts, total: devices.length };
  });
  return {
    totalUsers: users.length,
    totalDevices: devices.length,
    online,
    offline: devices.length - online,
    granted,
    denied,
    pending: commands.filter((c) => isCommandActive(c, now)).length,
    perPermission,
    recentUsers: users.filter((u) => u.createdAt).sort((a, b) => b.createdAt - a.createdAt).slice(0, 6),
  };
}

/* -------------------------------------------------------------- retention */

/**
 * Builds a multi-path delete for data older than the retention cutoff:
 * activity logs, finished commands (never active ones) and device history entries.
 * Paths are relative to ROOT.
 */
export function planRetention({ logsRaw, commandsRaw, usersRaw, cutoff, now }) {
  const changes = {};
  let logs = 0;
  let commands = 0;
  let history = 0;
  for (const [scope, entries] of Object.entries(obj(logsRaw))) {
    for (const [id, v] of Object.entries(obj(entries))) {
      const ts = num(obj(v).timestamp);
      if (ts != null && ts < cutoff) { changes[`activityLogs/${scope}/${id}`] = null; logs++; }
    }
  }
  for (const c of flattenCommands(commandsRaw)) {
    if (c.createdAt != null && c.createdAt < cutoff && !isCommandActive(c, now)) {
      changes[`commands/${c.uid}/${c.id}`] = null; commands++;
    }
  }
  for (const [uid, u] of Object.entries(obj(usersRaw))) {
    for (const [id, v] of Object.entries(obj(obj(u).history))) {
      const at = num(obj(v).at);
      if (at != null && at < cutoff) { changes[`users/${uid}/history/${id}`] = null; history++; }
    }
  }
  return { changes, counts: { logs, commands, history } };
}
