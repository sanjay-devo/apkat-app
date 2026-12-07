import { auth, db } from '../config/firebase.js';
import {
  signInWithEmailAndPassword, signOut as fbSignOut, onAuthStateChanged, sendEmailVerification,
  sendPasswordResetEmail, setPersistence, browserLocalPersistence, browserSessionPersistence,
} from '../vendor/firebase-auth.js';
import { ref, get } from '../vendor/firebase-database.js';
import { PATHS } from './paths.js';

let currentAdmin = null;

export const getCurrentAdmin = () => currentAdmin;

/** Resolves with the restored Firebase user (or null) once auth state is known. */
export function waitForUser() {
  return new Promise((resolve) => {
    const un = onAuthStateChanged(auth, (user) => { un(); resolve(user); });
  });
}

export function onAuthChange(cb) {
  return onAuthStateChanged(auth, cb);
}

export async function signIn(email, password, remember = true) {
  await setPersistence(auth, remember ? browserLocalPersistence : browserSessionPersistence);
  const cred = await signInWithEmailAndPassword(auth, String(email).trim(), password);
  return cred.user;
}

/**
 * Confirms the signed-in user is an active, email-verified admin.
 * The authoritative check is in the Security Rules (isAdmin); this mirrors it so
 * the UI can explain why access is refused.
 * @returns {{ok: true, admin} | {ok: false, reason: 'unverified'|'not-admin'|'disabled'}}
 */
export async function verifyAdmin(user) {
  await user.reload();
  if (!user.emailVerified) return { ok: false, reason: 'unverified' };
  await user.getIdToken(true); // refresh so the token carries email_verified=true
  let record;
  try {
    record = (await get(ref(db, PATHS.admin(user.uid)))).val();
  } catch (err) {
    if (/permission/i.test(`${err?.code} ${err?.message}`)) return { ok: false, reason: 'not-admin' };
    throw err;
  }
  if (!record) return { ok: false, reason: 'not-admin' };
  if (record.status !== 'active') return { ok: false, reason: 'disabled' };
  return {
    ok: true,
    admin: { uid: user.uid, email: user.email || '', name: record.name || '', role: record.role || 'admin' },
  };
}

/**
 * Guard for app.html. Redirects to the login page unless an authorised admin is
 * signed in. Never resolves when redirecting.
 */
export async function requireAdmin() {
  const user = await waitForUser();
  if (!user) return redirect('index.html');
  let result;
  try {
    result = await verifyAdmin(user);
  } catch (err) {
    console.error(err);
    return redirect('index.html?reason=error');
  }
  if (!result.ok) {
    await fbSignOut(auth);
    return redirect(`index.html?reason=${encodeURIComponent(result.reason)}`);
  }
  currentAdmin = result.admin;
  return currentAdmin;
}

export async function signOut() {
  currentAdmin = null;
  await fbSignOut(auth);
}

export const resendVerification = (user) => sendEmailVerification(user);
export const resetPassword = (email) => sendPasswordResetEmail(auth, String(email).trim());

export function authErrorMessage(err) {
  switch (err?.code) {
    case 'auth/invalid-email': return 'Enter a valid email address.';
    case 'auth/user-disabled': return 'This account has been disabled.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
    case 'auth/invalid-login-credentials': return 'Email or password is incorrect.';
    case 'auth/too-many-requests': return 'Too many attempts. Wait a few minutes, or reset your password.';
    case 'auth/network-request-failed': return 'Network error. Check your connection and try again.';
    case 'auth/operation-not-allowed': return 'Email/Password sign-in is not enabled for this Firebase project.';
    default: return err?.message || 'Sign-in failed. Please try again.';
  }
}

function redirect(url) {
  window.location.replace(url);
  return new Promise(() => {});
}
