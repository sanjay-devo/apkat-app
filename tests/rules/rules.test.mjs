/**
 * Security-rules contract tests against the Realtime Database emulator.
 * They replay the exact writes the Android app (1.0.3) and the dashboard make.
 *
 *   npm run test:rules
 *
 * Needs Java 11+ and network access the first time (firebase-tools downloads the emulator).
 */
import { readFileSync } from 'node:fs';
import { test, before, after, beforeEach } from 'node:test';
import {
  initializeTestEnvironment, assertSucceeds, assertFails,
} from '@firebase/rules-unit-testing';
import { ref, update, set, get, remove, serverTimestamp, push, child } from 'firebase/database';

const UID = 'anonDevice1';
const OTHER = 'anonDevice2';
const ADMIN = 'admin1';
const R = 'deviceManagement';
let env;

const host = (process.env.FIREBASE_DATABASE_EMULATOR_HOST || '127.0.0.1:9000').split(':');

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'apkat-rules-test',
    database: {
      host: host[0], port: Number(host[1]),
      rules: readFileSync(new URL('../../database.rules.json', import.meta.url), 'utf8'),
    },
  });
});
after(async () => { await env?.cleanup(); });

beforeEach(async () => {
  await env.clearDatabase();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.database();
    await set(ref(db, `${R}/admins/${ADMIN}`), { status: 'active' });
    await set(ref(db, `${R}/permissionRegistry/camera`), {
      permissionId: 'camera', name: 'Camera', enabled: true, displayOrder: 1, createdAt: 1, updatedAt: 1,
    });
  });
});

// Anonymous Auth: no email, no email_verified (exactly what signInAnonymously() produces).
const device = (uid = UID) => env.authenticatedContext(uid, { firebase: { sign_in_provider: 'anonymous' } }).database();
const admin = () => env.authenticatedContext(ADMIN, { email: 'a@example.com', email_verified: true }).database();
const anonRead = () => env.unauthenticatedContext().database();

async function registerAndProfile(db, uid = UID) {
  const key = push(child(ref(db), `${R}/users/${uid}/history`)).key;
  await update(ref(db, `${R}/users/${uid}`), {
    'consent/termsAcceptedAt': serverTimestamp(),
    'consent/privacyPolicyVersion': '2026-01',
    'profile/name': 'Test User',
    'profile/createdAt': serverTimestamp(),
    'profile/updatedAt': serverTimestamp(),
    'device/deviceId': 'dev-123',
    'device/appVersion': '1.0.3',
    'device/appVersionCode': 4,
    'device/sdkInt': 34,
    'device/registeredAt': serverTimestamp(),
    'device/updatedAt': serverTimestamp(),
    [`history/${key}`]: { type: 'DEVICE_REGISTERED', at: serverTimestamp() },
  });
}

test('anonymous user: terms, profile without email/phone, atomic device registration', async () => {
  await assertSucceeds(registerAndProfile(device()));
});

test('profile createdAt is immutable and unknown profile keys are rejected', async () => {
  const db = device();
  await registerAndProfile(db);
  await assertFails(set(ref(db, `${R}/users/${UID}/profile/createdAt`), 5));
  await assertFails(set(ref(db, `${R}/users/${UID}/profile/nickname`), 'x'));
});

test('a device cannot read or write another user, the registry needs auth', async () => {
  await assertFails(get(ref(device(), `${R}/users/${OTHER}`)));
  await assertFails(set(ref(device(), `${R}/users/${OTHER}/profile/name`), 'x'));
  await assertFails(get(ref(anonRead(), `${R}/permissionRegistry`)));
  await assertSucceeds(get(ref(device(), `${R}/permissionRegistry`)));
});

test('anonymous user can never act as admin', async () => {
  await assertFails(get(ref(device(), `${R}/users`)));
  await assertFails(set(ref(device(), `${R}/users/${UID}/permissions/camera/featureEnabled`), true));
});

test('permission report: status + consent + history in one atomic update', async () => {
  const db = device();
  const key = push(child(ref(db), `${R}/users/${UID}/history`)).key;
  await assertSucceeds(update(ref(db, `${R}/users/${UID}`), {
    'permissions/camera/deviceStatus': 'GRANTED',
    'permissions/camera/consent': 'GIVEN',
    'permissions/camera/updatedAt': serverTimestamp(),
    'permissions/camera/reportedBy': 'device',
    [`history/${key}`]: { type: 'PERMISSION_CHANGE', permissionId: 'camera', from: 'NOT_REQUESTED', to: 'GRANTED', at: serverTimestamp() },
  }));
  // A bad enum makes the whole multi-location update fail (nothing partial is written).
  const key2 = push(child(ref(db), `${R}/users/${UID}/history`)).key;
  await assertFails(update(ref(db, `${R}/users/${UID}`), {
    'permissions/camera/deviceStatus': 'MAYBE',
    [`history/${key2}`]: { type: 'PERMISSION_CHANGE', at: serverTimestamp() },
  }));
  const snap = await get(ref(db, `${R}/users/${UID}/history/${key2}`));
  if (snap.exists()) throw new Error('partial write leaked a history entry');
  // History entries are append-only for the device.
  await assertFails(set(ref(db, `${R}/users/${UID}/history/${key}/to`), 'DENIED'));
});

test('telemetry: rejected without consent; consent+history atomic; withdrawal erases atomically', async () => {
  const db = device();
  await assertFails(set(ref(db, `${R}/users/${UID}/telemetry`), { updatedAt: serverTimestamp() }));
  const k1 = push(child(ref(db), `${R}/users/${UID}/history`)).key;
  await assertSucceeds(update(ref(db, `${R}/users/${UID}`), {
    'consent/telemetry': { granted: true, updatedAt: serverTimestamp() },
    [`history/${k1}`]: { type: 'TELEMETRY_CONSENT_CHANGE', from: 'NOT_ASKED', to: 'GIVEN', at: serverTimestamp() },
  }));
  await assertSucceeds(set(ref(db, `${R}/users/${UID}/telemetry`), {
    updatedAt: serverTimestamp(), network: { type: 'WIFI', connected: true },
  }));
  // Stop all sharing (1.0.3): consent false + history + telemetry removal in one update.
  const k2 = push(child(ref(db), `${R}/users/${UID}/history`)).key;
  await assertSucceeds(update(ref(db, `${R}/users/${UID}`), {
    'consent/telemetry': { granted: false, updatedAt: serverTimestamp() },
    [`history/${k2}`]: { type: 'TELEMETRY_CONSENT_CHANGE', from: 'GIVEN', to: 'WITHDRAWN', at: serverTimestamp() },
    telemetry: null,
  }));
  if ((await get(ref(db, `${R}/users/${UID}/telemetry`))).exists()) throw new Error('telemetry not erased');
  await assertFails(set(ref(db, `${R}/users/${UID}/telemetry`), { updatedAt: serverTimestamp() }));
});

test('shared module data: upload needs consent, owner can always delete it', async () => {
  const db = device();
  const base = `${R}/users/${UID}`;
  await assertFails(set(ref(db, `${base}/sharedData/location`), { updatedAt: serverTimestamp() }));
  await assertSucceeds(set(ref(db, `${base}/dataSharingSettings/location`), { enabled: true, consentStatus: 'GIVEN', updatedAt: serverTimestamp() }));
  await assertSucceeds(set(ref(db, `${base}/sharedData/location`), { updatedAt: serverTimestamp(), records: { r1: { lat: 1 } } }));
  await assertSucceeds(set(ref(db, `${base}/dataSharingSettings/location`), { enabled: false, consentStatus: 'WITHDRAWN', updatedAt: serverTimestamp() }));
  await assertFails(set(ref(db, `${base}/sharedData/location`), { updatedAt: serverTimestamp() }));
  await assertSucceeds(remove(ref(db, `${base}/sharedData/location`)));
});

test('app usage: owner can upload the consented daily snapshot and withdraw by clearing snapshots', async () => {
  const db = device();
  const base = `${R}/users/${UID}/appUsage`;
  const now = Date.now();
  const snapshot = {
    date: '2026-12-09', windowStart: now - 86_400_000, windowEnd: now,
    totalForegroundMs: 60_000, appCount: 1,
    apps: { com_example_app: { packageName: 'com.example.app', appName: 'Example App', foregroundMs: 60_000, lastUsedAt: now - 500 } },
  };
  await assertSucceeds(set(ref(db, base), {
    enabled: true, consentStatus: 'GIVEN', consentAt: serverTimestamp(), consentVersion: 'app-usage-2026-12',
    usageAccessGranted: true, updatedAt: serverTimestamp(), today: snapshot, daily: { '2026-12-09': snapshot },
  }));
  await assertFails(set(ref(device(OTHER), base), { enabled: true, consentStatus: 'GIVEN', consentAt: serverTimestamp() }));
  await assertFails(set(ref(db, `${base}/today/apps/com_example_app/extra`), 'unexpected'));
  await assertSucceeds(update(ref(db, base), {
    enabled: false, consentStatus: 'WITHDRAWN', today: null, daily: null, updatedAt: serverTimestamp(),
  }));
  const after = await get(ref(db, base));
  if (after.child('today').exists() || after.child('daily').exists()) throw new Error('withdrawal did not clear app usage snapshots');
});
test('contacts: owner uploads consented contact names, phones and emails; admin can read; withdrawal clears list', async () => {
  const db = device();
  const base = `${R}/users/${UID}/contacts`;
  const now = Date.now();
  const payload = {
    enabled: true, consentStatus: 'GIVEN', consentAt: serverTimestamp(), consentVersion: 'contacts-2026-12',
    purpose: 'automation', contactsGranted: true, count: 1, updatedAt: serverTimestamp(),
    list: { c_123: { name: 'Asha Contact', phones: ['+91 9876543210'], emails: ['asha@example.com'] } },
  };
  await assertSucceeds(set(ref(db, base), payload));
  await assertFails(set(ref(device(OTHER), base), payload));
  await assertFails(set(ref(db, `${base}/list/c_123/secret`), 'not allowed'));
  await assertSucceeds(get(ref(admin(), `${R}/users/${UID}/contacts`)));
  await assertSucceeds(update(ref(db, base), {
    enabled: false, consentStatus: 'WITHDRAWN', list: null, count: null, updatedAt: serverTimestamp(),
  }));
  const after = await get(ref(db, base));
  if (after.child('list').exists() || after.child('count').exists()) throw new Error('withdrawal did not clear contacts');
  // A fresh opt-in after withdrawal is valid. The previous assertion incorrectly
  // treated re-consent as forbidden, although the rules intentionally allow it.
  await assertSucceeds(set(ref(db, base), payload));
  // A withdrawn record must never retain contact data or a count.
  await assertFails(set(ref(db, base), {
    enabled: false, consentStatus: 'WITHDRAWN', consentAt: serverTimestamp(),
    consentVersion: 'contacts-2026-12', purpose: 'automation', contactsGranted: false,
    count: 1, updatedAt: serverTimestamp(),
    list: { c_123: { name: 'Asha Contact', phones: ['+91 9876543210'], emails: ['asha@example.com'] } },
  }));
});
test('phone info: owner uploads consented SIM metadata; foreign writes fail; withdrawal clears sensitive SIM data', async () => {
  const db = device();
  const base = `${R}/users/${UID}/phoneInfo`;
  const payload = {
    enabled: true, consentStatus: 'GIVEN', consentAt: serverTimestamp(),
    consentVersion: 'phone-2026-12', purpose: 'automation', phoneGranted: true,
    simCount: 1, sims: {
      s_0_12: { slot: 0, carrierName: 'Example Carrier', displayName: 'Primary SIM', countryIso: 'in', number: '+919876543210' },
    },
    networkOperator: 'Example Operator', phoneType: 'GSM', updatedAt: serverTimestamp(),
  };
  await assertSucceeds(set(ref(db, base), payload));
  await assertFails(set(ref(device(OTHER), base), payload));
  await assertFails(set(ref(db, `${base}/sims/s_0_12/imei`), 'not-allowed'));
  await assertFails(set(ref(db, base), { ...payload, phoneType: 'UNKNOWN' }));
  await assertSucceeds(get(ref(admin(), `${R}/users/${UID}/phoneInfo`)));
  await assertSucceeds(update(ref(db, base), {
    enabled: false, consentStatus: 'WITHDRAWN', sims: null, simCount: null,
    networkOperator: null, phoneType: null, updatedAt: serverTimestamp(),
  }));
  const after = await get(ref(db, base));
  for (const key of ['sims', 'simCount', 'networkOperator', 'phoneType']) {
    if (after.child(key).exists()) throw new Error(`phone withdrawal did not clear ${key}`);
  }
  await assertFails(set(ref(db, base), {
    enabled: false, consentStatus: 'WITHDRAWN', consentAt: serverTimestamp(),
    consentVersion: 'phone-2026-12', purpose: 'automation', phoneGranted: false,
    simCount: 1, sims: payload.sims, updatedAt: serverTimestamp(),
  }));
});
test('admin-initiated permission commands are rejected for admins and devices', async () => {
  const a = admin();
  const d = device();
  const payload = {
    type: 'REQUEST_PERMISSION', permissionId: 'camera', status: 'PENDING',
    requestedBy: ADMIN, createdAt: serverTimestamp(), expiresAt: Date.now() + 3600_000,
  };
  await assertFails(set(ref(a, `${R}/commands/${UID}/c1`), payload));
  await assertFails(set(ref(d, `${R}/commands/${UID}/c1`), payload));
  await assertFails(get(ref(a, `${R}/commands`)));
  await assertFails(get(ref(d, `${R}/commands/${UID}`)));
});

test('in-app account deletion: user record removed atomically', async () => {
  const d = device();
  await registerAndProfile(d);
  await assertSucceeds(update(ref(d, R), { [`users/${UID}`]: null }));
  await assertFails(update(ref(device(OTHER), R), { [`users/${UID}`]: null }));
});

test('admin can delete a user record; anonymous users list read only for admins', async () => {
  await registerAndProfile(device());
  await assertSucceeds(get(ref(admin(), `${R}/users`)));
  await assertSucceeds(remove(ref(admin(), `${R}/users/${UID}`)));
});
