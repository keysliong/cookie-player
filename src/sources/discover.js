// Рекомендации: «Моя волна» и новинки от любимых исполнителей
import { http } from '../core/platform.js';
import { state, topArtists, splitArtists } from '../core/store.js';
import { radioFor, searchYouTube, radioWithChips, radioByChip } from './youtube.js';

const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

/** Семена для волны: ваши недавние и любимые треки (включая импортированные, уже найденные на YouTube) */
function seeds(n = 3) {
  const withId = (t) => ({ ...t, ytId: t.ytId || state.local.resolved[t.id]?.ytId });
  const pool = [...state.data.liked.slice(0, 60), ...state.local.history.filter((t) => !t.wave).slice(0, 25)].map(withId).filter((t) => t.ytId);
  return shuffle([...new Map(pool.map((t) => [t.ytId, t])).values()]).slice(0, n);
}

// Какие кнопки-фильтры YouTube Music подходят под настроение (по порядку: самые подходящие первыми)
const MOOD_CHIPS = {
  energetic: [/бодр|энерг|драйв|energ/i, /тренир|workout/i, /вечерин|party/i],
  happy: [/хорош|весел|весёл|позитив|feel ?good|happy|летн/i, /вечерин|party/i, /бодр/i],
  calm: [/спокой|расслаб|релакс|relax|медит|сон|sleep/i, /отдых|чилл|chill|лаунж|lounge/i],
  sad: [/грус|печал|меланх|sad|разбит|тоск|драм/i],
  focus: [/фокус|концентр|учеб|учёб|работ|focus|lo-?fi|лоу-?фай/i, /отдых|чилл|chill/i],
};
const MOOD_WORDS = { energetic: 'бодрое', happy: 'весёлое', calm: 'спокойное', sad: 'грустное', focus: 'для концентрации' };
const low = (s = '') => s.toLowerCase();

function interleave(lists, exclude) {
  const out = [];
  const seen = new Set(exclude);
  const max = Math.max(0, ...lists.map((l) => l.length));
  for (let i = 0; i < max; i++) for (const l of lists) {
    const t = l[i];
    if (t && !seen.has(t.id)) { seen.add(t.id); out.push({ ...t, wave: true }); }
  }
  return out;
}

/** «Моя волна»: бесконечная подборка по вашим вкусам; настроение фильтрует именно ваши подборки */
export async function myWave(mood = 'all', exclude = new Set()) {
  // не повторяем то, что вы только что слушали
  const skip = new Set([...exclude, ...state.local.history.slice(0, 15).map((t) => t.id), ...state.local.history.slice(0, 15).map((t) => 'yt:' + (t.ytId || state.local.resolved[t.id]?.ytId))]);
  if (mood === 'all') {
    let picks = seeds(3);
    if (!picks.length) {
      const artists = topArtists(3);
      picks = (await searchYouTube(artists.length ? artists[Math.floor(Math.random() * artists.length)] : 'популярные хиты')).slice(0, 2);
    }
    const lists = await Promise.all(picks.map((p) => radioFor(p.ytId).then((l) => l.slice(1)).catch(() => [])));
    return interleave(lists, skip).slice(0, 40);
  }

  // настроение: радио по вашим трекам + подходящий фильтр YouTube Music
  const patterns = MOOD_CHIPS[mood];
  const lists = [];
  let picks = seeds(6);
  if (!picks.length) for (const a of topArtists(3)) picks.push(...(await searchYouTube(a).catch(() => [])).slice(0, 1));
  const fallbackChips = [];
  const radios = await Promise.all(picks.map((p) => radioWithChips(p.ytId).catch(() => ({ chips: [] }))));
  for (const re of patterns) {
    for (const { chips } of radios) {
      if (lists.length >= 3) break;
      const chip = chips.find((c) => re.test(c.name));
      if (chip) { const l = await radioByChip(chip.endpoint).catch(() => []); if (l.length) lists.push(l); }
    }
    if (lists.length) break;
  }
  for (const { chips } of radios) { const c = chips.find((x) => /рекоменд|recommend/i.test(x.name)); if (c) fallbackChips.push(c); }

  if (!lists.length) {
    // фильтра нет — ищем это настроение у ВАШИХ исполнителей (чужих не берём)
    const artists = (topArtists(4).length ? topArtists(4) : [...new Set(picks.map((p) => splitArtists(p.artist)[0]))]).slice(0, 4);
    for (const a of artists) {
      const r = await searchYouTube(`${a} ${MOOD_WORDS[mood]}`).catch(() => []);
      const own = r.find((t) => low(t.artist).includes(low(a)));
      if (own) { const l = await radioFor(own.ytId).catch(() => []); if (l.length) lists.push(l); }
    }
  }
  if (!lists.length && fallbackChips[0]) lists.push(await radioByChip(fallbackChips[0].endpoint).catch(() => []));
  // сначала — песни исполнителей, близких к вашему вкусу (из ваших лайков, истории и радио по вашим трекам)
  const taste = new Set([
    ...topArtists(20), ...state.data.liked.flatMap((t) => splitArtists(t.artist)),
    ...radios.flatMap((r) => (r.tracks || []).flatMap((t) => splitArtists(t.artist))),
  ].map(low));
  const mixed = interleave(lists, skip);
  const mine = mixed.filter((t) => splitArtists(t.artist).some((a) => taste.has(low(a))));
  const rest = mixed.filter((t) => !mine.includes(t));
  // свои и новые вперемешку 3:1, чтобы волна и попадала во вкус, и открывала новое
  const out = [];
  while (mine.length || rest.length) { out.push(...mine.splice(0, 3)); if (rest.length) out.push(rest.shift()); }
  return out.slice(0, 40);
}

// ---------- новинки ----------
const CACHE_KEY = 'cp.newReleases';
export async function newReleases(force = false) {
  const artists = [...new Set([...topArtists(8), ...state.data.liked.slice(0, 20).flatMap((t) => splitArtists(t.artist).slice(0, 1))])].slice(0, 8);
  if (!artists.length) return [];
  const sig = artists.join('|');
  try {
    const c = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
    if (!force && c && c.sig === sig && Date.now() - c.at < 6 * 3600e3) return c.items;
  } catch {}
  const now = Date.now();
  const results = await Promise.all(artists.map(async (name) => {
    try {
      const a = await http(`https://itunes.apple.com/search?term=${encodeURIComponent(name)}&entity=musicArtist&limit=1&country=RU`);
      const art = a?.results?.[0];
      if (!art || art.artistName.toLowerCase() !== name.toLowerCase()) return [];
      const s = await http(`https://itunes.apple.com/lookup?id=${art.artistId}&entity=song&limit=60&country=RU`);
      return (s?.results || []).filter((x) => x.wrapperType === 'track').map((x) => ({
        id: 'it:' + x.trackId, source: 'youtube', origin: 'new', title: x.trackName, artist: x.artistName, album: x.collectionName,
        cover: (x.artworkUrl100 || '').replace('100x100bb', '600x600bb'), duration: Math.round((x.trackTimeMillis || 0) / 1000), releaseDate: x.releaseDate,
      }));
    } catch { return []; }
  }));
  const items = [];
  for (const list of results) {
    const sorted = list.sort((a, b) => new Date(b.releaseDate) - new Date(a.releaseDate));
    const fresh = sorted.filter((t) => now - new Date(t.releaseDate) < 120 * 86400e3);
    items.push(...(fresh.length ? fresh.slice(0, 4) : sorted.slice(0, 1)).map((t) => ({ ...t, isNew: now - new Date(t.releaseDate) < 120 * 86400e3 })));
  }
  const uniq = [...new Map(items.map((t) => [t.title.toLowerCase() + t.artist, t])).values()].sort((a, b) => new Date(b.releaseDate) - new Date(a.releaseDate));
  localStorage.setItem(CACHE_KEY, JSON.stringify({ sig, at: Date.now(), items: uniq }));
  return uniq;
}

/** Общий поиск по включённым источникам */
export async function searchAll(q) {
  const s = state.data.settings.sources;
  const { searchSoundCloud } = await import('./soundcloud.js');
  const [yt, sc] = await Promise.all([
    s.youtube ? searchYouTube(q).catch(() => []) : [],
    s.soundcloud ? searchSoundCloud(q).catch(() => []) : [],
  ]);
  return { youtube: yt, soundcloud: sc };
}
