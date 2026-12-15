// Настройки: аккаунт, внешний вид, плеер, стриминги, Discord, загрузки
import { state, bus, setSetting, setProfile, defaultSettings } from '../../core/store.js';
import { signOut, firebaseEnabled, changeLocalPassword } from '../../core/auth.js';
import { VARIANTS, PRESETS } from '../../core/theme.js';
import { SHAPE_NAMES, shapeMask } from '../../core/shapes.js';
import { isElectron, isAndroid, platformName, openDownloadsFolder, openExternal } from '../../core/platform.js';
import { updateDiscord } from '../../core/player.js';
import { esc, ic, dialog, toast } from '../toast.js';
import { avatarHtml, srcIcon } from '../components.js';
import { Visualizer, VIZ_STYLES, VIZ_COLORS, vizPlacement } from '../visualizer.js';

const get = (path) => path.split('.').reduce((o, k) => o?.[k], state.data.settings);

const sw = (path, label, desc = '', icon = '') => `<label class="set-row">${icon ? ic(icon, 'set-ic') : ''}<div class="set-txt"><b>${label}</b>${desc ? `<small>${desc}</small>` : ''}</div><span class="switch"><input type="checkbox" data-path="${path}" ${get(path) ? 'checked' : ''}/><i>${ic('check')}</i></span></label>`;
const slider = (path, label, min, max, step, unit = '', icon = '') => `<div class="set-row col">${icon ? ic(icon, 'set-ic') : ''}<div class="set-txt"><b>${label}</b><small data-val="${path}">${fmtVal(get(path), unit)}</small></div><input type="range" class="m3-range" min="${min}" max="${max}" step="${step}" value="${get(path)}" data-path="${path}" data-num="1" data-unit="${unit}"/></div>`;
const chips = (path, label, opts, icon = '') => `<div class="set-row col">${icon ? ic(icon, 'set-ic') : ''}<div class="set-txt"><b>${label}</b></div><div class="chips wrap" data-chips="${path}">${opts.map(([v, l]) => `<button class="chip ${String(get(path)) === String(v) ? 'on' : ''}" data-v="${v}">${l}</button>`).join('')}</div></div>`;
const text = (path, label, desc, ph = '', icon = '') => `<div class="set-row col">${icon ? ic(icon, 'set-ic') : ''}<div class="set-txt"><b>${label}</b>${desc ? `<small>${desc}</small>` : ''}</div><label class="field slim"><input data-path="${path}" data-text="1" value="${esc(get(path) || '')}" placeholder=" "/><span>${ph}</span></label></div>`;
function fmtVal(v, unit) { if (unit === 'x') return (+v).toFixed(1) + '×'; if (unit === 'px') return v + ' px'; if (unit === '%') return Math.round(v * 100) + '%'; return v; }

const SECTIONS = [
  ['account', 'Аккаунт', 'account_circle'],
  ['look', 'Внешний вид', 'palette'],
  ['player', 'Плеер', 'tune'],
  ['viz', 'Визуализация', 'graphic_eq'],
  ['sources', 'Стриминги', 'hub'],
  ['discord', 'Discord', 'sports_esports'],
  ['storage', 'Загрузки', 'download'],
  ['about', 'О приложении', 'info'],
];

export function render(el, [sec = 'account']) {
  if (!SECTIONS.some(([k]) => k === sec)) sec = 'account';
  const draw = () => {
    el.innerHTML = `
      <h1 class="page-title">Настройки</h1>
      <div class="settings">
        <nav class="set-nav">${SECTIONS.map(([k, l, i]) => `<a href="#/settings/${k}" class="${k === sec ? 'on' : ''}">${ic(i)}<span>${l}</span></a>`).join('')}</nav>
        <div class="set-body" id="sb">${body(sec)}</div>
      </div>`;
    bind(el, sec, draw);
  };
  draw();
  const off = bus.on('profile', () => sec === 'account' && draw());
  return off;
}

function body(sec) {
  const s = state.data.settings;
  if (sec === 'account') {
    const p = state.data.profile;
    const prov = state.user?.provider;
    return `
      <div class="set-card profile-card">
        <button class="avatar-edit" id="ava" title="Сменить аватар">${avatarHtml('xl')}<span class="ava-badge">${ic('photo_camera')}</span></button>
        <div class="pc-info">
          <h2>${esc(p.name || 'Без имени')}</h2>
          <p>${esc(state.user?.email || '')}</p>
          <span class="pill">${prov === 'google.com' ? ic('account_circle') + ' Google' : prov === 'local' ? ic('smartphone') + ' Локальный аккаунт' : ic('mail') + ' Почта и пароль'}</span>
        </div>
      </div>
      <div class="set-card">
        <button class="set-row link" id="name">${ic('badge', 'set-ic')}<div class="set-txt"><b>Имя</b><small>${esc(p.name)}</small></div>${ic('chevron_right')}</button>
        ${p.avatar ? `<button class="set-row link" id="ava-rm">${ic('hide_image', 'set-ic')}<div class="set-txt"><b>Убрать аватар</b></div></button>` : ''}
        ${prov !== 'google.com' ? `<button class="set-row link" id="pass">${ic('password', 'set-ic')}<div class="set-txt"><b>Сменить пароль</b></div>${ic('chevron_right')}</button>` : ''}
        <div class="set-row">${ic(firebaseEnabled ? 'cloud_done' : 'cloud_off', 'set-ic')}<div class="set-txt"><b>Синхронизация</b><small>${firebaseEnabled ? 'Включена: любимые, плейлисты, настройки и аватар одинаковые на Windows и Android' : 'Только на этом устройстве. Подключите Firebase (README.md), чтобы синхронизировать Windows и Android'}</small></div></div>
        <button class="set-row link danger" id="logout">${ic('logout', 'set-ic')}<div class="set-txt"><b>Выйти из аккаунта</b></div></button>
      </div>`;
  }
  if (sec === 'look') {
    return `
      <div class="set-card">
        ${chips('themeMode', 'Тема', [['system', 'Как в системе'], ['light', 'Светлая'], ['dark', 'Тёмная']], 'dark_mode')}
        ${sw('amoled', 'AMOLED-чёрный', 'Глубокий чёрный фон в тёмной теме', 'contrast')}
        ${sw('dynamicColor', 'Цвета из обложки', 'Интерфейс перекрашивается под играющий трек (Material You)', 'colorize')}
        <div class="set-row col">${ic('palette', 'set-ic')}<div class="set-txt"><b>Основной цвет</b><small>Используется, когда трек не играет или цвета из обложки выключены</small></div>
          <div class="swatches">${PRESETS.map(([c, n]) => `<button class="swatch ${s.seedColor.toLowerCase() === c.toLowerCase() ? 'on' : ''}" data-color="${c}" title="${n}" style="--c:${c}">${ic('check')}</button>`).join('')}
          <label class="swatch custom" title="Свой цвет">${ic('add')}<input type="color" id="custom-color" value="${s.seedColor}"/></label></div></div>
        ${chips('schemeVariant', 'Стиль палитры', Object.entries(VARIANTS).map(([k, [n]]) => [k, n]), 'format_paint')}
        ${slider('contrast', 'Контраст', -1, 1, 0.5, '', 'tonality')}
      </div>
      <div class="set-card">
        <div class="set-row col">${ic('cookie', 'set-ic')}<div class="set-txt"><b>Форма кнопок</b><small>Печеньки Material 3 Expressive</small></div>
          <div class="shapes">${Object.entries(SHAPE_NAMES).map(([k, n]) => `<button class="shape-opt ${s.buttonShape === k ? 'on' : ''}" data-shape="${k}" title="${n}"><i style="--m:${esc(shapeMask(k))}"></i><small>${n}</small></button>`).join('')}</div></div>
        ${sw('spinPlayButton', 'Вращать кнопку во время игры', 'Печенька медленно крутится, пока играет музыка', 'autorenew')}
        ${slider('coverRadius', 'Скругление обложек', 0, 60, 2, 'px', 'rounded_corner')}
        ${slider('cornerScale', 'Скругление элементов', 0.3, 1.6, 0.1, 'x', 'crop_square')}
        ${slider('fontScale', 'Размер шрифта', 0.85, 1.25, 0.05, 'x', 'format_size')}
        ${sw('compact', 'Компактный режим', 'Плотнее списки и отступы', 'density_small')}
      </div>
      <div class="set-card">
        ${slider('animSpeed', 'Скорость анимаций', 0, 2, 0.25, 'x', 'animation')}
      </div>
      <div class="set-card">
        <p class="set-hint">${ic('play_circle')} Экран плеера</p>
        ${chips('coverShape', 'Форма обложки', [['rounded', 'Скруглённая'], ['circle', 'Круг'], ['vinyl', '💿 Пластинка'], ['cookie', '🍪 Печенька']], 'image')}
        ${chips('playerBg', 'Фон плеера', [['blur', 'Размытая обложка'], ['aurora', 'Сияние'], ['theme', 'Цвет темы'], ['none', 'Без фона']], 'wallpaper')}
        ${sw('glass', 'Стеклянные панели', 'Полупрозрачные панели с размытием — эффект «матового стекла»', 'blur_on')}
        ${chips('lyricsAlign', 'Текст песни', [['left', 'Слева'], ['center', 'По центру']], 'format_align_left')}
        ${chips('lyricsEffect', 'Подсветка строк', [['blur', 'Размытие соседних'], ['glow', 'Свечение'], ['plain', 'Только цвет']], 'auto_awesome')}
      </div>
      <div class="set-card">
        ${chips('font', 'Шрифт', [['flex', 'Roboto Flex'], ['system', 'Системный'], ['serif', 'С засечками'], ['mono', 'Моноширинный']], 'font_download')}
        ${sw('compactNav', 'Компактное боковое меню', 'Только значки, больше места для музыки', 'view_sidebar')}
        <button class="set-row link" id="reset-look">${ic('restart_alt', 'set-ic')}<div class="set-txt"><b>Сбросить оформление</b></div></button>
      </div>`;
  }
  if (sec === 'viz') {
    return `
      <div class="set-card">
        <div class="viz-preview" id="viz-preview"><div class="viz-host" id="viz-host"></div><div class="viz-cover">${ic('music_note', 'fill')}</div></div>
        ${chips('vizStyle', 'Стиль', Object.entries(VIZ_STYLES).map(([k, [n]]) => [k, n]), 'graphic_eq')}
        ${chips('vizColor', 'Цвет', Object.entries(VIZ_COLORS), 'palette')}
        ${slider('vizSensitivity', 'Чувствительность', 0.4, 2.5, 0.1, 'x', 'tune')}
        ${sw('vizCoverPulse', 'Обложка пульсирует в такт', 'Лёгкое увеличение обложки на басах', 'favorite')}
        ${sw('vizMini', 'Визуализатор в мини-плеере', 'Маленькие полоски внизу экрана', 'equalizer')}
        <p class="set-hint">Визуализатор слушает настоящий звук: YouTube Music, SoundCloud и скачанные треки. Если звук недоступен (например, трек 18+ через запасной режим), показывается плавная имитация. Быстро сменить стиль можно кнопкой ${ic('graphic_eq')} на экране плеера.</p>
      </div>`;
  }
  if (sec === 'player') {
    return `
      <div class="set-card">
        ${chips('progressStyle', 'Полоса прогресса', [['snake', '〰 Змейка'], ['line', '— Прямая']], 'linear_scale')}
        ${slider('waveAmplitude', 'Высота волны', 0.3, 2, 0.1, 'x', 'height')}
        ${slider('waveSpeed', 'Скорость змейки', 0.2, 3, 0.1, 'x', 'speed')}
        ${slider('waveThickness', 'Толщина линии', 2, 8, 1, 'px', 'line_weight')}
        <div class="wave-preview" id="wave-preview"></div>
      </div>
      <div class="set-card">
        ${slider('boost', 'Усиление громкости', 1, 3, 0.1, 'x', 'volume_up')}
        <p class="set-hint">Делает тихие треки громче, встроенный ограничитель не даёт звуку хрипеть. 1× — без усиления.</p>
        ${chips('repeat', 'Повтор', [['off', 'Выкл'], ['all', 'Список'], ['one', 'Трек']], 'repeat')}
        ${sw('shuffle', 'Перемешивание', '', 'shuffle')}
        ${chips('censorMode', 'Песни с цензурой (бета)', [['ask', 'Спрашивать'], ['always', 'Всегда без цензуры'], ['never', 'Не проверять']], 'explicit')}
        ${sw('autoplayWave', 'Продолжать похожими', 'Когда очередь закончилась — включать похожие треки (Моя волна)', 'all_inclusive')}
        ${sw('syncedLyrics', 'Синхронный текст', 'Подсвечивать строки в такт песне', 'lyrics')}
        ${slider('lyricsSize', 'Размер текста песни', 0.7, 1.5, 0.05, 'x', 'text_fields')}
      </div>
      <div class="set-card">
        ${sw('showMyWave', '«Моя волна» на главной', '', 'waves')}
        ${sw('showNewReleases', 'Новинки исполнителей на главной', 'Показывать новые треки артистов, которых вы часто слушаете', 'new_releases')}
      </div>`;
  }
  if (sec === 'sources') {
    return `
      <div class="set-card">
        <p class="set-hint">Включайте и выключайте музыкальные сервисы. Выключенные не участвуют в поиске и импорте.</p>
        ${sw('sources.youtube', 'YouTube Music', 'Поиск, воспроизведение, «Моя волна»', '')}
        ${sw('sources.soundcloud', 'SoundCloud', 'Воспроизведение треков по ссылке', '')}
        ${sw('sources.yandex', 'Яндекс Музыка', 'Импорт плейлистов, альбомов и треков по ссылке', '')}
        ${sw('sources.spotify', 'Spotify', 'Импорт плейлистов, альбомов и треков по ссылке', '')}
      </div>
      <details class="set-card adv"><summary>${ic('tune', 'set-ic')}<b>Дополнительно</b>${ic('expand_more')}</summary>
        ${text('soundcloudClientId', 'SoundCloud client_id', 'Нужен для поиска и скачивания с SoundCloud. Ссылки на треки играют и без него.', 'client_id', 'key')}
      </details>`;
  }
  if (sec === 'discord') {
    return `
      <div class="set-card">
        ${sw('discord.enabled', 'Discord Rich Presence', isElectron ? 'Показывать в профиле Discord, что вы слушаете' : 'Работает в версии для Windows', 'sports_esports')}
        <div class="set-row" id="dc-user">${ic('account_circle', 'set-ic')}<div class="set-txt"><b>Статус уходит в аккаунт</b><small id="dc-user-name">${isElectron ? 'Проверяю…' : 'Только в версии для Windows и macOS'}</small></div><button class="icon-btn" id="dc-refresh" title="Проверить ещё раз">${ic('refresh')}</button></div>
        ${chips('discord.activityType', 'Как показывать', [['2', '🎧 Слушает'], ['0', '🎮 Играет']], 'visibility')}
        <p class="set-hint">Статус берётся из приложения Discord, запущенного на этом компьютере, — в тот аккаунт, в который оно вошло. Если друзья не видят статус «Слушает», выберите «Играет»: его Discord показывает всем.</p>
        ${sw('discord.showCover', 'Показывать обложку', '', 'image')}
        ${sw('discord.showTime', 'Показывать время трека', '', 'timer')}
      </div>
      <details class="set-card adv"><summary>${ic('tune', 'set-ic')}<b>Дополнительно</b>${ic('expand_more')}</summary>
        ${text('discord.clientId', 'Свой Application ID', 'Необязательно. Встроенный уже работает', 'Application ID', 'tag')}
      </details>`;
  }
  if (sec === 'storage') {
    const n = Object.keys(state.local.downloads).length;
    return `
      <div class="set-card">
        <div class="set-row">${ic('download_done', 'set-ic')}<div class="set-txt"><b>Скачано треков</b><small>${n}</small></div></div>
        ${isElectron ? `<button class="set-row link" id="open-dl">${ic('folder_open', 'set-ic')}<div class="set-txt"><b>Открыть папку загрузок</b><small>Музыка\\Cookie Player</small></div>${ic('open_in_new')}</button>` : ''}
        <a class="set-row link" href="#/playlist/downloads">${ic('library_music', 'set-ic')}<div class="set-txt"><b>Скачанные треки</b></div>${ic('chevron_right')}</a>
        <button class="set-row link" id="clear-hist">${ic('history_toggle_off', 'set-ic')}<div class="set-txt"><b>Очистить историю прослушиваний</b></div></button>
        <button class="set-row link" id="clear-cache">${ic('cleaning_services', 'set-ic')}<div class="set-txt"><b>Очистить кэш</b><small>Сопоставления треков и новинки</small></div></button>
      </div>`;
  }
  return `
    <div class="set-card about">
      <div class="about-logo"><div class="logo-cookie big"><span class="msr fill">music_note</span></div></div>
      <h2>Cookie Player</h2>
      <p>Версия 1.0.0 · ${platformName}</p>
      ${(() => { const log = window.cookieDebug?.skipLog || []; return `<div class="set-card skip-log"><b>Журнал переключений</b><small>Почему трек останавливался или переключался сам — пригодится, если что-то работает не так.</small>${log.length ? '<ol>' + log.slice(-20).reverse().map((x) => `<li><span>${esc(x.at)}</span> ${esc(x.what)}${x.title ? ' — «' + esc(x.title) + '»' : ''}${x.d ? ` (${x.t} из ${x.d} с)` : ''}</li>`).join('') + '</ol>' : '<p>Пока пусто — значит, ничего не переключалось само.</p>'}</div>`; })()}
      <p class="set-hint">Музыкальный плеер в стиле Material You: YouTube Music, SoundCloud, импорт из Яндекс Музыки и Spotify, тексты песен (lrclib.net), «Моя волна», синхронизация между устройствами.</p>
    </div>`;
}

function bind(el, sec, redraw) {
  const sb = el.querySelector('#sb');
  sb.querySelectorAll('input[data-path]').forEach((inp) => {
    const path = inp.dataset.path;
    if (inp.type === 'checkbox') inp.onchange = () => setSetting(path, inp.checked);
    else if (inp.dataset.num) inp.oninput = () => { setSetting(path, +inp.value); const v = sb.querySelector(`[data-val="${path}"]`); if (v) v.textContent = fmtVal(+inp.value, inp.dataset.unit); };
    else if (inp.dataset.text) inp.onchange = () => { setSetting(path, inp.value.trim()); toast('Сохранено'); };
  });
  sb.querySelectorAll('[data-chips]').forEach((g) => (g.onclick = (e) => {
    const b = e.target.closest('.chip'); if (!b) return;
    g.querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', c === b));
    setSetting(g.dataset.chips, b.dataset.v);
  }));
  sb.querySelectorAll('[data-color]').forEach((b) => (b.onclick = () => { setSetting('seedColor', b.dataset.color); sb.querySelectorAll('.swatch').forEach((x) => x.classList.toggle('on', x === b)); }));
  sb.querySelector('#custom-color')?.addEventListener('input', (e) => setSetting('seedColor', e.target.value));
  sb.querySelectorAll('[data-shape]').forEach((b) => (b.onclick = () => { setSetting('buttonShape', b.dataset.shape); sb.querySelectorAll('.shape-opt').forEach((x) => x.classList.toggle('on', x === b)); }));
  sb.querySelector('#reset-look')?.addEventListener('click', () => {
    const d = defaultSettings();
    for (const k of ['themeMode', 'seedColor', 'dynamicColor', 'schemeVariant', 'contrast', 'amoled', 'buttonShape', 'spinPlayButton', 'animSpeed', 'playerBg', 'coverRadius', 'cornerScale', 'fontScale', 'compact', 'coverShape', 'glass', 'font', 'compactNav', 'lyricsAlign', 'lyricsEffect']) setSetting(k, d[k]);
    redraw();
  });
  if (sec === 'viz') {
    let pv = null;
    const mount = () => {
      pv?.destroy(); pv = null;
      const host = sb.querySelector('#viz-host'); if (!host) return;
      const st = state.data.settings.vizStyle;
      sb.querySelector('#viz-preview').dataset.place = vizPlacement(st);
      if (st !== 'off') pv = new Visualizer(host, { style: st, pulseEl: sb.querySelector('.viz-cover') });
    };
    mount();
    const off = bus.on('settings', (p) => { if (!sb.isConnected) return off(); if (p === 'vizStyle') mount(); });
  }
  if (sec === 'player') {
    import('../wave.js').then(({ WaveProgress }) => { const h = sb.querySelector('#wave-preview'); if (h) new WaveProgress(h, { height: 34 }); });
  }
  // аккаунт
  const ava = sb.querySelector('#ava');
  if (ava) ava.onclick = () => {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = 'image/*';
    inp.onchange = async () => { const f = inp.files[0]; if (!f) return; setProfile({ avatar: await resizeImage(f, 256) }); toast('Аватар обновлён'); };
    inp.click();
  };
  sb.querySelector('#ava-rm')?.addEventListener('click', () => setProfile({ avatar: '' }));
  sb.querySelector('#name')?.addEventListener('click', async () => {
    const r = await dialog({ title: 'Ваше имя', fields: [{ name: 'name', label: 'Имя', value: state.data.profile.name, required: true }] });
    if (r?.name) setProfile({ name: r.name.trim() });
  });
  sb.querySelector('#pass')?.addEventListener('click', async () => {
    const r = await dialog({ title: 'Сменить пароль', fields: [{ name: 'old', label: 'Текущий пароль', type: 'password', required: true }, { name: 'new', label: 'Новый пароль', type: 'password', required: true }] });
    if (!r) return;
    try { await changeLocalPassword(r.old, r.new); toast('Пароль изменён'); } catch (e) { toast(e.message); }
  });
  sb.querySelector('#logout')?.addEventListener('click', async () => {
    const r = await dialog({ title: 'Выйти из аккаунта?', ok: 'Выйти', danger: true });
    if (r) signOut();
  });
  sb.querySelector('#dc-help')?.addEventListener('click', () => openExternal('https://discord.com/developers/applications'));
  sb.querySelector('#open-dl')?.addEventListener('click', openDownloadsFolder);
  const dcName = sb.querySelector('#dc-user-name');
  const checkDc = async () => {
    if (!dcName || !window.cookieNative?.discordUser) return;
    dcName.textContent = 'Проверяю…';
    const { DEFAULT_DISCORD_ID } = await import('../../core/player.js');
    const r = await window.cookieNative.discordUser((state.data.settings.discord.clientId || '').trim() || DEFAULT_DISCORD_ID);
    dcName.textContent = r?.ok ? `${r.name} (@${r.username})` : 'Discord не найден — запустите приложение Discord на этом компьютере';
  };
  sb.querySelector('#dc-refresh')?.addEventListener('click', checkDc);
  if (sec === 'discord') checkDc();
  sb.querySelector('#clear-hist')?.addEventListener('click', async () => {
    if (!(await dialog({ title: 'Очистить историю?', ok: 'Очистить', danger: true }))) return;
    state.local.history = []; import('../../core/store.js').then((m) => m.saveLocal('history')); toast('История очищена');
  });
  sb.querySelector('#clear-cache')?.addEventListener('click', () => {
    state.local.resolved = {}; localStorage.removeItem('cp.newReleases');
    import('../../core/store.js').then((m) => m.saveLocal('resolved')); toast('Кэш очищен');
  });
}

/** Сжимает картинку до квадрата size×size (JPEG data URL) */
export function resizeImage(file, size = 256) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = c.height = size;
      const ctx = c.getContext('2d');
      const m = Math.min(img.width, img.height);
      ctx.drawImage(img, (img.width - m) / 2, (img.height - m) / 2, m, m, 0, 0, size, size);
      resolve(c.toDataURL('image/jpeg', 0.85));
      URL.revokeObjectURL(img.src);
    };
    img.onerror = reject;
    img.src = URL.createObjectURL(file);
  });
}
