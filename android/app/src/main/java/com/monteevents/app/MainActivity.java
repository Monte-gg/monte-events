package com.monteevents.app;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private String pendingAuthPayload = null;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(AppUpdaterPlugin.class);
        super.onCreate(savedInstanceState);
        captureAuthFromIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        captureAuthFromIntent(intent);
        deliverPendingAuthToWebView();
    }

    @Override
    public void onResume() {
        super.onResume();
        if (pendingAuthPayload != null) {
            deliverPendingAuthToWebView();
        }
    }

    private void captureAuthFromIntent(Intent intent) {
        if (intent == null) return;
        Uri data = intent.getData();
        if (data == null) return;
        if (!"monteevents".equalsIgnoreCase(data.getScheme())) return;

        String accessToken = data.getQueryParameter("access_token");
        String refreshToken = data.getQueryParameter("refresh_token");
        if (accessToken == null || accessToken.isEmpty() || refreshToken == null || refreshToken.isEmpty()) {
            return;
        }
        try {
            JSONObject obj = new JSONObject();
            obj.put("access_token", accessToken);
            obj.put("refresh_token", refreshToken);
            pendingAuthPayload = obj.toString();
        } catch (Exception ignored) {
            // ignore malformed payload
        }
    }

    private void deliverPendingAuthToWebView() {
        final String payload = pendingAuthPayload;
        if (payload == null) return;

        Handler handler = new Handler(Looper.getMainLooper());
        int[] delays = new int[]{250, 900, 2000};
        for (int delay : delays) {
            handler.postDelayed(() -> {
                if (pendingAuthPayload == null) return;
                if (getBridge() == null) return;
                WebView webView = getBridge().getWebView();
                if (webView == null) return;
                String js =
                    "(function(){" +
                    "if(window.__MONTE_AUTH_HANDLED_PAYLOAD__===" + JSONObject.quote(payload) + "){return;}" +
                    "window.__MONTE_PENDING_AUTH__=" + payload + ";" +
                    "window.dispatchEvent(new CustomEvent('monteDeepLinkAuth',{detail:" + payload + "}));" +
                    "})();";
                webView.evaluateJavascript(js, null);
            }, delay);
        }
    }
}
