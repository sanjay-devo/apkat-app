// Unit tests for the pure data model. Run: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  normalizeUsers, normalizeRegistry, computeOverview, permissionState, effectiveCommandStatus, flattenCommands,
  flattenLogs, planSeed, planMove, planRetention, validateRegistryEntry, slugify, parseRegistryImport,
  isSupportedOnDevice, activeCommandsByPermission, activeRegistry, displayName, contactLine, authMethod,
} from '../js/lib/model.js';
import { humanize, formatBytes, toCsv } from '../js/lib/format.js';

const seed = JSON.parse(readFileSync(new URL('../data/permission-registry.seed.json', import.meta.url))).permissions;
const now = 1_800_000_000_000;

const registryRaw = {
  cam: { permissionId: 'cam', name: 'Cam', enabled: true, displayOrder: 20 },
  mic: { permissionId: 'mic', name: 'Mic', enabled: true, displayOrder: 10 },
  old: { permissionId: 'old', name: 'Old', enabled: true, archived: true, displayOrder: 5 },
  off: { permissionId: 'off', name: 'Off', enabled: false, displayOrder: 30 },
};
const usersRaw = {
  u1: { profile: { name: 'Ana', createdAt: 3 }, device: { deviceId: 'd1', sdkInt: 34 }, presence: { online: true }, permissions: { cam: { deviceStatus: 'GRANTED' }, mic: { deviceStatus: 'DENIED' } } },
  u2: { profile: { name: 'Ben', createdAt: 5 }, device: { deviceId: 'd2', sdkInt: 28 }, presence: { online: false }, permissions: { cam: { deviceStatus: 'DENIED' }, old: { deviceStatus: 'GRANTED' } } },
  u3: { profile: { name: 'Cy', createdAt: 4 } },
};
const commandsRaw = {
  u1: {
    c1: { type: 'REQUEST_PERMISSION', permissionId: 'cam', status: 'PENDING', createdAt: now - 10, expiresAt: now + 1000 },
    c2: { type: 'REQUEST_PERMISSION', permissionId: 'mic', status: 'DELIVERED', createdAt: now - 20, expiresAt: now - 1 },
    c3: { type: 'SHOW_EXPLANATION', permissionId: 'mic', status: 'USER_APPROVED', createdAt: now - 30, expiresAt: now + 5 },
  },
};

test('registry is sorted by displayOrder and active excludes archived/disabled', () => {
  const reg = normalizeRegistry(registryRaw);
  assert.deepEqual(reg.map((e) => e.permissionId), ['old', 'mic', 'cam', 'off']);
  assert.deepEqual(activeRegistry(reg).map((e) => e.permissionId), ['mic', 'cam']);
});

test('overview is computed only from data, counting active registry entries', () => {
  const o = computeOverview({ users: normalizeUsers(usersRaw), registry: normalizeRegistry(registryRaw), commands: flattenCommands(commandsRaw), now });
  assert.equal(o.totalUsers, 3);
  assert.equal(o.totalDevices, 2);
  assert.equal(o.online, 1);
  assert.equal(o.offline, 1);
  assert.equal(o.granted, 1); // archived 'old' is ignored
  assert.equal(o.denied, 2);
  assert.equal(o.pending, 1); // c2 is past expiry
  assert.equal(o.recentUsers[0].name, 'Ben');
});

test('a new registry entry shows up in overview without code changes', () => {
  const reg = normalizeRegistry({ ...registryRaw, brand_new: { name: 'Brand new', enabled: true, displayOrder: 1 } });
  const o = computeOverview({ users: normalizeUsers(usersRaw), registry: reg, commands: [], now });
  assert.ok(o.perPermission.some((p) => p.entry.permissionId === 'brand_new' && p.counts.NOT_REQUESTED === 2));
});

test('permission state defaults to NOT_REQUESTED and ignores unknown values', () => {
  const [u] = normalizeUsers({ x: { permissions: { a: { deviceStatus: 'HACKED', featureEnabled: true } } } });
  const s = permissionState(u, 'a');
  assert.equal(s.deviceStatus, 'NOT_REQUESTED');
  assert.equal(s.reported, false);
  assert.equal(s.featureEnabled, true);
  assert.equal(permissionState(u, 'missing').consent, 'NOT_ASKED');
});

test('commands past expiresAt display as EXPIRED and are not pending', () => {
  const cmds = flattenCommands(commandsRaw);
  const c2 = cmds.find((c) => c.id === 'c2');
  assert.equal(effectiveCommandStatus(c2, now), 'EXPIRED');
  const map = activeCommandsByPermission(cmds, now);
  assert.equal(map.get('cam').id, 'c1');
  assert.equal(map.has('mic'), false);
});

test('SDK scoping', () => {
  const [u] = normalizeUsers({ a: { device: { deviceId: 'x', sdkInt: 30 } } });
  assert.equal(isSupportedOnDevice({ minSdk: 33 }, u), false);
  assert.equal(isSupportedOnDevice({ minSdk: 29 }, u), true);
  assert.equal(isSupportedOnDevice({ maxSdk: 29 }, u), false);
});

test('seed file has 15 valid defaults and seeding only writes missing entries', () => {
  assert.equal(seed.length, 15);
  const plan = planSeed({ camera: { name: 'Camera' } }, seed);
  assert.equal(plan.invalid.length, 0, JSON.stringify(plan.invalid));
  assert.equal(plan.present.length, 1);
  assert.equal(plan.missing.length, 14);
  assert.equal(new Set(seed.map((s) => s.permissionId)).size, 15);
});

test('registry validation mirrors the rules', () => {
  assert.ok(validateRegistryEntry({ permissionId: 'Bad Id', name: '' }, { isNew: true }).permissionId);
  assert.ok(validateRegistryEntry({ permissionId: 'ok_id', name: '' }, { isNew: true }).name);
  assert.ok(validateRegistryEntry({ permissionId: 'ok_id', name: 'x' }, { isNew: true, existingIds: new Set(['ok_id']) }).permissionId);
  assert.ok(validateRegistryEntry({ name: 'x', minSdk: 33, maxSdk: 30 }).maxSdk);
  assert.deepEqual(validateRegistryEntry({ permissionId: 'ok_id', name: 'x', minSdk: '', displayOrder: 10 }, { isNew: true }), {});
  assert.equal(slugify('Display Over Other Apps'), 'display_over_other_apps');
});

test('moving entries renumbers display order', () => {
  const reg = normalizeRegistry(registryRaw);
  const plan = planMove(reg, 'cam', -1);
  assert.deepEqual(plan, { cam: 10, mic: 20 }); // off keeps 30
  assert.equal(planMove(reg, 'mic', -1), null);
});

test('import accepts an export file, an array, or an id map', () => {
  assert.equal(parseRegistryImport(JSON.stringify({ permissions: [{ permissionId: 'a', name: 'A' }] })).length, 1);
  assert.equal(parseRegistryImport([{ permissionId: 'a' }, null]).length, 1);
  assert.equal(parseRegistryImport({ a: { name: 'A' } })[0].permissionId, 'a');
});

test('retention never deletes active commands', () => {
  const { changes, counts } = planRetention({
    logsRaw: { _system: { l1: { action: 'X', timestamp: 1 }, l2: { action: 'X', timestamp: now } } },
    commandsRaw: { u1: { a: { status: 'PENDING', createdAt: 1, expiresAt: now + 100 }, b: { status: 'USER_DENIED', createdAt: 1 } } },
    usersRaw: { u1: { history: { h1: { at: 1 }, h2: { at: now } } } },
    cutoff: now - 1000,
    now,
  });
  assert.deepEqual(counts, { logs: 1, commands: 1, history: 1 });
  assert.ok('commands/u1/b' in changes);
  assert.ok(!('commands/u1/a' in changes));
});

test('logs flatten with system scope and sort newest first', () => {
  const logs = flattenLogs({ _system: { a: { action: 'A', timestamp: 1 } }, u1: { b: { action: 'B', timestamp: 2, targetUid: 'u1' } } });
  assert.equal(logs[0].action, 'B');
  assert.equal(logs[1].targetUid, '');
});

test('format helpers', () => {
  assert.equal(humanize('USER_APPROVED'), 'User approved');
  assert.equal(formatBytes(1536), '1.5 KB');
  assert.equal(toCsv([{ a: 'x,"y"' }], [{ label: 'a', value: (r) => r.a }]), 'a\n"x,""y"""');
});

test('anonymous users (no email) get sensible display values', () => {
  const [anon, legacy, bare] = normalizeUsers({
    a: { profile: { name: '', phone: '+91 9000000003', createdAt: 1 }, device: { deviceId: 'd', appVersionCode: 3 } },
    b: { profile: { name: 'Bo', email: 'bo@example.com', createdAt: 1 }, device: { deviceId: 'e', appVersionCode: 2 } },
    c: { profile: { name: 'Cy', createdAt: 1 } },
  });
  assert.equal(anon.email, '');
  assert.equal(displayName(anon), '+91 9000000003');
  assert.equal(contactLine(anon), '+91 9000000003');
  assert.equal(authMethod(anon), 'anonymous');
  assert.equal(authMethod(legacy), 'email');
  assert.equal(authMethod(bare), 'unknown');
  assert.equal(contactLine(bare), '');
  assert.equal(displayName({ uid: 'xyz' }), 'xyz');
});
