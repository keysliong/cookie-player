// Оболочка приложения: боковое меню, маршрутизация, мини-плеер
import { state, bus, isLiked, toggleLike } from '../core/store.js';
import { player, toggle, next, prev, setVolume, restoreSession } from '../core/player.js';
import { isElectron } from '../core/platform.js';
import { WaveProgress } from './wave.js';
import { Visualizer } from './visualizer.js';
import { bindSwipe } from './swipe.js';
import { esc, ic } from './toast.js';
import { coverImg, avatarHtml, trackSources, uncensoredBadge } from './components.js';

const pages = {
  home: () => import('./pages/home.js'),
  search: () => import('./pages/search.js'),
  playlists: () => import('./pages/playlists.js'),
  playlist: () => import('./pages/playlist.js'),
  player: () => import('./pages/nowplaying.js'),
  settings: () => import('./pages/settings.js'),
  artist: () => import('./pages/artist.js'),
  album: () => import('./pages/album.js'),
};

const NAV = [
  ['home', 'Главная', 'home'],
  ['search', 'Поиск', 'search'],
  ['playlists', 'Плейлисты', 'library_music'],
  ['player', 'Плеер', 'play_circle'],
  ['settings', 'Настройки', 'settings'],
];

let cleanup = null;
let currentRoute = '';

export function mountApp(root) {
  root.innerHTML = `
  <div class="shell ${isElectron ? 'desktop-app' : ''}">
    <aside class="drawer">
      <div class="brand drag">
        <div class="logo-cookie"><span class="msr fill">music_note</span></div>
        <span class="brand-name">Cookie Player</span>
      </div>
      <nav class="nav">
        ${NAV.map(([r, label, icon]) => `<a href="#/${r}" class="nav-item" data-r="${r}"><span class="nav-ind"></span>${ic(icon)}<span class="nav-label">${label}</span></a>`).join('')}
      </nav>
      <div class="drawer-spacer"></div>
      <a href="#/settings/account" class="drawer-user" id="drawer-user"></a>
    </aside>
    <main class="main">
      <header class="topbar drag">
        <div class="topbar-title" id="topbar-title"></div>
        <a href="#/settings/account" class="top-avatar no-drag" id="top-avatar"></a>
      </header>
      <div class="page-wrap"><div class="page" id="page"></div></div>
    </main>
    <div class="mini" id="mini">
      <div class="mini-wave" id="mini-wave"></div>
      <div class="mini-body">
        <div class="mini-track" id="mini-track"></div>
        <div class="mini-ctrl">
          <button class="icon-btn hide-sm" id="m-prev">${ic('skip_previous', 'fill')}</button>
          <button class="cookie-btn small" id="m-play"><span class="msr fill">play_arrow</span></button>
          <button class="icon-btn" id="m-next">${ic('skip_next', 'fill')}</button>
        </div>
        <div class="mini-extra hide-sm">
          <div class="mini-viz" id="mini-viz"></div>
          <button class="icon-btn" id="m-like">${ic('favorite')}</button>
          <div class="vol">${ic('volume_up')}<input type="range" min="0" max="1" step="0.01" id="m-vol"/></div>
        </div>
      </div>
    </div>
    <nav class="bottom-nav">
      ${NAV.map(([r, label, icon]) => `<a href="#/${r}" class="bn-item" data-r="${r}"><span class="bn-ind">${ic(icon)}</span><span>${label}</span></a>`).join('')}
    </nav>
  </div>`;


  // мини-плеер
  new WaveProgress(root.querySelector('#mini-wave'), { height: 10, mini: true });
  let miniViz = null;
  const mountMiniViz = () => {
    miniViz?.destroy(); miniViz = null;
    const s = state.data.settings;
    if (s.vizMini && s.vizStyle !== 'off') miniViz = new Visualizer(root.querySelector('#mini-viz'), { style: 'bars', mini: true });
  };
  mountMiniViz();
  bus.on('settings', (p) => { if (p === '*' || p === 'vizMini' || p === 'vizStyle') mountMiniViz(); });
  root.querySelector('#m-play').onclick = toggle;
  root.querySelector('#m-next').onclick = () => next();
  root.querySelector('#m-prev').onclick = prev;
  root.querySelector('#m-like').onclick = () => player.current && toggleLike(player.current);
  root.querySelector('#mini-track').onclick = (e) => { if (!e.currentTarget.dataset.swiped) location.hash = '#/player'; };
  bindSwipe(root.querySelector('#mini-track'));
  const vol = root.querySelector('#m-vol');
  vol.value = state.data.settings.volume;
  vol.oninput = () => setVolume(+vol.value);
  bus.on('volume', (v) => (vol.value = v));

  const renderMini = () => {
    const t = player.current;
    root.querySelector('.shell').classList.toggle('has-track', !!t);
    if (!t) return;
    const el = root.querySelector('#mini-track');
    const key = t.id + (t.uncensored ? ':u' : '');
    if (el.dataset.id !== key) {
      el.dataset.id = key;
      el.innerHTML = `${coverImg(t, 'mini-cover')}<div class="mini-meta"><div class="mini-title">${esc(t.title)}${uncensoredBadge(t)}</div><div class="mini-artist"><span class="t-srcs">${trackSources(t)}</span>${esc(t.artist)}</div></div>`;
      el.classList.remove('swap'); void el.offsetWidth; el.classList.add('swap');
    }
    const pb = root.querySelector('#m-play');
    pb.querySelector('.msr').textContent = player.playing ? 'pause' : 'play_arrow';
    pb.classList.toggle('playing', player.playing);
    pb.classList.toggle('loading', player.loading);
    const lk = root.querySelector('#m-like');
    lk.classList.toggle('on', isLiked(t.id));
    lk.querySelector('.msr').classList.toggle('fill', isLiked(t.id));
  };
  bus.on('player', renderMini);
  restoreSession();
  renderMini();
  bus.on('data:liked', renderMini);

  const renderUser = () => {
    const p = state.data.profile;
    root.querySelector('#drawer-user').innerHTML = `${avatarHtml()}<div class="du-meta"><b>${esc(p.name || 'Профиль')}</b><small>${esc(state.user?.email || '')}</small></div>`;
    root.querySelector('#top-avatar').innerHTML = avatarHtml();
  };
  bus.on('profile', renderUser);
  renderUser();

  window.addEventListener('hashchange', route);
  route();
}

async function route() {
  const parts = (location.hash.replace(/^#\/?/, '') || 'home').split('/');
  const name = pages[parts[0]] ? parts[0] : 'home';
  const params = parts.slice(1).map(decodeURIComponent);
  const shell = document.querySelector('.shell');
  shell.dataset.route = name;
  document.querySelectorAll('[data-r]').forEach((a) => a.classList.toggle('active', a.dataset.r === name || (name === 'playlist' && a.dataset.r === 'playlists')));

  const token = ++routeToken;
  const mod = await pages[name]();
  if (token !== routeToken) return; // пока грузилась страница, адрес уже сменился
  const pageEl = document.getElementById('page');
  const swap = () => {
    if (token !== routeToken) return;
    try { cleanup?.(); } catch {}
    cleanup = null;
    pageEl.innerHTML = '';
    pageEl.className = `page page-${name}`;
    cleanup = mod.render(pageEl, params) || null;
    document.querySelector('.page-wrap').scrollTop = 0;
  };
  const same = currentRoute === name && name === 'search';
  currentRoute = name;
  if (!same && document.startViewTransition && state.data.settings.animSpeed > 0) {
    const vt = document.startViewTransition(swap);
    vt.finished.catch(() => {}); vt.ready.catch(() => {});
  } else swap();
}
let routeToken = 0;

/** Перерисовать текущую страницу (например, после смены данных) */
export function rerender() { route(); }
