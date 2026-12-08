// Аудио-визуализаторы. Один класс — разные стили; рисует на canvas по спектру из core/analyser.js
import { getSpectrum, wantSpectrum, analyserState, BINS } from '../core/analyser.js';
import { state } from '../core/store.js';

export const VIZ_STYLES = {
  off: ['Выключен', 'none'],
  cookie: ['Печенька', 'around'],
  rays: ['Лучи', 'around'],
  particles: ['Частицы', 'around'],
  bars: ['Полосы', 'strip'],
  mirror: ['Зеркало', 'strip'],
  wave: ['Волна', 'strip'],
  aurora: ['Сияние', 'background'],
};
export const VIZ_COLORS = { theme: 'Цвета темы', rainbow: 'Радуга', mono: 'Монохром' };
export const vizPlacement = (style) => (VIZ_STYLES[style] || VIZ_STYLES.off)[1];

const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const all = new Set();
let raf = 0;
function loop() {
  raf = all.size ? requestAnimationFrame(loop) : 0;
  if (!all.size) return;
  const s = state.data.settings;
  const spec = getSpectrum(Number(s.vizSensitivity) || 1);
  wantSpectrum();
  for (const v of all) v.draw(spec);
}

export class Visualizer {
  /** @param {HTMLElement} host  @param {{style?: string, mini?: boolean, pulseEl?: HTMLElement}} opts */
  constructor(host, opts = {}) {
    this.host = host;
    this.style = opts.style || state.data.settings.vizStyle;
    this.mini = !!opts.mini;
    this.pulseEl = opts.pulseEl || null;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'viz-canvas';
    host.appendChild(this.canvas);
    this.particles = [];
    this.rot = 0;
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize();
    all.add(this);
    if (!raf) raf = requestAnimationFrame(loop);
  }
  resize() {
    const dpr = Math.min(2, devicePixelRatio || 1);
    this.w = this.host.clientWidth; this.h = this.host.clientHeight;
    this.canvas.width = Math.max(1, this.w * dpr); this.canvas.height = Math.max(1, this.h * dpr);
    this.ctx = this.canvas.getContext('2d');
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  destroy() { all.delete(this); this.ro.disconnect(); this.canvas.remove(); if (this.pulseEl) this.pulseEl.style.removeProperty('--pulse'); }

  color(i, n, alpha = 1) {
    const mode = state.data.settings.vizColor;
    if (mode === 'rainbow') return `hsla(${Math.round((i / n) * 300 + this.rot * 20) % 360}, 85%, 62%, ${alpha})`;
    if (mode === 'mono') return withAlpha(css('--md-on-surface'), alpha);
    return mixColors(css('--md-primary'), css('--md-tertiary'), i / Math.max(1, n - 1), alpha);
  }

  draw(spec) {
    if (!this.host.isConnected) { this.destroy(); return; }
    const { ctx, w, h } = this;
    if (!w || !h) return;
    ctx.clearRect(0, 0, w, h);
    this.rot += 0.004 + analyserState.level * 0.02;
    if (this.pulseEl) this.pulseEl.style.setProperty('--pulse', state.data.settings.vizCoverPulse ? (1 + analyserState.bass * 0.045).toFixed(4) : '1');
    const fn = this['draw_' + this.style];
    if (fn) fn.call(this, spec);
  }

  // --- полосы: снизу вверх, со скруглёнными концами
  draw_bars(spec) {
    const { ctx, w, h } = this;
    const n = this.mini ? 14 : 48;
    const gap = this.mini ? 2 : Math.max(2, w / n * 0.28);
    const bw = (w - gap * (n - 1)) / n;
    for (let i = 0; i < n; i++) {
      const v = sample(spec, i / n, (i + 1) / n);
      const bh = Math.max(bw * 0.9, v * h * 0.95);
      ctx.fillStyle = this.color(i, n);
      roundRect(ctx, i * (bw + gap), h - bh, bw, bh, Math.min(bw / 2, 6));
      ctx.fill();
    }
  }
  // --- зеркало: полосы растут из центра вверх и вниз
  draw_mirror(spec) {
    const { ctx, w, h } = this;
    const n = this.mini ? 12 : 40;
    const gap = Math.max(2, w / n * 0.32);
    const bw = (w - gap * (n - 1)) / n;
    for (let i = 0; i < n; i++) {
      // низкие частоты в центре, высокие по краям
      const d = Math.abs(i - (n - 1) / 2) / ((n - 1) / 2);
      const v = sample(spec, d * 0.9, d * 0.9 + 1 / n);
      const bh = Math.max(bw, v * h * 0.95);
      ctx.fillStyle = this.color(Math.round(d * n), n);
      roundRect(ctx, i * (bw + gap), (h - bh) / 2, bw, bh, Math.min(bw / 2, 6));
      ctx.fill();
    }
  }
  // --- волна: плавная кривая с заливкой, отражённая вниз
  draw_wave(spec) {
    const { ctx, w, h } = this;
    const n = 32;
    const pts = [];
    for (let i = 0; i <= n; i++) pts.push([(i / n) * w, sample(spec, i / n * 0.85, (i + 1) / n * 0.85) * h * 0.46]);
    const mid = h / 2;
    const grad = ctx.createLinearGradient(0, 0, w, 0);
    for (let i = 0; i <= 4; i++) grad.addColorStop(i / 4, this.color(i, 5, 0.85));
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(0, mid);
    smoothCurve(ctx, pts.map(([x, y]) => [x, mid - y - 1]));
    for (let i = pts.length - 1; i >= 0; i--) ctx.lineTo(pts[i][0], mid + pts[i][1] + 1);
    ctx.closePath();
    ctx.fill();
  }
  // --- печенька: зубчатый контур вокруг обложки, зубцы «дышат» под музыку
  draw_cookie(spec) {
    const { ctx, w, h } = this;
    const cx = w / 2, cy = h / 2, base = Math.min(w, h) * 0.39;
    const teeth = 12, N = 240;
    for (let layer = 2; layer >= 0; layer--) {
      ctx.beginPath();
      for (let k = 0; k <= N; k++) {
        const a = (k / N) * Math.PI * 2 + this.rot * (layer % 2 ? -1 : 1);
        const band = sample(spec, ((k / N) * 0.8 + layer * 0.05) % 0.9, ((k / N) * 0.8 + layer * 0.05) % 0.9 + 0.03);
        const r = base * (1.01 + layer * 0.04) + base * 0.035 * Math.cos(teeth * a) + band * base * (0.13 + layer * 0.04);
        const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
        if (k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fillStyle = this.color(layer * 2, 6, 0.28 - layer * 0.06);
      ctx.fill();
    }
  }
  // --- лучи: полосы по кругу вокруг обложки
  draw_rays(spec) {
    const { ctx, w, h } = this;
    const cx = w / 2, cy = h / 2, base = Math.min(w, h) * 0.37;
    const n = 72;
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(2, (Math.PI * 2 * base) / n * 0.45);
    for (let i = 0; i < n; i++) {
      const half = i < n / 2 ? i / (n / 2) : (n - i) / (n / 2); // симметрично
      const v = sample(spec, half * 0.85, half * 0.85 + 0.02);
      const a = (i / n) * Math.PI * 2 - Math.PI / 2 + this.rot * 0.3;
      const r1 = base + 4, r2 = base + 8 + v * base * 0.3;
      ctx.strokeStyle = this.color(Math.round(half * n), n, 0.9);
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      ctx.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2);
      ctx.stroke();
    }
  }
  // --- частицы: на сильных долях из-за обложки разлетаются искры
  draw_particles(spec) {
    const { ctx, w, h } = this;
    const cx = w / 2, cy = h / 2, base = Math.min(w, h) * 0.33;
    const burst = analyserState.peak ? 14 : analyserState.level > 0.25 ? 2 : 0;
    for (let i = 0; i < burst && this.particles.length < 260; i++) {
      const a = Math.random() * Math.PI * 2, sp = 0.6 + Math.random() * 2.2 + analyserState.bass * 3;
      this.particles.push({ x: cx + Math.cos(a) * base, y: cy + Math.sin(a) * base, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1, r: 1.5 + Math.random() * 3.5, c: Math.floor(Math.random() * 6) });
    }
    for (const p of this.particles) {
      p.x += p.vx; p.y += p.vy; p.vx *= 0.985; p.vy *= 0.985; p.life -= 0.012;
      ctx.fillStyle = this.color(p.c, 6, Math.max(0, p.life));
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r * (0.6 + p.life * 0.6), 0, Math.PI * 2); ctx.fill();
    }
    this.particles = this.particles.filter((p) => p.life > 0 && p.x > -20 && p.x < w + 20 && p.y > -20 && p.y < h + 20);
    // мягкое свечение вокруг обложки
    const g = ctx.createRadialGradient(cx, cy, base * 0.8, cx, cy, base * (1.25 + analyserState.bass * 0.4));
    g.addColorStop(0, this.color(0, 6, 0.35 * analyserState.level + 0.05));
    g.addColorStop(1, this.color(0, 6, 0));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }
  // --- сияние: большие мягкие пятна на фоне, каждое отвечает за свою часть частот
  draw_aurora(spec) {
    const { ctx, w, h } = this;
    const blobs = [[0.0, 0.15, 0.25, 0.3], [0.2, 0.75, 0.3, 0.6], [0.45, 0.3, 0.75, 0.5], [0.7, 0.85, 0.7, 0.45]];
    ctx.globalCompositeOperation = 'screen';
    blobs.forEach(([f, bx, by, size], i) => {
      const v = sample(spec, f, f + 0.25);
      const x = w * (bx + Math.sin(this.rot * (1 + i * 0.3) + i) * 0.08), y = h * (by + Math.cos(this.rot * (0.8 + i * 0.2) + i * 2) * 0.08);
      const r = Math.max(w, h) * size * (0.55 + v * 0.7);
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, this.color(i * 2, 8, 0.06 + v * 0.2));
      g.addColorStop(1, this.color(i * 2, 8, 0));
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    });
    ctx.globalCompositeOperation = 'source-over';
  }
}

// ---------- помощники ----------
function sample(spec, a, b) {
  const i0 = Math.max(0, Math.floor(a * BINS)), i1 = Math.min(BINS, Math.max(i0 + 1, Math.ceil(b * BINS)));
  let m = 0;
  for (let i = i0; i < i1; i++) m = Math.max(m, spec[i]);
  return m;
}
function roundRect(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function smoothCurve(ctx, pts) {
  ctx.lineTo(pts[0][0], pts[0][1]);
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[i + 1];
    ctx.quadraticCurveTo(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2);
  }
  ctx.lineTo(pts.at(-1)[0], pts.at(-1)[1]);
}
// цвета темы приходят как #rrggbb или rgb(r, g, b) — понимаем оба вида
const colorCache = new Map();
const hexRgb = (c) => {
  if (colorCache.has(c)) return colorCache.get(c);
  let out = [136, 136, 255];
  const m = /^#?([0-9a-f]{6})$/i.exec(c || ''), r = /rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i.exec(c || '');
  if (m) { const n = parseInt(m[1], 16); out = [n >> 16 & 255, n >> 8 & 255, n & 255]; }
  else if (r) out = [+r[1], +r[2], +r[3]];
  if (colorCache.size > 64) colorCache.clear();
  colorCache.set(c, out);
  return out;
};
function withAlpha(hex, a) { const [r, g, b] = hexRgb(hex); return `rgba(${r},${g},${b},${a})`; }
function mixColors(h1, h2, t, a) {
  const c1 = hexRgb(h1), c2 = hexRgb(h2);
  return `rgba(${c1.map((v, i) => Math.round(v + (c2[i] - v) * t)).join(',')},${a})`;
}
