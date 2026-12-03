// Импорт плейлистов/альбомов/треков по ссылке: Яндекс Музыка, Spotify, YouTube, SoundCloud
import { http } from '../core/platform.js';
import { state } from '../core/store.js';
import { youtubePlaylist, radioFor, searchYouTube, searchYouTubeWeb } from './youtube.js';
import { soundcloudFromUrl } from './soundcloud.js';

const YA = 'https://api.music.yandex.net';
const yaCover = (uri, size = 400) => (uri ? 'https://' + uri.replace('%%', `${size}x${size}`) : '');

function mapYa(t) {
  return {
    id: 'ya:' + (t.id || t.realId), source: 'youtube', origin: 'yandex',
    title: t.title + (t.version ? ` (${t.version})` : ''),
    artist: (t.artists || []).map((a) => a.name).join(', ') || 'Неизвестный исполнитель',
    album: t.albums?.[0]?.title || '', cover: yaCover(t.coverUri || t.albums?.[0]?.coverUri), duration: Math.round((t.durationMs || 0) / 1000),
    originUrl: t.albums?.[0] ? `https://music.yandex.ru/album/${t.albums[0].id}/track/${t.id}` : '',
  };
}

async function importYandex(url) {
  const u = new URL(url);
  const p = u.pathname;
  let m;
  if ((m = p.match(/\/users\/([^/]+)\/playlists\/(\d+)/))) {
    const r = (await http(`${YA}/users/${encodeURIComponent(m[1])}/playlists/${m[2]}`))?.result;
    if (!r) throw new Error('Плейлист не найден или закрыт');
    let tracks = (r.tracks || []).map((x) => x.track).filter(Boolean);
    if (!tracks.length && r.trackIds) tracks = await yaTracksByIds(r.trackIds.map((x) => x.id));
    return { name: r.title, cover: yaCover(r.cover?.uri || r.ogImage), tracks: tracks.map(mapYa) };
  }
  if ((m = p.match(/\/playlists\/([\w.-]+)/))) {
    const r = (await http(`${YA}/playlist/${m[1]}`))?.result;
    if (!r) throw new Error('Плейлист не найден или закрыт');
    return { name: r.title, cover: yaCover(r.cover?.uri || r.ogImage), tracks: (r.tracks || []).map((x) => x.track).filter(Boolean).map(mapYa) };
  }
  if ((m = p.match(/\/album\/(\d+)\/track\/(\d+)/))) {
    const r = (await http(`${YA}/tracks/${m[2]}`))?.result?.[0];
    return { name: r.title, tracks: [mapYa(r)] };
  }
  if ((m = p.match(/\/album\/(\d+)/))) {
    const r = (await http(`${YA}/albums/${m[1]}/with-tracks`))?.result;
    return { name: r.title, cover: yaCover(r.coverUri), tracks: (r.volumes || []).flat().map(mapYa) };
  }
  if ((m = p.match(/\/artist\/(\d+)/))) {
    const r = (await http(`${YA}/artists/${m[1]}/tracks?page-size=50`))?.result;
    const info = (await http(`${YA}/artists/${m[1]}`).catch(() => null))?.result?.artist;
    return { name: info?.name || 'Артист', cover: yaCover(info?.cover?.uri), tracks: (r?.tracks || []).map(mapYa) };
  }
  if ((m = p.match(/\/track\/(\d+)/))) {
    const r = (await http(`${YA}/tracks/${m[1]}`))?.result?.[0];
    return { name: r.title, tracks: [mapYa(r)] };
  }
  throw new Error('Не понял ссылку Яндекс Музыки');
}

async function yaTracksByIds(ids) {
  const out = [];
  for (let i = 0; i < ids.length; i += 100) {
    const r = await http(`${YA}/tracks`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'track-ids=' + ids.slice(i, i + 100).join(',') });
    out.push(...(r?.result || []));
  }
  return out;
}

async function importSpotify(url) {
  const m = url.match(/open\.spotify\.com\/(?:intl-\w+\/)?(playlist|album|track|artist)\/([A-Za-z0-9]+)/);
  if (!m) throw new Error('Не понял ссылку Spotify');
  const html = await http(`https://open.spotify.com/embed/${m[1]}/${m[2]}`, { type: 'text' });
  const nd = html.match(/<script id="__NEXT_DATA__" type="application\/json">(.+?)<\/script>/s);
  if (!nd) throw new Error('Spotify не отдал данные (плейлист закрыт?)');
  const e = JSON.parse(nd[1])?.props?.pageProps?.state?.data?.entity;
  if (!e) throw new Error('Spotify: пустой ответ');
  const cover = e.coverArt?.sources?.sort((a, b) => (b.width || 0) - (a.width || 0))[0]?.url || e.visualIdentity?.image?.[0]?.url || '';
  const list = e.trackList || [{ uri: e.uri, title: e.name || e.title, subtitle: (e.artists || []).map((a) => a.name).join(', '), duration: e.duration }];
  const tracks = list.map((t) => ({
    id: 'sp:' + (t.uri || '').split(':').pop(), source: 'youtube', origin: 'spotify',
    title: t.title, artist: (t.subtitle || '').replace(/ /g, ' ') || 'Неизвестный исполнитель',
    cover: m[1] === 'album' || m[1] === 'track' ? cover : '', duration: Math.round((t.duration || 0) / 1000),
    originUrl: t.uri ? 'https://open.spotify.com/track/' + t.uri.split(':').pop() : '',
  }));
  return { name: e.name || e.title || 'Spotify', cover, tracks };
}

async function importYouTube(url) {
  const u = new URL(url);
  const list = u.searchParams.get('list');
  const v = u.searchParams.get('v') || (u.hostname === 'youtu.be' ? u.pathname.slice(1) : null);
  if (list) { const r = await youtubePlaylist(list); return r; }
  if (v) {
    const r = await radioFor(v);
    const t = r.find((x) => x.ytId === v) || r[0];
    if (!t) throw new Error('Видео не найдено');
    return { name: t.title, tracks: [t] };
  }
  throw new Error('Не понял ссылку YouTube');
}

export function detectService(url) {
  if (/music\.yandex\.(ru|com|by|kz|uz)/.test(url)) return 'yandex';
  if (/open\.spotify\.com/.test(url)) return 'spotify';
  if (/(youtube\.com|youtu\.be)/.test(url)) return 'youtube';
  if (/soundcloud\.com/.test(url)) return 'soundcloud';
  return null;
}

export async function importFromUrl(url) {
  url = url.trim();
  const svc = detectService(url);
  const src = state.data.settings.sources;
  if (!svc) throw new Error('Поддерживаются ссылки Яндекс Музыки, Spotify, YouTube и SoundCloud');
  if (!src[svc]) throw new Error('Этот сервис выключен в настройках');
  if (svc === 'yandex') return { ...(await importYandex(url)), service: svc };
  if (svc === 'spotify') return { ...(await importSpotify(url)), service: svc };
  if (svc === 'youtube') return { ...(await importYouTube(url)), service: svc };
  return { ...(await soundcloudFromUrl(url)), service: svc };
}

// ---------- сопоставление импортированного трека с YouTube ----------
const norm = (s = '') => s.toLowerCase().replace(/ё/g, 'е').replace(/\(.*?\)|\[.*?\]/g, '').replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim();
// короткие служебные слова («у», «в», «и», «a», «the»…) не считаем — иначе «У батарей» совпадает с любой песней на «у»
const words = (s) => norm(s).split(' ').filter((w) => w.length > 1 && !/^(the|and|feat|ft|на|не|по|за|из|от|до|то|же|ли)$/.test(w));
function score(a, b) {
  const A = new Set(words(a)), B = new Set(words(b));
  if (!A.size) return norm(a) === norm(b) ? 1 : 0;
  let hit = 0; A.forEach((w) => B.has(w) && hit++);
  return hit / A.size;
}
/** Название совпадает полностью (без скобок, регистра и знаков) */
export const sameTitle = (a, b) => norm(a) === norm(b);

// Пометки, которые означают ДРУГУЮ запись той же песни
const VARIANT_RE = /\b(live|remix|rmx|slowed|sped ?up|speed ?up|nightcore|reverb|cover|karaoke|instrumental|acoustic|8d|bass ?boost(ed)?|mashup|mash-up|edit|version|demo|unplugged|session|tribute|parody|reaction|phonk)\b|концерт|ремикс|кавер|караоке|минус|живое|акустик|реакци|пароди|замедл|ускор|версия/i;
// Пометки, которые НЕ меняют запись (их в скобках можно не учитывать)
const NEUTRAL_RE = /feat|ft\.|prod|official|audio|video|клип|премьер|lyric|текст|explicit|без цензур|uncensored|remaster|single|сингл|topic|\bmv\b|\bhd\b|\bhq\b|4k|320|kbps|\d{4}\s*$/i;
const lowerNorm = (x = '') => x.toLowerCase().replace(/ё/g, 'е');
/** Другая запись (live, концерт, ремикс, slowed…)? Сравниваем с оригинальным названием */
export function isOtherRecording(origTitle, candTitle) {
  const o = lowerNorm(origTitle), c = lowerNorm(candTitle);
  if (VARIANT_RE.test(c) && !VARIANT_RE.test(o)) return true;
  const extras = [...c.matchAll(/[([]([^)\]]+)[)\]]/g)].map((m) => m[1].trim());
  for (const e of extras) {
    if (o.includes(e)) continue;
    if (NEUTRAL_RE.test(e)) continue;
    if (/\d{1,2}[.\/]\d{1,2}|\d{4}.*[а-яa-z]{3,}|[а-яa-z]{3,}.*\d{4}/i.test(e)) return true; // дата / город — концертная запись
    return true; // любая другая незнакомая пометка — считаем другой версией
  }
  return false;
}

/** Насколько кандидат с YouTube похож на нужный трек; null — точно не он */
export function matchScore(t, c) {
  if (isOtherRecording(t.title, c.title)) return null;
  const ts = Math.max(score(t.title, c.title), score(t.title, `${c.artist} ${c.title}`));
  const as = Math.max(score(t.artist, c.artist), score(t.artist, c.title));
  if (ts < 0.5) return null; // название не совпадает — это другая песня
  if (words(t.title).length <= 3 && ts < 1) return null; // короткое название должно совпасть целиком
  // исполнитель не совпал — принимаем только полное совпадение названия и почти ту же длительность
  if (as === 0 && (ts < 1 || !t.duration || !c.duration || Math.abs(t.duration - c.duration) > 6)) return null;
  let s = ts * 2 + as;
  if (t.duration && c.duration) {
    const d = Math.abs(t.duration - c.duration);
    if (d > 45) return null;
    s -= Math.min(1.5, d / 30);
  }
  return s;
}

export function pickBest(t, list, exclude = new Set()) {
  let best = null, bestS = -Infinity;
  for (const c of list.slice(0, 10)) {
    if (exclude.has(c.ytId)) continue;
    const s = matchScore(t, c);
    if (s != null && s > bestS) { bestS = s; best = c; }
  }
  return best;
}

export async function matchOnYouTube(t, exclude) {
  const q = `${t.artist} ${t.title}`;
  const songs = await searchYouTube(q).catch(() => []);
  let best = pickBest(t, songs, exclude);
  if (!best) best = pickBest(t, await searchYouTubeWeb(q).catch(() => []), exclude);
  return best;
}
if (typeof window !== 'undefined') window.cookieDebug = { ...(window.cookieDebug || {}), matchOnYouTube, search: searchYouTube };
