// Экран плеера: обложка, змейка-прогресс, управление, текст песни, очередь
import { state, bus, isLiked, toggleLike, isDownloaded } from '../../core/store.js';
import { player, toggle, next, prev, seek, toggleShuffle, cycleRepeat, setVolume, jumpTo, removeFromQueue, downloadTrack, isDownloading, startWave, setSleepTimer, sleepLeft } from '../../core/player.js';
import { Visualizer, VIZ_STYLES, vizPlacement } from '../visualizer.js';
import { setSetting } from '../../core/store.js';
import { getLyrics } from '../../sources/lyrics.js';
import { WaveProgress } from '../wave.js';
import { bindSwipe } from '../swipe.js';
import { esc, ic, toast, menu } from '../toast.js';
import { coverUrl, fmt, srcIcon, trackSources, pickPlaylist, trackMenu, coverImg, uncensoredBadge, artistHref } from '../components.js';

let side = 'lyrics';

export function render(el) {
  el.innerHTML = `
  <div class="np-bg" id="np-bg"></div>
  <div class="np-viz-bg" id="np-viz-bg"></div>
  <div class="np">
    <section class="np-main">
      <div class="np-cover-wrap"><div class="np-viz-around" id="np-viz-around"></div><div class="np-cover" id="np-cover"></div></div>
      <div class="np-viz-strip" id="np-viz-strip"></div>
      <div class="np-info">
        <div class="np-titles">
          <div class="np-src" id="np-src"></div>
          <h1 id="np-title">Ничего не играет</h1>
          <div id="np-artist" class="np-artist"></div>
        </div>
        <button class="icon-btn big-like" id="np-like">${ic('favorite')}</button>
      </div>
      <div class="np-progress">
        <div class="np-wave" id="np-wave"></div>
        <div class="np-times"><span id="np-cur">0:00</span><span id="np-dur">0:00</span></div>
      </div>
      <div class="np-ctrl">
        <button class="icon-btn toggle" id="np-shuffle" title="Перемешать">${ic('shuffle')}</button>
        <button class="cookie-btn tonal mid" id="np-prev">${ic('skip_previous', 'fill')}</button>
        <button class="cookie-btn huge" id="np-play"><span class="msr fill">play_arrow</span></button>
        <button class="cookie-btn tonal mid" id="np-next">${ic('skip_next', 'fill')}</button>
        <button class="icon-btn toggle" id="np-repeat" title="Повтор">${ic('repeat')}</button>
      </div>
      <div class="np-extra">
        <button class="icon-btn" id="np-add" title="В плейлист">${ic('playlist_add')}</button>
        <button class="icon-btn" id="np-dl" title="Скачать">${ic('download')}</button>
        <div class="vol wide">${ic('volume_down')}<input type="range" min="0" max="1" step="0.01" id="np-vol"/>${ic('volume_up')}</div>
        <button class="icon-btn" id="np-viz" title="Визуализатор">${ic('graphic_eq')}</button>
        <button class="icon-btn" id="np-sleep" title="Таймер сна">${ic('bedtime')}<span class="sleep-left" id="np-sleep-left"></span></button>
        <button class="icon-btn" id="np-more" title="Ещё">${ic('more_horiz')}</button>
      </div>
    </section>
    <section class="np-side">
      <div class="seg" id="np-tabs">
        <button data-s="lyrics">${ic('lyrics')} Текст</button>
        <button data-s="queue">${ic('queue_music')} Очередь</button>
      </div>
      <div class="np-panel" id="np-panel"></div>
    </section>
  </div>`;

  const $ = (s) => el.querySelector(s);
  const wave = new WaveProgress($('#np-wave'), { height: 34 });
  // визуализатор: место зависит от стиля (вокруг обложки / полоса под ней / фон)
  let viz = null;
  const mountViz = () => {
    viz?.destroy(); viz = null;
    const st = state.data.settings.vizStyle;
    const place = vizPlacement(st);
    el.querySelector('.np').dataset.viz = place;
    const host = { around: '#np-viz-around', strip: '#np-viz-strip', background: '#np-viz-bg' }[place];
    if (host) viz = new Visualizer($(host), { style: st, pulseEl: $('#np-cover') });
    else $('#np-cover').style.removeProperty('--pulse');
  };
  mountViz();
  $('#np-viz').onclick = (e) => menu(e.currentTarget, Object.entries(VIZ_STYLES).map(([k, [name]]) => ({
    icon: state.data.settings.vizStyle === k ? 'radio_button_checked' : 'radio_button_unchecked', label: name, run: () => setSetting('vizStyle', k),
  })));
  const sleepLabel = () => { const l = sleepLeft(); $('#np-sleep-left').textContent = l; $('#np-sleep').classList.toggle('on', !!l); };
  sleepLabel();
  $('#np-sleep').onclick = (e) => menu(e.currentTarget, [
    ...[15, 30, 45, 60, 90].map((m) => ({ icon: 'timer', label: `Через ${m} минут`, run: () => setSleepTimer(m) })),
    { icon: 'music_off', label: 'После этого трека', run: () => setSleepTimer('track') },
    ...(sleepLeft() ? ['-', { icon: 'timer_off', label: 'Выключить таймер', danger: true, run: () => setSleepTimer(0) }] : []),
  ]);
  bindSwipe($('#np-cover'));
  const vol = $('#np-vol');
  vol.value = state.data.settings.volume;
  vol.oninput = () => setVolume(+vol.value);

  $('#np-play').onclick = toggle;
  $('#np-next').onclick = () => next();
  $('#np-prev').onclick = prev;
  $('#np-shuffle').onclick = toggleShuffle;
  $('#np-repeat').onclick = cycleRepeat;
  $('#np-like').onclick = () => { if (player.current) toast(toggleLike(player.current) ? 'Добавлено в любимые' : 'Удалено из любимых'); };
  $('#np-add').onclick = () => player.current && pickPlaylist(player.current);
  $('#np-dl').onclick = () => player.current && (isDownloaded(player.current.id) ? toast('Уже скачано') : downloadTrack(player.current));
  $('#np-more').onclick = (e) => player.current && trackMenu(player.current, e.currentTarget);
  $('#np-tabs').onclick = (e) => { const b = e.target.closest('button'); if (b) { side = b.dataset.s; drawSide(); } };

  let lastId = null;
  let lyrics = null, activeLine = -1, userScroll = 0;

  const drawTrack = () => {
    const t = player.current;
    const sbtn = $('#np-shuffle'), rbtn = $('#np-repeat');
    sbtn.classList.toggle('on', state.data.settings.shuffle);
    rbtn.classList.toggle('on', state.data.settings.repeat !== 'off');
    rbtn.querySelector('.msr').textContent = state.data.settings.repeat === 'one' ? 'repeat_one' : 'repeat';
    const pb = $('#np-play');
    pb.querySelector('.msr').textContent = player.playing ? 'pause' : 'play_arrow';
    pb.classList.toggle('playing', player.playing);
    pb.classList.toggle('loading', player.loading);
    el.querySelector('.np').classList.toggle('is-playing', !!player.playing);
    if (!t) {
      $('#np-cover').innerHTML = `<div class="cover ph">${ic('music_note')}</div>`;
      $('#np-panel').innerHTML = `<div class="empty small">${ic('waves')}<p>Ничего не играет</p><button class="btn filled" id="go-wave">Включить «Мою волну»</button></div>`;
      $('#go-wave').onclick = () => startWave();
      return;
    }
    $('#np-like').classList.toggle('on', isLiked(t.id));
    $('#np-like .msr').classList.toggle('fill', isLiked(t.id));
    const dl = $('#np-dl');
    dl.classList.toggle('on', isDownloaded(t.id));
    dl.querySelector('.msr').textContent = isDownloaded(t.id) ? 'download_done' : isDownloading(t.id) ? 'progress_activity' : 'download';
    dl.querySelector('.msr').classList.toggle('spin', isDownloading(t.id));
    const key = t.id + (t.uncensored ? ':u' : '');
    if (key === lastId) return;
    const sameTrack = lastId && lastId.split(':u')[0] === t.id;
    lastId = key;
    if (sameTrack) { $('#np-title').innerHTML = esc(t.title) + uncensoredBadge(t); return; } // та же песня, только без цензуры
    const cover = coverUrl(t);
    const c = $('#np-cover');
    c.classList.remove('in'); void c.offsetWidth;
    c.innerHTML = coverImg(t, 'big');
    c.classList.add('in');
    $('#np-bg').style.backgroundImage = cover && (state.data.settings.playerBg || 'blur') === 'blur' ? `url("${cover.replace(/"/g, '%22')}")` : 'none';
    $('#np-title').innerHTML = esc(t.title) + uncensoredBadge(t);
    const names = t.artist.split(/\s*(?:,|&| и | feat\.? | ft\.? )\s*/i).filter(Boolean);
    $('#np-artist').innerHTML = names.map((n, i) => `<a href="${artistHref(i === 0 ? t : null, i === 0 && t.artistId ? null : n)}">${esc(n)}</a>`).join(', ') + (t.album ? `<span class="np-album"> · ${esc(t.album)}</span>` : '');
    const srcName = t.source === 'soundcloud' ? 'SoundCloud' : 'YouTube Music';
    $('#np-src').innerHTML = `${trackSources(t)}<span>${isDownloaded(t.id) ? 'С устройства' : srcName}${t.origin === 'yandex' ? ' · из Яндекс Музыки' : t.origin === 'spotify' ? ' · из Spotify' : ''}${player.context?.name ? ' · ' + esc(player.context.name) : ''}</span>`;
    lyrics = null; activeLine = -1;
    if (side === 'lyrics') loadLyrics();
    else drawSide();
  };

  const loadLyrics = async () => {
    const t = player.current;
    const panel = $('#np-panel');
    if (!t) return;
    panel.innerHTML = `<div class="empty small">${ic('progress_activity', 'spin')}<p>Ищу текст…</p></div>`;
    const r = await getLyrics(t);
    if (player.current?.id !== t.id || side !== 'lyrics' || !el.isConnected) return;
    lyrics = r;
    if (!r) { panel.innerHTML = `<div class="empty small">${ic('lyrics')}<p>Текст не найден</p></div>`; return; }
    if (r.instrumental) { panel.innerHTML = `<div class="empty small">${ic('piano')}<p>Инструментальный трек</p></div>`; return; }
    const synced = state.data.settings.syncedLyrics && r.synced?.length;
    panel.innerHTML = synced
      ? `<div class="lyrics synced" id="lyr">${r.synced.map((l, i) => `<p data-i="${i}" data-t="${l.t}">${esc(l.text) || '♪'}</p>`).join('')}<div class="lyr-pad"></div></div>`
      : `<div class="lyrics plain" id="lyr">${esc(r.plain).replace(/\n/g, '<br/>')}</div>`;
    activeLine = -1;
    const box = $('#lyr');
    box.addEventListener('wheel', () => (userScroll = Date.now()), { passive: true });
    box.addEventListener('touchmove', () => (userScroll = Date.now()), { passive: true });
    if (synced) box.onclick = (e) => { const p = e.target.closest('p'); if (p) { seek(+p.dataset.t); userScroll = 0; } };
  };

  const tickLyrics = () => {
    if (side !== 'lyrics' || !lyrics?.synced || !state.data.settings.syncedLyrics) return;
    const t = player.time + 0.25;
    let i = -1;
    for (let k = 0; k < lyrics.synced.length; k++) { if (lyrics.synced[k].t <= t) i = k; else break; }
    if (i === activeLine) return;
    activeLine = i;
    const box = $('#lyr');
    if (!box) return;
    box.querySelectorAll('p').forEach((p, k) => { p.classList.toggle('on', k === i); p.classList.toggle('past', k < i); });
    const p = box.querySelector(`p[data-i="${i}"]`);
    if (p && Date.now() - userScroll > 3500) box.scrollTo({ top: p.offsetTop - box.clientHeight * 0.38, behavior: state.data.settings.animSpeed > 0 ? 'smooth' : 'auto' });
  };

  const drawQueue = () => {
    const panel = $('#np-panel');
    if (!player.queue.length) { panel.innerHTML = `<div class="empty small">${ic('queue_music')}<p>Очередь пуста</p></div>`; return; }
    panel.innerHTML = `<div class="queue">${player.queue.map((t, i) => `<div class="q-item ${i === player.index ? 'cur' : i < player.index ? 'past' : ''}" data-i="${i}">
      ${coverImg(t)}<div class="t-meta"><div class="t-title">${esc(t.title)}</div><div class="t-sub"><span class="t-srcs">${trackSources(t)}</span>${esc(t.artist)}</div></div>
      <span class="t-dur">${t.duration ? fmt(t.duration) : ''}</span>
      ${i !== player.index ? `<button class="icon-btn" data-rm title="Убрать">${ic('close')}</button>` : `<span class="eq-mini ${player.playing ? '' : 'paused'}"><i></i><i></i><i></i></span>`}
    </div>`).join('')}</div>`;
    panel.querySelector('.queue').onclick = (e) => {
      const it = e.target.closest('.q-item'); if (!it) return;
      if (e.target.closest('[data-rm]')) return removeFromQueue(+it.dataset.i);
      jumpTo(+it.dataset.i);
    };
    panel.querySelector('.q-item.cur')?.scrollIntoView({ block: 'center' });
  };

  const drawSide = () => {
    el.querySelectorAll('#np-tabs button').forEach((b) => b.classList.toggle('on', b.dataset.s === side));
    if (!player.current) return drawTrack();
    if (side === 'lyrics') loadLyrics(); else drawQueue();
  };

  let timeTimer = setInterval(() => {
    $('#np-cur').textContent = fmt(player.time);
    $('#np-dur').textContent = fmt(player.duration);
    tickLyrics();
  }, 200);

  drawTrack();
  drawSide();
  const offs = [
    bus.on('player', drawTrack),
    bus.on('data:liked', drawTrack),
    bus.on('downloads', drawTrack),
    bus.on('settings', drawTrack),
    bus.on('settings', (p) => { if (p === '*' || p === 'vizStyle') mountViz(); if (p === 'playerBg') { lastId = null; drawTrack(); } }),
    bus.on('sleep', sleepLabel),
    bus.on('volume', (v) => (vol.value = v)),
    bus.on('queue', () => side === 'queue' && drawQueue()),
    bus.on('track', () => side === 'queue' && drawQueue()),
  ];
  // горячие клавиши
  const keys = (e) => {
    if (e.target.matches('input,textarea')) return;
    if (e.code === 'ArrowRight') seek(player.time + 5);
    else if (e.code === 'ArrowLeft') seek(player.time - 5);
  };
  document.addEventListener('keydown', keys);
  return () => { offs.forEach((o) => o()); clearInterval(timeTimer); wave.destroy(); viz?.destroy(); document.removeEventListener('keydown', keys); };
}
