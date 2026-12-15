// Firebase setup + the small set of SDK functions the app uses.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  signOut, updateProfile, setPersistence, browserLocalPersistence,
  updatePassword, reauthenticateWithCredential, EmailAuthProvider,
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import {
  getDatabase, ref, get, set, update, push, remove, onValue, runTransaction, onDisconnect,
  serverTimestamp, query, orderByChild, limitToLast, equalTo, startAt, endAt, limitToFirst,
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js';
import { firebaseConfig } from './firebase-config.js';

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getDatabase(app);
setPersistence(auth, browserLocalPersistence);

export {
  onAuthStateChanged, signOut, ref, get, set, update, push, remove, onValue, runTransaction,
  onDisconnect, serverTimestamp, query, orderByChild, limitToLast, equalTo, startAt, endAt, limitToFirst, updateProfile,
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

// A renamed player still signs in with the account they made first; logins/ maps the new name to it.
async function loginFor(name) {
  const e = await get(ref(db, `logins/${name.toLowerCase()}`)).then(s => s.val()).catch(() => null);
  return e?.login || name;
}

export async function signUp(name, pw) {
  if (await get(ref(db, `logins/${name.toLowerCase()}`)).then(s => s.exists()).catch(() => false)) throw Object.assign(new Error('taken'), { code: 'email-already-in-use' });
  signupName = name;
  const cred = await createUserWithEmailAndPassword(auth, toEmail(name), toPassword(pw));
  await updateProfile(cred.user, { displayName: name });
  return cred.user;
}

export async function signIn(name, pw) {
  return signInWithEmailAndPassword(auth, toEmail(await loginFor(name)), toPassword(pw));
}

// The sign-in name behind the current account (its original username).
export const loginName = () => auth.currentUser?.email?.split('@')[0] || null;

// Throws if the password is wrong (Firebase's way to ask "is it really you?").
export async function checkPassword(pw) {
  const u = auth.currentUser;
  await reauthenticateWithCredential(u, EmailAuthProvider.credential(u.email, toPassword(pw)));
}

// Firebase wants a fresh sign-in before a password change, so check the current one first.
export async function changePassword(current, next) {
  const u = auth.currentUser;
  await reauthenticateWithCredential(u, EmailAuthProvider.credential(u.email, toPassword(current)));
  await updatePassword(u, toPassword(next));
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
