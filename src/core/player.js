// Плеер: очередь, повтор, перемешивание, движки воспроизведения, Discord RPC, системные медиакнопки
import { discordAppId } from '../firebase-config.js';
import Hls from 'hls.js';
import { attachAudioAnalyser, setPlayingProvider } from './analyser.js';
import { state, bus, recordPlay, saveLocal, cleanTrack } from './store.js';
import { themeFromCover } from './theme.js';
import { discordActivity, downloadFile, isElectron, imageDataUrl, ytBoost } from './platform.js';
import { soundcloudStream, scHasKey, searchSoundCloud } from '../sources/soundcloud.js';
import { matchOnYouTube } from '../sources/importers.js';
import { myWave } from '../sources/discover.js';
import { youtubeAudioUrl, searchYouTubeWeb } from '../sources/youtube.js';
import { toast } from '../ui/toast.js';

// ======================= ДВИЖКИ =======================
class AudioEngine {
  constructor() {
    this.el = new Audio();
    this.el.preload = 'auto';
    this.el.crossOrigin = 'anonymous';
    this.ctx = null; this.gain = null;
    this.hls = null;
    this.el.addEventListener('ended', () => this.onEnded?.());
    this.el.addEventListener('playing', () => this.onState?.('playing'));
    this.el.addEventListener('pause', () => this.onState?.('paused'));
    this.el.addEventListener('waiting', () => this.onState?.('buffering'));
    this.el.addEventListener('error', () => this.onError?.(this.el.error?.message || 'Ошибка аудио'));
  }
  setGain(g) {
    try {
      if (!this.ctx) {
        this.ctx = new AudioContext();
        const src = this.ctx.createMediaElementSource(this.el);
        this.gain = this.ctx.createGain();
        const lim = this.ctx.createDynamicsCompressor();
        lim.threshold.value = -3; lim.knee.value = 4; lim.ratio.value = 12; lim.attack.value = 0.003; lim.release.value = 0.2;
        src.connect(this.gain).connect(lim).connect(this.ctx.destination);
        // спектр для визуализатора
        const an = this.ctx.createAnalyser();
        an.fftSize = 1024; an.smoothingTimeConstant = 0.5; an.minDecibels = -85; an.maxDecibels = -12;
        lim.connect(an);
        attachAudioAnalyser(an);
      }
      if (this.ctx.state === 'suspended') this.ctx.resume();
      this.gain.gain.value = g;
    } catch (e) { console.warn('gain', e); }
  }
  async load(src, hls, start = 0) {
    this.stop();
    if (hls && Hls.isSupported()) {
      this.hls = new Hls();
      this.hls.loadSource(src);
      this.hls.attachMedia(this.el);
    } else this.el.src = src;
    if (start) this.el.currentTime = start;
    await this.el.play().catch((e) => this.onError?.(e.message));
  }
  play() { this.el.play().catch(() => {}); }
  pause() { this.el.pause(); }
  seek(s) { this.el.currentTime = s; }
  setVolume(v) { this.el.volume = v; }
  get time() { return this.el.currentTime || 0; }
  get duration() { return isFinite(this.el.duration) ? this.el.duration : 0; }
  stop() { if (this.hls) { this.hls.destroy(); this.hls = null; } this.el.pause(); this.el.removeAttribute('src'); this.el.load(); }
}

let ytApi = null;
function loadYTApi() {
  if (ytApi) return ytApi;
  ytApi = new Promise((resolve) => {
    window.onYouTubeIframeAPIReady = () => resolve(window.YT);
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    document.head.appendChild(s);
  });
  return ytApi;
}

class YouTubeEngine {
  constructor() { this.p = null; this.ready = null; this._t = 0; this._d = 0; }
  async init() {
    if (this.ready) return this.ready;
    this.ready = (async () => {
      const YT = await loadYTApi();
      const host = document.createElement('div');
      host.id = 'yt-host';
      document.body.appendChild(host);
      const inner = document.createElement('div');
      host.appendChild(inner);
      await new Promise((res) => {
        this.p = new YT.Player(inner, {
          width: 320, height: 180,
          playerVars: { autoplay: 1, controls: 0, disablekb: 1, playsinline: 1, rel: 0, iv_load_policy: 3, origin: location.origin },
          events: {
            onReady: res,
            onStateChange: (e) => {
              if (e.data === 0) {
                const vid = this.p.getVideoData?.()?.video_id;
                if (vid && this.expected && vid !== this.expected) return this.onLog?.('событие «закончился» от прошлого видео — пропущено');
                const d = this.duration, t = this.time;
                // YouTube иногда шлёт «закончился» посреди трека (например, после рекламы) — не переключаем
                // после рекламы YouTube тоже шлёт «закончился»: сверяем и с длиной самой песни
                const meta = player.current?.duration || 0;
                const early = (d > 0 && d - t > 4) || (meta > 30 && d > 0 && d < meta * 0.5);
                if (early && (this.falseEnds = (this.falseEnds || 0) + 1) <= 2) { this.onLog?.(`ложное «закончился» на ${Math.round(t)} из ${Math.round(d)} с — продолжаю`); this.p.playVideo(); return; }
                this.onEnded?.();
              }
              else if (e.data === 1) this.onState?.('playing');
              else if (e.data === 2) this.onState?.('paused');
              else if (e.data === 3) this.onState?.('buffering');
            },
            onError: (e) => {
              const vid = this.p.getVideoData?.()?.video_id;
              if (vid && this.expected && vid !== this.expected) return this.onLog?.('ошибка от прошлого видео — пропущена');
              this.onError?.(e.data);
            },
          },
        });
      });
    })();
    return this.ready;
  }
  async load(videoId, start = 0) { await this.init(); this.expected = videoId; this.falseEnds = 0; this.p.loadVideoById({ videoId, startSeconds: start }); }
  play() { this.p?.playVideo(); }
  pause() { this.p?.pauseVideo(); }
  seek(s) { this.p?.seekTo(s, true); }
  setVolume(v) { this.p?.setVolume(Math.round(v * 100)); }
  get time() { return this.p?.getCurrentTime?.() || 0; }
  get duration() { return this.p?.getDuration?.() || 0; }
  stop() { try { this.p?.stopVideo(); } catch {} }
}

let scApi = null;
class SCWidgetEngine {
  constructor() { this.w = null; this._t = 0; this._d = 0; }
  async load(url) {
    if (!scApi) scApi = new Promise((res) => { const s = document.createElement('script'); s.src = 'https://w.soundcloud.com/player/api.js'; s.onload = () => res(window.SC); document.head.appendChild(s); });
    const SC = await scApi;
    if (!this.w) {
      const f = document.createElement('iframe');
      f.id = 'sc-host'; f.allow = 'autoplay';
      f.src = `https://w.soundcloud.com/player/?url=${encodeURIComponent(url)}&auto_play=true`;
      document.body.appendChild(f);
      this.w = SC.Widget(f);
      const E = SC.Widget.Events;
      this.w.bind(E.FINISH, () => this.onEnded?.());
      this.w.bind(E.PLAY, () => this.onState?.('playing'));
      this.w.bind(E.PAUSE, () => this.onState?.('paused'));
      this.w.bind(E.ERROR, () => this.onError?.('SoundCloud'));
      this.w.bind(E.PLAY_PROGRESS, (e) => { this._t = e.currentPosition / 1000; this.w.getDuration((d) => (this._d = d / 1000)); });
      this.w.bind(E.READY, () => { this.w.setVolume(Math.round(state.data.settings.volume * 100)); this.w.play(); });
    } else this.w.load(url, { auto_play: true, callback: () => { this.w.setVolume(Math.round(state.data.settings.volume * 100)); this.w.play(); } });
  }
  play() { this.w?.play(); }
  pause() { this.w?.pause(); }
  seek(s) { this.w?.seekTo(s * 1000); }
  setVolume(v) { this.w?.setVolume(Math.round(v * 100)); }
  get time() { return this._t; }
  get duration() { return this._d; }
  stop() { this.w?.pause(); }
}

// Запасной движок (Windows/macOS): обычная страница YouTube в скрытом окне — для записей, которые нельзя встраивать
class YTPageEngine {
  constructor() { this.s = { t: 0, d: 0 }; this.timer = null; this.wasPlaying = false; this.ended = false; }
  get api() { return window.cookieNative?.ytPage; }
  get available() { return !!this.api; }
  async load(videoId, start = 0) {
    this.stop();
    this.ended = false; this.s = { t: start, d: 0 };
    const r = await this.api('load', videoId, start);
    if (r && r.ok === false) throw new Error(r.error || 'YouTube page');
    this.setVolume(state.data.settings.volume);
    const started = Date.now();
    this.timer = setInterval(async () => {
      const st = await this.api('state').catch(() => null);
      if (!st?.ready) { if (Date.now() - started > 20000) { this.stop(); this.onError?.('page-timeout'); } return; }
      if (st.age) { this.stop(); this.onError?.('age'); return; }
      if (st.err) { this.stop(); this.onError?.('page-error'); return; }
      this.s = st;
      if (st.ad) { this.onState?.('buffering'); return; } // идёт реклама YouTube — ждём
      if (st.ended && !this.ended) { this.ended = true; this.onEnded?.(); return; }
      const playing = !st.paused;
      if (playing !== this.wasPlaying) { this.wasPlaying = playing; this.onState?.(playing ? 'playing' : 'paused'); }
    }, 400);
  }
  play() { this.api?.('play'); }
  pause() { this.api?.('pause'); }
  seek(s) { this.api?.('seek', null, s); this.s.t = s; }
  setVolume(v) { this.api?.('volume', null, v); }
  get time() { return this.s.t || 0; }
  get duration() { return this.s.d || 0; }
  stop() { clearInterval(this.timer); this.timer = null; this.wasPlaying = false; if (this.api) this.api('stop'); }
}

const engines = { audio: new AudioEngine(), youtube: new YouTubeEngine(), widget: new SCWidgetEngine(), page: new YTPageEngine() };

// ======================= КОНТРОЛЛЕР =======================
export const player = {
  queue: [], // текущая очередь (в порядке воспроизведения)
  original: [], // порядок без перемешивания
  index: -1,
  current: null,
  playing: false,
  loading: false,
  engine: null,
  context: null, // {type:'playlist'|'liked'|'wave'|'search', id, name}
  waveMood: 'all',
  get time() { return this.engine?.time || 0; },
  get duration() { return this.engine?.duration || this.current?.duration || 0; },
};

const emit = () => bus.emit('player', player);
/** Журнал: почему трек остановился или переключился (для диагностики) */
export const skipLog = [];
function logSkip(what, extra = {}) {
  skipLog.push({ at: new Date().toLocaleTimeString('ru-RU'), what, title: player.current?.title, t: Math.round(player.time), d: Math.round(player.duration), ...extra });
  if (skipLog.length > 50) skipLog.shift();
}
let loadToken = 0;
let ytTried = new Set();

for (const [name, e] of Object.entries(engines)) {
  e.onEnded = () => { if (player.engine !== e) return; logSkip('трек закончился', { engine: name }); onEnded(); };
  e.onLog = (msg) => logSkip(msg, { engine: name });
  e.onState = (s) => {
    if (player.engine !== e) return;
    player.playing = s === 'playing' || (s === 'buffering' && player.playing);
    player.loading = s === 'buffering';
    if (s === 'playing') player.loading = false;
    if (s === 'playing') applyBoost();
    emit(); updateMediaSession(); updateDiscord();
  };
  e.onError = (err) => { if (player.engine !== e) return; logSkip('ошибка воспроизведения ' + err, { engine: name }); onEngineError(name, err); };
}

async function onEngineError(name, err) {
  const t = player.current;
  const pos = player.time;
  if (name === 'youtube' && t && ![100, 101, 150, 152, 153].includes(Number(err)) && pos > 2 && !t._retried) {
    t._retried = true;
    logSkip('сбой посреди песни — продолжаю с ' + Math.round(pos) + ' с');
    try { await engines.youtube.load([...ytTried].at(-1) || t.ytId, Math.max(0, pos - 1)); return; } catch {}
  }
  console.warn('engine error', name, err);
  // YouTube запретил встраивание этого видео — пробуем другую загрузку того же трека
  if (name === 'youtube' && t && [100, 101, 150, 152, 153].includes(Number(err))) {
    try {
      // берём только загрузку ТОЙ ЖЕ песни (сверяем название, исполнителя и длительность)
      const alt = await matchOnYouTube(t, ytTried);
      if (alt && player.current === t) {
        ytTried.add(alt.ytId);
        if (!t.ytId) { state.local.resolved[t.id] = { ytId: alt.ytId, cover: alt.cover }; saveLocal('resolved'); }
        return engines.youtube.load(alt.ytId);
      }
    } catch {}
  }
  // другой загрузки нет — играем через обычную страницу YouTube (Windows/macOS)
  if (name === 'youtube' && t && engines.page.available && !t._pageTried && ytTried.size) {
    t._pageTried = true;
    try {
      stopAll(engines.page);
      player.engine = engines.page;
      await engines.page.load([...ytTried][0], 0);
      return;
    } catch (e) { console.warn('page engine', e); }
  }
  // трек 18+: YouTube отдаёт его только после входа в аккаунт
  if (name === 'page' && err === 'age' && t && window.cookieNative?.ytLogin) {
    const { dialog } = await import('../ui/toast.js');
    const ok = await dialog({ title: 'Трек 18+', text: `YouTube показывает «${t.title}» только после входа в аккаунт (подтверждение возраста). Войти в YouTube? Это нужно сделать один раз.`, ok: 'Войти', cancel: 'Пропустить' });
    if (ok && player.current === t) {
      const r = await window.cookieNative.ytLogin();
      if (r?.ok && player.current === t) {
        player.engine = engines.page;
        toast('Готово, включаю трек');
        return engines.page.load([...ytTried][0], 0).catch(() => next(true));
      }
    }
    if (player.current === t) next(true);
    return;
  }
  toast(`Не удалось воспроизвести «${t?.title || ''}» — пропускаю`);
  setTimeout(() => next(true), 800);
}

function stopAll(except) { for (const e of Object.values(engines)) if (e !== except) e.stop(); }

/** Определяем, чем и откуда играть трек */
async function resolvePlayable(t) {
  const dl = state.local.downloads[t.id];
  if (dl?.src) return { engine: 'audio', src: dl.src };
  if (state.local.resolved[t.id]?.uncensored) { t.uncensored = true; return { engine: 'youtube', src: state.local.resolved[t.id].ytId }; }
  if (t.source === 'soundcloud') {
    if (t.scId) { const s = await soundcloudStream(t).catch(() => null); if (s) return { engine: 'audio', src: s.url, hls: s.hls }; }
    if (t.scUrl) return { engine: 'widget', src: t.scUrl };
  }
  if (t.source === 'local' && t.src) return { engine: 'audio', src: t.src };
  const rs = state.local.resolved[t.id];
  if (rs?.uncensored) t.uncensored = true;
  let ytId = rs?.uncensored ? rs.ytId : t.ytId || rs?.ytId;
  if (!ytId) {
    const m = await matchOnYouTube(t);
    if (!m) throw new Error('Не нашёл трек на YouTube');
    ytId = m.ytId;
    state.local.resolved[t.id] = { ytId, cover: m.cover };
    saveLocal('resolved');
    if (!t.cover) t.cover = m.cover;
  }
  return { engine: 'youtube', src: ytId };
}

async function loadCurrent(autoplay = true) {
  const t = player.queue[player.index];
  if (!t) return;
  const token = ++loadToken;
  player.current = t;
  player.loading = true;
  player.playing = autoplay;
  ytTried = new Set();
  emit();
  if (!t.cover && state.local.resolved[t.id]?.cover) t.cover = state.local.resolved[t.id].cover;
  themeFromCover(t.cover);
  updateMediaSession();
  try {
    const r = await resolvePlayable(t);
    if (token !== loadToken) return;
    const e = engines[r.engine];
    stopAll(e);
    player.engine = e;
    e.setVolume?.(state.data.settings.volume);
    if (r.engine === 'youtube') { ytTried.add(r.src); await e.load(r.src); }
    else if (r.engine === 'widget') await e.load(r.src);
    else await e.load(r.src, r.hls);
    if (!autoplay) e.pause();
    e.setVolume?.(state.data.settings.volume);
    recordPlay(t);
    if (!state.local.downloads[t.id]) checkCensorship(t, r.engine === 'youtube' ? r.src : null, token);
    bus.emit('track', t);
    emit();
    updateDiscord();
  } catch (err) {
    if (token !== loadToken) return;
    console.error(err);
    toast(err.message || 'Ошибка воспроизведения');
    player.loading = false;
    emit();
    setTimeout(() => token === loadToken && next(true), 1200);
  }
}

function shuffled(arr) { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

export function playList(tracks, start = 0, context = null, { shuffle } = {}) {
  if (!tracks?.length) return;
  if (shuffle != null && shuffle !== state.data.settings.shuffle) { state.data.settings.shuffle = shuffle; bus.emit('settings', 'shuffle'); }
  const s = state.data.settings.shuffle;
  player.original = tracks.map((t) => ({ ...t }));
  player.context = context;
  const first = player.original[start] || player.original[0];
  player.queue = s ? [first, ...shuffled(player.original.filter((t) => t !== first))] : [...player.original];
  player.index = s ? 0 : Math.max(0, player.original.indexOf(first));
  bus.emit('queue');
  loadCurrent();
}

/** Перемешать и играть весь список */
export const playShuffled = (tracks, context) => playList(tracks, Math.floor(Math.random() * tracks.length), context, { shuffle: true });

export const playTrack = (t, list, context) => {
  if (list) return playList(list, Math.max(0, list.findIndex((x) => x.id === t.id)), context);
  playList([t], 0, context);
};

export function toggle() {
  if (!player.current) { if (state.local.history.length) playList(state.local.history); return; }
  if (!player.engine) return loadCurrent();
  if (player.playing) { player.engine.pause(); player.playing = false; }
  else { player.engine.play(); player.playing = true; }
  emit(); updateDiscord(); updateMediaSession();
}

export async function next(auto = false) {
  const rep = state.data.settings.repeat;
  if (auto && rep === 'one' && player.current) { player.engine?.seek(0); player.engine?.play(); return; }
  if (player.index < player.queue.length - 1) { player.index++; return loadCurrent(); }
  if (rep === 'all' && player.queue.length) { player.index = 0; return loadCurrent(); }
  if (player.context?.type === 'wave' || state.data.settings.autoplayWave) {
    try {
      const more = player.context?.type === 'wave' ? await myWave(player.waveMood, new Set(player.queue.map((t) => t.id)))
        : (await import('../sources/youtube.js')).radioFor(player.current?.ytId || state.local.resolved[player.current?.id]?.ytId).then((r) => r.slice(1).filter((t) => !player.queue.some((q) => q.id === t.id)).map((t) => ({ ...t, wave: true })));
      const list = await more;
      if (list.length) { player.queue.push(...list); bus.emit('queue'); player.index++; return loadCurrent(); }
    } catch (e) { console.warn(e); }
  }
  player.playing = false; emit(); updateDiscord();
}

export function prev(force = false) {
  if ((!force && player.time > 4) || player.index <= 0) { player.engine?.seek(0); player.engine?.play(); return; }
  player.index--; loadCurrent();
}

export function seek(sec) { player.engine?.seek(Math.max(0, Math.min(sec, player.duration || sec))); updateDiscord(); setTimeout(emit, 50); }

export function setVolume(v) {
  state.data.settings.volume = v;
  player.engine?.setVolume?.(v);
  bus.emit('volume', v);
  localStorage.setItem('cp.volume', String(v));
}

export function toggleShuffle() {
  const s = !state.data.settings.shuffle;
  state.data.settings.shuffle = s;
  const cur = player.current;
  if (s) player.queue = [cur, ...shuffled(player.queue.filter((t, i) => i > player.index))].filter(Boolean).concat([]);
  else {
    const i = player.original.findIndex((t) => t.id === cur?.id);
    player.queue = i >= 0 ? player.original.slice(i) : player.queue;
  }
  player.index = 0;
  bus.emit('queue'); bus.emit('settings', 'shuffle'); emit();
  toast(s ? 'Перемешивание включено' : 'Перемешивание выключено');
}

export function cycleRepeat() {
  const order = ['off', 'all', 'one'];
  const r = order[(order.indexOf(state.data.settings.repeat) + 1) % 3];
  state.data.settings.repeat = r;
  bus.emit('settings', 'repeat'); emit();
  toast({ off: 'Повтор выключен', all: 'Повтор списка', one: 'Повтор трека' }[r]);
}

export function playNext(t) {
  if (!player.current) return playTrack(t);
  player.queue.splice(player.index + 1, 0, { ...t });
  bus.emit('queue'); toast('Сыграет следующим');
}
export function addToQueue(t) {
  if (!player.current) return playTrack(t);
  player.queue.push({ ...t }); bus.emit('queue'); toast('Добавлено в очередь');
}
export function removeFromQueue(i) {
  if (i === player.index) return;
  player.queue.splice(i, 1);
  if (i < player.index) player.index--;
  bus.emit('queue');
}
export function jumpTo(i) { player.index = i; loadCurrent(); }

export async function startWave(mood = 'all') {
  player.waveMood = mood;
  toast('Настраиваю волну…');
  try {
    const list = await myWave(mood);
    if (!list.length) throw new Error('Пусто');
    playList(list, 0, { type: 'wave', name: 'Моя волна' }, { shuffle: false });
  } catch (e) { toast('Не удалось запустить волну: ' + e.message); }
}

function onEnded() {
  if (sleep.afterTrack) { sleep.afterTrack = false; player.playing = false; emit(); bus.emit('sleep'); toast('Таймер сна: трек закончился. Спокойной ночи!'); return; }
  next(true);
}

// ======================= СКАЧИВАНИЕ =======================
const downloading = new Set();
export const isDownloading = (id) => downloading.has(id);
export async function downloadTrack(t) {
  if (state.local.downloads[t.id] || downloading.has(t.id)) return;
  downloading.add(t.id); bus.emit('downloads');
  try {
    let res;
    if (t.source === 'soundcloud' && t.scId) {
      const s = await soundcloudStream(t);
      if (!s) throw new Error('SoundCloud не отдал файл');
      res = await downloadFile(t, s.url, s.ext, s.hls);
    } else {
      let ytId = t.ytId || state.local.resolved[t.id]?.ytId;
      if (!ytId) { const m = await matchOnYouTube(t); if (!m) throw new Error('Не нашёл трек'); ytId = m.ytId; }
      try {
        const a = await youtubeAudioUrl(ytId);
        res = await downloadFile(t, a.url, a.ext);
      } catch (ytErr) {
        // YouTube часто запрещает прямое скачивание — ищем тот же трек на SoundCloud
        if (!scHasKey()) throw new Error('YouTube не разрешил скачать этот трек');
        const list = await searchSoundCloud(`${t.artist} ${t.title}`);
        const norm = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
        const m = list.find((x) => norm(x.title).includes(norm(t.title).slice(0, 12)) && (!t.duration || Math.abs(x.duration - t.duration) < 20)) || null;
        if (!m) throw new Error('не нашёл этот трек на SoundCloud для скачивания');
        const s = await soundcloudStream(m);
        if (!s) throw new Error('SoundCloud не отдал файл');
        res = await downloadFile(t, s.url, s.ext, s.hls);
      }
    }
    if (res) {
      let cover = t.cover;
      try { if (cover) cover = await imageDataUrl(cover); } catch {}
      state.local.downloads[t.id] = { ...res, track: { ...cleanTrack(t), cover }, at: Date.now() };
      saveLocal('downloads');
      toast(`Скачано: ${t.title}`);
    }
  } catch (e) {
    toast(`Не удалось скачать «${t.title}»: ${e.message}`);
  } finally { downloading.delete(t.id); bus.emit('downloads'); }
}
export async function removeDownload(id) {
  const d = state.local.downloads[id];
  if (!d) return;
  const { deleteDownloaded } = await import('./platform.js');
  await deleteDownloaded(d.path);
  delete state.local.downloads[id];
  saveLocal('downloads'); bus.emit('downloads');
}

// ======================= СИСТЕМНЫЕ МЕДИАКНОПКИ =======================
function updateMediaSession() {
  if (!('mediaSession' in navigator)) return;
  const t = player.current;
  if (!t) return;
  navigator.mediaSession.metadata = new MediaMetadata({ title: t.title, artist: t.artist, album: t.album || '', artwork: t.cover ? [{ src: t.cover, sizes: '512x512' }] : [] });
  navigator.mediaSession.playbackState = player.playing ? 'playing' : 'paused';
}
if ('mediaSession' in navigator) {
  const ms = navigator.mediaSession;
  ms.setActionHandler('play', () => !player.playing && toggle());
  ms.setActionHandler('pause', () => player.playing && toggle());
  ms.setActionHandler('nexttrack', () => { logSkip('системная кнопка «следующий» (клавиатура, наушники или виджет Windows)'); next(); });
  ms.setActionHandler('previoustrack', () => { logSkip('системная кнопка «предыдущий»'); prev(); });
  try { ms.setActionHandler('seekto', (d) => seek(d.seekTime)); } catch {}
}

// ======================= DISCORD =======================
// Встроенное приложение Discord «Cookie Player» — пользователю ничего вводить не нужно
export const DEFAULT_DISCORD_ID = discordAppId;
let discordTimer = null;
export function updateDiscord() {
  clearTimeout(discordTimer);
  discordTimer = setTimeout(async () => {
    if (!isElectron) return;
    const d = state.data.settings.discord;
    const t = player.current;
    const cid = (d.clientId || '').trim() || DEFAULT_DISCORD_ID;
    if (!d.enabled || !cid) return discordActivity(null, null);
    if (!t || !player.playing) return discordActivity(cid, null);
    const now = Date.now();
    const act = {
      type: Number(d.activityType ?? 2), // 2 — «Слушает», 0 — «Играет»
      details: t.title.slice(0, 120), state: ('от ' + t.artist).slice(0, 120),
      largeImageKey: d.showCover && /^https?:/.test(t.cover || '') ? t.cover : 'logo',
      largeImageText: t.album || 'Cookie Player', smallImageKey: 'logo', smallImageText: 'Cookie Player',
      instance: false,
    };
    if (d.showTime && player.duration) { act.startTimestamp = Math.round(now - player.time * 1000); act.endTimestamp = Math.round(now + (player.duration - player.time) * 1000); }
    const ytId = t.ytId || state.local.resolved[t.id]?.ytId;
    // кнопку «Слушать» не добавляем: со своей кнопкой Discord не показывает статус друзьям
    const r = await discordActivity(cid, act);
    if (r && !r.ok) console.warn('Discord RPC:', r.error);
  }, 400);
}
bus.on('settings', (p) => { if (p === '*' || String(p).startsWith('discord')) { lastDiscordKey = ''; updateDiscord(); } });
let lastDiscordKey = '';

// громкость из прошлой сессии
const v = parseFloat(localStorage.getItem('cp.volume'));
if (!isNaN(v)) state.data.settings.volume = v;
window.cookiePlayer = player;

// ======================= ВОССТАНОВЛЕНИЕ ПОСЛЕ ПЕРЕЗАПУСКА =======================
const LAST = () => `cp.last.${state.user?.uid || 'anon'}`;
bus.on('track', () => {
  try {
    const from = Math.max(0, player.index - 20);
    localStorage.setItem(LAST(), JSON.stringify({ queue: player.queue.slice(from, from + 120).map(cleanTrack), index: player.index - from, context: player.context }));
  } catch {}
});
export function restoreSession() {
  const u = state.user;
  if (!u || player.current) return;
  try {
    const l = JSON.parse(localStorage.getItem(LAST()) || 'null');
    if (!l?.queue?.length) return;
    player.queue = l.queue; player.original = [...l.queue]; player.index = l.index; player.context = l.context;
    player.current = l.queue[l.index]; player.playing = false; player.engine = null;
    themeFromCover(player.current?.cover);
    emit();
  } catch {}
}


// ======================= УСИЛЕНИЕ ГРОМКОСТИ =======================
export function applyBoost() {
  const g = Math.max(1, Number(state.data.settings.boost) || 1);
  if (player.engine === engines.youtube) { ytBoost(g); setTimeout(() => ytBoost(g), 1500); }
  else if (player.engine === engines.audio) engines.audio.setGain(g);
}
bus.on('settings', (p) => { if (p === '*' || p === 'boost') applyBoost(); });


// ======================= ЦЕНЗУРА =======================
// Песня считается зацензуренной, если:
//  • на YouTube Music есть та же песня с меткой Explicit, а играет не она; или
//  • в тексте песни мат заменён звёздочками / в названии есть пометка (Clean, Censored, цензура).
// Тогда ищем версию без цензуры: официальную Explicit или загрузку «… (без цензуры)» того же исполнителя.
// Название, исполнитель и обложка у трека остаются прежними.
const censorChecked = new Set();
const UNCENSORED_RE = /без\s*цензур|uncensored|нецензур|explicit|dirty|18\+/i;
const CENSORED_TITLE_RE = /\b(clean|censored|radio edit|edited)\b|цензур/i;
const strip = (s = '') => s.replace(/\s*[([][^)\]]*(clean|censored|radio edit|edited|цензур|uncensored|explicit|dirty|18\+)[^)\]]*[)\]]/gi, '').replace(/\s*-\s*(без цензуры|uncensored)$/i, '').trim();

async function findUncensored(t, playingYtId, manual = false) {
  const [{ searchYouTube, searchYouTubeWeb, radioFor }, { matchScore, isOtherRecording, sameTitle }, { lyricsLookCensored }] = await Promise.all([
    import('../sources/youtube.js'), import('../sources/importers.js'), import('../sources/lyrics.js'),
  ]);
  const bare = { ...t, title: strip(t.title) };
  const low = (s = '') => s.toLowerCase();
  const mainArtist = low((t.artist || '').split(/,|&| feat| и /i)[0].trim());

  // 1) официальная версия с меткой Explicit
  const songs = await searchYouTube(`${t.artist} ${bare.title}`).catch(() => []);
  let same = songs.find((c) => c.ytId === playingYtId);
  // играющей записи нет в поиске — спрашиваем YouTube Music о ней напрямую (есть ли метка E)
  if (!same && playingYtId) { const r = await radioFor(playingYtId).catch(() => []); same = r.find((x) => x.ytId === playingYtId) || null; }
  // версия без цензуры должна быть ТОГО ЖЕ исполнителя (иначе это просто другая песня с таким же названием)
  const artistsOf = (x) => low(x || '').split(/\s*(?:,|&| и | feat\.? | ft\.? | x )\s*/).map((v) => v.trim()).filter(Boolean);
  const mine = artistsOf(t.artist);
  const sameArtist = (c) => artistsOf(c.artist).some((a) => mine.includes(a)) || mine.some((a) => a && low(c.title).includes(a));
  // версия без цензуры — это ТА ЖЕ песня: название совпадает целиком, исполнитель тот же
  const explicitAlt = songs.find((c) => c.explicit && c.ytId !== playingYtId && sameArtist(c) && sameTitle(bare.title, c.title) && matchScore(bare, c) != null);
  // играет та же песня без метки E, а рядом есть с меткой — это «чистая» (зацензуренная) версия
  // та же запись (длительность до 3 секунд) без метки E, а рядом есть с меткой — это «чистая» версия
  const sameLength = same && explicitAlt && (!same.duration || !explicitAlt.duration || Math.abs(same.duration - explicitAlt.duration) <= 3);
  if (explicitAlt && (manual || (same && !same.explicit && sameLength))) return { alt: explicitAlt, censored: true };

  // 2) есть ли признаки цензуры у того, что играет сейчас
  let censored = manual || CENSORED_TITLE_RE.test(t.title) || CENSORED_TITLE_RE.test(same?.title || '');
  if (!censored) censored = await lyricsLookCensored(t);

  // 3) ищем загрузку «без цензуры» той же песни
  const q = `${t.artist} ${bare.title} без цензуры`;
  const vids = [...await searchYouTube(q, 'videos').catch(() => []), ...await searchYouTubeWeb(q).catch(() => [])];
  const found = vids.find((c) => {
    if (c.ytId === playingYtId) return false;
    const full = `${c.title} ${c.artist}`;
    if (!UNCENSORED_RE.test(full)) return false;
    if (isOtherRecording(t.title, c.title.replace(/[([][^)\]]*(без\s*цензур|uncensored|нецензур|explicit|18\+)[^)\]]*[)\]]/gi, ''))) return false;
    if (mainArtist && !low(full).includes(mainArtist)) return false;
    const titleOk = low(full).includes(low(bare.title));
    if (!titleOk) return false;
    return !t.duration || !c.duration || Math.abs(t.duration - c.duration) <= 20;
  });
  // загрузка «без цензуры» существует — значит, у оригинала цензура
  // одной загрузки «без цензуры» мало: нужен явный признак, что в оригинале цензура есть
  if (found && censored) return { alt: found, censored: true };
  return { alt: censored && explicitAlt ? explicitAlt : null, censored };
}

async function checkCensorship(t, playingYtId, token) {
  const mode = state.data.settings.censorMode || 'ask';
  if (mode === 'never' || t.uncensored || censorChecked.has(t.id) || state.local.resolved[t.id]?.censorDeclined) return;
  censorChecked.add(t.id);
  try {
    const { alt, censored } = await findUncensored(t, playingYtId);
    if (token !== loadToken || player.current !== t) return;
    if (!alt) { if (censored) toast(`В «${t.title}» есть цензура, но версии без неё на YouTube нет`); return; }
    if (mode !== 'always') {
      const { dialog } = await import('../ui/toast.js');
      const yes = await dialog({ title: 'У этой песни есть цензура! (бета)', text: `Хотите прослушать «${t.title}» без неё? Функция в бета-версии и может ошибаться — если включится не то, в меню трека есть «Вернуть оригинал».`, ok: 'Да', cancel: 'Нет' });
      if (!yes) { state.local.resolved[t.id] = { ...(state.local.resolved[t.id] || {}), censorDeclined: true }; saveLocal('resolved'); return; }
      if (player.current !== t) return;
    }
    await switchToUncensored(t, alt);
  } catch (e) { console.warn('censor', e); }
}

async function switchToUncensored(t, alt) {
  const playingThis = player.current === t || player.current?.id === t.id;
  const pos = playingThis ? player.time : 0;
  state.local.resolved[t.id] = { ...(state.local.resolved[t.id] || {}), ytId: alt.ytId, uncensored: true, censorDeclined: false };
  saveLocal('resolved');
  t.uncensored = true;
  if (playingThis) {
    player.current.uncensored = true;
    ytTried = new Set([alt.ytId]);
    stopAll(engines.youtube);
    player.engine = engines.youtube;
    await engines.youtube.load(alt.ytId, Math.max(0, pos - 1));
    emit();
    bus.emit('track', player.current);
  }
  toast(`«${t.title}» — без цензуры (бета)`);
}

/** Отменить замену «без цензуры» и вернуть оригинальную запись */
export async function restoreOriginal(t) {
  const r = state.local.resolved[t.id];
  if (!r?.uncensored) return;
  if (t.ytId) delete state.local.resolved[t.id];
  else state.local.resolved[t.id] = { cover: r.cover, censorDeclined: true };
  if (t.ytId) state.local.resolved[t.id] = { censorDeclined: true };
  saveLocal('resolved');
  t.uncensored = false;
  const cur = player.current?.id === t.id ? player.current : null;
  if (cur) { cur.uncensored = false; const pos = player.time; censorChecked.add(t.id); await loadCurrent(); if (pos > 1) setTimeout(() => seek(pos), 1500); }
  toast(`«${t.title}» — оригинальная запись`);
}

/** Ручной поиск версии без цензуры (пункт в меню трека) */
export async function playUncensored(t) {
  toast('Ищу версию без цензуры…');
  try {
    const cur = player.current?.id === t.id ? player.current : t;
    const playing = state.local.resolved[t.id]?.ytId || t.ytId;
    const { alt } = await findUncensored({ ...cur, uncensored: false }, playing, true);
    if (!alt) return toast(`Версии «${t.title}» без цензуры на YouTube не нашёл`);
    if (player.current?.id !== t.id) { playTrack(t); await new Promise((r) => setTimeout(r, 300)); }
    await switchToUncensored(player.current?.id === t.id ? player.current : t, alt);
  } catch (e) { toast('Не получилось: ' + e.message); }
}
if (typeof window !== 'undefined') window.cookieDebug = { ...(window.cookieDebug || {}), playTrack, startWave, findUncensored };


// ======================= ANDROID: фоновое воспроизведение =======================
if (typeof window !== 'undefined' && window.CookieAndroid) {
  let last = '';
  bus.on('player', () => {
    const t = player.current;
    const key = t ? `${t.id}|${player.playing}` : 'none';
    if (key === last) return;
    last = key;
    try {
      window.CookieAndroid.postMessage(JSON.stringify(t ? { playing: !!player.playing, title: t.title || 'Cookie Player', artist: t.artist || '' } : { stop: true }));
    } catch {}
  });
  window.__cpMediaAction = (cmd) => { logSkip('кнопка в уведомлении Android: ' + cmd); if (cmd === 'next') next(); else if (cmd === 'prev') prev(); else toggle(); };
}

setPlayingProvider(() => !!player.playing && !player.loading);
// на SoundCloud и скачанных треках анализатор подключается при первом воспроизведении
bus.on('player', () => { if (player.playing && player.engine === engines.audio) engines.audio.setGain(Math.max(1, Number(state.data.settings.boost) || 1)); });


// ======================= ТАЙМЕР СНА =======================
export const sleep = { at: 0, afterTrack: false, timer: null };
export function setSleepTimer(minutes) {
  clearInterval(sleep.timer);
  sleep.at = 0; sleep.afterTrack = false;
  if (minutes === 'track') { sleep.afterTrack = true; toast('Музыка остановится после этого трека'); }
  else if (minutes > 0) {
    sleep.at = Date.now() + minutes * 60000;
    toast(`Таймер сна: ${minutes} мин`);
    sleep.timer = setInterval(() => {
      if (Date.now() < sleep.at) return bus.emit('sleep');
      clearInterval(sleep.timer); sleep.at = 0;
      if (player.playing) toggle();
      toast('Таймер сна: музыка на паузе. Спокойной ночи!');
      bus.emit('sleep');
    }, 1000);
  } else toast('Таймер сна выключен');
  bus.emit('sleep');
}
export const sleepLeft = () => (sleep.afterTrack ? 'после трека' : sleep.at ? Math.max(0, Math.ceil((sleep.at - Date.now()) / 60000)) + ' мин' : '');

if (typeof window !== 'undefined') window.cookieDebug = { ...(window.cookieDebug || {}), skipLog };

export const logSwipe = (what) => logSkip(what);
