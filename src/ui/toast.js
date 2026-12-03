// Снекбары, диалоги и контекстные меню
export const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const ic = (name, cls = '') => `<span class="msr ${cls}">${name}</span>`;

let toastHost;
export function toast(text, action) {
  if (!toastHost) { toastHost = document.createElement('div'); toastHost.className = 'toast-host'; document.body.appendChild(toastHost); }
  const el = document.createElement('div');
  el.className = 'toast';
  el.innerHTML = `<span>${esc(text)}</span>${action ? `<button class="btn text">${esc(action.label)}</button>` : ''}`;
  if (action) el.querySelector('button').onclick = () => { action.run(); close(); };
  toastHost.appendChild(el);
  requestAnimationFrame(() => el.classList.add('in'));
  const close = () => { el.classList.remove('in'); setTimeout(() => el.remove(), 400); };
  setTimeout(close, action ? 6000 : Math.max(3200, String(text).length * 70));
  while (toastHost.children.length > 3) toastHost.firstChild.remove();
}

/** Модальный диалог. fields: [{name,label,value,type,placeholder}] → Promise<values|null> */
export function dialog({ title, text = '', fields = [], ok = 'Готово', cancel = 'Отмена', danger = false, body = '' }) {
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.className = 'scrim';
    wrap.innerHTML = `
      <form class="dialog" autocomplete="off">
        <h2>${esc(title)}</h2>
        ${text ? `<p class="dlg-text">${esc(text)}</p>` : ''}
        ${body}
        ${fields.map((f) => `<label class="field"><input name="${f.name}" type="${f.type || 'text'}" value="${esc(f.value || '')}" placeholder=" " ${f.required ? 'required' : ''}/><span>${esc(f.label)}</span></label>`).join('')}
        <div class="dlg-actions">
          ${cancel ? `<button type="button" class="btn text" data-x>${esc(cancel)}</button>` : ''}
          <button type="submit" class="btn ${danger ? 'danger' : 'filled'}">${esc(ok)}</button>
        </div>
      </form>`;
    document.body.appendChild(wrap);
    requestAnimationFrame(() => wrap.classList.add('in'));
    const form = wrap.querySelector('form');
    const done = (v) => { wrap.classList.remove('in'); setTimeout(() => wrap.remove(), 300); resolve(v); };
    form.onsubmit = (e) => { e.preventDefault(); done(Object.fromEntries(new FormData(form))); };
    wrap.querySelector('[data-x]')?.addEventListener('click', () => done(null));
    wrap.addEventListener('mousedown', (e) => e.target === wrap && done(null));
    setTimeout(() => form.querySelector('input')?.focus(), 80);
  });
}

/** Всплывающее меню у элемента или курсора. items: [{icon,label,run,danger}|'-'] */
export function menu(anchor, items, ev) {
  document.querySelectorAll('.menu').forEach((m) => m.remove());
  const m = document.createElement('div');
  m.className = 'menu';
  m.innerHTML = items.map((it, i) => it === '-' ? '<hr/>' : `<button data-i="${i}" class="${it.danger ? 'danger' : ''}">${ic(it.icon)}<span>${esc(it.label)}</span></button>`).join('');
  document.body.appendChild(m);
  const r = anchor?.getBoundingClientRect?.() || { left: ev.clientX, right: ev.clientX, top: ev.clientY, bottom: ev.clientY };
  const mw = m.offsetWidth, mh = m.offsetHeight;
  let x = ev?.clientX ?? r.right - mw, y = ev?.clientY ?? r.bottom + 4;
  if (x + mw > innerWidth - 8) x = innerWidth - mw - 8;
  if (y + mh > innerHeight - 8) y = Math.max(8, (ev?.clientY ?? r.top) - mh - 4);
  m.style.left = Math.max(8, x) + 'px'; m.style.top = y + 'px';
  requestAnimationFrame(() => m.classList.add('in'));
  const close = () => { m.classList.remove('in'); setTimeout(() => m.remove(), 200); document.removeEventListener('mousedown', out, true); };
  const out = (e) => { if (!m.contains(e.target)) close(); };
  setTimeout(() => document.addEventListener('mousedown', out, true));
  m.onclick = (e) => { const b = e.target.closest('button'); if (!b) return; close(); items[b.dataset.i].run(); };
}
