// Абстракция платформы: Windows (Electron) / Android (Capacitor) / браузер
import { Capacitor, CapacitorHttp } from '@capacitor/core';

const N = window.cookieNative;
export const isElectron = !!N;
export const isAndroid = Capacitor.getPlatform() === 'android';
export const isNative = isElectron || Capacitor.isNativePlatform();
export const platformName = isElectron ? 'Windows' : isAndroid ? 'Android' : 'Web';

/** HTTP-запрос без CORS-ограничений. type: json | text */
export async function http(url, { method = 'GET', headers = {}, body, type = 'json' } = {}) {
  if (isElectron) {
    const r = await N.http({ url, method, headers, body, type });
    if (!r.ok && r.status >= 400) throw new Error(`HTTP ${r.status}`);
    return r.data;
  }
  if (Capacitor.isNativePlatform()) {
    const r = await CapacitorHttp.request({
      url, method, headers: { 'Content-Type': 'application/json', ...headers },
      data: body, responseType: type === 'json' ? 'json' : 'text',
    });
    if (r.status >= 400) throw new Error(`HTTP ${r.status}`);
    let d = r.data;
    if (type === 'json' && typeof d === 'string') { try { d = JSON.parse(d); } catch { d = null; } }
    return d;
  }
  const r = await fetch(url, { method, headers, body: body == null ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return type === 'json' ? r.json() : r.text();
}

/** Картинка как data:URL (для извлечения цвета из обложки без CORS) */
export async function imageDataUrl(url) {
  if (!url || url.startsWith('data:')) return url;
  if (isElectron) { const r = await N.http({ url, type: 'dataurl' }); return r.data; }
  if (Capacitor.isNativePlatform()) {
    const r = await CapacitorHttp.request({ url, method: 'GET', responseType: 'blob' });
    const type = r.headers?.['Content-Type'] || r.headers?.['content-type'] || 'image/jpeg';
    return `data:${type};base64,${r.data}`;
  }
  return url;
}

export function openExternal(url) {
  if (isElectron) return N.openExternal(url);
  window.open(url, '_blank');
}

export function setTitleBar(color, symbolColor) {
  if (isElectron) N.titlebar({ color, symbolColor }).catch(() => {});
}

export async function setStatusBar(dark, color) {
  if (!Capacitor.isNativePlatform()) return;
  try {
    const { StatusBar, Style } = await import('@capacitor/status-bar');
    await StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light });
    await StatusBar.setBackgroundColor({ color });
  } catch {}
}

// ---------- скачивание ----------
const fileName = (t, ext) => `${t.artist} - ${t.title}.${ext}`;

export async function downloadFile(track, url, ext = 'mp3', hls = false) {
  if (isElectron) {
    const r = hls ? await N.downloadHls({ playlistUrl: url, name: fileName(track, ext) }) : await N.download({ url, name: fileName(track, ext) });
    return r; // {path, src}
  }
  if (Capacitor.isNativePlatform()) {
    const { Filesystem, Directory } = await import('@capacitor/filesystem');
    const path = `music/${track.id.replace(/[^\w.-]/g, '_')}.${ext}`;
    if (hls) {
      const m3u = await http(url, { type: 'text' });
      const segs = m3u.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).map((l) => new URL(l, url).href);
      let first = true;
      for (const s of segs) {
        const r = await CapacitorHttp.request({ url: s, method: 'GET', responseType: 'blob' });
        const opts = { path, data: r.data, directory: Directory.Data, recursive: true };
        if (first) await Filesystem.writeFile(opts); else await Filesystem.appendFile(opts);
        first = false;
      }
    } else {
      await Filesystem.downloadFile({ url, path, directory: Directory.Data, recursive: true });
    }
    const { uri } = await Filesystem.getUri({ path, directory: Directory.Data });
    return { path: uri, src: Capacitor.convertFileSrc(uri) };
  }
  // браузер — просто сохранить
  const a = document.createElement('a');
  a.href = url; a.download = fileName(track, ext); a.click();
  return null;
}

export async function deleteDownloaded(p) {
  if (!p) return;
  if (isElectron) return N.deleteFile(p);
  if (Capacitor.isNativePlatform()) {
    const { Filesystem } = await import('@capacitor/filesystem');
    try { await Filesystem.deleteFile({ path: p }); } catch {}
  }
}

export async function downloadedExists(p) {
  if (!p) return false;
  if (isElectron) return N.fileExists(p);
  if (Capacitor.isNativePlatform()) {
    const { Filesystem } = await import('@capacitor/filesystem');
    try { await Filesystem.stat({ path: p }); return true; } catch { return false; }
  }
  return false;
}

export const openDownloadsFolder = () => isElectron && N.openDownloads();

// ---------- Discord ----------
export async function discordActivity(clientId, activity) {
  if (!isElectron) return { ok: false };
  return N.discord({ clientId, activity });
}

// ---------- Google ----------
export async function googleNativeCredential() {
  if (isElectron) return N.googleAuth(); // {idToken, accessToken}
  if (Capacitor.isNativePlatform()) {
    const { FirebaseAuthentication } = await import('@capacitor-firebase/authentication');
    const r = await FirebaseAuthentication.signInWithGoogle({ skipNativeAuth: true });
    return { idToken: r.credential?.idToken, accessToken: r.credential?.accessToken };
  }
  return null; // браузер — popup
}

/** Усиление громкости YouTube-плеера (только Windows/macOS-версия) */
export function ytBoost(gain) { if (isElectron && N.ytBoost) return N.ytBoost(gain).catch(() => null); }
export const desktopPlatform = N?.platform || '';
