package com.cookieplayer.app;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.core.content.ContextCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import com.getcapacitor.BridgeActivity;
import java.lang.ref.WeakReference;
import java.util.Collections;

public class MainActivity extends BridgeActivity {
    private static WeakReference<WebView> webRef = new WeakReference<>(null);
    private final NowPlayingBridge bridge = new NowPlayingBridge();

    // Во всех кадрах (в том числе в YouTube-плеере) страница «всегда видна»,
    // иначе YouTube ставит музыку на паузу, когда приложение уходит в фон
    private static final String KEEP_VISIBLE =
        "(function(){try{" +
        "Object.defineProperty(document,'visibilityState',{configurable:true,get:function(){return 'visible';}});" +
        "Object.defineProperty(document,'hidden',{configurable:true,get:function(){return false;}});" +
        "Object.defineProperty(document,'webkitVisibilityState',{configurable:true,get:function(){return 'visible';}});" +
        "Object.defineProperty(document,'webkitHidden',{configurable:true,get:function(){return false;}});" +
        "var stop=function(e){e.stopImmediatePropagation();};" +
        "document.addEventListener('visibilitychange',stop,true);" +
        "document.addEventListener('webkitvisibilitychange',stop,true);" +
        "window.addEventListener('pagehide',stop,true);" +
        "window.addEventListener('blur',stop,true);" +
        "document.addEventListener('freeze',stop,true);" +
        "}catch(e){}})();";

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        WebView wv = getBridge().getWebView();
        webRef = new WeakReference<>(wv);
        // в релизной версии отладка WebView закрыта (через неё можно читать данные и токены)
        if ((getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) == 0) WebView.setWebContentsDebuggingEnabled(false);
        WebSettings s = wv.getSettings();
        // музыка должна стартовать без лишнего касания
        s.setMediaPlaybackRequiresUserGesture(false);
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            WebViewCompat.addDocumentStartJavaScript(wv, KEEP_VISIBLE, Collections.singleton("*"));
            // спектр звука для визуализатора — только во фрейме YouTube-плеера
            try (java.io.InputStream in = getResources().openRawResource(R.raw.yt_frame)) {
                java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream();
                byte[] b = new byte[8192]; int n;
                while ((n = in.read(b)) > 0) bo.write(b, 0, n);
                String vizJs = bo.toString("UTF-8");
                WebViewCompat.addDocumentStartJavaScript(wv, vizJs, Collections.singleton("https://www.youtube.com"));
            } catch (Exception ignored) {}
        }
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(wv, "CookieAndroid", Collections.singleton("https://cookieplayer.app"),
                (view, message, sourceOrigin, isMainFrame, replyProxy) -> {
                    if (!isMainFrame || message.getData() == null) return;
                    try {
                        org.json.JSONObject o = new org.json.JSONObject(message.getData());
                        if (o.optBoolean("stop")) bridge.stop();
                        else bridge.update(o.optBoolean("playing"), o.optString("title", "Cookie Player"), o.optString("artist", ""));
                    } catch (Exception ignored) {}
                });
        }
        // Android 13+: разрешение на уведомление «Сейчас играет»
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[] { Manifest.permission.POST_NOTIFICATIONS }, 1);
        }
    }

    @Override
    public void onPause() {
        super.onPause();
        // не останавливаем WebView в фоне — музыка продолжает играть
        WebView wv = getBridge().getWebView();
        wv.onResume();
        wv.resumeTimers();
    }

    @Override
    public void onStop() {
        super.onStop();
        WebView wv = getBridge().getWebView();
        wv.onResume();
        wv.resumeTimers();
    }

    /** Кнопки из уведомления → плеер в WebView */
    static void sendMediaAction(String cmd) {
        new Handler(Looper.getMainLooper()).post(() -> {
            WebView wv = webRef.get();
            if (wv != null) wv.evaluateJavascript("window.__cpMediaAction && window.__cpMediaAction('" + cmd + "')", null);
        });
    }

    /** Плеер сообщает, что играет, — запускаем/обновляем службу «Сейчас играет» */
    class NowPlayingBridge {
        public void update(boolean playing, String title, String artist) {
            Intent i = new Intent(MainActivity.this, PlaybackService.class)
                .setAction(PlaybackService.ACTION_UPDATE)
                .putExtra("playing", playing)
                .putExtra("title", title == null ? "Cookie Player" : title)
                .putExtra("artist", artist == null ? "" : artist);
            try { ContextCompat.startForegroundService(MainActivity.this, i); } catch (Exception ignored) {}
        }

        public void stop() {
            Intent i = new Intent(MainActivity.this, PlaybackService.class).setAction(PlaybackService.ACTION_STOP);
            try { startService(i); } catch (Exception ignored) {}
        }
    }
}
