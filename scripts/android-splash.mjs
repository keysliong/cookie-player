// Заставка и адаптивный значок для Android: печенька с нотой на тёмном фоне
import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const res = path.join(root, 'android', 'app', 'src', 'main', 'res');
if (!fs.existsSync(res)) { console.log('android project not found'); process.exit(0); }
const svg = fs.readFileSync(path.join(root, 'design', 'icon-figma.svg'));
const BG = { r: 0x14, g: 0x12, b: 0x18, alpha: 1 }; // #141218 — фон приложения

// заставка: заменяем все splash.png (размеры берём у существующих файлов)
const dirs = fs.readdirSync(res).filter((d) => d.startsWith('drawable'));
for (const d of dirs) {
  const f = path.join(res, d, 'splash.png');
  if (!fs.existsSync(f)) continue;
  const { width, height } = await sharp(f).metadata();
  const size = Math.round(Math.min(width, height) * 0.34);
  const logo = await sharp(svg, { density: 300 }).resize(size, size).png().toBuffer();
  const out = await sharp({ create: { width, height, channels: 4, background: BG } })
    .composite([{ input: logo, gravity: 'center' }]).png().toBuffer();
  fs.writeFileSync(f, out);
}

// адаптивный значок: светлая подложка (прозрачную лаунчеры рисуют чёрной)
fs.writeFileSync(path.join(res, 'values', 'ic_launcher_background.xml'),
  '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#FFF7FF</color>\n</resources>\n');
const dens = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };
for (const [d, s] of Object.entries(dens)) {
  const fg = Math.round(s * 108 / 48);
  const inner = Math.round(fg * 0.62); // целиком внутри круглой маски лаунчера
  const png = await sharp(svg, { density: 300 }).resize(inner, inner)
    .extend({ top: Math.floor((fg - inner) / 2), bottom: Math.ceil((fg - inner) / 2), left: Math.floor((fg - inner) / 2), right: Math.ceil((fg - inner) / 2), background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png().toBuffer();
  fs.writeFileSync(path.join(res, `mipmap-${d}`, 'ic_launcher_foreground.png'), png);
}
// стандартные заготовки Capacitor больше не нужны
for (const f of ['drawable-v24/ic_launcher_foreground.xml', 'drawable/ic_launcher_background.xml']) {
  const p = path.join(res, f);
  if (fs.existsSync(p)) fs.unlinkSync(p);
}
// значок уведомления «Сейчас играет» — белая нота
const noteSvg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="#fff" d="M12 3v10.55A4 4 0 1 0 14 17V7h4V3h-6z"/></svg>`);
for (const [d, s] of Object.entries({ mdpi: 24, hdpi: 36, xhdpi: 48, xxhdpi: 72, xxxhdpi: 96 })) {
  const dir = path.join(res, `drawable-${d}`);
  fs.mkdirSync(dir, { recursive: true });
  await sharp(noteSvg, { density: 300 }).resize(s, s).png().toFile(path.join(dir, 'ic_stat_music.png'));
}
// скрипт спектра для визуализатора (общий с версией для Windows/macOS)
fs.mkdirSync(path.join(res, 'raw'), { recursive: true });
// скрипт фрейма YouTube: визуализатор + блокировка рекламы
fs.writeFileSync(path.join(res, 'raw', 'yt_frame.js'), fs.readFileSync(path.join(root, 'electron', 'yt-frame.js'), 'utf8') + '\n' + fs.readFileSync(path.join(root, 'electron', 'yt-adblock.js'), 'utf8'));
console.log('android splash + icons ok');
