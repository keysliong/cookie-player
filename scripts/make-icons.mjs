// Генерация иконки: нота на «печеньке» (SVG → PNG → ICO + иконки Android)
import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
import pngToIco from 'png-to-ico';

import { fileURLToPath } from 'url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function cookie(n = 9, amp = 0.075, size = 1024, scale = 0.94) {
  const pts = [];
  for (let i = 0; i < 720; i++) {
    const t = (i / 720) * Math.PI * 2;
    const r = (1 - amp) + amp * ((1 + Math.cos(n * t)) / 2);
    pts.push([size / 2 + Math.cos(t - Math.PI / 2) * r * size / 2 * scale, size / 2 + Math.sin(t - Math.PI / 2) * r * size / 2 * scale]);
  }
  return 'M' + pts.map((p) => p.map((v) => v.toFixed(1)).join(' ')).join('L') + 'Z';
}

// нота (восьмая) в поле 1024
const note = `
  <g fill="#FFF8F0" transform="translate(512 528) rotate(-8) translate(-512 -528)">
    <ellipse cx="420" cy="690" rx="118" ry="92" transform="rotate(-24 420 690)"/>
    <rect x="502" y="262" width="58" height="436" rx="29"/>
    <path d="M531 262c0 0 26 -6 60 20c60 46 150 92 150 196c0 52 -22 96 -50 126c18 -96 -40 -160 -132 -186z"/>
  </g>`;

// Иконка нарисована в Figma и экспортирована в design/icon-figma.svg
const figmaSvg = fs.readFileSync(path.join(root, 'design', 'icon-figma.svg'), 'utf8');
const inner = figmaSvg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
const svg = (size = 1024, pad = 1) => {
  const off = (1024 - 1024 * pad) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="${size}" height="${size}"><g transform="translate(${off} ${off}) scale(${pad})">${inner}</g></svg>`;
};

fs.mkdirSync(path.join(root, 'build'), { recursive: true });
fs.mkdirSync(path.join(root, 'public'), { recursive: true });
fs.writeFileSync(path.join(root, 'public', 'icon.svg'), svg(1024));
fs.writeFileSync(path.join(root, 'build', 'icon.svg'), svg(1024));
await sharp(Buffer.from(svg(1024))).png().toFile(path.join(root, 'build', 'icon.png'));
const sizes = [16, 24, 32, 48, 64, 128, 256];
const bufs = await Promise.all(sizes.map((s) => sharp(Buffer.from(svg(1024))).resize(s, s).png().toBuffer()));
fs.writeFileSync(path.join(root, 'build', 'icon.ico'), await pngToIco(bufs));

// Android (если проект уже создан)
const res = path.join(root, 'android', 'app', 'src', 'main', 'res');
if (fs.existsSync(res)) {
  const dens = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };
  for (const [d, s] of Object.entries(dens)) {
    const dir = path.join(res, `mipmap-${d}`);
    fs.mkdirSync(dir, { recursive: true });
    await sharp(Buffer.from(svg(1024))).resize(s, s).png().toFile(path.join(dir, 'ic_launcher.png'));
    await sharp(Buffer.from(svg(1024))).resize(s, s).png().toFile(path.join(dir, 'ic_launcher_round.png'));
    // адаптивная иконка: передний план с отступами
    const fg = Math.round(s * 108 / 48);
    await sharp(Buffer.from(svg(1024, 0.66))).resize(fg, fg).png().toFile(path.join(dir, 'ic_launcher_foreground.png'));
  }
  const bg = path.join(res, 'values', 'ic_launcher_background.xml');
  fs.writeFileSync(bg, '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#F4EFFA</color>\n</resources>\n');
  console.log('android icons ok');
}
console.log('icons ok');
