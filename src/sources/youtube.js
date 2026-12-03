// YouTube / YouTube Music: поиск, радио по треку, плейлисты, прямые ссылки для скачивания
import { http } from '../core/platform.js';

const YTM = 'https://music.youtube.com/youtubei/v1';
const ctx = () => ({ client: { clientName: 'WEB_REMIX', clientVersion: '1.20241127.01.00', hl: 'ru', gl: 'RU' } });
const H = { 'content-type': 'application/json', origin: 'https://music.youtube.com', referer: 'https://music.youtube.com/' };

const txt = (o) => (o?.runs || []).map((r) => r.text).join('') || o?.simpleText || '';
export const parseDur = (s = '') => s.split(':').reduce((a, b) => a * 60 + (parseInt(b) || 0), 0);
const bigThumb = (u = '') => u.replace(/=w\d+-h\d+.*$/, '=w544-h544-l90-rj').replace(/\/(default|mqdefault|hqdefault|sddefault)\.jpg/, '/hqdefault.jpg');

const mk = (videoId, title, artist, album, duration, cover) => ({
  id: 'yt:' + videoId, source: 'youtube', ytId: videoId, title, artist: artist || 'Неизвестный исполнитель', album: album || '',
  duration: duration || 0, cover: cover ? bigThumb(cover) : `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
});

function parseShelfItem(it) {
  const r = it.musicResponsiveListItemRenderer;
  if (!r) return null;
  const videoId = r.playlistItemData?.videoId || r.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchEndpoint?.videoId;
  if (!videoId) return null;
  const cols = (r.flexColumns || []).map((c) => txt(c.musicResponsiveListItemFlexColumnRenderer?.text));
  const title = cols[0];
  const parts = (cols[1] || '').split(' • ').map((s) => s.trim());
  let duration = 0;
  if (parts.length && /^\d+:\d+(:\d+)?$/.test(parts.at(-1))) duration = parseDur(parts.pop());
  const fixed = txt(r.fixedColumns?.[0]?.musicResponsiveListItemFixedColumnRenderer?.text);
  if (!duration && /^\d+:\d+/.test(fixed)) duration = parseDur(fixed);
  // у видео в выдаче первый элемент может быть «Видео»/«Песня»
  if (parts.length > 1 && /^(Песня|Видео|Song|Video)$/i.test(parts[0])) parts.shift();
  const thumb = r.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails?.at(-1)?.url;
  const t = mk(videoId, title, parts[0], parts.length > 1 ? parts[1] : '', duration, thumb);
  const aRun = (r.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || []).find((x) => x.navigationEndpoint?.browseEndpoint?.browseId?.startsWith('UC'));
  if (aRun) t.artistId = aRun.navigationEndpoint.browseEndpoint.browseId;
  if ((r.badges || []).some((b) => b.musicInlineBadgeRenderer?.icon?.iconType === 'MUSIC_EXPLICIT_BADGE')) t.explicit = true;
  return t;
}

/** Поиск песен в YouTube Music; filter: songs | videos */
export async function searchYouTube(query, filter = 'songs') {
  const params = filter === 'songs' ? 'EgWKAQIIAWoKEAkQBRAKEAMQBA%3D%3D' : 'EgWKAQIQAWoKEAkQChAFEAMQBA%3D%3D';
  try {
    const j = await http(`${YTM}/search?prettyPrint=false`, { method: 'POST', headers: H, body: { context: ctx(), query, params } });
    const secs = j?.contents?.tabbedSearchResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents || [];
    const out = [];
    for (const s of secs) for (const it of s.musicShelfRenderer?.contents || []) { const t = parseShelfItem(it); if (t) out.push(t); }
    if (out.length) return out;
  } catch (e) { console.warn('ytm search', e); }
  return searchYouTubeWeb(query);
}

/** Обычный поиск YouTube (запасной вариант) */
export async function searchYouTubeWeb(query) {
  const j = await http('https://www.youtube.com/youtubei/v1/search?prettyPrint=false', {
    method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://www.youtube.com' },
    body: { context: { client: { clientName: 'WEB', clientVersion: '2.20241126.01.00', hl: 'ru' } }, query, params: 'EgIQAQ%3D%3D' },
  });
  const out = [];
  const walk = (o) => {
    if (!o || typeof o !== 'object') return;
    if (o.videoRenderer) {
      const v = o.videoRenderer;
      let title = txt(v.title), artist = txt(v.ownerText).replace(/ - Topic$/, '');
      const m = title.match(/^(.+?)\s+[-–—]\s+(.+)$/);
      if (m) { artist = m[1]; title = m[2]; }
      title = title.replace(/\s*[([](official|music|lyric|audio|video|клип|премьера)[^)\]]*[)\]]/gi, '').trim();
      out.push(mk(v.videoId, title, artist, '', parseDur(txt(v.lengthText)), v.thumbnail?.thumbnails?.at(-1)?.url));
      return;
    }
    for (const k in o) walk(o[k]);
  };
  walk(j);
  return out;
}

/** Радио по треку (похожие) — основа «Моей волны» */
const queueOf = (j) => j?.contents?.singleColumnMusicWatchNextResultsRenderer?.tabbedRenderer?.watchNextTabbedResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.musicQueueRenderer;
function parseQueue(q) {
  const items = q?.content?.playlistPanelRenderer?.contents || [];
  const out = [];
  for (const it of items) {
    const v = it.playlistPanelVideoRenderer || it.playlistPanelVideoWrapperRenderer?.primaryRenderer?.playlistPanelVideoRenderer;
    if (!v?.videoId) continue;
    const by = txt(v.longBylineText).split(' • ');
    const t = mk(v.videoId, txt(v.title), by[0], by.length > 2 ? by[1] : '', parseDur(txt(v.lengthText)), v.thumbnail?.thumbnails?.at(-1)?.url);
    if ((v.badges || []).some((x) => x.musicInlineBadgeRenderer?.icon?.iconType === 'MUSIC_EXPLICIT_BADGE')) t.explicit = true;
    out.push(t);
  }
  return out;
}
const next = (body) => http(`${YTM}/next?prettyPrint=false`, { method: 'POST', headers: H, body: { context: ctx(), isAudioOnly: true, enablePersistentPlaylistPanel: true, ...body } });

/** Радио по треку (похожие) — основа «Моей волны» */
export async function radioFor(videoId, playlistId) {
  return parseQueue(queueOf(await next({ videoId, playlistId: playlistId || 'RDAMVM' + videoId })));
}

/** Радио по треку + кнопки-фильтры YouTube Music («Бодрость», «Тренировка», «Вечеринка»…) */
export async function radioWithChips(videoId) {
  const q = queueOf(await next({ videoId, playlistId: 'RDAMVM' + videoId }));
  const chips = (q?.subHeaderChipCloud?.chipCloudRenderer?.chips || []).map((c) => c.chipCloudChipRenderer).map((c) => ({
    name: txt(c?.text), endpoint: c?.navigationEndpoint?.queueUpdateCommand?.fetchContentsCommand?.watchEndpoint,
  })).filter((c) => c.name && c.endpoint);
  return { tracks: parseQueue(q), chips };
}
export async function radioByChip(endpoint) {
  const { loggingContext, ...we } = endpoint;
  return parseQueue(queueOf(await next(we)));
}

/** Плейлист YouTube / YouTube Music по ID */
export async function youtubePlaylist(listId) {
  const tracks = await radioFor(undefined, listId);
  return { name: 'Плейлист YouTube', tracks };
}

// Прямая аудиоссылка (для скачивания)
export async function youtubeAudioUrl(videoId) {
  const UA = 'com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip';
  const j = await http('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
    method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': UA },
    body: {
      context: { client: { clientName: 'ANDROID_VR', clientVersion: '1.60.19', deviceMake: 'Oculus', deviceModel: 'Quest 3', androidSdkVersion: 32, osName: 'Android', osVersion: '12L', userAgent: UA, hl: 'ru' } },
      videoId, contentCheckOk: true, racyCheckOk: true,
    },
  });
  const fmts = (j?.streamingData?.adaptiveFormats || []).filter((f) => f.mimeType?.startsWith('audio/') && f.url);
  const best = fmts.filter((f) => f.mimeType.includes('mp4')).sort((a, b) => b.bitrate - a.bitrate)[0] || fmts.sort((a, b) => b.bitrate - a.bitrate)[0];
  if (!best) throw new Error(j?.playabilityStatus?.reason || 'YouTube не отдал аудио');
  return { url: best.url, ext: best.mimeType.includes('mp4') ? 'm4a' : 'webm', ua: UA, size: Number(best.contentLength) || 0 };
}
