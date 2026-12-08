// Material You: динамические цветовые схемы (в т.ч. из обложки трека)
import {
  argbFromHex, hexFromArgb, Hct, MaterialDynamicColors as MDC, QuantizerCelebi, Score,
  SchemeTonalSpot, SchemeVibrant, SchemeExpressive, SchemeFidelity, SchemeContent, SchemeRainbow, SchemeFruitSalad, SchemeMonochrome, SchemeNeutral,
} from '@material/material-color-utilities';
import { state, bus } from './store.js';
import { applyShapes } from './shapes.js';
import { imageDataUrl, setTitleBar, setStatusBar } from './platform.js';

export const VARIANTS = {
  tonalSpot: ['Тональная', SchemeTonalSpot], vibrant: ['Яркая', SchemeVibrant], expressive: ['Выразительная', SchemeExpressive],
  fidelity: ['Точная', SchemeFidelity], content: ['Контентная', SchemeContent], rainbow: ['Радуга', SchemeRainbow],
  fruitSalad: ['Фруктовый салат', SchemeFruitSalad], monochrome: ['Монохром', SchemeMonochrome], neutral: ['Нейтральная', SchemeNeutral],
};

export const PRESETS = [
  ['#7C4DFF', 'Лаванда'], ['#E91E63', 'Малина'], ['#FF6D00', 'Апельсин'], ['#FFC107', 'Мёд'], ['#4CAF50', 'Мята'],
  ['#00BCD4', 'Лагуна'], ['#2962FF', 'Океан'], ['#795548', 'Какао'], ['#F06292', 'Сакура'], ['#607D8B', 'Графит'],
];

const ROLES = [
  'primary', 'onPrimary', 'primaryContainer', 'onPrimaryContainer', 'secondary', 'onSecondary', 'secondaryContainer', 'onSecondaryContainer',
  'tertiary', 'onTertiary', 'tertiaryContainer', 'onTertiaryContainer', 'error', 'onError', 'errorContainer', 'onErrorContainer',
  'background', 'onBackground', 'surface', 'onSurface', 'surfaceVariant', 'onSurfaceVariant', 'outline', 'outlineVariant',
  'surfaceDim', 'surfaceBright', 'surfaceContainerLowest', 'surfaceContainerLow', 'surfaceContainer', 'surfaceContainerHigh', 'surfaceContainerHighest',
  'inverseSurface', 'inverseOnSurface', 'inversePrimary', 'primaryFixed', 'primaryFixedDim', 'tertiaryFixed', 'scrim', 'shadow',
];
const kebab = (s) => s.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());

// Регистрируем CSS-свойства как <color>, чтобы цвета плавно перетекали при смене трека
let registered = false;
function registerProps() {
  if (registered || !window.CSS?.registerProperty) return;
  registered = true;
  for (const r of ROLES) {
    try { CSS.registerProperty({ name: `--md-${kebab(r)}`, syntax: '<color>', inherits: true, initialValue: '#000' }); } catch {}
  }
}

let coverSeed = null;
const mql = window.matchMedia('(prefers-color-scheme: dark)');
export const isDark = () => { const m = state.data.settings.themeMode; return m === 'dark' || (m === 'system' && mql.matches); };

export function applyTheme() {
  registerProps();
  const s = state.data.settings;
  const seed = s.dynamicColor && coverSeed != null ? coverSeed : argbFromHex(s.seedColor || '#7C4DFF');
  const dark = isDark();
  const Scheme = (VARIANTS[s.schemeVariant] || VARIANTS.tonalSpot)[1];
  const scheme = new Scheme(Hct.fromInt(seed), dark, Number(s.contrast) || 0);
  const root = document.documentElement;
  for (const r of ROLES) {
    const c = MDC[r];
    if (!c) continue;
    let hex = hexFromArgb(c.getArgb(scheme));
    if (s.amoled && dark && /^(background|surface|surfaceDim|surfaceContainerLowest|surfaceContainerLow)$/.test(r)) hex = '#000000';
    root.style.setProperty(`--md-${kebab(r)}`, hex);
  }
  root.dataset.theme = dark ? 'dark' : 'light';
  root.style.setProperty('--anim', String(s.animSpeed > 0 ? 1 / s.animSpeed : 0.0001));
  root.style.setProperty('--corner', String(s.cornerScale));
  root.style.setProperty('--font-scale', String(s.fontScale));
  root.style.setProperty('--cover-radius', s.coverRadius + 'px');
  root.style.setProperty('--lyrics-scale', String(s.lyricsSize));
  root.classList.toggle('compact', !!s.compact);
  root.classList.toggle('no-spin', !s.spinPlayButton);
  root.classList.toggle('glass', !!s.glass);
  root.classList.toggle('compact-nav', !!s.compactNav);
  root.dataset.font = s.font || 'flex';
  root.dataset.cover = s.coverShape || 'rounded';
  root.dataset.playerBg = s.playerBg || 'blur';
  root.dataset.lyricsAlign = s.lyricsAlign || 'left';
  root.dataset.lyricsEffect = s.lyricsEffect || 'blur';
  root.classList.toggle('no-anim', !(s.animSpeed > 0));
  root.classList.toggle('amoled', !!(s.amoled && dark));
  applyShapes(s.buttonShape);
  const bar = hexFromArgb(MDC.surface.getArgb(scheme));
  setTitleBar('#00000000', hexFromArgb(MDC.onSurface.getArgb(scheme)));
  setStatusBar(dark, s.amoled && dark ? '#000000' : bar);
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', bar);
}

mql.addEventListener('change', applyTheme);
bus.on('settings', (path) => {
  if (path === '*' || /^(themeMode|seedColor|dynamicColor|schemeVariant|contrast|amoled|animSpeed|cornerScale|fontScale|coverRadius|compact|buttonShape|lyricsSize|spinPlayButton|glass|compactNav|font|coverShape|playerBg|lyricsAlign|lyricsEffect)$/.test(path)) applyTheme();
});

const seedCache = new Map();
/** Извлекает основной цвет обложки и перекрашивает интерфейс */
export async function themeFromCover(url) {
  if (!url) { coverSeed = null; applyTheme(); return; }
  if (seedCache.has(url)) { coverSeed = seedCache.get(url); applyTheme(); return; }
  try {
    const src = await imageDataUrl(url);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = src; });
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, 64, 64);
    const d = ctx.getImageData(0, 0, 64, 64).data;
    const px = [];
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) px.push(((255 << 24) | (d[i] << 16) | (d[i + 1] << 8) | d[i + 2]) >>> 0);
    const ranked = Score.score(QuantizerCelebi.quantize(px, 128), { desired: 1, fallbackColorARGB: argbFromHex(state.data.settings.seedColor), filter: true });
    coverSeed = ranked[0];
    seedCache.set(url, coverSeed);
  } catch (e) { coverSeed = null; }
  applyTheme();
}
