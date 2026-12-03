const { contextBridge, ipcRenderer } = require('electron');

// функции плеера получает только его собственная страница (не сторонние сайты)
const APP_ORIGINS = ['http://localhost:47813', 'http://localhost:47823', 'http://localhost:5173'];
if (APP_ORIGINS.includes(location.origin)) contextBridge.exposeInMainWorld('cookieNative', {
  http: (opts) => ipcRenderer.invoke('http', opts),
  download: (opts) => ipcRenderer.invoke('download', opts),
  downloadHls: (opts) => ipcRenderer.invoke('download-hls', opts),
  fileExists: (p) => ipcRenderer.invoke('file-exists', p),
  deleteFile: (p) => ipcRenderer.invoke('delete-file', p),
  openDownloads: () => ipcRenderer.invoke('open-downloads'),
  downloadsDir: () => ipcRenderer.invoke('downloads-dir'),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  titlebar: (colors) => ipcRenderer.invoke('titlebar', colors),
  ytBoost: (gain) => ipcRenderer.invoke('yt-boost', { gain }),
  ytPage: (cmd, id, value) => ipcRenderer.invoke('ytpage', { cmd, id, value }),
  ytLogin: () => ipcRenderer.invoke('ytpage-login'),
  platform: process.platform,
  googleAuth: () => ipcRenderer.invoke('google-auth'),
  discord: (payload) => ipcRenderer.invoke('discord', payload),
  discordUser: (clientId) => ipcRenderer.invoke('discord-user', { clientId }),
});
