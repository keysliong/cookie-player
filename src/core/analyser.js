// Спектр звука для визуализаторов.
// Источники: AnalyserNode у аудио-движка (SoundCloud, скачанные треки) и спектр,
// который присылает YouTube-плеер из своего фрейма (Windows/macOS — через усилитель громкости,
// Android — через скрипт, встроенный в WebView). Если данных нет — плавная имитация.
export const BINS = 64;
const spec = new Float32Array(BINS); // сглаженный спектр 0..1
const target = new Float32Array(BINS);
let lastReal = 0; // когда последний раз пришли настоящие данные
let audioAnalyser = null;
let audioBuf = null;
let wantedUntil = 0; // визуализатор на экране — запрашиваем спектр у YouTube-фрейма
let playingFn = () => false;

export const analyserState = { real: false, bass: 0, level: 0, peak: false };

/** Подключить анализатор аудио-движка */
export function attachAudioAnalyser(node) { audioAnalyser = node; audioBuf = new Uint8Array(node.frequencyBinCount); }
export function setPlayingProvider(fn) { playingFn = fn; }

// Спектр от YouTube-фрейма: [0..255] × 64
window.addEventListener('message', (e) => {
  if (!/^https:\/\/(www\.)?youtube(-nocookie)?\.com$/.test(e.origin)) return;
  const d = e.data;
  if (!d || !Array.isArray(d.__cpSpec) || d.__cpSpec.length !== BINS) return;
  for (let i = 0; i < BINS; i++) target[i] = Math.min(1, (Number(d.__cpSpec[i]) || 0) / 255);
  lastReal = performance.now();
});

/** Визуализатор на экране: просим YouTube-фрейм присылать спектр */
export function wantSpectrum() {
  const now = performance.now();
  if (now < wantedUntil - 1500) return;
  wantedUntil = now + 3000;
  const f = document.querySelector('#yt-host iframe');
  try { f?.contentWindow?.postMessage({ __cpViz: true }, 'https://www.youtube.com'); } catch {}
}

// логарифмическая раскладка бинов анализатора в 64 полосы
function readAudioAnalyser() {
  if (!audioAnalyser) return false;
  audioAnalyser.getByteFrequencyData(audioBuf);
  const n = audioBuf.length;
  let sum = 0;
  for (let i = 0; i < BINS; i++) {
    const a = Math.floor(Math.pow(n * 0.7, i / BINS)), b = Math.max(a + 1, Math.floor(Math.pow(n * 0.7, (i + 1) / BINS)));
    let m = 0;
    for (let k = a; k < b && k < n; k++) m = Math.max(m, audioBuf[k]);
    target[i] = m / 255; sum += m;
  }
  return sum > 0;
}

let t0 = performance.now();
let bassAvg = 0;
/** Обновить и вернуть спектр (вызывается из кадра анимации) */
export function getSpectrum(sensitivity = 1) {
  const now = performance.now();
  const dt = Math.min(64, now - t0) / 1000; t0 = now;
  const playing = playingFn();
  let real = false;
  if (playing && readAudioAnalyser()) { real = true; lastReal = now; }
  else if (now - lastReal < 600) real = true;
  if (!real) {
    // имитация: «дышащие» волны, только пока музыка играет
    const t = now / 1000;
    for (let i = 0; i < BINS; i++) {
      const x = i / BINS;
      const beat = Math.pow(Math.max(0, Math.sin(t * 7.2)), 6);
      const v = playing ? (0.55 - x * 0.4) * (0.55 + 0.25 * Math.sin(t * 2.1 + i * 0.35) + 0.2 * Math.sin(t * 5.3 - i * 0.6)) + beat * (1 - x) * 0.35 : 0;
      target[i] = Math.max(0, v);
    }
  }
  analyserState.real = real;
  // сглаживание: быстро вверх, медленно вниз
  let bass = 0, level = 0;
  for (let i = 0; i < BINS; i++) {
    // нелинейная кривая: тихое не пропадает, громкое не «залипает» на максимуме
    const tv = Math.min(1, Math.pow(target[i], real ? 1.35 : 1) * sensitivity * (1 + i / BINS * 0.9));
    const k = tv > spec[i] ? Math.min(1, dt * 28) : Math.min(1, dt * 7);
    spec[i] += (tv - spec[i]) * k;
    if (i < 6) bass += spec[i];
    level += spec[i];
  }
  bass /= 6; level /= BINS;
  analyserState.peak = bass > bassAvg * 1.35 && bass > 0.35;
  bassAvg += (bass - bassAvg) * Math.min(1, dt * 3);
  analyserState.bass = bass; analyserState.level = level;
  return spec;
}
