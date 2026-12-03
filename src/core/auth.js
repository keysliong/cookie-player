// Аккаунты: облачные (Firebase) или локальные, если Firebase не настроен
import { firebaseConfig } from '../firebase-config.js';
import { state, bus, setBackend, loadLocal, mergeSettings, defaultSettings } from './store.js';
import { googleNativeCredential, isNative } from './platform.js';

export const firebaseEnabled = !!firebaseConfig?.apiKey;

let fb = null; // загруженные модули firebase
let unsubs = [];

// ======================= ЛОКАЛЬНЫЙ РЕЖИМ =======================
const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
async function hashPassword(password, salt) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: enc.encode(salt), iterations: 150000, hash: 'SHA-256' }, key, 256));
}
const accounts = () => JSON.parse(localStorage.getItem('cp.accounts') || '{}');
const saveAccounts = (a) => localStorage.setItem('cp.accounts', JSON.stringify(a));

function localBackend(uid) {
  const key = `cp.data.${uid}`;
  const save = () => localStorage.setItem(key, JSON.stringify(state.data));
  return {
    load() {
      try { const d = JSON.parse(localStorage.getItem(key)); if (d) return d; } catch {}
      return null;
    },
    saveLiked: save, savePlaylist: save, deletePlaylist: save, saveUserDoc: save,
  };
}

// ======================= FIREBASE =======================
async function loadFirebase() {
  if (fb) return fb;
  const [appM, authM, fsM] = await Promise.all([import('firebase/app'), import('firebase/auth'), import('firebase/firestore')]);
  const app = appM.initializeApp(firebaseConfig);
  const auth = isNative
    ? authM.initializeAuth(app, { persistence: [authM.indexedDBLocalPersistence, authM.browserLocalPersistence] })
    : authM.getAuth(app);
  let db;
  try { db = fsM.initializeFirestore(app, { localCache: fsM.persistentLocalCache({ tabManager: fsM.persistentSingleTabManager() }) }); }
  catch { db = fsM.getFirestore(app); }
  fb = { ...authM, ...fsM, app, auth, db };
  return fb;
}

function firebaseBackend(uid) {
  const { doc, setDoc, deleteDoc, db, serverTimestamp } = fb;
  const userRef = doc(db, 'users', uid);
  return {
    saveLiked: (tracks) => setDoc(doc(db, 'users', uid, 'data', 'liked'), { tracks, updatedAt: serverTimestamp() }).catch(console.error),
    savePlaylist: (pl) => setDoc(doc(db, 'users', uid, 'playlists', pl.id), JSON.parse(JSON.stringify(pl))).catch(console.error),
    deletePlaylist: (id) => deleteDoc(doc(db, 'users', uid, 'playlists', id)).catch(console.error),
    saveUserDoc: () => setDoc(userRef, {
      profile: state.data.profile, settings: state.data.settings, stats: state.data.stats, updatedAt: serverTimestamp(),
    }, { merge: true }).catch(console.error),
  };
}

async function attachFirebaseUser(u) {
  const { doc, getDoc, onSnapshot, collection, db } = fb;
  const uid = u.uid;
  state.user = { uid, email: u.email, provider: u.providerData?.[0]?.providerId || 'password' };
  loadLocal();
  const backend = firebaseBackend(uid);
  setBackend(backend);

  const snap = await getDoc(doc(db, 'users', uid)).catch(() => null);
  if (snap?.exists()) {
    const d = snap.data();
    state.data.settings = mergeSettings(d.settings);
    state.data.profile = { name: '', avatar: '', ...d.profile };
    state.data.stats = { artists: {}, plays: 0, ...d.stats };
  } else {
    state.data.settings = defaultSettings();
    state.data.profile = { name: u.displayName || (u.email || '').split('@')[0], avatar: u.photoURL || '' };
    state.data.stats = { artists: {}, plays: 0 };
    backend.saveUserDoc();
  }
  if (!state.data.profile.avatar && u.photoURL) state.data.profile.avatar = u.photoURL;

  unsubs.push(onSnapshot(doc(db, 'users', uid), (s) => {
    if (!s.exists() || s.metadata.hasPendingWrites) return;
    const d = s.data();
    state.data.settings = mergeSettings(d.settings);
    state.data.profile = { name: '', avatar: '', ...d.profile };
    if (d.stats) state.data.stats = d.stats;
    bus.emit('settings', '*'); bus.emit('profile');
  }));
  unsubs.push(onSnapshot(doc(db, 'users', uid, 'data', 'liked'), (s) => {
    if (s.metadata.hasPendingWrites) return;
    state.data.liked = s.exists() ? s.data().tracks || [] : [];
    bus.emit('data:liked');
  }));
  unsubs.push(onSnapshot(collection(db, 'users', uid, 'playlists'), (s) => {
    if (s.metadata.hasPendingWrites) return;
    state.data.playlists = s.docs.map((d) => d.data()).sort((a, b) => (b.created || 0) - (a.created || 0));
    bus.emit('data:playlists');
  }));
}

function attachLocalUser(acc) {
  state.user = { uid: acc.uid, email: acc.email, provider: 'local' };
  loadLocal();
  const backend = localBackend(acc.uid);
  setBackend(backend);
  const d = backend.load();
  state.data.liked = d?.liked || [];
  state.data.playlists = d?.playlists || [];
  state.data.settings = mergeSettings(d?.settings);
  state.data.profile = { name: acc.name || acc.email.split('@')[0], avatar: '', ...(d?.profile || {}) };
  state.data.stats = d?.stats || { artists: {}, plays: 0 };
}

function resetData() {
  unsubs.forEach((u) => u()); unsubs = [];
  state.user = null;
  state.data.liked = []; state.data.playlists = []; state.data.settings = mergeSettings(JSON.parse(localStorage.getItem('cp.lastSettings') || 'null'));
  state.data.stats = { artists: {}, plays: 0 }; state.data.profile = { name: '', avatar: '' };
}

const done = () => { bus.emit('auth', state.user); bus.emit('settings', '*'); bus.emit('profile'); bus.emit('data:liked'); bus.emit('data:playlists'); };

// ======================= ПУБЛИЧНОЕ API =======================
export async function initAuth() {
  resetData();
  if (firebaseEnabled) {
    await loadFirebase();
    await new Promise((resolve) => {
      const off = fb.onAuthStateChanged(fb.auth, async (u) => {
        off();
        if (u) await attachFirebaseUser(u);
        resolve();
      });
    });
  } else {
    const sess = localStorage.getItem('cp.session');
    const acc = sess && Object.values(accounts()).find((a) => a.uid === sess);
    if (acc) attachLocalUser(acc);
  }
  done();
  return state.user;
}

const errText = (e) => {
  const c = e?.code || e?.message || '';
  const map = {
    'auth/invalid-email': 'Неверный формат почты', 'auth/user-not-found': 'Аккаунт не найден', 'auth/wrong-password': 'Неверный пароль',
    'auth/invalid-credential': 'Неверная почта или пароль', 'auth/email-already-in-use': 'Эта почта уже зарегистрирована',
    'auth/weak-password': 'Пароль слишком простой: минимум 8 символов и хотя бы одна цифра', 'auth/password-does-not-meet-requirements': 'Пароль слишком простой: минимум 8 символов и хотя бы одна цифра', 'auth/network-request-failed': 'Нет подключения к интернету',
    'auth/too-many-requests': 'Слишком много попыток, попробуйте позже', 'auth/popup-closed-by-user': 'Окно входа закрыто',
  };
  return map[c] || (typeof c === 'string' ? c : 'Ошибка входа');
};

export async function signUp(email, password, name) {
  email = email.trim().toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(email)) throw new Error('Неверный формат почты');
  if (password.length < 8 || !/\d/.test(password)) throw new Error('Пароль слишком простой: минимум 8 символов и хотя бы одна цифра');
  if (firebaseEnabled) {
    try {
      const cred = await fb.createUserWithEmailAndPassword(fb.auth, email, password);
      if (name) await fb.updateProfile(cred.user, { displayName: name });
      await attachFirebaseUser({ ...cred.user, displayName: name || cred.user.displayName });
    } catch (e) { throw new Error(errText(e)); }
  } else {
    const a = accounts();
    if (a[email]) throw new Error('Эта почта уже зарегистрирована');
    const salt = crypto.randomUUID();
    a[email] = { uid: 'local-' + crypto.randomUUID(), email, name: name || email.split('@')[0], salt, hash: await hashPassword(password, salt) };
    saveAccounts(a);
    localStorage.setItem('cp.session', a[email].uid);
    attachLocalUser(a[email]);
  }
  done();
}

export async function signIn(email, password) {
  email = email.trim().toLowerCase();
  if (firebaseEnabled) {
    try {
      const cred = await fb.signInWithEmailAndPassword(fb.auth, email, password);
      await attachFirebaseUser(cred.user);
    } catch (e) { throw new Error(errText(e)); }
  } else {
    const acc = accounts()[email];
    if (!acc) throw new Error('Аккаунт не найден');
    if ((await hashPassword(password, acc.salt)) !== acc.hash) throw new Error('Неверный пароль');
    localStorage.setItem('cp.session', acc.uid);
    attachLocalUser(acc);
  }
  done();
}

export async function signInGoogle() {
  if (!firebaseEnabled) throw new Error('Вход через Google работает после подключения Firebase (см. README.md)');
  try {
    const cred = await googleNativeCredential();
    let res;
    if (cred) res = await fb.signInWithCredential(fb.auth, fb.GoogleAuthProvider.credential(cred.idToken || null, cred.accessToken || null));
    else res = await fb.signInWithPopup(fb.auth, new fb.GoogleAuthProvider());
    await attachFirebaseUser(res.user);
  } catch (e) { throw new Error(errText(e)); }
  done();
}

export async function resetPassword(email) {
  if (!firebaseEnabled) throw new Error('Восстановление пароля по почте доступно с облачными аккаунтами (Firebase)');
  await fb.sendPasswordResetEmail(fb.auth, email.trim());
}

export async function changeLocalPassword(oldPass, newPass) {
  if (firebaseEnabled) {
    const cred = fb.EmailAuthProvider.credential(fb.auth.currentUser.email, oldPass);
    await fb.reauthenticateWithCredential(fb.auth.currentUser, cred).catch((e) => { throw new Error(errText(e)); });
    await fb.updatePassword(fb.auth.currentUser, newPass).catch((e) => { throw new Error(errText(e)); });
    return;
  }
  const a = accounts(); const acc = a[state.user.email];
  if ((await hashPassword(oldPass, acc.salt)) !== acc.hash) throw new Error('Неверный текущий пароль');
  if (newPass.length < 6) throw new Error('Новый пароль слишком короткий');
  acc.salt = crypto.randomUUID(); acc.hash = await hashPassword(newPass, acc.salt);
  saveAccounts(a);
}

export async function signOut() {
  localStorage.setItem('cp.lastSettings', JSON.stringify(state.data.settings));
  if (firebaseEnabled) await fb.signOut(fb.auth).catch(() => {});
  localStorage.removeItem('cp.session');
  resetData();
  done();
}
