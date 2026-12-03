// Страница исполнителя: шапка, популярные треки, альбомы, синглы, похожие исполнители
import { player, playList, playShuffled, toggle } from '../../core/player.js';
import { bus } from '../../core/store.js';
import { artistPage, artistAllTracks, findArtistId } from '../../sources/artist.js';
import { radioFor } from '../../sources/youtube.js';
import { esc, ic, toast } from '../toast.js';
import { trackRow, bindTrackList, skeletonRows } from '../components.js';

const cache = new Map();

export function render(el, [key = '']) {
  el.innerHTML = `<div class="artist-loading">${ic('progress_activity', 'spin')}</div>`;
  let page = null, tracks = [], showAll = false, alive = true;

  const load = async () => {
    try {
      let id = key;
      if (!/^UC|^MP|^FE/.test(id)) {
        id = cache.get('name:' + key) || await findArtistId(key);
        if (!id) throw new Error('Исполнитель не найден');
        cache.set('name:' + key, id);
        history.replaceState(null, '', '#/artist/' + encodeURIComponent(id));
      }
      page = cache.get(id) || await artistPage(id);
      cache.set(id, page);
      tracks = page.top;
      if (alive) draw();
    } catch (e) {
      if (alive) el.innerHTML = `<div class="empty">${ic('person_off')}<p>${esc(e.message || 'Не удалось загрузить исполнителя')}</p></div>`;
    }
  };

  const ctx = () => ({ type: 'artist', id: page.id, name: page.name });
  const cards = (list, round) => list.map((c, i) => `<a class="card ${round ? 'round' : ''}" href="#/${c.type === 'artist' ? 'artist' : 'album'}/${encodeURIComponent(c.id)}" style="--i:${i}">
      <div class="card-cover">${c.thumb ? `<img class="cover" src="${esc(c.thumb)}" loading="lazy" referrerpolicy="no-referrer" alt=""/>` : `<div class="cover ph">${ic(round ? 'person' : 'album')}</div>`}</div>
      <div class="card-title">${esc(c.title)}${c.explicit ? '<span class="badge e">E</span>' : ''}</div><div class="card-sub">${esc(c.sub)}</div></a>`).join('');

  const draw = () => {
    const isCur = player.context?.type === 'artist' && player.context?.id === page.id;
    el.innerHTML = `
      <section class="artist-hero" style="--banner:url('${esc(/^https:\/\//.test(page.banner) ? encodeURI(page.banner).replace(/'/g, '%27') : '')}')">
        <div class="artist-hero-bg"></div>
        <div class="artist-hero-info">
          <div class="kicker">${ic('person')} Исполнитель</div>
          <h1>${esc(page.name)}</h1>
          ${page.subs ? `<p>${esc(page.subs)}${/[a-zа-я]{4,}/i.test(page.subs) ? '' : ' подписчиков'}</p>` : ''}
          <div class="pl-actions">
            <button class="cookie-btn big ${isCur && player.playing ? 'playing' : ''}" id="play" title="Слушать"><span class="msr fill">${isCur && player.playing ? 'pause' : 'play_arrow'}</span></button>
            <button class="cookie-btn tonal mid" id="shuffle" title="Перемешать"><span class="msr">shuffle</span></button>
            <button class="btn tonal" id="radio">${ic('waves')} Волна по исполнителю</button>
          </div>
        </div>
      </section>
      <section class="shelf"><div class="shelf-head"><h3>${ic('trending_up')} Популярные треки</h3>${page.topMoreId ? `<button class="btn text" id="more">${showAll ? 'Свернуть' : 'Все треки'}</button>` : ''}</div>
        <div class="list" id="tracks">${tracks.length ? tracks.map((t, i) => trackRow(t, i)).join('') : `<div class="empty small">Нет треков</div>`}</div></section>
      ${page.albums.length ? `<section class="shelf"><div class="shelf-head"><h3>${ic('album')} Альбомы</h3></div><div class="row-scroll">${cards(page.albums)}</div></section>` : ''}
      ${page.singles.length ? `<section class="shelf"><div class="shelf-head"><h3>${ic('music_note')} Синглы и EP</h3></div><div class="row-scroll">${cards(page.singles)}</div></section>` : ''}
      ${page.similar.length ? `<section class="shelf"><div class="shelf-head"><h3>${ic('group')} Похожие исполнители</h3></div><div class="row-scroll">${cards(page.similar, true)}</div></section>` : ''}
      ${page.desc ? `<section class="shelf"><div class="shelf-head"><h3>${ic('info')} Об исполнителе</h3></div><p class="artist-desc">${esc(page.desc)}</p></section>` : ''}`;

    el.querySelector('#play').onclick = async () => {
      if (isCur) return toggle();
      const all = await artistAllTracks(page).catch(() => tracks);
      playList(all, 0, ctx(), { shuffle: false });
    };
    el.querySelector('#shuffle').onclick = async () => playShuffled(await artistAllTracks(page).catch(() => tracks), ctx());
    el.querySelector('#radio').onclick = async () => {
      if (!tracks[0]) return;
      toast('Собираю волну…');
      const r = await radioFor(tracks[0].ytId).catch(() => []);
      if (r.length) playList(r, 0, { type: 'wave', name: 'Волна: ' + page.name }, { shuffle: false });
    };
    el.querySelector('#more')?.addEventListener('click', async (e) => {
      showAll = !showAll;
      if (showAll) { e.target.textContent = 'Загружаю…'; el.querySelector('#tracks').innerHTML = skeletonRows(6); tracks = await artistAllTracks(page).catch(() => page.top); }
      else tracks = page.top;
      if (alive) draw();
    });
    bindTrackList(el.querySelector('#tracks'), () => tracks, ctx());
  };

  load();
  const off = bus.on('player', () => {
    const b = el.querySelector('#play'); if (!b || !page) return;
    const on = player.context?.type === 'artist' && player.context?.id === page.id && player.playing;
    b.classList.toggle('playing', on); b.querySelector('.msr').textContent = on ? 'pause' : 'play_arrow';
  });
  return () => { alive = false; off(); };
}
