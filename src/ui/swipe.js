// Листание треков жестом: свайп влево — следующий, вправо — предыдущий (трек сразу играет)
import { next, prev, player } from '../core/player.js';

export function bindSwipe(el, { onTap } = {}) {
  let x0 = 0, y0 = 0, dx = 0, active = false, moved = false, id = null;
  el.style.touchAction = 'pan-y';
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !player.current) return;
    active = true; moved = false; dx = 0; x0 = e.clientX; y0 = e.clientY; id = e.pointerId;
    el.style.transition = 'none';
  });
  el.addEventListener('pointermove', (e) => {
    if (!active || e.pointerId !== id) return;
    dx = e.clientX - x0;
    const dy = e.clientY - y0;
    if (!moved && Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) { moved = true; try { el.setPointerCapture(id); } catch {} }
    if (moved) {
      el.style.transform = `translateX(${dx}px) rotate(${dx / 40}deg)`;
      el.style.opacity = String(Math.max(0.35, 1 - Math.abs(dx) / 320));
    }
  });
  const end = (e) => {
    if (!active || (e && e.pointerId !== id)) return;
    active = false;
    if (!moved) { el.style.transform = ''; el.style.opacity = ''; return; }
    const w = el.offsetWidth || 300;
    if (Math.abs(dx) > Math.min(90, w * 0.25)) {
      const dir = dx < 0 ? -1 : 1;
      el.style.transition = 'transform .22s cubic-bezier(.3,0,.8,.15), opacity .22s';
      el.style.transform = `translateX(${dir * w}px) rotate(${dir * 8}deg)`;
      el.style.opacity = '0';
      setTimeout(() => {
        import('../core/player.js').then((m) => m.logSwipe?.(dir < 0 ? 'свайп: следующий' : 'свайп: предыдущий'));
        if (dir < 0) next(); else prev(true);
        // новая карточка «въезжает» с другой стороны
        el.style.transition = 'none';
        el.style.transform = `translateX(${-dir * w * 0.6}px)`;
        requestAnimationFrame(() => requestAnimationFrame(() => {
          el.style.transition = 'transform .45s cubic-bezier(.34,1.56,.64,1), opacity .3s';
          el.style.transform = ''; el.style.opacity = '';
        }));
      }, 200);
    } else {
      el.style.transition = 'transform .45s cubic-bezier(.34,1.56,.64,1), opacity .3s';
      el.style.transform = ''; el.style.opacity = '';
    }
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  // клик после свайпа не должен открывать экран плеера
  el.addEventListener('click', (e) => { if (moved) { e.stopImmediatePropagation(); e.preventDefault(); moved = false; el.dataset.swiped = '1'; setTimeout(() => delete el.dataset.swiped, 50); } }, true);
}
