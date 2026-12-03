// Страница альбома / сингла
import { player, playList, playShuffled, toggle } from '../../core/player.js';
import { bus, createPlaylist } from '../../core/store.js';
import { albumPage } from '../../sources/artist.js';
import { esc, ic, toast } from '../toast.js';
import { trackRow, bindTrackList, fmt } from '../components.js';

export function render(el, [id = '']) {
  el.innerHTML = `<div class="artist-loading">${ic('progress_activity', 'spin')}</div>`;
  let alb = null, alive = true;
  albumPage(id).then((a) => { alb = a; if (alive) draw(); })
    .catch(() => { if (alive) el.innerHTML = `<div class="empty">${ic('album')}<p>Не удалось загрузить альбом</p></div>`; });

  const draw = () => {
    const total = alb.tracks.reduce((s, t) => s + (t.duration || 0), 0);
    const isCur = player.context?.type === 'album' && player.context?.id === alb.id;
    const ctx = { type: 'album', id: alb.id, name: alb.title };
    el.innerHTML = `
      <section class="pl-hero">
        <div class="pl-hero-cover">${alb.cover ? `<img class="cover" src="${esc(alb.cover)}" referrerpolicy="no-referrer" alt=""/>` : `<div class="cover ph">${ic('album')}</div>`}</div>
        <div class="pl-hero-info">
          <div class="kicker">${ic('album')} ${esc(alb.sub.split(' • ')[0] || 'Альбом')}</div>
          <h1>${esc(alb.title)}</h1>
          <p>${alb.artistId ? `<a class="artist-link" href="#/artist/${encodeURIComponent(alb.artistId)}">${esc(alb.artist)}</a>` : esc(alb.artist)} · ${alb.tracks.length} треков${total ? ' · ' + fmt(total) : ''}</p>
          <div class="pl-actions">
            <button class="cookie-btn big ${isCur && player.playing ? 'playing' : ''}" id="play"><span class="msr fill">${isCur && player.playing ? 'pause' : 'play_arrow'}</span></button>
            <button class="cookie-btn tonal mid" id="shuffle" title="Перемешать"><span class="msr">shuffle</span></button>
            <button class="icon-btn outlined" id="save" title="Сохранить как плейлист">${ic('library_add')}</button>
          </div>
        </div>
      </section>
      <div class="list" id="list">${alb.tracks.map((t, i) => trackRow(t, i, { noAlbum: true })).join('')}</div>`;
    el.querySelector('#play').onclick = () => (isCur ? toggle() : playList(alb.tracks, 0, ctx, { shuffle: false }));
    el.querySelector('#shuffle').onclick = () => playShuffled(alb.tracks, ctx);
    el.querySelector('#save').onclick = () => { createPlaylist(alb.title, alb.tracks, { cover: alb.cover }); toast(`«${alb.title}» добавлен в плейлисты`); };
    bindTrackList(el.querySelector('#list'), () => alb.tracks, ctx);
  };
  const off = bus.on('player', () => {
    const b = el.querySelector('#play'); if (!b || !alb) return;
    const on = player.context?.type === 'album' && player.context?.id === alb.id && player.playing;
    b.classList.toggle('playing', on); b.querySelector('.msr').textContent = on ? 'pause' : 'play_arrow';
  });
  return () => { alive = false; off(); };
}
