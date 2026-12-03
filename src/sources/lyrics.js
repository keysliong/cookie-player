// Тексты песен (lrclib.net) — с синхронизацией по времени, если она есть
import { http } from '../core/platform.js';

const cache = new Map();
const clean = (s = '') => s.replace(/\s*[([](official|lyric|audio|video|клип|премьера|remaster|feat\.?|ft\.?)[^)\]]*[)\]]/gi, '').replace(/\s+-\s+topic$/i, '').trim();

function parseLrc(lrc) {
  const lines = [];
  for (const raw of lrc.split('\n')) {
    const tags = [...raw.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
    const text = raw.replace(/\[[^\]]*\]/g, '').trim();
    for (const m of tags) lines.push({ t: parseInt(m[1]) * 60 + parseFloat(m[2]), text });
  }
  return lines.sort((a, b) => a.t - b.t);
}

export async function getLyrics(track) {
  const key = track.id;
  if (cache.has(key)) return cache.get(key);
  const artist = clean(track.artist.split(/,|&| feat/i)[0]);
  const title = clean(track.title);
  let res = null;
  try {
    const q = new URLSearchParams({ artist_name: artist, track_name: title });
    if (track.duration) q.set('duration', Math.round(track.duration));
    res = await http(`https://lrclib.net/api/get?${q}`).catch(() => null);
    const starred = (r) => /\*{2,}/.test((r?.plainLyrics || '') + (r?.syncedLyrics || ''));
    if (!res || (!res.syncedLyrics && !res.plainLyrics) || starred(res)) {
      const list = await http(`https://lrclib.net/api/search?${new URLSearchParams({ q: `${artist} ${title}` })}`);
      // текст без «звёздочек» важнее, потом — синхронный, потом — ближе по длительности
      const near = (list || []).filter((r) => !track.duration || !r.duration || Math.abs(r.duration - track.duration) < 15);
      const best = near.sort((a, b) => (starred(a) - starred(b)) || (!!b.syncedLyrics - !!a.syncedLyrics) || Math.abs((a.duration || 0) - track.duration) - Math.abs((b.duration || 0) - track.duration))[0];
      if (best && (!res || starred(res) && !starred(best) || (!res.syncedLyrics && !res.plainLyrics))) res = best;
    }
  } catch { res = null; }
  const out = res ? {
    synced: res.syncedLyrics ? parseLrc(res.syncedLyrics) : null,
    plain: res.plainLyrics || (res.syncedLyrics ? parseLrc(res.syncedLyrics).map((l) => l.text).join('\n') : ''),
    instrumental: !!res.instrumental,
  } : null;
  cache.set(key, out);
  return out;
}


/** Есть ли в текстах этой песни (любой вариант на lrclib) мат, заменённый звёздочками */
export async function lyricsLookCensored(track) {
  try {
    const artist = clean(track.artist.split(/,|&| feat/i)[0]);
    const list = await http(`https://lrclib.net/api/search?${new URLSearchParams({ q: `${artist} ${clean(track.title)}` })}`);
    const near = (list || []).filter((r) => !track.duration || !r.duration || Math.abs(r.duration - track.duration) < 15);
    return near.some((r) => /\*{2,}|[а-яa-z]\*+[а-яa-z]/i.test((r.plainLyrics || '') + (r.syncedLyrics || '')));
  } catch { return false; }
}
