// Экран входа / регистрации (без аккаунта в плеер не попасть)
import { signIn, signUp, signInGoogle, resetPassword, firebaseEnabled } from '../core/auth.js';
import { esc, ic, toast, dialog } from './toast.js';

export function mountAuth(root) {
  let mode = 'in';
  root.innerHTML = `
  <div class="auth drag">
    <div class="auth-bg"><i class="s1"></i><i class="s2"></i><i class="s3"></i><i class="s4"></i></div>
    <div class="auth-card no-drag">
      <div class="auth-logo"><div class="logo-cookie big spin-slow"><span class="msr fill">music_note</span></div></div>
      <h1>Cookie Player</h1>
      <p class="auth-sub" id="sub">Войдите, чтобы слушать музыку</p>
      <div class="seg full" id="mode"><button data-m="in" class="on">Вход</button><button data-m="up">Регистрация</button></div>
      <form id="f" autocomplete="on">
        <label class="field" id="name-f" hidden><input name="name" autocomplete="nickname" placeholder=" "/><span>Имя</span></label>
        <label class="field"><input name="email" type="email" autocomplete="email" required placeholder=" "/><span>Почта</span></label>
        <label class="field pass"><input name="password" type="password" autocomplete="current-password" required minlength="6" placeholder=" "/><span>Пароль</span><button type="button" class="icon-btn eye" tabindex="-1">${ic('visibility')}</button></label>
        <div class="auth-err" id="err"></div>
        <button class="btn filled big" type="submit" id="go"><span>Войти</span></button>
      </form>
      <button class="btn text" id="forgot">Забыли пароль?</button>
      <div class="or"><span>или</span></div>
      <button class="btn outlined big google" id="google">
        <svg viewBox="0 0 24 24" width="20" height="20"><path fill="#4285F4" d="M22.5 12.3c0-.8-.1-1.5-.2-2.2H12v4.2h5.9a5 5 0 0 1-2.2 3.3v2.7h3.5c2.1-1.9 3.3-4.7 3.3-8z"/><path fill="#34A853" d="M12 23c3 0 5.5-1 7.3-2.7l-3.5-2.7c-1 .7-2.3 1.1-3.8 1.1-2.9 0-5.4-2-6.3-4.6H2.1v2.8A11 11 0 0 0 12 23z"/><path fill="#FBBC05" d="M5.7 14.1a6.6 6.6 0 0 1 0-4.2V7.1H2.1a11 11 0 0 0 0 9.8z"/><path fill="#EA4335" d="M12 5.4c1.6 0 3.1.6 4.2 1.7l3.1-3.1A11 11 0 0 0 2.1 7.1l3.6 2.8C6.6 7.4 9.1 5.4 12 5.4z"/></svg>
        <span>Войти через Google</span>
      </button>
      ${firebaseEnabled ? '' : `<p class="auth-note">${ic('info')} Облако не подключено: аккаунт хранится на этом устройстве. Для синхронизации и входа через Google — см. README.</p>`}
    </div>
  </div>`;

  const f = root.querySelector('#f');
  const err = root.querySelector('#err');
  const go = root.querySelector('#go');
  const setMode = (m) => {
    mode = m;
    root.querySelectorAll('#mode button').forEach((b) => b.classList.toggle('on', b.dataset.m === m));
    root.querySelector('#name-f').hidden = m !== 'up';
    go.querySelector('span').textContent = m === 'up' ? 'Создать аккаунт' : 'Войти';
    root.querySelector('#sub').textContent = m === 'up' ? 'Создайте аккаунт — плейлисты и любимые будут с вами везде' : 'Войдите, чтобы слушать музыку';
    f.password.autocomplete = m === 'up' ? 'new-password' : 'current-password';
    err.textContent = '';
  };
  root.querySelector('#mode').onclick = (e) => { const b = e.target.closest('button'); if (b) setMode(b.dataset.m); };
  root.querySelector('.eye').onclick = () => {
    const p = f.password; p.type = p.type === 'password' ? 'text' : 'password';
    root.querySelector('.eye .msr').textContent = p.type === 'password' ? 'visibility' : 'visibility_off';
  };
  const busy = (on) => { go.disabled = on; go.classList.toggle('loading', on); };
  f.onsubmit = async (e) => {
    e.preventDefault();
    err.textContent = '';
    busy(true);
    try {
      if (mode === 'up') await signUp(f.email.value, f.password.value, f.name.value.trim());
      else await signIn(f.email.value, f.password.value);
    } catch (ex) { err.textContent = ex.message; root.querySelector('.auth-card').classList.add('shake'); setTimeout(() => root.querySelector('.auth-card')?.classList.remove('shake'), 500); }
    busy(false);
  };
  root.querySelector('#google').onclick = async () => {
    err.textContent = '';
    try { if (firebaseEnabled) toast('Откроется окно входа Google…'); await signInGoogle(); } catch (ex) { err.textContent = ex.message; }
  };
  root.querySelector('#forgot').onclick = async () => {
    const r = await dialog({ title: 'Восстановление пароля', text: 'Пришлём ссылку для сброса пароля на почту.', fields: [{ name: 'email', label: 'Почта', type: 'email', value: f.email.value, required: true }], ok: 'Отправить' });
    if (!r) return;
    try { await resetPassword(r.email); toast('Письмо отправлено'); } catch (ex) { toast(ex.message); }
  };
}
