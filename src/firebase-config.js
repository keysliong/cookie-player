// Личные настройки (Firebase, Discord) лежат в src/private.config.js — этот файл не публикуется.
// Шаблон — src/private.config.example.js. Если файла нет, плеер работает с локальными аккаунтами.
const local = import.meta.glob('./private.config.js', { eager: true })['./private.config.js'] || {};

export const firebaseConfig = local.firebaseConfig || null;
export const discordAppId = local.discordAppId || '';
