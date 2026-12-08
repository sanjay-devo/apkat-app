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

test('admin commands: create, device delivers/approves, expired cannot be approved, admin cancels', async () => {
  const a = admin();
  const d = device();
  const now = Date.now();
  await assertSucceeds(set(ref(a, `${R}/commands/${UID}/c1`), {
    type: 'REQUEST_PERMISSION', permissionId: 'camera', status: 'PENDING',
    requestedBy: ADMIN, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), expiresAt: now + 3600_000,
  }));
  await assertFails(set(ref(d, `${R}/commands/${UID}/c9`), {
    type: 'REQUEST_PERMISSION', permissionId: 'camera', status: 'PENDING',
    requestedBy: UID, createdAt: serverTimestamp(), expiresAt: now + 3600_000,
  }));
  await assertSucceeds(update(ref(d, `${R}/commands/${UID}/c1`), { status: 'DELIVERED', deliveredAt: serverTimestamp(), updatedAt: serverTimestamp() }));
  await assertSucceeds(update(ref(d, `${R}/commands/${UID}/c1`), { status: 'USER_APPROVED', respondedAt: serverTimestamp(), updatedAt: serverTimestamp() }));
  await assertFails(update(ref(a, `${R}/commands/${UID}/c1`), { status: 'CANCELLED', updatedAt: serverTimestamp() }));

  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.database();
    await set(ref(db, `${R}/commands/${UID}/c2`), {
      type: 'REQUEST_PERMISSION', permissionId: 'camera', status: 'PENDING', requestedBy: ADMIN, createdAt: 1, expiresAt: 2,
    });
    await set(ref(db, `${R}/commands/${UID}/c3`), {
      type: 'SHOW_EXPLANATION', permissionId: 'camera', status: 'PENDING', requestedBy: ADMIN, createdAt: 1, expiresAt: now + 3600_000,
    });
  });
  await assertFails(update(ref(d, `${R}/commands/${UID}/c2`), { status: 'USER_APPROVED', updatedAt: serverTimestamp() }));
  await assertSucceeds(update(ref(d, `${R}/commands/${UID}/c2`), { status: 'EXPIRED', updatedAt: serverTimestamp() }));
  await assertSucceeds(update(ref(a, `${R}/commands/${UID}/c3`), {
    status: 'CANCELLED', cancelledAt: serverTimestamp(), cancelledBy: ADMIN, updatedAt: serverTimestamp(),
  }));
});

test('in-app account deletion: users/{uid} and commands/{uid} removed atomically', async () => {
  const d = device();
  await registerAndProfile(d);
  await env.withSecurityRulesDisabled(async (ctx) => {
    await set(ref(ctx.database(), `${R}/commands/${UID}/c1`), {
      type: 'REQUEST_PERMISSION', permissionId: 'camera', status: 'PENDING', requestedBy: ADMIN, createdAt: 1, expiresAt: Date.now() + 1e6,
    });
  });
  await assertSucceeds(update(ref(d, R), { [`users/${UID}`]: null, [`commands/${UID}`]: null }));
  await assertFails(update(ref(device(OTHER), R), { [`users/${UID}`]: null }));
});

test('admin can delete a user record; anonymous users list read only for admins', async () => {
  await registerAndProfile(device());
  await assertSucceeds(get(ref(admin(), `${R}/users`)));
  await assertSucceeds(remove(ref(admin(), `${R}/users/${UID}`)));
});
