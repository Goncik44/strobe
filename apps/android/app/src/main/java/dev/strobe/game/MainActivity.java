package dev.strobe.game;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.*;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Scanner;

/**
 * Przy starcie sprawdza stronę: jest internet → gra zawsze w najnowszej wersji ze strony (aktualizacja
 * bez instalowania APK), brak → kopia wbudowana w aplikację (assets/web). Adres w obu przypadkach ten
 * sam, więc utwory i rekordy zostają, a /api/* działa bez zmian w kodzie gry.
 */
public class MainActivity extends Activity {
    private static final String HOST = "strobe-game.pages.dev";
    private static final int PICK = 1;
    private WebView web;
    private volatile boolean online;
    private ValueCallback<Uri[]> picking;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        web = new WebView(this);
        web.setBackgroundColor(0xFF05060F);
        // obraz także pod wycięciem na aparat: gra na całym ekranie
        if (Build.VERSION.SDK_INT >= 28) {
            WindowManager.LayoutParams window = getWindow().getAttributes();
            window.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(window);
        }
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setUserAgentString(s.getUserAgentString() + " StrobeApp"); // gra chowa przyciski pełnego ekranu
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                String path = url.getPath();
                if (!HOST.equals(url.getHost()) || path == null || path.startsWith("/api/") || path.contains("..")) return null;
                if (path.equals("/")) {
                    online = siteUp(); // ten wątek nie jest główny, więc wolno tu czekać na sieć
                    path = "/index.html";
                }
                if (online) return null;
                try {
                    InputStream in = getAssets().open("web" + path);
                    return new WebResourceResponse(mime(path), "utf-8", in);
                } catch (IOException e) {
                    return null; // nie ma w paczce: z sieci
                }
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !HOST.equals(request.getUrl().getHost()); // nie wychodzimy poza grę
            }
        });
        // „dodaj plik z urządzenia”
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (picking != null) picking.onReceiveValue(null);
                picking = callback;
                Intent pick = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("audio/*");
                startActivityForResult(pick, PICK);
                return true;
            }
        });
        setContentView(web);
        immersive();
        web.loadUrl("https://" + HOST + "/");
    }

    private static boolean siteUp() {
        try {
            HttpURLConnection c = (HttpURLConnection) new URL("https://" + HOST + "/").openConnection();
            c.setConnectTimeout(4000);
            c.setReadTimeout(4000);
            c.setUseCaches(false);
            try (Scanner page = new Scanner(c.getInputStream(), "UTF-8").useDelimiter("\\A")) {
                // nie strona logowania z hotelowego Wi-Fi
                return c.getResponseCode() == 200 && page.hasNext() && page.next().contains("<title>STROBE</title>");
            } finally {
                c.disconnect();
            }
        } catch (IOException e) {
            return false;
        }
    }

    private static String mime(String path) {
        if (path.endsWith(".html")) return "text/html";
        if (path.endsWith(".js")) return "text/javascript";
        if (path.endsWith(".css")) return "text/css";
        if (path.endsWith(".json") || path.endsWith(".webmanifest")) return "application/json";
        if (path.endsWith(".png")) return "image/png";
        if (path.endsWith(".ogg")) return "audio/ogg";
        if (path.endsWith(".woff2")) return "font/woff2";
        if (path.endsWith(".woff")) return "font/woff";
        return "application/octet-stream";
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        if (request != PICK || picking == null) return;
        picking.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
        picking = null;
    }

    @Override
    public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        if (focused) immersive(); // po powiadomieniu czy klawiaturze paski mają znów zniknąć
    }

    /** Jak w grach: bez paska stanu i nawigacji; wysuwają się na chwilę po przeciągnięciu od krawędzi. */
    private void immersive() {
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            WindowInsetsController bars = web.getWindowInsetsController();
            if (bars == null) return;
            bars.hide(WindowInsets.Type.systemBars());
            bars.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        } else {
            web.setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                    | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        }
    }

    // „wstecz” działa jak Esc w grze (pauza, powrót), a w menu zamyka aplikację
    @Override
    public void onBackPressed() {
        web.evaluateJavascript("(function(){if(document.querySelector('#menu.on'))return false;"
                + "window.dispatchEvent(new KeyboardEvent('keydown',{code:'Escape',key:'Escape'}));return true})()",
                handled -> { if (!"true".equals(handled)) finish(); });
    }

    @Override
    protected void onPause() { super.onPause(); web.onPause(); }

    @Override
    protected void onResume() { super.onResume(); web.onResume(); }
}
