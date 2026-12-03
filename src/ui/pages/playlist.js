// Страница плейлиста (а также «Любимые», «Скачанные», «История»)
import { state, bus, updatePlaylist, deletePlaylist, toggleLike } from '../../core/store.js';
import { player, playList, playShuffled, toggle, downloadTrack, removeDownload } from '../../core/player.js';
import { importFromUrl } from '../../sources/importers.js';
import { openDownloadsFolder, isElectron } from '../../core/platform.js';
import { esc, ic, dialog, toast, menu } from '../toast.js';
import { trackRow, bindTrackList, plCover, fmt, srcIcon } from '../components.js';

function getModel(id) {
  if (id === 'liked') return { id, name: 'Любимые', tracks: state.data.liked, special: true, icon: 'favorite' };
  if (id === 'downloads') return { id, name: 'Скачанные', tracks: Object.values(state.local.downloads).sort((a, b) => b.at - a.at).map((d) => d.track), special: true, icon: 'download_done' };
  if (id === 'history') return { id, name: 'История', tracks: state.local.history, special: true, icon: 'history' };
  return state.data.playlists.find((p) => p.id === id);
}

export function render(el, [id]) {
  let filter = '';
  const draw = () => {
    const pl = getModel(id);
    if (!pl) { el.innerHTML = `<div class="empty">${ic('playlist_remove')}<p>Плейлист не найден</p><a class="btn tonal" href="#/playlists">К плейлистам</a></div>`; return; }
    const total = pl.tracks.reduce((a, t) => a + (t.duration || 0), 0);
    const isCur = player.context?.id === id;
    el.innerHTML = `
      <section class="pl-hero">
        <div class="pl-hero-cover ${pl.special ? 'special s-cookie12' : ''}">${pl.special ? ic(pl.icon, 'fill') : plCover(pl)}</div>
        <div class="pl-hero-info">
          <div class="kicker">${pl.special ? 'Коллекция' : 'Плейлист'} ${pl.source ? srcIcon(pl.source, 18) : ''}</div>
          <h1>${esc(pl.name)}</h1>
          <p>${pl.tracks.length} треков${total ? ' · ' + fmt(total) : ''}</p>
          <div class="pl-actions">
            <button class="cookie-btn big ${isCur && player.playing ? 'playing' : ''}" id="play"><span class="msr fill">${isCur && player.playing ? 'pause' : 'play_arrow'}</span></button>
            <button class="cookie-btn tonal mid" id="shuffle" title="Перемешать"><span class="msr">shuffle</span></button>
            ${id !== 'downloads' ? `<button class="icon-btn outlined" id="dlall" title="Скачать все">${ic('download')}</button>` : (isElectron ? `<button class="icon-btn outlined" id="open-dir" title="Открыть папку">${ic('folder_open')}</button>` : '')}
            ${!pl.special ? `<button class="icon-btn outlined" id="more">${ic('more_horiz')}</button>` : ''}
          </div>
        </div>
      </section>
      ${pl.tracks.length > 8 ? `<label class="filter">${ic('filter_list')}<input id="flt" placeholder="Поиск в плейлисте" value="${esc(filter)}"/></label>` : ''}
      <div class="list" id="list"></div>`;
    drawList();
    const list = () => getModel(id).tracks;
    el.querySelector('#play').onclick = () => (isCur ? toggle() : playList(list(), 0, { type: 'playlist', id, name: pl.name }, { shuffle: false }));
    el.querySelector('#shuffle').onclick = () => playShuffled(list(), { type: 'playlist', id, name: pl.name });
    el.querySelector('#dlall')?.addEventListener('click', async () => {
      const todo = list().filter((t) => !state.local.downloads[t.id]);
      if (!todo.length) return toast('Всё уже скачано');
      toast(`Скачиваю ${todo.length} треков…`);
      for (const t of todo) await downloadTrack(t);
    });
    el.querySelector('#open-dir')?.addEventListener('click', openDownloadsFolder);
    el.querySelector('#flt')?.addEventListener('input', (e) => { filter = e.target.value; drawList(); });
    el.querySelector('#more')?.addEventListener('click', (e) => menu(e.currentTarget, [
      { icon: 'edit', label: 'Переименовать', run: async () => { const r = await dialog({ title: 'Переименовать', fields: [{ name: 'name', label: 'Название', value: pl.name, required: true }] }); if (r?.name) updatePlaylist(id, (p) => (p.name = r.name)); } },
      ...(pl.sourceUrl ? [{ icon: 'sync', label: 'Обновить из источника', run: () => resync(pl) }] : []),
      { icon: 'image', label: 'Сменить обложку', run: () => pickCover(id) },
      { icon: 'delete', label: 'Удалить плейлист', danger: true, run: async () => { const r = await dialog({ title: 'Удалить плейлист?', text: `«${pl.name}» будет удалён на всех устройствах.`, ok: 'Удалить', danger: true }); if (r) { deletePlaylist(id); location.hash = '#/playlists'; } } },
    ]));
  };
  const drawList = () => {
    const pl = getModel(id);
    const box = el.querySelector('#list');
    if (!box || !pl) return;
    const f = filter.toLowerCase();
    const tracks = pl.tracks.map((t, i) => [t, i]).filter(([t]) => !f || (t.title + ' ' + t.artist).toLowerCase().includes(f));
    box.innerHTML = tracks.length ? tracks.map(([t, i]) => trackRow(t, i)).join('') : `<div class="empty small">${ic(pl.icon || 'queue_music')}<p>${id === 'liked' ? 'Нажмите ♥ у трека, чтобы он появился здесь' : id === 'downloads' ? 'Скачанные треки играют без интернета' : 'Пока пусто — найдите треки через поиск'}</p></div>`;
  };
  const extra = (t, i) => {
    if (id === 'liked') return [{ icon: 'heart_minus', label: 'Убрать из любимых', danger: true, run: () => toggleLike(t) }];
    if (id === 'downloads') return [{ icon: 'delete', label: 'Удалить файл', danger: true, run: () => removeDownload(t.id) }];
    if (id === 'history') return [];
    return [
      { icon: 'arrow_upward', label: 'Выше', run: () => updatePlaylist(id, (p) => { const k = p.tracks.findIndex((x) => x.id === t.id); if (k > 0) [p.tracks[k - 1], p.tracks[k]] = [p.tracks[k], p.tracks[k - 1]]; }) },
      { icon: 'arrow_downward', label: 'Ниже', run: () => updatePlaylist(id, (p) => { const k = p.tracks.findIndex((x) => x.id === t.id); if (k >= 0 && k < p.tracks.length - 1) [p.tracks[k + 1], p.tracks[k]] = [p.tracks[k], p.tracks[k + 1]]; }) },
      { icon: 'playlist_remove', label: 'Убрать из плейлиста', danger: true, run: () => updatePlaylist(id, (p) => (p.tracks = p.tracks.filter((x) => x.id !== t.id))) },
    ];
  };
  draw();
  bindTrackList(el, () => getModel(id)?.tracks || [], { type: 'playlist', id, name: getModel(id)?.name }, extra);
  const offs = [
    bus.on(id === 'liked' ? 'data:liked' : id === 'downloads' ? 'local:downloads' : id === 'history' ? 'local:history' : 'data:playlists', drawList),
    bus.on('downloads', drawList),
    bus.on('player', () => {
      const b = el.querySelector('#play'); if (!b) return;
      const on = player.context?.id === id && player.playing;
      b.classList.toggle('playing', on); b.querySelector('.msr').textContent = on ? 'pause' : 'play_arrow';
    }),
  ];
  return () => offs.forEach((o) => o());
}

async function resync(pl) {
  toast('Обновляю…');
  try {
    const r = await importFromUrl(pl.sourceUrl);
    updatePlaylist(pl.id, (p) => { const ids = new Set(p.tracks.map((t) => t.id)); for (const t of r.tracks) if (!ids.has(t.id)) p.tracks.push(t); });
    toast('Плейлист обновлён');
  } catch (e) { toast('Ошибка: ' + e.message); }
}

function pickCover(id) {
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = 'image/*';
  inp.onchange = async () => {
    const f = inp.files[0]; if (!f) return;
    const { resizeImage } = await import('./settings.js');
    const url = await resizeImage(f, 400);
    updatePlaylist(id, (p) => (p.cover = url));
  };
  inp.click();
}
