import { initializeApp } from '../vendor/firebase-app.js';
import { getAuth } from '../vendor/firebase-auth.js';
import { getDatabase } from '../vendor/firebase-database.js';

/**
 * Public Firebase web client configuration.
 *
 * This is NOT a secret and grants no access by itself. Every read and write is
 * authorised by Firebase Authentication plus the Realtime Database Security
 * Rules in /database.rules.json. Never put service-account keys, server keys
 * or any other credential in client code.
 */
export const firebaseConfig = {
  apiKey: 'AIzaSyByxbFjjM9irJrmkT3Lq19gwnNIlbjYcno',
  authDomain: 'apkat-app.firebaseapp.com',
  databaseURL: 'https://apkat-app-default-rtdb.firebaseio.com',
  projectId: 'apkat-app',
  storageBucket: 'apkat-app.firebasestorage.app',
  messagingSenderId: '834314413139',
  appId: '1:834314413139:web:99148f7780187d180bd2a6',
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getDatabase(app);
