import { PATHS, LOG_ACTIONS, PERMISSION_TYPES, RISK_LEVELS } from './paths.js';
import { atomicUpdate, rel, readOnce, SERVER_TIME } from './db.js';
import { logChange } from './logs.js';
import { planSeed, planMove, toRegistryRecord, validateRegistryEntry } from '../lib/model.js';

/**
 * Permission Registry service. The registry is the single source of truth for
 * which permissions exist; UI components render whatever entries it contains.
 */

/** Form schema for registry entries. The form component renders it generically. */
export const REGISTRY_FIELDS = Object.freeze([
  { key: 'name', label: 'Display name', type: 'text', required: true, maxLength: 80 },
  { key: 'permissionId', label: 'Permission ID', type: 'text', required: true, createOnly: true, maxLength: 64, mono: true,
    help: 'Stable key the Android app reports against. Lowercase letters, digits and underscores. Cannot be changed later.' },
  { key: 'description', label: 'Description', type: 'textarea', maxLength: 500, span: 2,
    help: 'Shown to admins. Explain what the app feature uses this for.' },
  { key: 'category', label: 'Category', type: 'text', maxLength: 40, datalist: 'categories' },
  { key: 'androidPermission', label: 'Android identifier', type: 'text', maxLength: 200, mono: true,
    help: 'e.g. android.permission.X or a Settings action. The Android app maps this to the right API.' },
  { key: 'permissionType', label: 'Permission type', type: 'select', options: PERMISSION_TYPES },
  { key: 'riskLevel', label: 'Risk level', type: 'select', options: RISK_LEVELS },
  { key: 'minSdk', label: 'Min Android SDK', type: 'number', min: 1, max: 100, help: 'Optional. Lowest API level where this applies.' },
  { key: 'maxSdk', label: 'Max Android SDK', type: 'number', min: 1, max: 100, help: 'Optional. Highest API level where this applies.' },
  { key: 'dataModuleId', label: 'Data module ID', type: 'text', maxLength: 64, mono: true, help: 'Optional stable ID for a user-consented shared-data module.' },
  { key: 'supportedCapabilities', label: 'Supported capabilities', type: 'text', maxLength: 500, help: 'Comma-separated capability IDs; APK support is still required.' },
  { key: 'dataSchema', label: 'Data schema (JSON)', type: 'textarea', maxLength: 4000, span: 2, help: 'JSON object containing a fields array.' },
  { key: 'collectionMode', label: 'Collection mode', type: 'text', maxLength: 40 },
  { key: 'retentionPolicy', label: 'Retention policy', type: 'text', maxLength: 300 },
  { key: 'androidImplementation', label: 'Android implementation notes', type: 'textarea', maxLength: 500, span: 2 },
  { key: 'consentRequired', label: 'Require separate data-sharing consent', type: 'checkbox', span: 2, help: 'Keep enabled for user data modules.' },
  { key: 'displayOrder', label: 'Display order', type: 'number', min: 0, max: 100000 },
  { key: 'icon', label: 'Icon', type: 'icon', span: 2 },
  { key: 'requiresSpecialSettings', label: 'Requires special Android settings approval', type: 'checkbox', span: 2,
    help: 'The user must approve this in a system Settings screen rather than a runtime dialog.' },
  { key: 'enabled', label: 'Enabled (shown on user permission screens)', type: 'checkbox', span: 2 },
]);

export const DEFAULT_ENTRY_VALUES = Object.freeze({
  permissionType: 'RUNTIME', riskLevel: 'MEDIUM', enabled: true, requiresSpecialSettings: false, icon: 'shield',
});

const entryPath = (id) => rel(PATHS.registryEntry(id));
const stripNulls = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined));

export async function createEntry(values, existingIds) {
  const errors = validateRegistryEntry(values, { isNew: true, existingIds });
  if (Object.keys(errors).length) throw Object.assign(new Error('Fix the highlighted fields.'), { fieldErrors: errors });
  const record = toRegistryRecord(values);
  const current = await readOnce(PATHS.registryEntry(record.permissionId));
  if (current) throw Object.assign(new Error('A permission with this ID already exists.'), { fieldErrors: { permissionId: 'Already exists.' } });
  return atomicUpdate({
    [entryPath(record.permissionId)]: { ...stripNulls(record), createdAt: SERVER_TIME(), updatedAt: SERVER_TIME() },
    ...logChange(LOG_ACTIONS.REGISTRY_CREATED, { summary: `Added permission "${record.name}"`, details: { permissionId: record.permissionId } }),
  });
}

export function updateEntry(entry, values) {
  const errors = validateRegistryEntry(values, { isNew: false });
  if (Object.keys(errors).length) return Promise.reject(Object.assign(new Error('Fix the highlighted fields.'), { fieldErrors: errors }));
  const record = toRegistryRecord({ ...values, permissionId: entry.permissionId, archived: entry.archived });
  const base = entryPath(entry.permissionId);
  const changes = {};
  const changed = [];
  for (const [k, v] of Object.entries(record)) {
    if (k === 'permissionId' || k === 'archived') continue;
    if ((entry[k] ?? null) !== (v ?? null)) changed.push(k);
    changes[`${base}/${k}`] = v;
  }
  changes[`${base}/updatedAt`] = SERVER_TIME();
  return atomicUpdate({
    ...changes,
    ...logChange(LOG_ACTIONS.REGISTRY_UPDATED, {
      summary: `Edited permission "${record.name}"${changed.length ? ` (${changed.join(', ')})` : ''}`,
      details: { permissionId: entry.permissionId, fields: changed.join(',') },
    }),
  });
}

export function setEnabled(entry, enabled) {
  const base = entryPath(entry.permissionId);
  return atomicUpdate({
    [`${base}/enabled`]: enabled === true,
    [`${base}/updatedAt`]: SERVER_TIME(),
    ...logChange(enabled ? LOG_ACTIONS.REGISTRY_ENABLED : LOG_ACTIONS.REGISTRY_DISABLED, {
      summary: `${enabled ? 'Enabled' : 'Disabled'} permission "${entry.name}"`, details: { permissionId: entry.permissionId },
    }),
  });
}

export function setArchived(entry, archived) {
  const base = entryPath(entry.permissionId);
  return atomicUpdate({
    [`${base}/archived`]: archived === true,
    [`${base}/updatedAt`]: SERVER_TIME(),
    ...logChange(archived ? LOG_ACTIONS.REGISTRY_ARCHIVED : LOG_ACTIONS.REGISTRY_RESTORED, {
      summary: `${archived ? 'Archived' : 'Restored'} permission "${entry.name}"`, details: { permissionId: entry.permissionId },
    }),
  });
}

/** Permanently deletes a registry entry. Device-reported states keyed by this ID stay with each user. */
export function deleteEntry(entry) {
  return atomicUpdate({
    [entryPath(entry.permissionId)]: null,
    ...logChange(LOG_ACTIONS.REGISTRY_DELETED, { summary: `Deleted permission "${entry.name}"`, details: { permissionId: entry.permissionId } }),
  });
}

export function moveEntry(list, entry, direction) {
  const plan = planMove(list, entry.permissionId, direction);
  if (!plan || !Object.keys(plan).length) return Promise.resolve(false);
  const changes = {};
  for (const [id, order] of Object.entries(plan)) {
    changes[`${entryPath(id)}/displayOrder`] = order;
    changes[`${entryPath(id)}/updatedAt`] = SERVER_TIME();
  }
  return atomicUpdate({
    ...changes,
    ...logChange(LOG_ACTIONS.REGISTRY_REORDERED, {
      summary: `Moved "${entry.name}" ${direction < 0 ? 'up' : 'down'}`, details: { permissionId: entry.permissionId },
    }),
  }).then(() => true);
}

export async function loadSeedFile() {
  const url = new URL('../../data/permission-registry.seed.json', import.meta.url);
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`Could not load the seed file (${res.status}).`);
  const data = await res.json();
  return Array.isArray(data) ? data : data.permissions || [];
}

/**
 * Writes entries that are not yet in the registry. With overwrite=true, entries
 * already present are replaced (keeping their createdAt). Returns counts.
 */
export async function importEntries(list, { overwrite = false, action = LOG_ACTIONS.REGISTRY_IMPORTED, label = 'Imported' } = {}) {
  const existing = (await readOnce(PATHS.registry())) || {};
  const { missing, present, invalid } = planSeed(existing, list);
  const toWrite = overwrite ? [...missing, ...present] : missing;
  if (!toWrite.length) return { written: 0, skipped: present.length, invalid: invalid.length };
  const changes = {};
  for (const item of toWrite) {
    const record = toRegistryRecord({ enabled: true, ...item });
    const prev = existing[record.permissionId];
    changes[entryPath(record.permissionId)] = {
      ...stripNulls(record),
      createdAt: typeof prev?.createdAt === 'number' ? prev.createdAt : SERVER_TIME(),
      updatedAt: SERVER_TIME(),
    };
  }
  Object.assign(changes, logChange(action, {
    summary: `${label} ${toWrite.length} permission ${toWrite.length === 1 ? 'entry' : 'entries'}`,
    details: { written: toWrite.length, skipped: overwrite ? 0 : present.length, invalid: invalid.length },
  }));
  await atomicUpdate(changes);
  return { written: toWrite.length, skipped: overwrite ? 0 : present.length, invalid: invalid.length };
}

/** Seeds the default registry. Only entries that are missing are written. */
export async function seedDefaults() {
  const seed = await loadSeedFile();
  return importEntries(seed, { overwrite: false, action: LOG_ACTIONS.REGISTRY_SEEDED, label: 'Seeded' });
}

export function exportRegistryJson(list) {
  const permissions = list.map((e) => {
    const { createdAt, updatedAt, ...rest } = e;
    return rest;
  });
  return JSON.stringify({ exportedAt: new Date().toISOString(), permissions }, null, 2);
}
