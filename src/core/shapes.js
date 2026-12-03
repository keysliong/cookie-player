// Формы Material 3 Expressive: «печеньки», клевер, солнышко и т.д.
// Генерируем SVG-контур в поле 100×100 и используем его как CSS-маску.

const SHAPES = {
  cookie4: { n: 4, amp: 0.13, sharp: 1 },
  cookie6: { n: 6, amp: 0.1, sharp: 1 },
  cookie7: { n: 7, amp: 0.09, sharp: 1 },
  cookie9: { n: 9, amp: 0.075, sharp: 1 },
  cookie12: { n: 12, amp: 0.055, sharp: 1 },
  clover: { n: 4, amp: 0.32, sharp: 0.6 },
  sunny: { n: 8, amp: 0.07, sharp: 2.2 },
  flower: { n: 8, amp: 0.2, sharp: 0.7 },
  circle: { n: 1, amp: 0, sharp: 1 },
};

export const SHAPE_NAMES = {
  cookie4: 'Печенька 4', cookie6: 'Печенька 6', cookie7: 'Печенька 7', cookie9: 'Печенька 9', cookie12: 'Печенька 12',
  clover: 'Клевер', sunny: 'Солнышко', flower: 'Цветок', circle: 'Круг', squircle: 'Скруглённый квадрат',
};

export function shapePath(name, size = 100) {
  if (name === 'squircle') {
    // суперэллипс
    const pts = [];
    for (let i = 0; i < 200; i++) {
      const t = (i / 200) * Math.PI * 2;
      const c = Math.cos(t), s = Math.sin(t);
      const x = Math.sign(c) * Math.abs(c) ** (2 / 4.5), y = Math.sign(s) * Math.abs(s) ** (2 / 4.5);
      pts.push([size / 2 + (x * size) / 2, size / 2 + (y * size) / 2]);
    }
    return 'M' + pts.map((p) => p.map((v) => v.toFixed(2)).join(' ')).join('L') + 'Z';
  }
  const { n, amp, sharp } = SHAPES[name] || SHAPES.cookie9;
  const pts = [];
  const N = 360;
  for (let i = 0; i < N; i++) {
    const t = (i / N) * Math.PI * 2;
    // волна по окружности; sharp меняет «округлость» лепестков
    let w = (1 + Math.cos(n * t)) / 2;
    w = Math.pow(w, sharp);
    const r = (1 - amp) + amp * w;
    pts.push([size / 2 + (Math.cos(t - Math.PI / 2) * r * size) / 2, size / 2 + (Math.sin(t - Math.PI / 2) * r * size) / 2]);
  }
  return 'M' + pts.map((p) => p.map((v) => v.toFixed(2)).join(' ')).join('L') + 'Z';
}

export function shapeMask(name) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="${shapePath(name)}" fill="black"/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

export function applyShapes(buttonShape) {
  const root = document.documentElement.style;
  root.setProperty('--shape-btn', shapeMask(buttonShape));
  root.setProperty('--shape-cookie', shapeMask('cookie9'));
  root.setProperty('--shape-cookie12', shapeMask('cookie12'));
  root.setProperty('--shape-cookie4', shapeMask('cookie4'));
  root.setProperty('--shape-clover', shapeMask('clover'));
  root.setProperty('--shape-flower', shapeMask('flower'));
  root.setProperty('--shape-sunny', shapeMask('sunny'));
  root.setProperty('--shape-squircle', shapeMask('squircle'));
}
