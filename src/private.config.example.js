// Шаблон личных настроек. Скопируйте файл в src/private.config.js и впишите свои значения.
// src/private.config.js в репозиторий не попадает (см. .gitignore).
// Без него плеер тоже работает: аккаунты хранятся только на устройстве, Discord-статус выключен.

// Firebase — облачные аккаунты, вход через Google и синхронизация между устройствами.
// Как получить — README.md, раздел «Синхронизация и вход через Google».
export const firebaseConfig = null;
// export const firebaseConfig = {
//   apiKey: '...',
//   authDomain: '...firebaseapp.com',
//   projectId: '...',
//   storageBucket: '...',
//   messagingSenderId: '...',
//   appId: '...',
// };

// Application ID приложения на https://discord.com/developers/applications (для статуса в Discord)
export const discordAppId = '';
