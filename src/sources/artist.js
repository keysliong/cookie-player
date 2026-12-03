// Страницы исполнителей и альбомов (YouTube Music) + поиск по Яндекс Музыке
import { http } from '../core/platform.js';
import { radioFor } from './youtube.js';

const YTM = 'https://music.youtube.com/youtubei/v1';
const H = { 'content-type': 'application/json', origin: 'https://music.youtube.com', referer: 'https://music.youtube.com/' };
const ctx = () => ({ client: { clientName: 'WEB_REMIX', clientVersion: '1.20241127.01.00', hl: 'ru', gl: 'RU' } });
const txt = (o) => (o?.runs || []).map((r) => r.text).join('') || o?.simpleText || '';
const thumbOf = (o) => (o?.musicThumbnailRenderer?.thumbnail?.thumbnails || o?.thumbnails || []).at(-1)?.url || '';
const big = (u = '', size = 544) => u.replace(/=w\d+-h\d+[^&]*$/, `=w${size}-h${size}-l90-rj`).replace(/=s\d+[^&]*$/, `=s${size}`);
const parseDur = (s = '') => s.split(':').reduce((a, b) => a * 60 + (parseInt(b) || 0), 0);
const isExplicit = (r) => (r?.badges || r?.subtitleBadges || []).some((b) => b.musicInlineBadgeRenderer?.icon?.iconType === 'MUSIC_EXPLICIT_BADGE');

const browse = (body) => http(`${YTM}/browse?prettyPrint=false`, { method: 'POST', headers: H, body: { context: ctx(), ...body } });
const search = (query, params) => http(`${YTM}/search?prettyPrint=false`, { method: 'POST', headers: H, body: { context: ctx(), query, params } });

/** Поиск исполнителей */
export async function searchArtists(q) {
  const j = await search(q, 'EgWKAQIgAWoKEAMQBBAJEAoQBQ%3D%3D');
  const secs = j?.contents?.tabbedSearchResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents || [];
  const out = [];
  for (const s of secs) for (const it of s.musicShelfRenderer?.contents || []) {
    const r = it.musicResponsiveListItemRenderer;
    const id = r?.navigationEndpoint?.browseEndpoint?.browseId;
    if (!id) continue;
    out.push({
      id, name: txt(r.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text),
      sub: txt(r.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text).split(' • ').slice(-1)[0] || '',
      thumb: big(thumbOf(r.thumbnail), 300),
    });
  }
  return out;
}

/** Найти страницу исполнителя по имени (берём самое похожее имя) */
export async function findArtistId(name) {
  const list = await searchArtists(name);
  const n = name.toLowerCase().trim();
  return (list.find((a) => a.name.toLowerCase() === n) || list.find((a) => a.name.toLowerCase().includes(n)) || list[0])?.id || null;
}

function trackFromRow(r, fallback = {}) {
  const videoId = r.playlistItemData?.videoId || r.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchEndpoint?.videoId;
  if (!videoId) return null;
  const cols = (r.flexColumns || []).map((c) => c.musicResponsiveListItemFlexColumnRenderer?.text);
  const title = txt(cols[0]);
  const artistRuns = (cols[1]?.runs || []).filter((x) => x.navigationEndpoint?.browseEndpoint?.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig?.pageType === 'MUSIC_PAGE_TYPE_ARTIST');
  const artist = artistRuns.map((x) => x.text).join(', ') || fallback.artist || txt(cols[1]).split(' • ')[0];
  const albumRun = [...(cols[2]?.runs || []), ...(cols[1]?.runs || [])].find((x) => x.navigationEndpoint?.browseEndpoint?.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig?.pageType === 'MUSIC_PAGE_TYPE_ALBUM');
  const fixed = txt(r.fixedColumns?.[0]?.musicResponsiveListItemFixedColumnRenderer?.text);
  const t = {
    id: 'yt:' + videoId, source: 'youtube', ytId: videoId, title, artist: artist || 'Неизвестный исполнитель',
    artistId: artistRuns[0]?.navigationEndpoint?.browseEndpoint?.browseId || fallback.artistId,
    album: albumRun?.text || fallback.album || '', duration: /^\d+:\d+/.test(fixed) ? parseDur(fixed) : 0,
    cover: big(thumbOf(r.thumbnail)) || fallback.cover || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
  };
  if (isExplicit(r)) t.explicit = true;
  return t;
}

function cardFromItem(it) {
  const r = it.musicTwoRowItemRenderer;
  if (!r) return null;
  const nav = r.navigationEndpoint?.browseEndpoint;
  const page = nav?.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig?.pageType || '';
  return {
    id: nav?.browseId, type: page.includes('ARTIST') ? 'artist' : page.includes('ALBUM') ? 'album' : page.includes('PLAYLIST') ? 'playlist' : 'other',
    title: txt(r.title), sub: txt(r.subtitle), thumb: big(thumbOf(r.thumbnailRenderer), 400), explicit: isExplicit(r),
  };
}

/** Страница исполнителя */
export async function artistPage(browseId) {
  const j = await browse({ browseId });
  const h = j?.header?.musicImmersiveHeaderRenderer || j?.header?.musicVisualHeaderRenderer || {};
  const name = txt(h.title);
  const banner = (h.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || []).at(-1)?.url || '';
  const subs = txt(h.subscriptionButton?.subscribeButtonRenderer?.subscriberCountText) || txt(h.monthlyListenerCount);
  const desc = txt(h.description);
  const page = { id: browseId, name, banner, subs, desc, top: [], topMoreId: null, albums: [], singles: [], similar: [], videos: [] };
  const secs = j?.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents || [];
  for (const s of secs) {
    if (s.musicShelfRenderer) {
      page.top = (s.musicShelfRenderer.contents || []).map((it) => trackFromRow(it.musicResponsiveListItemRenderer || {}, { artist: name, artistId: browseId })).filter(Boolean);
      const more = s.musicShelfRenderer.bottomEndpoint?.browseEndpoint?.browseId || s.musicShelfRenderer.title?.runs?.[0]?.navigationEndpoint?.browseEndpoint?.browseId;
      if (more) page.topMoreId = more.replace(/^VL/, '');
    } else if (s.musicCarouselShelfRenderer) {
      const c = s.musicCarouselShelfRenderer;
      const title = txt(c.header?.musicCarouselShelfBasicHeaderRenderer?.title).toLowerCase();
      const items = (c.contents || []).map(cardFromItem).filter((x) => x?.id);
      if (/альбом|album/.test(title)) page.albums = items;
      else if (/сингл|single|выпуск/.test(title)) page.singles = items;
      else if (/похож|fans might|similar/.test(title)) page.similar = items.filter((x) => x.type === 'artist');
    }
  }
  if (!page.desc) {
    const d = secs.find((s) => s.musicDescriptionShelfRenderer)?.musicDescriptionShelfRenderer;
    page.desc = txt(d?.description);
  }
  return page;
}

/** Все популярные треки исполнителя */
export async function artistAllTracks(page) {
  if (!page.topMoreId) return page.top;
  const more = await radioFor(undefined, page.topMoreId).catch(() => []);
  const seen = new Set();
  return [...page.top, ...more].filter((t) => !seen.has(t.ytId) && seen.add(t.ytId));
}

/** Альбом / сингл */
export async function albumPage(browseId) {
  const j = await browse({ browseId });
  const two = j?.contents?.twoColumnBrowseResultsRenderer;
  const hdr = two?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents?.[0]?.musicResponsiveHeaderRenderer || j?.header?.musicDetailHeaderRenderer || {};
  const title = txt(hdr.title);
  const artistRun = (hdr.straplineTextOne?.runs || hdr.subtitle?.runs || []).find((x) => x.navigationEndpoint?.browseEndpoint);
  const artist = txt(hdr.straplineTextOne) || artistRun?.text || '';
  const artistId = artistRun?.navigationEndpoint?.browseEndpoint?.browseId;
  const cover = big(thumbOf(hdr.thumbnail?.musicThumbnailRenderer ? hdr.thumbnail : hdr.thumbnail?.croppedSquareThumbnailRenderer), 600);
  const sub = txt(hdr.subtitle);
  const shelf = two?.secondaryContents?.sectionListRenderer?.contents?.[0]?.musicShelfRenderer || j?.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents?.[0]?.musicShelfRenderer;
  const tracks = (shelf?.contents || []).map((it) => trackFromRow(it.musicResponsiveListItemRenderer || {}, { artist, artistId, album: title, cover })).filter(Boolean)
    .map((t) => ({ ...t, cover: cover || t.cover, album: title, artist: t.artist === 'Неизвестный исполнитель' ? artist : t.artist }));
  return { id: browseId, title, artist, artistId, cover, sub, tracks };
}

// ---------- Яндекс Музыка: поиск ----------
const YA = 'https://api.music.yandex.net';
const yaCover = (uri, size = 400) => (uri ? 'https://' + uri.replace('%%', `${size}x${size}`) : '');
export function mapYaTrack(t) {
  const o = {
    id: 'ya:' + (t.id || t.realId), source: 'youtube', origin: 'yandex',
    title: t.title + (t.version ? ` (${t.version})` : ''),
    artist: (t.artists || []).map((a) => a.name).join(', ') || 'Неизвестный исполнитель',
    album: t.albums?.[0]?.title || '', cover: yaCover(t.coverUri || t.albums?.[0]?.coverUri), duration: Math.round((t.durationMs || 0) / 1000),
    originUrl: t.albums?.[0] ? `https://music.yandex.ru/album/${t.albums[0].id}/track/${t.id}` : '',
  };
  if (t.contentWarning === 'explicit') o.explicit = true;
  return o;
}
export async function searchYandex(q) {
  const j = await http(`${YA}/search?text=${encodeURIComponent(q)}&type=all&page=0`);
  const r = j?.result || {};
  let tracks = r.tracks?.results || [];
  // если лучший результат — исполнитель, сначала показываем его популярные треки
  if (r.best?.type === 'artist' && r.best.result?.id) {
    const top = await http(`${YA}/artists/${r.best.result.id}/tracks?page-size=10`).catch(() => null);
    tracks = [...(top?.result?.tracks || []), ...tracks];
  } else if (r.best?.type === 'track' && r.best.result) tracks = [r.best.result, ...tracks];
  const seen = new Set();
  return tracks.filter((t) => t.available !== false && !seen.has(t.id) && seen.add(t.id)).map(mapYaTrack);
}
