// Ждём vite и запускаем Electron в режиме разработки
import { spawn } from 'child_process';
import electron from 'electron';
const url = 'http://localhost:5173';
for (let i = 0; i < 60; i++) { try { await fetch(url); break; } catch { await new Promise((r) => setTimeout(r, 500)); } }
spawn(electron, ['.'], { stdio: 'inherit', env: { ...process.env, VITE_DEV_SERVER_URL: url } }).on('exit', (c) => process.exit(c));
