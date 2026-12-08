import { register } from 'node:module';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
register('./hooks.mjs', import.meta.url);

// End-to-end smoke test: runs the real dashboard modules in jsdom against an in-memory
// fake of the Firebase SDK. Usage: npm i --no-save jsdom && npm run test:smoke
import { fileURLToPath } from 'node:url';
const APP = process.argv[2] || fileURLToPath(new URL('../..', import.meta.url)).replace(/\/$/, '');
const dom = new JSDOM(readFileSync(`${APP}/app.html`, 'utf8').replace(/<script[^>]*><\/script>/g, ''), { url: 'https://example.test/app.html#/overview', pretendToBeVisual: true });
const w = dom.window;
w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
w.scrollTo = () => {};
for (const k of ['window', 'document', 'navigator', 'localStorage', 'Node', 'HTMLElement', 'Event', 'KeyboardEvent', 'MouseEvent', 'location', 'history', 'URLSearchParams', 'requestAnimationFrame', 'Blob']) {
  try { Object.defineProperty(globalThis, k, { value: w[k], configurable: true, writable: true }); } catch (e) { console.log('skip', k); }
}
globalThis.requestAnimationFrame = (f) => setTimeout(f, 0);
const errors = [];
const origErr = console.error;
console.error = (...a) => { errors.push(a.map(String).join(' ')); origErr('[console.error]', ...a); };
globalThis.fetch = async (url) => ({ ok: true, json: async () => JSON.parse(readFileSync(`${APP}/data/permission-registry.seed.json`, 'utf8')) });

const store = globalThis.__store = { data: {}, listeners: new Set(), writes: [] };
const now = Date.now();
store.data = { deviceManagement: {
  admins: { admin1: { role: 'admin', status: 'active', email: 'admin@example.com', name: 'Root Admin' } },
  users: {
    u1: { profile: { name: 'Asha Rao', email: 'asha@example.com', phone: '+91 9000000001', createdAt: now - 864e5 },
      device: { deviceId: 'dev-abc-123', manufacturer: 'Google', model: 'Pixel 8', androidVersion: '14', sdkInt: 34, appVersion: '1.0.0', appVersionCode: 1, fcmToken: 'tok' },
      presence: { online: true, lastActive: now },
      consent: { telemetry: { granted: true, updatedAt: now } },
      dataSharingSettings: { selected_contacts: { enabled: true, consentStatus: 'GIVEN', updatedAt: now, purpose: 'User-selected contacts' } },
      sharedData: { selected_contacts: { updatedAt: now, records: { c1: { displayName: 'Asha Contact', phoneNumber: '+91 9000000000', updatedAt: now } } } },
      telemetry: { battery: { level: 12, charging: false }, storage: { totalBytes: 128e9, freeBytes: 20e9 }, network: { type: 'WIFI', connected: true }, updatedAt: now },
      history: { h1: { type: 'PERMISSION_CHANGE', permissionId: 'camera', from: 'NOT_REQUESTED', to: 'GRANTED', at: now - 1000 } } },
    u2: { profile: { name: 'Ben', createdAt: now - 2 * 864e5 }, device: { deviceId: 'dev-2', model: 'A52', sdkInt: 30 }, presence: { online: false, lastActive: now - 3 * 864e5 } },
    // App 1.0.2+: anonymous Firebase Auth, so the profile has no email.
    anonU3: { profile: { name: 'Chitra', phone: '+91 9000000003', createdAt: now - 3 * 864e5 },
      device: { deviceId: 'dev-3', manufacturer: 'Samsung', model: 'Galaxy A15', androidVersion: '14', sdkInt: 34, appVersion: '1.0.2', appVersionCode: 3, fcmToken: 'tok3' },
      presence: { online: true, lastActive: now } },
  },
} };

const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const text = () => $('#main')?.textContent || '';
const go = async (hash) => { w.location.hash = hash; w.dispatchEvent(new w.HashChangeEvent('hashchange')); await tick(80); };
const clickBtn = async (label, root = document) => {
  const b = [...root.querySelectorAll('button')].find((x) => x.textContent.trim() === label || x.getAttribute('aria-label') === label);
  if (!b) throw new Error(`button not found: ${label}`);
  b.click(); await tick(60); return b;
};
const check = (cond, msg) => { console.log(cond ? 'PASS' : 'FAIL', msg); if (!cond) process.exitCode = 1; };

await import(`${APP}/js/app.js`);
await tick(150);
check(text().includes('Total users'), 'overview renders');
check(text().includes('No active permissions'), 'overview shows empty registry state');

await go('#/permissions');
check(text().includes('The registry is empty'), 'registry empty state');
await clickBtn('Seed defaults');
await tick(100);
const reg = store.data.deviceManagement.permissionRegistry;
check(reg && Object.keys(reg).length === 15, `seeded 15 entries (${reg && Object.keys(reg).length})`);
check(Object.values(store.data.deviceManagement.activityLogs._system).some((l) => l.action === 'REGISTRY_SEEDED'), 'seed logged');
await clickBtn('Seed defaults'); await tick(100);
check(Object.keys(store.data.deviceManagement.permissionRegistry).length === 15, 'second seed writes nothing new');
check($$('tbody tr').length > 10, `registry table rows: ${$$('tbody tr').length}`);

// Add a brand-new permission through the form
await clickBtn('Add permission');
const modal = $('.modal');
const nameInput = modal.querySelector('input.input');
nameInput.value = 'Health Connect Steps'; nameInput.dispatchEvent(new w.Event('input'));
await clickBtn('Add permission', modal.querySelector('.modal-footer'));
await tick(100);
check(!!store.data.deviceManagement.permissionRegistry.health_connect_steps, 'new permission created with slug id');

// Move & disable
await clickBtn('Move Camera down'); await tick(60);
check(store.data.deviceManagement.permissionRegistry.camera.displayOrder > store.data.deviceManagement.permissionRegistry.microphone.displayOrder, 'reorder works');

await go('#/users');
check(text().includes('Asha Rao') && text().includes('Pixel 8'), 'users table');
const search = $('#main input[type=search]');
search.value = 'ben'; search.dispatchEvent(new w.Event('input'));
check($$('#main tbody tr').length === 1, 'search filters users');
search.value = '9000000003'; search.dispatchEvent(new w.Event('input'));
check($$('#main tbody tr').length === 1 && text().includes('Chitra'), 'search finds anonymous user by phone');
check([...$$('#main tbody tr')[0].querySelectorAll('td')].some((td) => td.textContent.trim() === '—'), 'missing email shows a dash');
await go('#/users/anonU3/profile');
check(text().includes('Chitra') && text().includes('Anonymous') && text().includes('anonU3'), 'anonymous user profile renders with sign-in method');

await go('#/users/u1/permissions');
check(text().includes('Health Connect Steps'), 'new registry entry auto-renders on user permissions');
check(!text().includes('Call Logs'), 'disabled seed entries hidden');
const cards = $$('.perm-card');
check(cards.length === 14, `permission cards: ${cards.length}`);
// toggle feature
const sw = cards[0].querySelector('input[type=checkbox]');
sw.checked = true; sw.dispatchEvent(new w.Event('change'));
await tick(100);
const firstId = Object.entries(store.data.deviceManagement.users.u1.permissions || {})[0];
check(firstId && firstId[1].featureEnabled === true && !('deviceStatus' in firstId[1]), 'feature flag written without touching deviceStatus');
// request
await clickBtn('Request', $$('.perm-card')[1]);
await clickBtn('Send request', $('.modal'));
await tick(100);
const cmds = store.data.deviceManagement.commands?.u1 || {};
const cmd = Object.values(cmds)[0];
check(cmd && cmd.status === 'PENDING' && cmd.expiresAt > now, 'command created PENDING with expiry');
check($$('.perm-card').some((c) => c.textContent.includes('Cancel request')), 'card shows pending request');

for (const tab of ['profile', 'device', 'telemetry', 'history']) {
  await go(`#/users/u1/${tab}`);
  check(!text().includes('Could not'), `profile tab ${tab} renders`);
}
check(text().includes('Camera'), 'history shows device permission change');
await go('#/users/u1/shared-data');
check(text().includes('Shared Data') && text().includes('Contacts'), 'permission-wise shared data tab renders registry modules');
check(text().includes('Asha Contact') && text().includes('+91 9000000000'), 'user-approved shared contact record renders');
await go('#/users/u2/telemetry');
check(text().includes('No telemetry consent'), 'telemetry hidden without consent');

await go('#/requests');
check(text().includes('Request permission'), 'requests table');
await clickBtn('Cancel request');
await clickBtn('Cancel request', $('.modal-footer'));
await tick(100);
check(Object.values(store.data.deviceManagement.commands.u1)[0].status === 'CANCELLED', 'cancel works');

await go('#/monitoring');
check(text().includes('Low battery') && text().includes('No consent'), 'monitoring');
await go('#/logs');
check(text().includes('Command created') || text().includes('Command cancelled'), 'logs list');
await go('#/settings');
check(text().includes('Data retention') && text().includes('2 of 3'), 'settings + FCM readiness');
await clickBtn('Save settings'); await tick(100);
check(store.data.deviceManagement.systemSettings?.dataRetentionDays === 365, 'settings saved');

await go('#/overview');
check(text().includes('Recently registered') && text().includes('Asha Rao'), 'overview with data');

// account deletion
await go('#/users/u2');
await clickBtn('Delete data');
const confirmInput = $('.modal input.input');
confirmInput.value = 'DELETE'; confirmInput.dispatchEvent(new w.Event('input'));
await clickBtn('Delete data', $('.modal-footer'));
await tick(120);
check(!store.data.deviceManagement.users.u2, 'user data deleted');
check(Object.values(store.data.deviceManagement.activityLogs._system).some((l) => l.action === 'USER_DATA_DELETED'), 'deletion logged');

// every write includes an activity log entry (except none)
const unlogged = store.writes.filter((wr) => !Object.keys(wr).some((k) => k.startsWith('activityLogs/')));
check(unlogged.length === 0, `every admin write is logged (${unlogged.length} unlogged)`);
check(errors.length === 0, `no console errors (${errors.length})`);
process.exit();
