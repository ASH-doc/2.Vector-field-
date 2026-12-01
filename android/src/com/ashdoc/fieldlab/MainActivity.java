package com.ashdoc.fieldlab;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowInsets;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Collections;

public final class MainActivity extends Activity {
    private static final String ASSET_HOST = "appassets.androidplatform.net";
    private static final String ENTRY = "https://" + ASSET_HOST + "/assets/index.html";
    private static final int EXPORT_REQUEST = 1;
    private static final int MAX_EXPORT_LENGTH = 16_384;
    private static final int BACKGROUND = Color.rgb(16, 23, 25);
    private WebView web;
    private String pendingExport;

    @Override
    public void onCreate(Bundle state) {
        super.onCreate(state);
        if (state != null) {
            pendingExport = state.getString("pendingExport");
        }
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(BACKGROUND);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                Insets safe = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                Insets keyboard = insets.getInsets(WindowInsets.Type.ime());
                view.setPadding(safe.left, safe.top, safe.right, Math.max(safe.bottom, keyboard.bottom));
                return WindowInsets.CONSUMED;
            });
        }

        web = new WebView(this);
        web.setBackgroundColor(BACKGROUND);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setUserAgentString(settings.getUserAgentString() + " FieldLabAndroid/1.0");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return bundledResponse(request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri target = request.getUrl();
                if (request.isForMainFrame() && ENTRY.equals(view.getUrl())
                        && "fieldlab".equals(target.getScheme()) && "export".equals(target.getHost())) {
                    pickExportLocation(target.getQueryParameter("settings"));
                }
                return !ENTRY.equals(target.toString());
            }
        });
        root.addView(web, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        setContentView(root);
        web.loadUrl(ENTRY);
    }

    private WebResourceResponse bundledResponse(Uri uri) {
        if (!"https".equals(uri.getScheme()) || !ASSET_HOST.equals(uri.getHost()) || uri.getPort() != -1) {
            return missingAsset();
        }
        String path = uri.getPath();
        if (path == null) {
            return missingAsset();
        }
        String type;
        switch (path) {
            case "/assets/index.html":
                type = "text/html";
                break;
            case "/assets/styles.css":
                type = "text/css";
                break;
            case "/assets/app.js":
            case "/assets/campaign.js":
            case "/assets/math.js":
            case "/assets/sandbox.js":
            case "/assets/trials.js":
                type = "application/javascript";
                break;
            default:
                return missingAsset();
        }
        try {
            return new WebResourceResponse(type, "UTF-8", getAssets().open(path.substring(8)));
        } catch (IOException ignored) {
            return missingAsset();
        }
    }

    private WebResourceResponse missingAsset() {
        return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found",
                Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
    }

    private void pickExportLocation(String settings) {
        if (settings == null || settings.isEmpty() || settings.length() > MAX_EXPORT_LENGTH) {
            Toast.makeText(this, R.string.export_error, Toast.LENGTH_SHORT).show();
            return;
        }
        if (pendingExport != null) {
            return;
        }
        Intent picker = new Intent(Intent.ACTION_CREATE_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE)
                .setType("application/json")
                .putExtra(Intent.EXTRA_TITLE, "field-lab-settings.json");
        pendingExport = settings;
        try {
            startActivityForResult(picker, EXPORT_REQUEST);
        } catch (ActivityNotFoundException exception) {
            pendingExport = null;
            Toast.makeText(this, R.string.export_error, Toast.LENGTH_SHORT).show();
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent result) {
        super.onActivityResult(requestCode, resultCode, result);
        if (requestCode != EXPORT_REQUEST) {
            return;
        }
        String settings = pendingExport;
        pendingExport = null;
        Uri destination = result == null ? null : result.getData();
        if (resultCode != RESULT_OK || destination == null || settings == null) {
            return;
        }
        new Thread(() -> writeExport(destination, settings), "field-lab-export").start();
    }

    private void writeExport(Uri destination, String settings) {
        int message;
        try (OutputStream output = getContentResolver().openOutputStream(destination, "wt")) {
            if (output == null) {
                throw new IOException("No output stream");
            }
            output.write(settings.getBytes(StandardCharsets.UTF_8));
            message = R.string.export_done;
        } catch (IOException | SecurityException exception) {
            message = R.string.export_error;
        }
        int result = message;
        runOnUiThread(() -> Toast.makeText(this, result, Toast.LENGTH_SHORT).show());
    }

    @Override
    protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        if (pendingExport != null) {
            state.putString("pendingExport", pendingExport);
        }
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            FrameLayout root = (FrameLayout) web.getParent();
            if (root != null) {
                root.removeView(web);
            }
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
