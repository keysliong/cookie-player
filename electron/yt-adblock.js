// Блокировка рекламы YouTube. Встраивается в плеер YouTube (Windows/macOS — из главного процесса,
// Android — из WebView при загрузке страницы). Только убирает рекламу: ничего никуда не отправляет.
(function () {
  if (window.__cpAdInit || !/(^|\.)youtube(-nocookie)?\.com$/.test(location.hostname)) return;
  window.__cpAdInit = true;

  // 1) вырезаем рекламные вставки из ответа плеера, пока он не начал играть
  var AD_KEYS = ['adPlacements', 'adSlots', 'playerAds', 'adBreakHeartbeatParams'];
  function strip(o) {
    try {
      if (o && typeof o === 'object') {
        for (var i = 0; i < AD_KEYS.length; i++) if (AD_KEYS[i] in o) delete o[AD_KEYS[i]];
        if (o.playerResponse) strip(o.playerResponse);
      }
    } catch (e) {}
    return o;
  }
  try {
    var parse = JSON.parse;
    JSON.parse = function () { return strip(parse.apply(this, arguments)); };
  } catch (e) {}
  try {
    var initial;
    Object.defineProperty(window, 'ytInitialPlayerResponse', {
      configurable: true,
      get: function () { return initial; },
      set: function (v) { initial = strip(v); },
    });
  } catch (e) {}

  // 2) если реклама всё же началась — без звука проматываем её и жмём «Пропустить»
  var muted = false;
  setInterval(function () {
    var p = document.querySelector('.html5-video-player');
    var v = document.querySelector('video');
    var ad = p && (p.classList.contains('ad-showing') || p.classList.contains('ad-interrupting'));
    if (ad && v) {
      if (!v.muted) { v.muted = true; muted = true; }
      try { if (isFinite(v.duration) && v.duration > 0) v.currentTime = v.duration; } catch (e) {}
      try { v.playbackRate = 16; } catch (e) {}
      var btn = document.querySelector('.ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-skip-ad-button, .ytp-ad-skip-button-container button');
      if (btn) btn.click();
    } else if (v && muted) {
      muted = false; v.muted = false;
      if (v.playbackRate > 2) v.playbackRate = 1;
    }
    var overlay = document.querySelectorAll('.ytp-ad-overlay-container, .ytp-ad-overlay-slot, .ytp-ad-module .ytp-ad-image-overlay');
    for (var i = 0; i < overlay.length; i++) overlay[i].style.display = 'none';
  }, 250);
})();
