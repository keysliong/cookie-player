// Плейлисты: сетка, создание, импорт по ссылке
import { state, bus, createPlaylist } from '../../core/store.js';
import { importFromUrl } from '../../sources/importers.js';
import { esc, ic, dialog, toast } from '../toast.js';
import { plCover, srcIcon } from '../components.js';

export function render(el, [sub]) {
  const draw = () => {
    const pls = state.data.playlists;
    const dl = Object.values(state.local.downloads).length;
    el.innerHTML = `
      <div class="page-head">
        <h1 class="page-title">Плейлисты</h1>
        <div class="head-actions">
          <button class="btn tonal" id="imp">${ic('link')} Импорт по ссылке</button>
          <button class="btn filled" id="new">${ic('add')} Создать</button>
        </div>
      </div>
      <div class="import-strip">
        <span>Импорт из</span>${srcIcon('yandex', 22)}${srcIcon('spotify', 22)}${srcIcon('youtube', 22)}${srcIcon('soundcloud', 22)}
        <small>Вставьте ссылку на плейлист, альбом или трек</small>
      </div>
      <div class="grid">
        <a class="pl-card special" href="#/playlist/liked" style="--i:0"><div class="pl-cover s-cookie liked">${ic('favorite', 'fill')}</div><b>Любимые</b><small>${state.data.liked.length} треков</small></a>
        <a class="pl-card special" href="#/playlist/downloads" style="--i:1"><div class="pl-cover s-clover dl">${ic('download_done')}</div><b>Скачанные</b><small>${dl} треков</small></a>
        ${pls.map((p, i) => `<a class="pl-card" href="#/playlist/${p.id}" style="--i:${i + 2}"><div class="pl-cover">${plCover(p)}${p.source ? `<span class="pl-src">${srcIcon(p.source, 20)}</span>` : ''}</div><b>${esc(p.name)}</b><small>${p.tracks.length} треков</small></a>`).join('')}
      </div>
      ${pls.length ? '' : `<div class="empty small">${ic('queue_music')}<p>Создайте первый плейлист или импортируйте его из Яндекс Музыки / Spotify</p></div>`}`;
    el.querySelector('#new').onclick = async () => {
      const r = await dialog({ title: 'Новый плейлист', fields: [{ name: 'name', label: 'Название', required: true }], ok: 'Создать' });
      if (r?.name) { const pl = createPlaylist(r.name); location.hash = '#/playlist/' + pl.id; }
    };
    el.querySelector('#imp').onclick = () => importDialog();
  };
  draw();
  if (sub === 'import') setTimeout(() => importDialog(), 200);
  const a = bus.on('data:playlists', draw);
  const b = bus.on('local:downloads', draw);
  return () => { a(); b(); };
}

export async function importDialog(url = '') {
  const r = await dialog({
    title: 'Импорт по ссылке',
    text: 'Яндекс Музыка (плейлист, альбом, исполнитель, трек), Spotify (плейлист, альбом, трек), YouTube / YouTube Music (плейлист, видео), SoundCloud.',
    fields: [{ name: 'url', label: 'Ссылка', value: url, required: true }],
    ok: 'Импортировать',
  });
  if (!r?.url) return;
  toast('Загружаю…');
  try {
    const res = await importFromUrl(r.url);
    if (!res.tracks?.length) throw new Error('В плейлисте нет треков');
    const pl = createPlaylist(res.name || 'Импорт', res.tracks, { source: res.service, cover: res.cover || '', sourceUrl: r.url });
    toast(`Импортировано: ${res.tracks.length} треков`);
    location.hash = '#/playlist/' + pl.id;
  } catch (e) { toast('Ошибка импорта: ' + e.message); }
}
