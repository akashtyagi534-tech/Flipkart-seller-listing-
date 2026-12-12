package com.autolister.pro.ai;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import android.webkit.CookieManager;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.Toast;

import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

public class MainActivity extends BridgeActivity {
    public static final String DESKTOP_CHROME_UA =
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private ValueCallback<Uri[]> mainFilePathCallback;
    private ActivityResultLauncher<Intent> mainFileChooserLauncher;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(FlipkartPortalPlugin.class);
        super.onCreate(savedInstanceState);

        mainFileChooserLauncher = registerForActivityResult(
                new ActivityResultContracts.StartActivityForResult(),
                result -> {
                    if (mainFilePathCallback == null) return;
                    Uri[] uris = null;
                    if (result.getResultCode() == Activity.RESULT_OK && result.getData() != null) {
                        Intent data = result.getData();
                        if (data.getClipData() != null) {
                            int count = data.getClipData().getItemCount();
                            uris = new Uri[count];
                            for (int i = 0; i < count; i++) {
                                uris[i] = data.getClipData().getItemAt(i).getUri();
                            }
                        } else if (data.getData() != null) {
                            uris = new Uri[]{data.getData()};
                        }
                    }
                    mainFilePathCallback.onReceiveValue(uris);
                    mainFilePathCallback = null;
                }
        );

        CookieManager cookieManager = CookieManager.getInstance();
        cookieManager.setAcceptCookie(true);

        if (getBridge() != null && getBridge().getWebView() != null) {
            WebView webView = getBridge().getWebView();
            cookieManager.setAcceptThirdPartyCookies(webView, true);

            WebSettings settings = webView.getSettings();
            settings.setUserAgentString(DESKTOP_CHROME_UA);
            settings.setDomStorageEnabled(true);
            settings.setDatabaseEnabled(true);
            settings.setJavaScriptEnabled(true);
            settings.setUseWideViewPort(true);
            settings.setLoadWithOverviewMode(true);
            settings.setSupportZoom(true);
            settings.setBuiltInZoomControls(true);
            settings.setDisplayZoomControls(false);
            settings.setAllowFileAccess(true);

            // 1. Native Android DownloadListener: Auto-Capture Flipkart's Blank Template (.xls/.xlsx/.csv) into cache
            webView.setDownloadListener((url, userAgent, contentDisposition, mimetype, contentLength) -> {
                if (!FlipkartPortalPlugin.isFlipkartTemplateDownload(url, contentDisposition, mimetype)) {
                    return;
                }
                final String guessedName = URLUtil.guessFileName(url, contentDisposition, mimetype);
                final String cookies = CookieManager.getInstance().getCookie(url);
                new Thread(() -> {
                    HttpURLConnection conn = null;
                    try {
                        URL target = new URL(url);
                        conn = (HttpURLConnection) target.openConnection();
                        conn.setRequestMethod("GET");
                        conn.setConnectTimeout(15000);
                        conn.setReadTimeout(25000);
                        conn.setInstanceFollowRedirects(true);
                        conn.setRequestProperty("User-Agent", DESKTOP_CHROME_UA);
                        if (cookies != null && !cookies.isEmpty()) {
                            conn.setRequestProperty("Cookie", cookies);
                        }
                        conn.setRequestProperty("Referer", "https://seller.flipkart.com/");

                        int code = conn.getResponseCode();
                        if (code >= 200 && code < 300) {
                            ByteArrayOutputStream baos = new ByteArrayOutputStream();
                            try (InputStream is = conn.getInputStream()) {
                                byte[] buf = new byte[8192];
                                int read;
                                while ((read = is.read(buf)) != -1) {
                                    baos.write(buf, 0, read);
                                }
                            }
                            byte[] fileBytes = baos.toByteArray();
                            if (fileBytes.length > 0) {
                                File cacheFile = new File(getCacheDir(), FlipkartPortalPlugin.CAPTURED_TEMPLATE_FILENAME);
                                try (FileOutputStream fos = new FileOutputStream(cacheFile)) {
                                    fos.write(fileBytes);
                                    fos.flush();
                                }
                                final String base64 = Base64.encodeToString(fileBytes, Base64.NO_WRAP);
                                final String path = cacheFile.getAbsolutePath();
                                mainHandler.post(() -> {
                                    dispatchTemplateDownloadedToApp(webView, path, guessedName, base64, fileBytes.length);
                                    Toast.makeText(
                                            MainActivity.this,
                                            "Template Captured! Auto-Filling Bulk Rows...",
                                            Toast.LENGTH_SHORT
                                    ).show();
                                });
                            }
                        }
                    } catch (Exception ignored) {
                    } finally {
                        if (conn != null) conn.disconnect();
                    }
                }).start();
            });

            // 2. Native WebChromeClient.onShowFileChooser: Auto-Attach FLIPKART_BULK_READY.xlsx when enabled
            webView.setWebChromeClient(new BridgeWebChromeClient(getBridge()) {
                @Override
                public boolean onShowFileChooser(
                        WebView view,
                        ValueCallback<Uri[]> filePathCallback,
                        WebChromeClient.FileChooserParams fileChooserParams
                ) {
                    String currentUrl = view != null && view.getUrl() != null ? view.getUrl().toLowerCase() : "";
                    boolean onFlipkart = currentUrl.contains("flipkart.com");
                    File readyFile = new File(getCacheDir(), FlipkartPortalPlugin.READY_BULK_FILENAME);
                    boolean isImageOnly = FlipkartPortalPlugin.isImageOnlyFileChooser(fileChooserParams);
                    if (onFlipkart
                            && !isImageOnly
                            && FlipkartPortalPlugin.isAutoAttachBulkEnabled()
                            && readyFile.exists()
                            && readyFile.length() > 0) {
                        filePathCallback.onReceiveValue(new Uri[]{Uri.fromFile(readyFile)});
                        Toast.makeText(
                                MainActivity.this,
                                "✅ Auto-Attached " + FlipkartPortalPlugin.READY_BULK_FILENAME,
                                Toast.LENGTH_SHORT
                        ).show();
                        return true;
                    }
                    // Preserve Capacitor's default / manual file chooser when toggle is OFF or picking product images
                    boolean handledByBridge = super.onShowFileChooser(view, filePathCallback, fileChooserParams);
                    if (handledByBridge) return true;

                    if (mainFilePathCallback != null) {
                        mainFilePathCallback.onReceiveValue(null);
                    }
                    mainFilePathCallback = filePathCallback;
                    try {
                        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                        intent.addCategory(Intent.CATEGORY_OPENABLE);
                        intent.setType("*/*");
                        mainFileChooserLauncher.launch(intent);
                        return true;
                    } catch (Exception e) {
                        mainFilePathCallback = null;
                        return false;
                    }
                }
            });
        }
    }

    private void dispatchTemplateDownloadedToApp(
            WebView webView,
            String path,
            String fileName,
            String base64,
            int byteLength
    ) {
        if (webView == null) return;
        try {
            JSONObject detail = new JSONObject();
            detail.put("path", path);
            detail.put("fileName", fileName != null ? fileName : FlipkartPortalPlugin.CAPTURED_TEMPLATE_FILENAME);
            detail.put("base64", base64 != null ? base64 : "");
            detail.put("byteLength", byteLength);
            String js = "window.dispatchEvent(new CustomEvent('flipkartTemplateDownloaded', { detail: "
                    + detail.toString() + " }));";
            webView.evaluateJavascript(js, null);
        } catch (Exception ignored) {
        }
    }

    @Override
    public void onPause() {
        super.onPause();
        CookieManager.getInstance().flush();
    }
}
