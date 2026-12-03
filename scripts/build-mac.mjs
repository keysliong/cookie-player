// Сборка версии для macOS прямо на Windows (electron-builder умеет это только на Mac).
// Берём официальный Electron для macOS, переименовываем в «Cookie Player.app»,
// кладём внутрь наш app.asar и иконку. Симлинки фреймворков сохраняются.
// Запуск: npm run dist (сначала) → node scripts/build-mac.mjs
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';
import sharp from 'sharp';

const require = createRequire(import.meta.url);
const JSZip = require('jszip');
const { downloadArtifact } = require('@electron/get');
const plist = require('plist');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const electronVersion = JSON.parse(fs.readFileSync(path.join(root, 'node_modules/electron/package.json'), 'utf8')).version;
const asarPath = path.join(root, 'release/win-unpacked/resources/app.asar');
if (!fs.existsSync(asarPath)) throw new Error('Сначала соберите Windows-версию: npm run dist');

// ---------- иконка .icns из PNG ----------
async function makeIcns() {
  const svg = fs.readFileSync(path.join(root, 'design/icon-figma.svg'));
  // на macOS иконки принято делать с небольшим полем
  const entries = [['ic10', 1024], ['ic09', 512], ['ic08', 256], ['ic07', 128], ['ic14', 512], ['ic13', 256], ['ic12', 64], ['ic11', 32]];
  const parts = [];
  for (const [type, size] of entries) {
    const inner = Math.round(size * 0.82);
    const png = await sharp(svg, { density: 300 }).resize(inner, inner)
      .extend({ top: Math.floor((size - inner) / 2), bottom: Math.ceil((size - inner) / 2), left: Math.floor((size - inner) / 2), right: Math.ceil((size - inner) / 2), background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png().toBuffer();
    const head = Buffer.alloc(8);
    head.write(type, 0, 'ascii');
    head.writeUInt32BE(png.length + 8, 4);
    parts.push(head, png);
  }
  const body = Buffer.concat(parts);
  const head = Buffer.alloc(8);
  head.write('icns', 0, 'ascii');
  head.writeUInt32BE(body.length + 8, 4);
  return Buffer.concat([head, body]);
}

async function buildArch(arch, icns) {
  console.log(`→ macOS ${arch}: Electron ${electronVersion}`);
  const src = await downloadArtifact({ version: electronVersion, platform: 'darwin', arch, artifactName: 'electron' });
  const out = path.join(root, 'release', `CookiePlayer-${pkg.version}-mac-${arch}.zip`);
  const inZip = await JSZip.loadAsync(fs.readFileSync(src));
  const outZip = new JSZip();
  const APP = 'Cookie Player.app/';
  for (const [orig, f] of Object.entries(inZip.files)) {
    if (!orig.startsWith('Electron.app/')) continue; // LICENSE и прочее не нужны
    const name = APP + orig.slice('Electron.app/'.length);
    if (/Contents\/Resources\/(default_app\.asar|electron\.icns)$/.test(name)) continue;
    const mode = f.unixPermissions || (f.dir ? 0o40755 : 0o100644);
    if (f.dir) { outZip.file(name, null, { dir: true, unixPermissions: mode }); continue; }
    let data = await f.async('nodebuffer');
    if (name === APP + 'Contents/Info.plist') {
      const p = plist.parse(data.toString('utf8'));
      Object.assign(p, {
        CFBundleName: 'Cookie Player', CFBundleDisplayName: 'Cookie Player', CFBundleIdentifier: 'com.cookieplayer.app',
        CFBundleIconFile: 'icon.icns', CFBundleShortVersionString: pkg.version, CFBundleVersion: pkg.version,
        LSApplicationCategoryType: 'public.app-category.music', NSHumanReadableCopyright: 'Cookie Player',
      });
      data = Buffer.from(plist.build(p));
    }
    outZip.file(name, data, { unixPermissions: mode, binary: true }); // симлинки сохраняются через биты режима
  }
  outZip.file(APP + 'Contents/Resources/app.asar', fs.readFileSync(asarPath), { unixPermissions: 0o100644 });
  outZip.file(APP + 'Contents/Resources/icon.icns', icns, { unixPermissions: 0o100644 });
  await new Promise((res, rej) => outZip.generateNodeStream({ type: 'nodebuffer', platform: 'UNIX', compression: 'DEFLATE', compressionOptions: { level: 6 }, streamFiles: true })
    .pipe(fs.createWriteStream(out)).on('finish', res).on('error', rej));
  console.log('  готово:', path.relative(root, out), (fs.statSync(out).size / 1e6).toFixed(1), 'МБ');
}

const icns = await makeIcns();
fs.writeFileSync(path.join(root, 'build', 'icon.icns'), icns);
for (const arch of ['arm64', 'x64']) await buildArch(arch, icns);
