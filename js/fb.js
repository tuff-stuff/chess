// Firebase setup + the small set of SDK functions the app uses.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  signOut, updateProfile, setPersistence, browserLocalPersistence,
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import {
  getDatabase, ref, get, set, update, push, remove, onValue, runTransaction, onDisconnect,
  serverTimestamp, query, orderByChild, limitToLast, equalTo,
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js';
import { firebaseConfig } from './firebase-config.js';

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getDatabase(app);
setPersistence(auth, browserLocalPersistence);

export {
  onAuthStateChanged, signOut, ref, get, set, update, push, remove, onValue, runTransaction,
  onDisconnect, serverTimestamp, query, orderByChild, limitToLast, equalTo,
};

let offset = 0;
onValue(ref(db, '.info/serverTimeOffset'), s => { offset = s.val() || 0; });
export const serverNow = () => Date.now() + offset;

// Usernames become Firebase email logins; passwords are padded so any length works
// (Firebase requires 6+ characters, the school wants no password rules).
const toEmail = name => `${name.toLowerCase()}@players.chess-a9a38.app`;
const toPassword = pw => `chess::${pw}::club`;

export const USERNAME_RE = /^[A-Za-z0-9_]{3,16}$/;

export let signupName = null;

export async function signUp(name, pw) {
  signupName = name;
  const cred = await createUserWithEmailAndPassword(auth, toEmail(name), toPassword(pw));
  await updateProfile(cred.user, { displayName: name });
  return cred.user;
}

export function signIn(name, pw) {
  return signInWithEmailAndPassword(auth, toEmail(name), toPassword(pw));
}

export function authMessage(err) {
  const c = err?.code || '';
  if (c.includes('email-already-in-use')) return 'That username is taken. Try another.';
  if (c.includes('invalid-credential') || c.includes('wrong-password') || c.includes('user-not-found')) return 'Wrong username or password.';
  if (c.includes('too-many-requests')) return 'Too many tries. Wait a minute and try again.';
  if (c.includes('network')) return 'No connection to the server. Check your internet.';
  if (c.includes('operation-not-allowed') || c.includes('configuration-not-found')) return 'Sign-in is not switched on in Firebase yet (Authentication → Email/Password).';
  return err?.message || 'Something went wrong.';
}
