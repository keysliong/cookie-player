// Страница входа через Google в системном браузере (для версии Windows).
// После входа передаёт токен обратно в приложение через локальный сервер.
import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup } from 'firebase/auth';
import { firebaseConfig } from './firebase-config.js';

const msg = document.getElementById('msg');
const btn = document.getElementById('go');
const qs = new URLSearchParams(location.search);
const cb = qs.get('cb');
const state = qs.get('state') || '';

if (!firebaseConfig?.apiKey) {
  msg.textContent = 'Firebase не настроен. См. README.md.';
  btn.hidden = true;
}

btn.onclick = async () => {
  try {
    const auth = getAuth(initializeApp(firebaseConfig));
    const res = await signInWithPopup(auth, new GoogleAuthProvider());
    const cred = GoogleAuthProvider.credentialFromResult(res);
    if (!cb || !/^http:\/\/localhost:\d+\/auth-callback$/.test(cb) || !/^[a-f0-9]{48}$/.test(state)) throw new Error('Неверный адрес возврата');
    const r = await fetch(cb, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ idToken: cred.idToken, accessToken: cred.accessToken, state }) });
    if (!r.ok) throw new Error('плеер не принял вход — начните вход заново из плеера');
    msg.textContent = 'Готово! Можно закрыть эту вкладку и вернуться в Cookie Player.';
    btn.hidden = true;
    setTimeout(() => window.close(), 1500);
  } catch (e) {
    msg.textContent = 'Ошибка: ' + (e.message || e);
  }
};
