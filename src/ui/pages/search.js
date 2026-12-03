// Поиск: выбираете площадку — ищем именно в её каталоге. Сверху — исполнители (открываются их страницы)
import { state } from '../../core/store.js';
import { searchYouTube } from '../../sources/youtube.js';
import { searchSoundCloud, scHasKey } from '../../sources/soundcloud.js';
import { searchArtists, searchYandex } from '../../sources/artist.js';
import { detectService } from '../../sources/importers.js';
import { esc, ic } from '../toast.js';
import { trackRow, bindTrackList, skeletonRows, srcIcon } from '../components.js';
import { importDialog } from './playlists.js';

const PLATFORMS = {
  youtube: { name: 'YouTube Music', icon: 'youtube', search: (q) => searchYouTube(q) },
  yandex: { name: 'Яндекс Музыка', icon: 'yandex', search: (q) => searchYandex(q) },
  soundcloud: { name: 'SoundCloud', icon: 'soundcloud', search: (q) => searchSoundCloud(q) },
};
const available = () => {
  const s = state.data.settings.sources;
  return Object.keys(PLATFORMS).filter((k) => s[k] && (k !== 'soundcloud' || scHasKey()));
};

let lastQuery = '';
const RECENT = 'cp.recentSearches';
const recent = () => { try { return JSON.parse(localStorage.getItem(RECENT) || '[]'); } catch { return []; } };
const remember = (q) => localStorage.setItem(RECENT, JSON.stringify([q, ...recent().filter((x) => x !== q)].slice(0, 12)));

export function render(el, [initial]) {
  const q0 = (initial ?? lastQuery ?? '').trim();
  let platform = localStorage.getItem('cp.searchPlatform') || 'youtube';
  if (!available().includes(platform)) platform = available()[0] || 'youtube';
  const cache = {}; // платформа → результаты для текущего запроса
  let token = 0;

  el.innerHTML = `
    <h1 class="page-title">Поиск</h1>
    <label class="search big">
      ${ic('search')}
      <input id="q" placeholder="Треки, исполнители или ссылка на плейлист" autocomplete="off" spellcheck="false" value="${esc(q0)}"/>
      <button class="icon-btn clear-q" title="Очистить">${ic('close')}</button>
    </label>
    <div class="seg platforms" id="plat">${available().map((k) => `<button data-p="${k}">${srcIcon(PLATFORMS[k].icon, 18)} ${PLATFORMS[k].name}</button>`).join('')}</div>
    <div id="sr"></div>`;
  const input = el.querySelector('#q');
  const box = el.querySelector('#sr');
  const label = el.querySelector('.search');
  const markTab = () => el.querySelectorAll('#plat button').forEach((b) => b.classList.toggle('on', b.dataset.p === platform));
  markTab();

  const showRecent = () => {
    const r = recent();
    box.innerHTML = r.length
      ? `<div class="shelf-head"><h3>${ic('history')} Недавние запросы</h3><button class="btn text" id="clr">Очистить</button></div><div class="chips wrap">${r.map((x) => `<button class="chip" data-q="${esc(x)}">${esc(x)}</button>`).join('')}</div>`
      : `<div class="empty small">${ic('manage_search')}<p>Выберите площадку и ищите песни и исполнителей. Можно вставить ссылку на плейлист Яндекс Музыки, Spotify или YouTube</p></div>`;
    box.querySelector('#clr')?.addEventListener('click', () => { localStorage.removeItem(RECENT); showRecent(); });
    box.querySelectorAll('[data-q]').forEach((b) => (b.onclick = () => { input.value = b.dataset.q; run(); }));
  };

  const run = async () => {
    const q = input.value.trim();
    label.classList.toggle('has', !!q);
    lastQuery = q;
    history.replaceState(null, '', q ? '#/search/' + encodeURIComponent(q) : '#/search');
    for (const k in cache) delete cache[k];
    if (!q) return showRecent();
    if (/^https?:\/\//.test(q) && detectService(q)) {
      box.innerHTML = `<div class="empty small">${ic('link')}<p>Это ссылка. Импортировать как плейлист?</p><button class="btn filled" id="imp">Импортировать</button></div>`;
      box.querySelector('#imp').onclick = () => importDialog(q);
      return;
    }
    if (!available().length) { box.innerHTML = `<div class="empty small">${ic('block')}<p>Все площадки выключены в настройках</p></div>`; return; }
    box.innerHTML = `<div class="artists-row" id="artists"></div><div class="list" id="res">${skeletonRows(8)}</div>`;
    bindTrackList(box.querySelector('#res'), () => cache[platform] || [], { type: 'search', name: q });
    const my = ++token;
    // исполнители
    searchArtists(q).then((list) => {
      if (my !== token) return;
      const a = list.slice(0, 8);
      box.querySelector('#artists').innerHTML = a.length ? `<div class="row-scroll artists">${a.map((x, i) => `<a class="card round" href="#/artist/${encodeURIComponent(x.id)}" style="--i:${i}"><div class="card-cover">${x.thumb ? `<img class="cover" src="${esc(x.thumb)}" loading="lazy" referrerpolicy="no-referrer" alt=""/>` : `<div class="cover ph">${ic('person')}</div>`}</div><div class="card-title">${esc(x.name)}</div><div class="card-sub">${esc(x.sub)}</div></a>`).join('')}</div>` : '';
    }).catch(() => {});
    remember(q);
    await loadPlatform(my);
  };

  const loadPlatform = async (my = token) => {
    const q = lastQuery;
    const res = box.querySelector('#res');
    if (!res) return;
    if (!cache[platform]) {
      res.innerHTML = skeletonRows(8);
      try { cache[platform] = await PLATFORMS[platform].search(q); } catch { cache[platform] = null; }
      if (my !== token || !el.isConnected) return;
    }
    const list = cache[platform];
    res.innerHTML = list === null ? `<div class="empty small">${ic('wifi_off')}<p>${PLATFORMS[platform].name}: ошибка поиска</p></div>`
      : list.length ? list.map((t, i) => trackRow(t, i)).join('') : `<div class="empty small">${ic('search_off')}<p>На ${PLATFORMS[platform].name} ничего не найдено</p></div>`;
  };

  el.querySelector('#plat').onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    platform = b.dataset.p;
    localStorage.setItem('cp.searchPlatform', platform);
    markTab();
    if (lastQuery) loadPlatform();
  };
  let t;
  input.addEventListener('input', () => { label.classList.toggle('has', !!input.value); clearTimeout(t); t = setTimeout(run, 450); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { clearTimeout(t); run(); } });
  el.querySelector('.clear-q').onclick = (e) => { e.preventDefault(); input.value = ''; run(); input.focus(); };
  run();
  setTimeout(() => input.focus(), 60);
  return () => clearTimeout(t);
}
