// Общие компоненты: значки источников, строки треков, обложки, меню трека
import { state, bus, isLiked, toggleLike, addToPlaylist, createPlaylist, isDownloaded } from '../core/store.js';
import { player, playTrack, playNext, addToQueue, downloadTrack, removeDownload, isDownloading, playUncensored, restoreOriginal } from '../core/player.js';
import { openExternal } from '../core/platform.js';
import { esc, ic, menu, dialog, toast } from './toast.js';
import { BRAND } from './brands.js';

/** Адрес страницы исполнителя */
export const artistHref = (t, name) => '#/artist/' + encodeURIComponent(t?.artistId && !name ? t.artistId : (name || (t?.artist || '').split(/,| и | & | feat\.? /i)[0].trim()));
export const fmt = (s) => { s = Math.max(0, Math.round(s || 0)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };

// Значки сервисов (упрощённые, нарисованы вручную)
const SRC = {
  youtube: ['YouTube Music', BRAND.youtube],
  soundcloud: ['SoundCloud', BRAND.soundcloud],
  yandex: ['Яндекс Музыка', BRAND.yandex],
  spotify: ['Spotify', BRAND.spotify],
  local: ['На устройстве', '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="11" fill="var(--md-tertiary)"/><path d="M12 6.5v7.2M8.8 10.8 12 14l3.2-3.2M8 17h8" stroke="var(--md-on-tertiary)" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>'],
  new: ['Новинка', '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="11" fill="var(--md-primary)"/><path d="m12 6 1.6 4.2L18 12l-4.4 1.8L12 18l-1.6-4.2L6 12l4.4-1.8z" fill="var(--md-on-primary)"/></svg>'],
};
export const srcIcon = (k, size = 16) => SRC[k] ? `<span class="src-ico" title="${SRC[k][0]}" style="width:${size}px;height:${size}px">${SRC[k][1]}</span>` : '';
export function trackSources(t) {
  const out = [];
  if (isDownloaded(t.id)) out.push(srcIcon('local'));
  if (t.origin === 'yandex' || t.origin === 'spotify') out.push(srcIcon(t.origin));
  out.push(srcIcon(t.source === 'soundcloud' ? 'soundcloud' : 'youtube'));
  return out.join('');
}

export const uncensoredBadge = (t) => (t?.uncensored ? '<span class="badge e" title="Версия без цензуры — функция в бета-версии">без цензуры · бета</span>' : t?.explicit ? '<span class="badge e" title="Explicit">E</span>' : '');
export const coverUrl = (t) => t?.cover || state.local.resolved[t?.id]?.cover || state.local.downloads[t?.id]?.track?.cover || '';
export const coverImg = (t, cls = '') => {
  const u = coverUrl(t);
  return u ? `<img class="cover ${cls}" src="${esc(u)}" loading="lazy" referrerpolicy="no-referrer" alt=""/>` : `<div class="cover ph ${cls}">${ic('music_note')}</div>`;
};

export function plCover(pl) {
  if (pl.cover) return `<img class="cover" src="${esc(pl.cover)}" loading="lazy" referrerpolicy="no-referrer" alt=""/>`;
  const cs = [...new Set(pl.tracks.map(coverUrl).filter(Boolean))].slice(0, 4);
  if (cs.length >= 4) return `<div class="cover mosaic">${cs.map((c) => `<img src="${esc(c)}" loading="lazy" referrerpolicy="no-referrer" alt=""/>`).join('')}</div>`;
  if (cs.length) return `<img class="cover" src="${esc(cs[0])}" loading="lazy" referrerpolicy="no-referrer" alt=""/>`;
  return `<div class="cover ph">${ic('queue_music')}</div>`;
}

/** Строка трека */
export function trackRow(t, i, opts = {}) {
  const playing = player.current?.id === t.id;
  return `<div class="track ${playing ? 'playing' : ''}" data-id="${esc(t.id)}" data-i="${i}" style="--i:${Math.min(i, 20)}">
    <div class="t-cover">${coverImg(t)}<div class="t-eq">${eqBars()}</div><button class="t-play" data-act="play">${ic(playing && player.playing ? 'pause' : 'play_arrow', 'fill')}</button></div>
    <div class="t-meta">
      <div class="t-title">${esc(t.title)}${uncensoredBadge(t)}${t.isNew ? '<span class="badge">NEW</span>' : ''}</div>
      <div class="t-sub"><span class="t-srcs">${trackSources(t)}</span>${esc(t.artist)}${t.album && !opts.noAlbum ? ` · ${esc(t.album)}` : ''}${t.releaseDate && opts.showDate ? ` · ${new Date(t.releaseDate).toLocaleDateString('ru-RU')}` : ''}</div>
    </div>
    ${isDownloading(t.id) ? `<span class="t-dl spin">${ic('progress_activity')}</span>` : ''}
    <button class="icon-btn t-like ${isLiked(t.id) ? 'on' : ''}" data-act="like" title="В любимые">${ic('favorite', isLiked(t.id) ? 'fill' : '')}</button>
    <span class="t-dur">${t.duration ? fmt(t.duration) : ''}</span>
    <button class="icon-btn" data-act="more" title="Ещё">${ic('more_vert')}</button>
  </div>`;
}
export const eqBars = () => '<i></i><i></i><i></i><i></i>';

/** Подключает обработчики к списку треков */
export function bindTrackList(root, getList, context, extraMenu) {
  root.addEventListener('click', (e) => {
    const row = e.target.closest('.track');
    if (!row) return;
    const list = getList();
    const t = list.find((x) => x.id === row.dataset.id);
    if (!t) return;
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'like') { const on = toggleLike(t); toast(on ? 'Добавлено в любимые' : 'Удалено из любимых'); return; }
    if (act === 'more') return trackMenu(t, e.target.closest('button'), null, extraMenu?.(t, +row.dataset.i));
    if (player.current?.id === t.id && act === 'play') return import('../core/player.js').then((m) => m.toggle());
    playTrack(t, list, context);
  });
  root.addEventListener('contextmenu', (e) => {
    const row = e.target.closest('.track');
    if (!row) return;
    e.preventDefault();
    const t = getList().find((x) => x.id === row.dataset.id);
    if (t) trackMenu(t, null, e, extraMenu?.(t, +row.dataset.i));
  });
}

export function trackMenu(t, anchor, ev, extra = []) {
  const items = [
    { icon: 'play_arrow', label: 'Играть', run: () => playTrack(t) },
    { icon: 'queue_play_next', label: 'Играть следующим', run: () => playNext(t) },
    { icon: 'add_to_queue', label: 'В очередь', run: () => addToQueue(t) },
    '-',
    { icon: 'favorite', label: isLiked(t.id) ? 'Убрать из любимых' : 'В любимые', run: () => toggleLike(t) },
    { icon: 'playlist_add', label: 'Добавить в плейлист', run: () => pickPlaylist(t) },
    isDownloaded(t.id) ? { icon: 'delete', label: 'Удалить с устройства', run: () => removeDownload(t.id) } : { icon: 'download', label: 'Скачать на устройство', run: () => downloadTrack(t) },
    '-',
    { icon: 'person_search', label: `Ещё от ${t.artist.slice(0, 24)}`, run: () => { location.hash = artistHref(t); } },
    ...(t.source !== 'soundcloud' && !t.uncensored && !state.local.resolved[t.id]?.uncensored ? [{ icon: 'explicit', label: 'Найти версию без цензуры (бета)', run: () => playUncensored(t) }] : []),
    ...(t.uncensored || state.local.resolved[t.id]?.uncensored ? [{ icon: 'undo', label: 'Вернуть оригинал', run: () => restoreOriginal(t) }] : []),
    { icon: 'open_in_new', label: 'Открыть источник', run: () => openSource(t) },
    ...(extra.length ? ['-', ...extra] : []),
  ];
  menu(anchor, items, ev);
}

export function openSource(t) {
  const yt = t.ytId || state.local.resolved[t.id]?.ytId;
  const url = t.scUrl || t.originUrl || (yt ? `https://music.youtube.com/watch?v=${yt}` : null);
  if (url) openExternal(url); else toast('Источник ещё не определён — включите трек');
}

export async function pickPlaylist(tracks) {
  tracks = [].concat(tracks);
  const pls = state.data.playlists;
  const body = `<div class="pick-list">
    <button type="button" class="pick new" data-new>${ic('add')}<span>Новый плейлист</span></button>
    ${pls.map((p) => `<button type="button" class="pick" data-id="${p.id}">${plCover(p)}<span>${esc(p.name)}</span><small>${p.tracks.length}</small></button>`).join('')}
  </div>`;
  const pending = dialog({ title: 'Добавить в плейлист', body, ok: 'Закрыть', cancel: '' });
  const dlg = [...document.querySelectorAll('.scrim')].at(-1);
  dlg.querySelector('.pick-list').addEventListener('click', async (e) => {
    const b = e.target.closest('.pick');
    if (!b) return;
    dlg.querySelector('form').requestSubmit();
    if (b.dataset.new != null) {
      const r = await dialog({ title: 'Новый плейлист', fields: [{ name: 'name', label: 'Название', required: true }], ok: 'Создать' });
      if (r?.name) { createPlaylist(r.name, tracks); toast(`Создан «${r.name}»`); }
    } else { addToPlaylist(b.dataset.id, tracks); toast('Добавлено в плейлист'); }
  });
  await pending;
}

/** Перерисовывает подсветку текущего трека во всех списках без полной перерисовки */
bus.on('player', () => {
  document.querySelectorAll('.track').forEach((r) => {
    const on = r.dataset.id === player.current?.id;
    r.classList.toggle('playing', on);
    r.classList.toggle('paused', on && !player.playing);
    const b = r.querySelector('.t-play .msr');
    if (b) b.textContent = on && player.playing ? 'pause' : 'play_arrow';
  });
});
bus.on('data:liked', () => {
  document.querySelectorAll('.track').forEach((r) => {
    const on = isLiked(r.dataset.id);
    const b = r.querySelector('.t-like');
    if (!b) return;
    b.classList.toggle('on', on);
    b.querySelector('.msr').classList.toggle('fill', on);
  });
});

export const skeletonRows = (n = 6) => Array.from({ length: n }, (_, i) => `<div class="track skel" style="--i:${i}"><div class="t-cover"><div class="cover ph"></div></div><div class="t-meta"><div class="sk-line"></div><div class="sk-line short"></div></div></div>`).join('');

export function avatarHtml(cls = '') {
  const p = state.data.profile;
  const letter = (p.name || state.user?.email || '?').trim()[0]?.toUpperCase() || '?';
  return p.avatar ? `<img class="avatar ${cls}" src="${esc(p.avatar)}" referrerpolicy="no-referrer" alt=""/>` : `<div class="avatar letter ${cls}">${esc(letter)}</div>`;
}
