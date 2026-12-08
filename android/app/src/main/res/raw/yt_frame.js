// Встраивается во фрейм YouTube-плеера (Windows/macOS — из главного процесса, Android — из WebView).
// Пока визуализатор на экране, раз в 40 мс отправляет плееру спектр звука: 64 полосы 0..255.
// Только чтение звука: ничего не меняет на странице и никуда, кроме окна плеера, не отправляет.
(function () {
  if (window.__cpVizInit || !/(^|\.)youtube(-nocookie)?\.com$/.test(location.hostname)) return;
  window.__cpVizInit = true;
  var until = 0, an = null, buf = null;
  function ensure() {
    var v = document.querySelector('video');
    if (!v) return false;
    var cp = window.__cp;
    try {
      if (cp && cp.v === v && cp.an) { an = cp.an; }
      else if (cp && cp.v === v) { cp.an = cp.ctx.createAnalyser(); (cp.lim || cp.src).connect(cp.an); an = cp.an; }
      else {
        var Ctx = window.AudioContext || window.webkitAudioContext;
        var ctx = (cp && cp.ctx) || new Ctx();
        var src = ctx.createMediaElementSource(v);
        src.connect(ctx.destination);
        an = ctx.createAnalyser();
        src.connect(an);
        window.__cp = { ctx: ctx, v: v, src: src, an: an };
      }
      if (window.__cp.ctx.state === 'suspended') window.__cp.ctx.resume();
      an.fftSize = 1024; an.smoothingTimeConstant = 0.5; an.minDecibels = -85; an.maxDecibels = -12;
      buf = new Uint8Array(an.frequencyBinCount);
      return true;
    } catch (e) { return false; }
  }
  window.addEventListener('message', function (e) { if (e.data && e.data.__cpViz) until = Date.now() + 4000; });
  setInterval(function () {
    if (Date.now() > until) return;
    var v = document.querySelector('video');
    if (!v || v.paused) return;
    if (!an || (window.__cp && window.__cp.v !== v)) { an = null; if (!ensure()) return; }
    an.getByteFrequencyData(buf);
    var n = buf.length * 0.7, out = new Array(64);
    for (var i = 0; i < 64; i++) {
      var a = Math.floor(Math.pow(n, i / 64)), b = Math.max(a + 1, Math.floor(Math.pow(n, (i + 1) / 64))), m = 0;
      for (var k = a; k < b; k++) if (buf[k] > m) m = buf[k];
      out[i] = m;
    }
    try { window.parent.postMessage({ __cpSpec: out }, '*'); } catch (e) {}
  }, 40);
})();
