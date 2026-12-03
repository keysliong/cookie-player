// Главная: приветствие, «Моя волна», новинки, недавнее, плейлисты
import { state, bus } from '../../core/store.js';
import { player, startWave, playTrack, playList, toggle } from '../../core/player.js';
import { newReleases } from '../../sources/discover.js';
import { esc, ic } from '../toast.js';
import { coverImg, plCover, trackSources, trackMenu } from '../components.js';

const MOODS = [['all', 'Любое', 'all_inclusive'], ['energetic', 'Бодрое', 'bolt'], ['calm', 'Спокойное', 'spa'], ['happy', 'Весёлое', 'sentiment_very_satisfied'], ['sad', 'Грустное', 'water_drop'], ['focus', 'Для работы', 'psychology']];

const greet = () => { const h = new Date().getHours(); return h < 5 ? 'Доброй ночи' : h < 12 ? 'Доброе утро' : h < 18 ? 'Добрый день' : 'Добрый вечер'; };

function card(t, i, list) {
  return `<div class="card" data-i="${i}" style="--i:${i}">
    <div class="card-cover">${coverImg(t)}<button class="card-play cookie-btn small" data-play>${ic('play_arrow', 'fill')}</button></div>
    <div class="card-title">${esc(t.title)}</div>
    <div class="card-sub"><span class="t-srcs">${trackSources(t)}</span>${esc(t.artist)}</div>
    ${t.releaseDate ? `<div class="card-date">${t.isNew ? '<span class="badge">NEW</span>' : ''}${new Date(t.releaseDate).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' })}</div>` : ''}
  </div>`;
}

function bindRow(el, list, ctx) {
  el.addEventListener('click', (e) => { const c = e.target.closest('.card'); if (c) playTrack(list[+c.dataset.i], list, ctx); });
  el.addEventListener('contextmenu', (e) => { const c = e.target.closest('.card'); if (!c) return; e.preventDefault(); trackMenu(list[+c.dataset.i], null, e); });
}

export function render(el) {
  const s = state.data.settings;
  const p = state.data.profile;
  const hist = state.local.history.slice(0, 16);
  el.innerHTML = `
    <section class="hero-greet">
      <h1>${greet()}${p.name ? `, ${esc(p.name.split(' ')[0])}` : ''}</h1>
      <p>Что послушаем сегодня?</p>
    </section>

    ${s.showMyWave ? `
    <section class="wave-card ${player.context?.type === 'wave' && player.playing ? 'live' : ''}" id="wave">
      <div class="wave-blob"><i class="b1"></i><i class="b2"></i><i class="b3"></i></div>
      <div class="wave-info">
        <div class="wave-kicker">${ic('waves')} Персональный поток</div>
        <h2>Моя волна</h2>
        <p>Бесконечная подборка по вашему вкусу. Чем больше слушаете — тем точнее.</p>
        <div class="chips" id="moods">${MOODS.map(([k, l, i]) => `<button class="chip ${player.waveMood === k ? 'on' : ''}" data-m="${k}">${ic(i)}${l}</button>`).join('')}</div>
      </div>
      <button class="cookie-btn huge ${player.context?.type === 'wave' && player.playing ? 'playing' : ''}" id="wave-play"><span class="msr fill">${player.context?.type === 'wave' && player.playing ? 'pause' : 'play_arrow'}</span></button>
    </section>` : ''}

    <section class="quick">
      <a class="quick-tile" href="#/playlist/liked" style="--i:0"><div class="qt-shape s-cookie">${ic('favorite', 'fill')}</div><div><b>Любимые</b><small>${state.data.liked.length} треков</small></div></a>
      <a class="quick-tile" href="#/playlist/downloads" style="--i:1"><div class="qt-shape s-clover">${ic('download_done')}</div><div><b>Скачанные</b><small>${Object.keys(state.local.downloads).length} треков</small></div></a>
      <a class="quick-tile" href="#/playlist/history" style="--i:2"><div class="qt-shape s-flower">${ic('history')}</div><div><b>История</b><small>${state.local.history.length} треков</small></div></a>
      <a class="quick-tile" href="#/playlists/import" style="--i:3"><div class="qt-shape s-sunny">${ic('link')}</div><div><b>Импорт</b><small>ЯМузыка, Spotify…</small></div></a>
    </section>

    ${s.showNewReleases ? `<section class="shelf"><div class="shelf-head"><h3>${ic('new_releases')} Новинки ваших исполнителей</h3><button class="icon-btn" id="nr-refresh" title="Обновить">${ic('refresh')}</button></div><div class="row-scroll" id="nr"><div class="shelf-empty">${ic('progress_activity', 'spin')} Ищу свежие релизы…</div></div></section>` : ''}

    ${hist.length ? `<section class="shelf"><div class="shelf-head"><h3>${ic('history')} Недавно играло</h3><a class="btn text" href="#/playlist/history">Все</a></div><div class="row-scroll" id="recent">${hist.map((t, i) => card(t, i)).join('')}</div></section>` : ''}

    ${state.data.playlists.length ? `<section class="shelf"><div class="shelf-head"><h3>${ic('library_music')} Ваши плейлисты</h3><a class="btn text" href="#/playlists">Все</a></div>
      <div class="row-scroll">${state.data.playlists.slice(0, 12).map((pl, i) => `<a class="card pl" href="#/playlist/${pl.id}" style="--i:${i}"><div class="card-cover">${plCover(pl)}</div><div class="card-title">${esc(pl.name)}</div><div class="card-sub">${pl.tracks.length} треков</div></a>`).join('')}</div></section>` : ''}
  `;

  const wp = el.querySelector('#wave-play');
  wp?.addEventListener('click', () => {
    if (player.context?.type === 'wave') toggle(); else startWave(player.waveMood);
  });
  el.querySelector('#moods')?.addEventListener('click', (e) => {
    const b = e.target.closest('.chip'); if (!b) return;
    el.querySelectorAll('#moods .chip').forEach((c) => c.classList.toggle('on', c === b));
    startWave(b.dataset.m);
  });
  if (hist.length) bindRow(el.querySelector('#recent'), hist, { type: 'history', name: 'История' });

  const loadNR = async (force) => {
    const box = el.querySelector('#nr');
    if (!box) return;
    if (!state.data.liked.length && !Object.keys(state.data.stats.artists || {}).length) {
      box.innerHTML = `<div class="shelf-empty">${ic('lightbulb')} Слушайте и лайкайте треки — здесь появятся новые релизы ваших любимых исполнителей</div>`;
      return;
    }
    try {
      const list = await newReleases(force);
      if (!box.isConnected) return;
      box.innerHTML = list.length ? list.slice(0, 20).map((t, i) => card(t, i)).join('') : `<div class="shelf-empty">Пока ничего нового</div>`;
      bindRow(box, list.slice(0, 20), { type: 'new', name: 'Новинки' });
    } catch { box.innerHTML = `<div class="shelf-empty">Не удалось загрузить новинки</div>`; }
  };
  loadNR();
  el.querySelector('#nr-refresh')?.addEventListener('click', () => { el.querySelector('#nr').innerHTML = `<div class="shelf-empty">${ic('progress_activity', 'spin')} Обновляю…</div>`; loadNR(true); });

  const off = bus.on('player', () => {
    const live = player.context?.type === 'wave' && player.playing;
    el.querySelector('#wave')?.classList.toggle('live', live);
    if (wp) { wp.classList.toggle('playing', live); wp.querySelector('.msr').textContent = live ? 'pause' : 'play_arrow'; }
  });
  return off;
}
