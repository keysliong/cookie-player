// Cookie Player — главный процесс Electron
const { app, BrowserWindow, ipcMain, net, shell, nativeTheme, dialog, session, webFrameMain } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const { pipeline } = require('stream/promises');
const { Readable } = require('stream');

// COOKIE_TEST_PROFILE — отдельная копия для проверки (свой профиль и порт, не мешает основной)
const TEST = process.env.COOKIE_TEST_PROFILE;
if (TEST) app.setPath('userData', require('path').join(require('os').tmpdir(), 'cookie-player-test'));
const PORT = TEST ? 47823 : 47813; // локальный сервер: раздаёт интерфейс, скачанные файлы и принимает Google-вход
const DEV_URL = process.env.VITE_DEV_SERVER_URL; // в режиме разработки — vite
const DIST = path.join(__dirname, '..', 'dist');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

let win = null;
let pendingGoogle = null;

// ---------- безопасность ----------
const crypto = require('crypto');
const APP_ORIGIN = DEV_URL ? new URL(DEV_URL).origin : `http://localhost:${PORT}`;
const ALLOWED_HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`]);
/** Файл лежит строго внутри папки (без обхода через «..» и соседние папки с похожим именем) */
const insideDir = (base, p) => { const rel = path.relative(path.resolve(base), path.resolve(String(p || ''))); return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel); };
/** Вызов пришёл из окна самого плеера, а не со стороннего сайта */
const fromApp = (e) => { try { return new URL(e.senderFrame.url).origin === APP_ORIGIN; } catch { return false; } };
/** Плееру нужны только https-адреса: никаких file://, локальной сети и прочих схем */
const httpsOnly = (u) => { const x = new URL(String(u)); if (x.protocol !== 'https:') throw new Error('Разрешены только https-адреса'); return x.href; };
/** Регистрация IPC только для окна плеера */
const handle = (channel, fn) => ipcMain.handle(channel, (e, ...args) => { if (!fromApp(e)) throw new Error('Доступ запрещён'); return fn(e, ...args); });

// Запуск с отладочным портом в установленной версии запрещён (через него можно управлять плеером)
if (app.isPackaged && !TEST && (app.commandLine.hasSwitch('remote-debugging-port') || app.commandLine.hasSwitch('inspect') || app.commandLine.hasSwitch('inspect-brk'))) app.exit(1);

if (!TEST && !app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.setAppUserModelId('com.cookieplayer.app');

const downloadsDir = () => {
  const d = path.join(app.getPath('music'), 'Cookie Player');
  fs.mkdirSync(d, { recursive: true });
  return d;
};

// ---------- локальный HTTP-сервер ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.json': 'application/json', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.opus': 'audio/ogg', '.ogg': 'audio/ogg', '.webm': 'audio/webm', '.flac': 'audio/flac', '.wav': 'audio/wav' };

function sendFile(req, res, file) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); return res.end('not found'); }
    const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
    const range = req.headers.range;
    if (range) {
      const m = /bytes=(\d*)-(\d*)/.exec(range);
      const start = m[1] ? parseInt(m[1]) : 0;
      const end = m[2] ? parseInt(m[2]) : st.size - 1;
      res.writeHead(206, { 'Content-Type': type, 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1 });
      fs.createReadStream(file, { start, end }).pipe(res);
    } else {
      res.writeHead(200, { 'Content-Type': type, 'Content-Length': st.size, 'Accept-Ranges': 'bytes' });
      fs.createReadStream(file).pipe(res);
    }
  });
}

const server = http.createServer((req, res) => {
  // защита от DNS rebinding: отвечаем только на обращения к localhost
  if (!ALLOWED_HOSTS.has(String(req.headers.host || '').toLowerCase())) { res.writeHead(403); return res.end(); }
  const url = new URL(req.url, `http://localhost:${PORT}`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  // доступ с других сайтов закрыт; разрешено только окну плеера в режиме разработки (vite)
  const origin = req.headers.origin;
  if (DEV_URL && origin === APP_ORIGIN) { res.setHeader('Access-Control-Allow-Origin', origin); res.setHeader('Access-Control-Allow-Headers', 'content-type'); res.setHeader('Vary', 'Origin'); }
  if (req.method === 'OPTIONS') { res.writeHead(origin === APP_ORIGIN || !origin ? 204 : 403); return res.end(); }

  if (url.pathname === '/auth-callback' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 64 * 1024) req.destroy(); });
    req.on('end', () => {
      try {
        const data = JSON.parse(body);
        // принимаем ответ только той страницы входа, которую открыл сам плеер (одноразовый секрет state)
        if (!pendingGoogle || typeof data.state !== 'string' || data.state.length !== pendingGoogle.state.length
          || !crypto.timingSafeEqual(Buffer.from(data.state), Buffer.from(pendingGoogle.state))) { res.writeHead(403); return res.end('forbidden'); }
        pendingGoogle.resolve({ idToken: data.idToken, accessToken: data.accessToken }); pendingGoogle = null;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{"ok":true}');
        if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
      } catch (e) { res.writeHead(400); res.end('bad'); }
    });
    return;
  }

  if (url.pathname === '/media') {
    const p = url.searchParams.get('p') || '';
    const full = path.resolve(p);
    if (!insideDir(downloadsDir(), full)) { res.writeHead(403); return res.end(); }
    res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
    return sendFile(req, res, full);
  }

  // статика интерфейса (prod)
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/') rel = '/index.html';
  const file = path.join(DIST, path.normalize(rel).replace(/^([/\\])+/, ''));
  if (!insideDir(DIST, file) && file !== DIST) { res.writeHead(403); return res.end(); }
  if (fs.existsSync(file)) return sendFile(req, res, file);
  sendFile(req, res, path.join(DIST, 'index.html'));
});

// ---------- окно ----------
function createWindow() {
  const dark = nativeTheme.shouldUseDarkColors;
  win = new BrowserWindow({
    width: 1280, height: 820, minWidth: 380, minHeight: 560,
    backgroundColor: dark ? '#141218' : '#FEF7FF',
    title: 'Cookie Player',
    icon: path.join(__dirname, '..', 'build', 'icon.ico'),
    titleBarStyle: 'hidden',
    ...(process.platform === 'darwin'
      ? { trafficLightPosition: { x: 18, y: 16 } }
      : { titleBarOverlay: { color: '#00000000', symbolColor: dark ? '#E6E0E9' : '#1D1B20', height: 40 } }),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      backgroundThrottling: false,
      autoplayPolicy: 'no-user-gesture-required',
    },
  });
  win.webContents.setUserAgent(UA);
  win.once('ready-to-show', () => win.show());
  win.on('closed', () => { if (ytWin && !ytWin.isDestroyed()) ytWin.destroy(); win = null; });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:\/\//i.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  // окно плеера никогда не уходит на сторонние сайты (иначе они получили бы доступ к функциям плеера)
  win.webContents.on('will-navigate', (e, url) => { try { if (new URL(url).origin !== APP_ORIGIN) { e.preventDefault(); if (/^https?:/i.test(url)) shell.openExternal(url); } } catch { e.preventDefault(); } });
  win.webContents.on('will-redirect', (e, url) => { try { if (new URL(url).origin !== APP_ORIGIN) e.preventDefault(); } catch { e.preventDefault(); } });
  win.webContents.on('will-attach-webview', (e) => e.preventDefault());
  win.loadURL(DEV_URL || `http://localhost:${PORT}/`);
}

// ---------- IPC ----------
// Сетевой прокси без CORS-ограничений
handle('http', async (_e, { url, method = 'GET', headers = {}, body, type = 'json' }) => {
  const h = { 'user-agent': UA, ...headers };
  const r = await net.fetch(httpsOnly(url), { method, headers: h, body: body == null ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)) });
  let data;
  if (type === 'json') { const t = await r.text(); try { data = JSON.parse(t); } catch { data = null; } }
  else if (type === 'dataurl') data = `data:${r.headers.get('content-type') || 'image/jpeg'};base64,${Buffer.from(await r.arrayBuffer()).toString('base64')}`;
  else data = await r.text();
  return { status: r.status, ok: r.ok, data, url: r.url };
});

handle('download', async (_e, { url, name, headers }) => {
  const safe = name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 150);
  const file = path.join(downloadsDir(), safe);
  const r = await net.fetch(httpsOnly(url), { headers: { 'user-agent': UA, ...(headers || {}) } });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  await pipeline(Readable.fromWeb(r.body), fs.createWriteStream(file));
  return { path: file, src: `http://localhost:${PORT}/media?p=${encodeURIComponent(file)}` };
});
handle('download-hls', async (_e, { playlistUrl, name }) => {
  // склеиваем сегменты HLS (mp3) в один файл
  const safe = name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 150);
  const file = path.join(downloadsDir(), safe);
  const m3u = await (await net.fetch(httpsOnly(playlistUrl), { headers: { 'user-agent': UA } })).text();
  const base = new URL(playlistUrl);
  const segs = m3u.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).map((l) => new URL(l, base).href);
  const out = fs.createWriteStream(file);
  for (const s of segs) out.write(Buffer.from(await (await net.fetch(httpsOnly(s))).arrayBuffer()));
  await new Promise((r) => out.end(r));
  return { path: file, src: `http://localhost:${PORT}/media?p=${encodeURIComponent(file)}` };
});
handle('file-exists', (_e, p) => insideDir(downloadsDir(), p) && fs.existsSync(p));
handle('delete-file', (_e, p) => { if (insideDir(downloadsDir(), p) && fs.existsSync(p)) fs.unlinkSync(p); return true; });
handle('open-downloads', () => shell.openPath(downloadsDir()));
handle('open-external', (_e, url) => { if (/^https?:\/\//.test(url)) shell.openExternal(url); });
handle('downloads-dir', () => downloadsDir());

// Усиление громкости YouTube-плеера: встраиваемся в его iframe, ставим усилитель + лимитер,
// и не даём ему перебивать системную карточку «Сейчас играет» своими данными
handle('yt-boost', async (_e, { gain }) => {
  const g = Math.max(1, Math.min(3, Number(gain) || 1));
  const code = `(() => {
    try {
      if (!window.__cpMs) {
        window.__cpMs = true;
        try { Object.defineProperty(navigator.mediaSession, 'metadata', { configurable: true, get() { return null; }, set() {} }); } catch (e) {}
      }
      const v = document.querySelector('video');
      if (!v) return 'no-video';
      let cp = window.__cp;
      if (!cp || cp.v !== v) {
        const ctx = (cp && cp.ctx) || new AudioContext();
        const src = ctx.createMediaElementSource(v);
        cp = window.__cp = { ctx, v, src };
      }
      if (!cp.g) {
        const ctx = cp.ctx;
        cp.g = ctx.createGain();
        cp.lim = ctx.createDynamicsCompressor();
        cp.lim.threshold.value = -3; cp.lim.knee.value = 4; cp.lim.ratio.value = 12; cp.lim.attack.value = 0.003; cp.lim.release.value = 0.2;
        cp.an = cp.an || ctx.createAnalyser();
        try { cp.src.disconnect(); } catch (e) {}
        cp.src.connect(cp.g).connect(cp.lim).connect(ctx.destination);
        cp.lim.connect(cp.an);
      }
      if (cp.ctx.state === 'suspended') cp.ctx.resume();
      cp.g.gain.value = ${g};
      return 'ok';
    } catch (e) { return 'err ' + e.message; }
  })()`;
  const res = [];
  for (const f of win?.webContents.mainFrame.framesInSubtree || []) {
    if (/^https:\/\/www\.youtube(-nocookie)?\.com\/embed\//.test(f.url)) {
      res.push(await f.executeJavaScript(code).catch((e) => 'fail ' + e.message));
      await f.executeJavaScript(YT_FRAME_JS).catch(() => {}); // спектр для визуализатора
    }
  }
  return res;
});
// скрипт фрейма YouTube для визуализатора (тот же, что встраивается на Android)
const YT_FRAME_JS = fs.readFileSync(path.join(__dirname, 'yt-frame.js'), 'utf8');

// ---------- Запасной YouTube-плеер ----------
// Некоторые записи правообладатели запрещают встраивать (ошибка 150). Обычная страница YouTube
// такие записи играет — открываем её в скрытом окне и управляем видео оттуда.
let ytWin = null;
function ytPageWindow() {
  if (ytWin && !ytWin.isDestroyed()) return ytWin;
  ytWin = new BrowserWindow({
    show: false, width: 960, height: 600,
    webPreferences: { partition: 'persist:ytpage', backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required', contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  ytWin.webContents.setUserAgent(UA);
  ytWin.webContents.setAudioMuted(false);
  ytWin.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:\/\//i.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  ytWin.on('closed', () => { ytWin = null; });
  return ytWin;
}
const ytPageState = `(() => {
  const v = document.querySelector('video.html5-main-video') || document.querySelector('video');
  const p = document.querySelector('#movie_player');
  if (!v) return { ready: false };
  return { ready: true, t: v.currentTime || 0, d: isFinite(v.duration) ? v.duration : 0, paused: v.paused, ended: v.ended,
    ad: !!(p && p.classList.contains('ad-showing')), err: !!document.querySelector('.ytp-error, ytd-player-error-message-renderer'), title: document.title,
    age: /неприемлем|подтвердите( свой)? возраст|confirm your age|age-restricted|inappropriate for some users/i.test(document.body.innerText.slice(0, 4000)) && !v.src };
})()`;
// Вход в YouTube (нужен для треков 18+). Окно видно пользователю; закрывается само после входа
handle('ytpage-login', async () => {
  const w = ytPageWindow();
  w.setSize(480, 720); w.center(); w.setTitle('Вход в YouTube — Cookie Player');
  w.show();
  await w.loadURL('https://accounts.google.com/ServiceLogin?service=youtube&hl=ru&continue=' + encodeURIComponent('https://www.youtube.com/'));
  return new Promise((resolve) => {
    const ses = w.webContents.session;
    const check = async () => {
      const cookies = await ses.cookies.get({ domain: '.youtube.com', name: 'SAPISID' }).catch(() => []);
      if (cookies.length) { done(true); }
    };
    const timer = setInterval(check, 1500);
    const done = (ok) => { clearInterval(timer); if (!w.isDestroyed()) w.hide(); resolve({ ok }); };
    w.once('hide', () => done(false));
    w.on('close', (e) => { if (win && !win.isDestroyed()) { e.preventDefault(); w.hide(); } });
  });
});

handle('ytpage', async (_e, { cmd, id, value }) => {
  try {
    if (cmd === 'load' && !/^[\w-]{6,20}$/.test(String(id))) throw new Error('bad id');
    if (cmd === 'load') {
      const w = ytPageWindow();
      await w.loadURL(`https://www.youtube.com/watch?v=${encodeURIComponent(id)}${value ? '&t=' + Math.floor(value) + 's' : ''}`);
      for (let i = 0; i < 20; i++) {
        const ok = await w.webContents.executeJavaScript(`(() => { const x = document.querySelector('video.html5-main-video') || document.querySelector('video'); if (!x) return false; x.muted = false; if (x.paused) x.play().catch(() => {}); return true; })()`).catch(() => false);
        if (ok) break;
        await new Promise((r) => setTimeout(r, 500));
      }
      return { ok: true };
    }
    if (!ytWin || ytWin.isDestroyed()) return { ready: false };
    const wc = ytWin.webContents;
    if (cmd === 'state') return await wc.executeJavaScript(ytPageState);
    const v = "(document.querySelector('video.html5-main-video') || document.querySelector('video'))";
    if (cmd === 'play') await wc.executeJavaScript(`(() => { const x = ${v}; if (x) { x.muted = false; x.play().catch(() => {}); } return true; })()`);
    else if (cmd === 'pause') await wc.executeJavaScript(`(() => { ${v}?.pause(); return true; })()`);
    else if (cmd === 'seek') await wc.executeJavaScript(`(() => { const x = ${v}; if (x) x.currentTime = ${Number(value) || 0}; })()`);
    else if (cmd === 'volume') await wc.executeJavaScript(`(() => { const x = ${v}; if (x) { x.volume = ${Math.max(0, Math.min(1, Number(value) || 0))}; x.muted = false; } })()`);
    else if (cmd === 'stop') { await wc.executeJavaScript(`(() => { ${v}?.pause(); return true; })()`).catch(() => {}); }
    return { ok: true };
  } catch (e) { return { ok: false, error: String(e.message || e) }; }
});

handle('titlebar', (_e, { color, symbolColor }) => {
  try { win.setTitleBarOverlay({ color, symbolColor, height: 40 }); } catch {}
});

// Google-вход: открываем страницу входа в системном браузере, она возвращает токен на локальный сервер
handle('google-auth', async () => {
  if (pendingGoogle) pendingGoogle.reject(new Error('cancelled'));
  const base = DEV_URL ? DEV_URL.replace(/\/$/, '') : `http://localhost:${PORT}`;
  const state = crypto.randomBytes(24).toString('hex');
  shell.openExternal(`${base}/google-auth.html?cb=${encodeURIComponent(`http://localhost:${PORT}/auth-callback`)}&state=${state}`);
  return new Promise((resolve, reject) => {
    pendingGoogle = { resolve, reject, state };
    setTimeout(() => { if (pendingGoogle && pendingGoogle.resolve === resolve) { pendingGoogle = null; reject(new Error('timeout')); } }, 5 * 60 * 1000);
  });
});

// ---------- Discord Rich Presence ----------
let rpc = null, rpcId = null, rpcReady = false;
async function rpcConnect(clientId) {
  if (rpc && rpcId === clientId) return;
  await rpcDisconnect();
  const { Client } = require('@xhayper/discord-rpc');
  rpcId = clientId;
  rpc = new Client({ clientId, transport: { type: 'ipc' } });
  rpc.on('ready', () => { rpcReady = true; });
  rpc.on('disconnected', () => { rpcReady = false; });
  try { await rpc.login(); } catch (e) { rpc = null; rpcId = null; throw e; }
}
async function rpcDisconnect() {
  rpcReady = false;
  if (rpc) { try { await rpc.destroy(); } catch {} }
  rpc = null; rpcId = null;
}
// В какой аккаунт Discord уходит статус (Discord, запущенный на этом компьютере)
handle('discord-user', async (_e, { clientId }) => {
  if (TEST) return { ok: false, error: 'test' };
  try {
    await rpcConnect(clientId);
    if (!rpcReady) await new Promise((r) => setTimeout(r, 800));
    const u = rpc?.user;
    return u ? { ok: true, username: u.username, name: u.globalName || u.username, id: u.id } : { ok: false, error: 'нет ответа' };
  } catch (e) { return { ok: false, error: String(e.message || e) }; }
});

handle('discord', async (_e, { clientId, activity }) => {
  if (TEST) return { ok: true }; // тестовая копия не трогает статус в Discord
  try {
    if (!clientId || !activity) { if (rpc && rpcReady) await rpc.user?.clearActivity(); if (!clientId) await rpcDisconnect(); return { ok: true }; }
    await rpcConnect(clientId);
    if (!rpcReady) await new Promise((r) => setTimeout(r, 800));
    await rpc.user?.setActivity(activity);
    return { ok: true };
  } catch (e) { return { ok: false, error: String(e.message || e) }; }
});

// ---------- блокировка рекламы ----------
// Запросы к рекламным серверам Google/YouTube не уходят вовсе; в плеер YouTube встраивается скрипт,
// который вырезает рекламные вставки и проматывает рекламу, если она всё же началась.
const YT_ADBLOCK_JS = fs.readFileSync(path.join(__dirname, 'yt-adblock.js'), 'utf8');
const AD_URLS = [
  '*://*.doubleclick.net/*', '*://*.googlesyndication.com/*', '*://*.googleadservices.com/*',
  '*://*.google-analytics.com/*', '*://*.googletagservices.com/*', '*://*.moatads.com/*',
  '*://www.youtube.com/pagead/*', '*://www.youtube.com/api/stats/ads*', '*://www.youtube.com/get_midroll_info*',
  '*://www.youtube.com/ptracking*', '*://www.youtube.com/youtubei/v1/log_event*', '*://www.youtube-nocookie.com/pagead/*',
];
let adsBlocked = 0;
function blockAds(ses) {
  ses.webRequest.onBeforeRequest({ urls: AD_URLS }, (_d, cb) => { adsBlocked++; cb({ cancel: true }); });
}
function injectAdblock(wc) {
  wc.on('did-frame-finish-load', (_e, _isMain, pid, rid) => {
    try {
      const f = webFrameMain.fromId(pid, rid);
      if (f && /^https:\/\/(www\.|m\.)?youtube(-nocookie)?\.com\//.test(f.url)) f.executeJavaScript(YT_ADBLOCK_JS).catch(() => {});
    } catch {}
  });
}
app.on('web-contents-created', (_e, wc) => injectAdblock(wc));
handle('ads-blocked', () => adsBlocked);

app.whenReady().then(() => {
  blockAds(session.defaultSession);
  blockAds(session.fromPartition('persist:ytpage'));
  server.listen(PORT, '127.0.0.1', createWindow);
  server.on('error', (e) => { dialog.showErrorBox('Cookie Player', 'Порт ' + PORT + ' занят: ' + e.message); app.quit(); });
});
app.on('window-all-closed', async () => { await rpcDisconnect(); app.quit(); });
app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
