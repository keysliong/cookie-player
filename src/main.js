import '@fontsource-variable/roboto-flex';
import 'material-symbols/rounded.css';
import './styles/app.css';
import { state, bus } from './core/store.js';
import { applyTheme } from './core/theme.js';
import { initAuth } from './core/auth.js';
import { isElectron, isAndroid } from './core/platform.js';

const root = document.getElementById('root');
document.documentElement.classList.toggle('electron', isElectron);
document.documentElement.classList.toggle('android', isAndroid);
document.documentElement.classList.toggle('mac', window.cookieNative?.platform === 'darwin');
applyTheme();

let mounted = null;
async function show(user) {
  const kind = user ? 'app' : 'auth';
  if (mounted === kind) return;
  mounted = kind;
  root.classList.add('swap-out');
  await new Promise((r) => setTimeout(r, mounted ? 180 : 0));
  if (user) {
    const { mountApp } = await import('./ui/app.js');
    mountApp(root);
  } else {
    if (location.hash) history.replaceState(null, '', location.pathname);
    // при выходе останавливаем музыку
    import('./core/player.js').then(({ player }) => { player.engine?.pause(); player.playing = false; player.current = null; player.queue = []; player.index = -1; });
    const { mountAuth } = await import('./ui/auth.js');
    mountAuth(root);
  }
  root.classList.remove('swap-out');
}

bus.on('auth', (u) => show(u));
initAuth().catch((e) => { console.error(e); show(null); }).finally(() => document.getElementById('splash')?.classList.add('gone'));

// пробел — пауза
document.addEventListener('keydown', (e) => {
  if (e.code === 'Space' && !e.target.matches('input,textarea,button') && state.user) { e.preventDefault(); import('./core/player.js').then((m) => m.toggle()); }
});

// Android: кнопка «назад»
if (isAndroid) {
  import('@capacitor/app').then(({ App }) => App.addListener('backButton', () => {
    if (document.querySelector('.scrim')) return document.querySelector('.scrim').dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    if (location.hash && !/^#\/?(home)?$/.test(location.hash)) history.back(); else App.minimizeApp();
  }));
}
