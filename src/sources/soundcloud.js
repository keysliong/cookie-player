// SoundCloud: поиск и потоки через API (нужен ваш client_id) или ссылки через официальный виджет
import { http } from '../core/platform.js';
import { state } from '../core/store.js';

const API = 'https://api-v2.soundcloud.com';
const cid = () => (state.data.settings.soundcloudClientId || '').trim();
export const scHasKey = () => !!cid();

const art = (u) => (u ? u.replace('-large.', '-t500x500.') : '');
export function mapSc(t) {
  return {
    id: 'sc:' + t.id, source: 'soundcloud', scId: t.id, scUrl: t.permalink_url,
    title: t.title, artist: t.publisher_metadata?.artist || t.user?.username || 'SoundCloud',
    album: t.publisher_metadata?.album_title || '', cover: art(t.artwork_url || t.user?.avatar_url), duration: Math.round((t.full_duration || t.duration || 0) / 1000),
  };
}

export async function searchSoundCloud(q) {
  if (!cid()) return [];
  const j = await http(`${API}/search/tracks?q=${encodeURIComponent(q)}&client_id=${cid()}&limit=30`);
  return (j?.collection || []).filter((t) => t.policy !== 'BLOCK').map(mapSc);
}

/** Поток для воспроизведения: {url, hls, ext} или null, если играть через виджет */
export async function soundcloudStream(track) {
  if (!cid()) return null;
  const t = await http(`${API}/tracks/${track.scId}?client_id=${cid()}`);
  const tr = t?.media?.transcodings || [];
  const pick = tr.find((x) => x.format.protocol === 'progressive' && !x.snipped)
    || tr.find((x) => x.format.protocol === 'hls' && x.format.mime_type.includes('mpeg') && !x.snipped)
    || tr.find((x) => x.format.protocol === 'hls' && !x.snipped);
  if (!pick) return null;
  const s = await http(`${pick.url}?client_id=${cid()}${t.track_authorization ? '&track_authorization=' + t.track_authorization : ''}`);
  if (!s?.url) return null;
  const mime = pick.format.mime_type;
  return { url: s.url, hls: pick.format.protocol === 'hls', ext: mime.includes('mpeg') ? 'mp3' : mime.includes('mp4') ? 'm4a' : 'ogg' };
}

/** Разбор ссылки на трек/плейлист SoundCloud */
export async function soundcloudFromUrl(url) {
  if (cid()) {
    const j = await http(`${API}/resolve?url=${encodeURIComponent(url)}&client_id=${cid()}`);
    if (j?.kind === 'track') return { name: j.title, tracks: [mapSc(j)] };
    if (j?.kind === 'playlist') {
      let tracks = j.tracks || [];
      const missing = tracks.filter((t) => !t.title).map((t) => t.id);
      for (let i = 0; i < missing.length; i += 50) {
        const more = await http(`${API}/tracks?ids=${missing.slice(i, i + 50).join(',')}&client_id=${cid()}`);
        tracks = tracks.map((t) => (t.title ? t : more.find((m) => m.id === t.id) || t));
      }
      return { name: j.title, cover: art(j.artwork_url), tracks: tracks.filter((t) => t.title).map(mapSc) };
    }
  }
  // без ключа — oEmbed (только один трек, проигрывание через официальный виджет)
  const o = await http(`https://soundcloud.com/oembed?format=json&url=${encodeURIComponent(url)}`);
  const full = o.title || '';
  const at = full.lastIndexOf(' by ');
  const title = at > 0 ? full.slice(0, at) : full;
  const artist = at > 0 ? full.slice(at + 4) : '';
  return {
    name: o.title,
    tracks: [{ id: 'sc:' + url, source: 'soundcloud', scUrl: url, title: title || o.title, artist: artist || o.author_name, cover: o.thumbnail_url, duration: 0 }],
  };
}
