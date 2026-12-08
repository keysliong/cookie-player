// Глобальное состояние + шина событий + операции с данными пользователя
const listeners = new Map();
export const bus = {
  on(ev, fn) { if (!listeners.has(ev)) listeners.set(ev, new Set()); listeners.get(ev).add(fn); return () => listeners.get(ev)?.delete(fn); },
  emit(ev, payload) { listeners.get(ev)?.forEach((fn) => { try { fn(payload); } catch (e) { console.error(ev, e); } }); },
};

export const defaultSettings = () => ({
  themeMode: 'system', // system | light | dark
  seedColor: '#7C4DFF',
  dynamicColor: true, // цвет из обложки
  schemeVariant: 'tonalSpot', // tonalSpot | vibrant | expressive | fidelity | content | rainbow | fruitSalad | monochrome | neutral
  contrast: 0, // -1..1
  amoled: false,
  buttonShape: 'cookie9', // cookie4 | cookie6 | cookie9 | cookie12 | clover | sunny | circle | squircle
  spinPlayButton: true,
  progressStyle: 'snake', // snake | line
  waveAmplitude: 1, // 0.3..2
  waveSpeed: 1, // 0.2..3
  waveThickness: 4,
  animSpeed: 1, // 0 = выкл
  blurBackground: true,
  // визуализатор
  vizStyle: 'cookie', // off | cookie | rays | particles | bars | mirror | wave | aurora
  vizColor: 'theme', // theme | rainbow | mono
  vizSensitivity: 1,
  vizMini: true, // полоски в мини-плеере
  vizCoverPulse: true, // обложка пульсирует в такт басу
  // оформление плеера
  coverShape: 'rounded', // rounded | circle | vinyl | cookie
  playerBg: 'blur', // blur | aurora | theme | none
  glass: false, // полупрозрачные «стеклянные» панели
  font: 'flex', // flex | system | serif | mono | rounded
  compactNav: false, // боковое меню только из значков
  lyricsAlign: 'left', // left | center
  lyricsEffect: 'blur', // blur | plain | glow
  coverRadius: 28,
  cornerScale: 1,
  fontScale: 1,
  compact: false,
  showNewReleases: true,
  showMyWave: true,
  autoplayWave: true,
  censorMode: 'ask', // ask | always | never — версия трека без цензуры // продолжать «Моей волной», когда очередь закончилась
  syncedLyrics: true,
  lyricsSize: 1,
  sources: { youtube: true, soundcloud: true, yandex: true, spotify: true },
  soundcloudClientId: '',
  youtubeApiKey: '',
  discord: { enabled: true, clientId: '', showCover: true, showButtons: true, showTime: true, activityType: 2 },
  volume: 1,
  boost: 1.8, // усиление громкости (1 = без усиления)
  shuffle: false,
  repeat: 'off', // off | all | one
});

export const state = {
  user: null, // {uid, email, name, avatar, provider}
  ready: false,
  data: {
    liked: [],
    playlists: [],
    settings: defaultSettings(),
    profile: { name: '', avatar: '' },
    stats: { artists: {}, plays: 0 },
  },
  local: { history: [], downloads: {}, resolved: {} }, // только на этом устройстве
};

let backend = null; // {saveLiked, savePlaylist, deletePlaylist, saveUserDoc}
export function setBackend(b) { backend = b; }

const localKey = (k) => `cp.local.${state.user?.uid || 'anon'}.${k}`;
export function loadLocal() {
  for (const k of Object.keys(state.local)) {
    try { const v = JSON.parse(localStorage.getItem(localKey(k))); if (v) state.local[k] = v; } catch {}
  }
  // v3: старые сопоставления могли указывать на чужие записи (live, другие песни) — сбрасываем
  if (localStorage.getItem('cp.resolvedVer') !== '6') {
    state.local.resolved = {};
    localStorage.setItem(localKey('resolved'), '{}');
    localStorage.setItem('cp.resolvedVer', '6');
  }
}
export function saveLocal(k) { localStorage.setItem(localKey(k), JSON.stringify(state.local[k])); bus.emit('local:' + k); }

const timers = {};
const debounce = (key, fn, ms = 600) => { clearTimeout(timers[key]); timers[key] = setTimeout(fn, ms); };

export function mergeSettings(s) {
  const d = defaultSettings();
  if (s && s.blurBackground === false && !s.playerBg) s = { ...s, playerBg: 'theme' };
  return { ...d, ...s, sources: { ...d.sources, ...(s?.sources || {}) }, discord: { ...d.discord, ...(s?.discord || {}) } };
}

// ---------- любимые ----------
export const isLiked = (id) => state.data.liked.some((t) => t.id === id);
export function toggleLike(track) {
  const was = isLiked(track.id);
  state.data.liked = was ? state.data.liked.filter((t) => t.id !== track.id) : [cleanTrack(track), ...state.data.liked];
  bus.emit('data:liked');
  debounce('liked', () => backend?.saveLiked(state.data.liked));
  return !was;
}

// ---------- плейлисты ----------
export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
export function createPlaylist(name, tracks = [], extra = {}) {
  const pl = { id: uid(), name, tracks: tracks.map(cleanTrack), created: Date.now(), updated: Date.now(), ...extra };
  state.data.playlists = [pl, ...state.data.playlists];
  bus.emit('data:playlists');
  backend?.savePlaylist(pl);
  return pl;
}
export function updatePlaylist(id, fn) {
  const pl = state.data.playlists.find((p) => p.id === id);
  if (!pl) return;
  fn(pl);
  pl.updated = Date.now();
  bus.emit('data:playlists');
  debounce('pl:' + id, () => backend?.savePlaylist(pl));
}
export function deletePlaylist(id) {
  state.data.playlists = state.data.playlists.filter((p) => p.id !== id);
  bus.emit('data:playlists');
  backend?.deletePlaylist(id);
}
export function addToPlaylist(id, tracks) {
  updatePlaylist(id, (pl) => {
    for (const t of [].concat(tracks)) if (!pl.tracks.some((x) => x.id === t.id)) pl.tracks.push(cleanTrack(t));
  });
}

// ---------- настройки / профиль / статистика ----------
export function setSetting(path, value) {
  const parts = path.split('.');
  let o = state.data.settings;
  for (let i = 0; i < parts.length - 1; i++) o = o[parts[i]];
  o[parts.at(-1)] = value;
  bus.emit('settings', path);
  debounce('user', () => backend?.saveUserDoc());
}
export function setProfile(p) {
  Object.assign(state.data.profile, p);
  bus.emit('profile');
  backend?.saveUserDoc();
}
export function recordPlay(track) {
  const s = state.data.stats;
  s.plays = (s.plays || 0) + 1;
  for (const a of splitArtists(track.artist)) s.artists[a] = (s.artists[a] || 0) + (track.wave ? 0.25 : 1);
  state.local.history = [{ ...cleanTrack(track), ...(track.wave ? { wave: true } : {}), at: Date.now() }, ...state.local.history.filter((t) => t.id !== track.id)].slice(0, 200);
  saveLocal('history');
  debounce('user', () => backend?.saveUserDoc(), 3000);
}
export const topArtists = (n = 8) => Object.entries(state.data.stats.artists || {}).sort((a, b) => b[1] - a[1]).slice(0, n).map(([a]) => a);

export function splitArtists(s = '') {
  return s.split(/\s*(?:,|&|\/)\s*|\s+(?:feat\.?|ft\.?|x|×)\s+/i).map((x) => x.trim()).filter(Boolean).slice(0, 3);
}

// Оставляем в треке только то, что нужно хранить
export function cleanTrack(t) {
  const o = {};
  for (const k of ['id', 'source', 'origin', 'title', 'artist', 'album', 'cover', 'duration', 'ytId', 'scUrl', 'scId', 'originUrl', 'releaseDate', 'explicit', 'artistId']) if (t[k] != null && t[k] !== '') o[k] = t[k];
  return o;
}

// ---------- загрузки ----------
export const isDownloaded = (id) => !!state.local.downloads[id];
