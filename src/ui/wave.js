// «Змейка» — волнистый прогресс-бар: волна ползёт и переливается в разные стороны
import { player, seek } from '../core/player.js';
import { state } from '../core/store.js';

const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const all = new Set();
let raf = 0;

function loop(now) {
  raf = requestAnimationFrame(loop);
  for (const w of all) w.draw(now);
}

export class WaveProgress {
  /** @param {HTMLElement} host */
  constructor(host, { height = 28, mini = false } = {}) {
    this.host = host;
    this.mini = mini;
    this.h = height;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'wave-canvas';
    host.appendChild(this.canvas);
    this.amp = 0; // текущая амплитуда (плавно растёт/гаснет при play/pause)
    this.phase = 0;
    this.last = performance.now();
    this.dragging = null;
    this.shownProgress = 0;
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize();
    if (!mini) this.bind();
    all.add(this);
    if (!raf) raf = requestAnimationFrame(loop);
  }
  resize() {
    const dpr = devicePixelRatio || 1;
    this.w = this.host.clientWidth;
    this.canvas.width = Math.max(1, this.w * dpr);
    this.canvas.height = this.h * dpr;
    this.canvas.style.height = this.h + 'px';
    this.ctx = this.canvas.getContext('2d');
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  bind() {
    const pos = (e) => Math.max(0, Math.min(1, (e.clientX - this.canvas.getBoundingClientRect().left) / this.w));
    this.canvas.addEventListener('pointerdown', (e) => {
      this.canvas.setPointerCapture(e.pointerId);
      this.dragging = pos(e);
      this.host.classList.add('dragging');
    });
    this.canvas.addEventListener('pointermove', (e) => { if (this.dragging != null) this.dragging = pos(e); });
    const up = (e) => {
      if (this.dragging == null) return;
      const p = pos(e);
      this.dragging = null;
      this.host.classList.remove('dragging');
      if (player.duration) { seek(p * player.duration); this.shownProgress = p; }
    };
    this.canvas.addEventListener('pointerup', up);
    this.canvas.addEventListener('pointercancel', () => { this.dragging = null; this.host.classList.remove('dragging'); });
  }
  destroy() { all.delete(this); this.ro.disconnect(); this.canvas.remove(); }

  draw(now) {
    if (!this.host.isConnected) { this.destroy(); return; }
    const s = state.data.settings;
    const dt = Math.min(64, now - this.last) / 1000;
    this.last = now;
    const ctx = this.ctx, w = this.w, h = this.h;
    if (!w) return;
    const dur = player.duration || 0;
    let p = this.dragging != null ? this.dragging : dur ? player.time / dur : 0;
    if (!isFinite(p)) p = 0;
    // сглаживаем движение бегунка
    this.shownProgress += (p - this.shownProgress) * Math.min(1, dt * 12);
    if (this.dragging != null || Math.abs(p - this.shownProgress) > 0.08) this.shownProgress = p;
    const prog = Math.max(0, Math.min(1, this.shownProgress));

    const snake = s.progressStyle === 'snake' && s.animSpeed > 0;
    const targetAmp = snake && player.playing && !player.loading ? 1 : 0;
    this.amp += (targetAmp - this.amp) * Math.min(1, dt * 4);
    const speed = (s.waveSpeed || 1) * (s.animSpeed || 1);
    this.phase += dt * speed * 4.2;

    const thick = this.mini ? Math.max(2, s.waveThickness - 1) : s.waveThickness;
    const A = (this.mini ? 2.4 : 4.2) * (s.waveAmplitude || 1) * this.amp;
    const cy = h / 2;
    const pad = this.mini ? 0 : thick + 4;
    const x0 = pad, x1 = w - pad, len = x1 - x0;
    const xp = x0 + len * prog;
    const primary = css('--md-primary'), track = css('--md-secondary-container') || css('--md-surface-variant');

    ctx.clearRect(0, 0, w, h);
    ctx.lineCap = 'round';
    ctx.lineWidth = thick;

    // невоспроизведённая часть — прямая линия
    const gap = this.mini ? 0 : thick + 3;
    if (xp + gap < x1) {
      ctx.strokeStyle = track;
      ctx.beginPath(); ctx.moveTo(Math.min(x1, xp + gap), cy); ctx.lineTo(x1, cy); ctx.stroke();
      if (!this.mini) { ctx.fillStyle = primary; ctx.beginPath(); ctx.arc(x1, cy, thick / 2, 0, Math.PI * 2); ctx.fill(); }
    }

    // воспроизведённая часть — змейка из двух волн, идущих навстречу друг другу
    if (xp > x0) {
      ctx.strokeStyle = primary;
      ctx.beginPath();
      const wl = this.mini ? 22 : 34; // длина волны
      const k = (Math.PI * 2) / wl;
      for (let x = x0; x <= xp; x += 1.5) {
        // огибающая: волна гаснет у краёв, а «дыхание» амплитуды бежит в обратную сторону
        const edge = Math.min(1, (x - x0) / 14, (xp - x) / 14 + 0.25);
        const breathe = 0.75 + 0.25 * Math.sin(x * 0.045 + this.phase * 0.55);
        const y = cy + A * edge * breathe * (Math.sin(x * k - this.phase * 1.6) * 0.82 + Math.sin(x * k * 0.5 + this.phase * 0.9) * 0.18);
        if (x === x0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    // бегунок — вертикальная «таблетка» (M3 Expressive)
    if (!this.mini) {
      ctx.fillStyle = primary;
      const th = this.dragging != null ? h - 2 : h - 8;
      const tw = this.dragging != null ? 6 : 4;
      roundRect(ctx, xp - tw / 2, cy - th / 2, tw, th, tw / 2);
      ctx.fill();
    }
  }
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
