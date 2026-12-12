package com.autolister.pro.ai;

import android.app.Activity;
import android.app.Dialog;
import android.app.DownloadManager;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;
import android.util.DisplayMetrics;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import androidx.activity.ComponentActivity;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.json.JSONObject;

@CapacitorPlugin(name = "FlipkartPortal")
public class FlipkartPortalPlugin extends Plugin {

    private static final String FLIPKART_ORIGIN = "https://seller.flipkart.com";
    // Standard Windows Desktop Chrome 131 User-Agent to bypass Flipkart Seller Hub mobile block ("Request desktop site")
    private static final String DESKTOP_CHROME_UA =
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
    private static final String MOBILE_CHROME_UA =
            "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

    public static final String CAPTURED_TEMPLATE_FILENAME = "flipkart_blank_template.xlsx";
    public static final String READY_BULK_FILENAME = "FLIPKART_BULK_READY.xlsx";
    private static volatile boolean autoAttachReadyBulkFile = true;

    public static boolean isAutoAttachBulkEnabled() {
        return autoAttachReadyBulkFile;
    }

    public static void setAutoAttachBulkEnabled(boolean enabled) {
        autoAttachReadyBulkFile = enabled;
    }

    public static boolean isFlipkartTemplateDownload(String url, String contentDisposition, String mimetype) {
        String u = url != null ? url.toLowerCase() : "";
        String cd = contentDisposition != null ? contentDisposition.toLowerCase() : "";
        String mt = mimetype != null ? mimetype.toLowerCase() : "";
        boolean isSpreadsheet =
                u.contains(".xlsx") || u.contains(".xls") || u.contains(".csv")
                        || cd.contains(".xlsx") || cd.contains(".xls") || cd.contains(".csv")
                        || mt.contains("spreadsheet") || mt.contains("excel") || mt.contains("ms-excel") || mt.contains("csv")
                        || u.contains("template") || u.contains("catalog") || u.contains("bulk");
        boolean fromFlipkart = u.contains("flipkart.com") || u.contains("fkcdn") || u.contains("flixcart") || u.startsWith("blob:");
        return isSpreadsheet && (fromFlipkart || cd.contains(".xls") || mt.contains("spreadsheet") || mt.contains("excel"));
    }

    public static boolean isImageOnlyFileChooser(WebChromeClient.FileChooserParams params) {
        if (params == null) return false;
        String[] types = params.getAcceptTypes();
        if (types == null || types.length == 0) return false;
        boolean sawImage = false;
        for (String raw : types) {
            if (raw == null || raw.trim().isEmpty()) return false;
            String t = raw.trim().toLowerCase();
            if (t.equals("*/*") || t.contains("xls") || t.contains("csv") || t.contains("sheet") || t.contains("excel") || t.contains("octet-stream")) {
                return false;
            }
            if (t.startsWith("image/") || t.equals(".jpg") || t.equals(".jpeg") || t.equals(".png") || t.equals(".webp")) {
                sawImage = true;
            } else {
                return false;
            }
        }
        return sawImage;
    }

    private Dialog portalDialog;
    private WebView portalWebView;
    private TextView statusLabel;
    private TextView autoFillPill;
    private LinearLayout pipelineBannerRow;
    private TextView pipelineBannerText;
    private Button pipelineAutoAttachBtn;
    private Button pauseAutopilotBtn;
    private Button desktopModeBtn;
    private ProgressBar loadingBar;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private boolean autoReturnTriggered = false;
    private boolean desktopModeEnabled = true;
    private boolean autoSelectBulkTab = false;
    private int expectedBulkRowCount = 5;
    private boolean autopilotPaused = false;
    private String currentMode = "browse";
    private String pendingAutoFillJson = "";
    private String pendingAutoFillScript = "";
    private String detectedStoreName = "";
    private String detectedCsrfToken = "";
    private String lastVisitedUrl = FLIPKART_ORIGIN;
    private Runnable loginPoller;
    private ValueCallback<Uri[]> pendingFilePathCallback;
    private ActivityResultLauncher<Intent> fileChooserLauncher;

    private int dp(Activity activity, int value) {
        return Math.round(TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, value, activity.getResources().getDisplayMetrics()
        ));
    }

    private void applyViewportAndUserAgent(Activity activity, WebView view, boolean desktop) {
        if (view == null) return;
        WebSettings ws = view.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setDatabaseEnabled(true);
        ws.setUseWideViewPort(true);
        ws.setLoadWithOverviewMode(true);
        ws.setSupportZoom(true);
        ws.setBuiltInZoomControls(true);
        ws.setDisplayZoomControls(false);
        ws.setSaveFormData(true);
        ws.setJavaScriptCanOpenWindowsAutomatically(false);
        ws.setUserAgentString(desktop ? DESKTOP_CHROME_UA : MOBILE_CHROME_UA);

        if (desktop) {
            DisplayMetrics dm = activity.getResources().getDisplayMetrics();
            int screenW = Math.max(360, dm.widthPixels);
            int initialScale = Math.max(25, Math.min(100, (int) Math.floor((screenW / 1280.0) * 100.0)));
            view.setInitialScale(initialScale);
        } else {
            view.setInitialScale(0);
        }
    }

    private void updateDesktopBadgeStyle(Activity activity) {
        if (desktopModeBtn == null) return;
        desktopModeBtn.setText(desktopModeEnabled ? "Desktop Mode: ON" : "Desktop Mode: OFF");
        GradientDrawable badgeBg = new GradientDrawable();
        badgeBg.setColor(Color.parseColor(desktopModeEnabled ? "#065F46" : "#334155"));
        badgeBg.setCornerRadius(dp(activity, 8));
        badgeBg.setStroke(dp(activity, 1), Color.parseColor(desktopModeEnabled ? "#34D399" : "#64748B"));
        desktopModeBtn.setBackground(badgeBg);
        desktopModeBtn.setTextColor(Color.parseColor(desktopModeEnabled ? "#A7F3D0" : "#CBD5E1"));
    }

    private void updatePausePillStyle(Activity activity) {
        if (pauseAutopilotBtn == null) return;
        pauseAutopilotBtn.setText(autopilotPaused ? "▶ Resume Autopilot" : "⏸ Pause Autopilot");
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(Color.parseColor(autopilotPaused ? "#059669" : "#D97706"));
        bg.setCornerRadius(dp(activity, 20));
        bg.setStroke(dp(activity, 1), Color.parseColor(autopilotPaused ? "#6EE7B7" : "#FDE68A"));
        pauseAutopilotBtn.setBackground(bg);
        pauseAutopilotBtn.setTextColor(Color.WHITE);
    }

    private void syncPauseStateToWebView() {
        if (portalWebView != null) {
            portalWebView.evaluateJavascript("window.__alAutopilotPaused = " + (autopilotPaused ? "true" : "false") + ";", null);
        }
    }

    private String extractCsrfFromCookies(String cookies) {
        if (cookies == null || cookies.isEmpty()) return "";
        Matcher m = Pattern.compile(
                "(?:^|;\\s*)(?:csrfToken|_csrf|X-CSRF-TOKEN|fk-csrf|K-ACTION|XSRF-TOKEN)=([^;]+)",
                Pattern.CASE_INSENSITIVE
        ).matcher(cookies);
        return m.find() ? m.group(1).trim() : "";
    }

    private boolean hasAuthenticatedFlipkartSession(String url, String cookies) {
        String lowerUrl = url != null ? url.toLowerCase() : "";
        boolean onAuthedRoute =
                lowerUrl.contains("#dashboard")
                        || lowerUrl.contains("/home")
                        || lowerUrl.contains("/listings")
                        || lowerUrl.contains("/inventory")
                        || lowerUrl.contains("/orders");
        boolean onLoginRoute =
                lowerUrl.contains("/login")
                        || lowerUrl.contains("signin")
                        || lowerUrl.contains("/register");
        String safeCookies = cookies != null ? cookies : "";
        boolean hasAuthCookies =
                safeCookies.contains("SN=")
                        || safeCookies.contains("T=")
                        || safeCookies.contains("at=")
                        || safeCookies.contains("sellerId")
                        || safeCookies.contains("JSESSIONID")
                        || safeCookies.contains("fk-csrf")
                        || safeCookies.length() > 80;
        return (onAuthedRoute && !onLoginRoute && safeCookies.length() > 12)
                || (hasAuthCookies && !onLoginRoute && lowerUrl.contains("seller.flipkart.com") && lowerUrl.length() > 30);
    }

    private JSObject buildSessionPayload(boolean connected, String reason) {
        CookieManager cm = CookieManager.getInstance();
        cm.flush();
        String cookies = cm.getCookie(FLIPKART_ORIGIN);
        if (cookies == null) cookies = "";
        String csrf = !detectedCsrfToken.isEmpty() ? detectedCsrfToken : extractCsrfFromCookies(cookies);
        int cookieCount = cookies.isEmpty() ? 0 : cookies.split(";").length;

        JSObject res = new JSObject();
        res.put("connected", connected || (cookieCount >= 2 && hasAuthenticatedFlipkartSession(lastVisitedUrl, cookies)));
        res.put("cookies", cookies);
        res.put("cookieCount", cookieCount);
        res.put("csrfToken", csrf);
        res.put("storeName", detectedStoreName);
        res.put("currentUrl", lastVisitedUrl);
        res.put("reason", reason);
        res.put("desktopMode", desktopModeEnabled);
        res.put("capturedAt", System.currentTimeMillis());
        return res;
    }

    private void stopPolling() {
        if (loginPoller != null) {
            mainHandler.removeCallbacks(loginPoller);
            loginPoller = null;
        }
    }

    private void closeDialogAndSync(boolean connected, String reason) {
        stopPolling();
        if (pendingFilePathCallback != null) {
            try {
                pendingFilePathCallback.onReceiveValue(null);
            } catch (Exception ignored) {
            }
            pendingFilePathCallback = null;
        }
        if (fileChooserLauncher != null) {
            try {
                fileChooserLauncher.unregister();
            } catch (Exception ignored) {
            }
            fileChooserLauncher = null;
        }
        JSObject payload = buildSessionPayload(connected, reason);
        notifyListeners("sessionCaptured", payload);

        if (portalDialog != null) {
            try {
                if (portalWebView != null) {
                    portalWebView.stopLoading();
                    portalWebView.destroy();
                    portalWebView = null;
                }
                portalDialog.dismiss();
            } catch (Exception ignored) {
            }
            portalDialog = null;
        }
    }

    private void injectDesktopViewportAndTelemetry(WebView view) {
        if (view == null) return;
        String enforceDesktopJs = desktopModeEnabled
                ? "var vp=document.querySelector('meta[name=\"viewport\"]');" +
                  "if(!vp){vp=document.createElement('meta');vp.name='viewport';document.head&&document.head.appendChild(vp);}" +
                  "if(vp){vp.setAttribute('content','width=1280, initial-scale=0.35, minimum-scale=0.25, maximum-scale=3.0, user-scalable=yes');}"
                : "";

        String detectJs =
                "(function(){" +
                "try{" +
                enforceDesktopJs +
                "  var u = window.location.href || '';" +
                "  var c = document.cookie || '';" +
                "  var csrf = '';" +
                "  var m = document.querySelector('meta[name*=\"csrf\" i]');" +
                "  if(m && m.content) csrf = m.content;" +
                "  if(!csrf){" +
                "    var lsKeys = ['csrfToken','_csrf','fk-csrf','x-csrf-token','seller_csrf'];" +
                "    for(var i=0;i<lsKeys.length;i++){" +
                "      var v = window.localStorage.getItem(lsKeys[i]) || window.sessionStorage.getItem(lsKeys[i]);" +
                "      if(v){ csrf = v; break; }" +
                "    }" +
                "  }" +
                "  var store = '';" +
                "  var sels = ['[data-testid*=\"seller\" i]','[class*=\"sellerName\" i]','[class*=\"store-name\" i]','[class*=\"display-name\" i]','header [class*=\"name\" i]'];" +
                "  for(var j=0;j<sels.length;j++){" +
                "    var el = document.querySelector(sels[j]);" +
                "    if(el && el.textContent && el.textContent.trim().length >= 2 && el.textContent.trim().length <= 42){" +
                "      store = el.textContent.trim(); break;" +
                "    }" +
                "  }" +
                "  if(window.FlipkartPortalBridge){" +
                "    window.FlipkartPortalBridge.onPageTelemetry(u, c, csrf, store);" +
                "  }" +
                "}catch(e){}" +
                "})();";
        view.evaluateJavascript(detectJs, null);
    }

    private void updateAutoAttachToggleUi(Activity activity) {
        if (pipelineAutoAttachBtn == null || activity == null) return;
        pipelineAutoAttachBtn.setText(autoAttachReadyBulkFile ? "Auto-Attach: ON" : "Auto-Attach: OFF");
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(Color.parseColor(autoAttachReadyBulkFile ? "#047857" : "#334155"));
        bg.setCornerRadius(dp(activity, 7));
        bg.setStroke(dp(activity, 1), Color.parseColor(autoAttachReadyBulkFile ? "#6EE7B7" : "#64748B"));
        pipelineAutoAttachBtn.setBackground(bg);
        pipelineAutoAttachBtn.setTextColor(Color.WHITE);
    }

    private void showPipelineBanner(String message, String tone) {
        mainHandler.post(() -> {
            if (pipelineBannerRow == null || pipelineBannerText == null) return;
            pipelineBannerRow.setVisibility(View.VISIBLE);
            pipelineBannerText.setText(message);
            if ("ready".equalsIgnoreCase(tone)) {
                pipelineBannerRow.setBackgroundColor(Color.parseColor("#065F46"));
                pipelineBannerText.setTextColor(Color.parseColor("#ECFDF5"));
            } else if ("filling".equalsIgnoreCase(tone)) {
                pipelineBannerRow.setBackgroundColor(Color.parseColor("#92400E"));
                pipelineBannerText.setTextColor(Color.parseColor("#FEF3C7"));
            } else {
                pipelineBannerRow.setBackgroundColor(Color.parseColor("#1E3A8A"));
                pipelineBannerText.setTextColor(Color.parseColor("#DBEAFE"));
            }
        });
    }

    private void notifyTemplateCapturedToApp(String path, String originalName, String base64, int byteLength) {
        String fillingBanner = "Template Captured! Auto-Filling " + expectedBulkRowCount + " Rows & Image URLs...";
        showPipelineBanner(fillingBanner, "filling");

        JSObject payload = new JSObject();
        payload.put("path", path);
        payload.put("fileName", originalName != null ? originalName : CAPTURED_TEMPLATE_FILENAME);
        payload.put("base64", base64 != null ? base64 : "");
        payload.put("byteLength", byteLength);
        notifyListeners("flipkartTemplateDownloaded", payload);

        // Also dispatch standard CustomEvent('flipkartTemplateDownloaded') directly into the Capacitor WebView
        mainHandler.post(() -> {
            try {
                if (getBridge() != null && getBridge().getWebView() != null) {
                    JSONObject detail = new JSONObject();
                    detail.put("path", path);
                    detail.put("fileName", originalName != null ? originalName : CAPTURED_TEMPLATE_FILENAME);
                    detail.put("base64", base64 != null ? base64 : "");
                    detail.put("byteLength", byteLength);
                    String js = "window.dispatchEvent(new CustomEvent('flipkartTemplateDownloaded', { detail: "
                            + detail.toString() + " }));";
                    getBridge().getWebView().evaluateJavascript(js, null);
                }
            } catch (Exception ignored) {
            }
        });
    }

    private void injectBulkJumpAndBlobHook(WebView view) {
        if (view == null) return;
        String bulkJumpPart = autoSelectBulkTab
                ? "if(!window.__alBulkTabSelectedOnce){" +
                  "  var href=(window.location.href||'').toLowerCase();" +
                  "  var clickBulk=function(){" +
                  "    var nodes=Array.from(document.querySelectorAll('button,a,[role=\"button\"],[role=\"tab\"],div,span,li'));" +
                  "    for(var i=0;i<nodes.length;i++){" +
                  "      var el=nodes[i]; if(!el||el.children.length>3) continue;" +
                  "      var t=(el.textContent||'').replace(/\\s+/g,' ').trim().toLowerCase();" +
                  "      if(t==='add bulk listings'||t==='add listings in bulk'||t==='bulk listings'||t==='add multiple listings'){" +
                  "        var target=el.closest('button,a,[role=\"button\"],[role=\"tab\"]')||el;" +
                  "        window.__alBulkTabSelectedOnce=true; target.click(); return true;" +
                  "      }" +
                  "    }" +
                  "    return false;" +
                  "  };" +
                  "  if(!clickBulk() && href.indexOf('listings-management')!==-1){" +
                  "    var addBtn=Array.from(document.querySelectorAll('button,a')).find(function(b){" +
                  "      var t=(b.textContent||'').replace(/\\s+/g,' ').trim().toLowerCase();" +
                  "      return t==='add new listing'||t==='add listing'||t==='add listings';" +
                  "    });" +
                  "    if(addBtn){ addBtn.click(); setTimeout(clickBulk, 700); }" +
                  "  }" +
                  "}"
                : "";

        // Lightweight blob: download hook so client-side Blob Excel templates from Flipkart are also captured seamlessly
        String blobHookJs =
                "(function(){try{" +
                bulkJumpPart +
                "if(window.__alBlobDownloadHookInstalled) return;" +
                "window.__alBlobDownloadHookInstalled = true;" +
                "var origClick = HTMLAnchorElement.prototype.click;" +
                "HTMLAnchorElement.prototype.click = function(){" +
                "  try{" +
                "    var href = this.getAttribute('href') || this.href || '';" +
                "    var dl = this.getAttribute('download') || 'flipkart_blank_template.xlsx';" +
                "    if(href.indexOf('blob:')===0 && /\\.(xlsx|xls|csv)$/i.test(dl)){" +
                "      fetch(href).then(function(r){return r.blob();}).then(function(b){" +
                "        var fr=new FileReader();" +
                "        fr.onloadend=function(){" +
                "          var res=String(fr.result||''); var idx=res.indexOf(',');" +
                "          if(idx>0 && window.FlipkartPortalBridge && window.FlipkartPortalBridge.onBlobTemplateCaptured){" +
                "            window.FlipkartPortalBridge.onBlobTemplateCaptured(res.slice(idx+1), dl);" +
                "          }" +
                "        };" +
                "        fr.readAsDataURL(b);" +
                "      }).catch(function(){});" +
                "    }" +
                "  }catch(e){}" +
                "  return origClick.apply(this, arguments);" +
                "};" +
                "}catch(e){}})();";
        view.evaluateJavascript(blobHookJs, null);
    }

    // Auto-clicker intentionally disabled: keep Flipkart Seller Hub WebView 100% responsive for direct 1-Click Bulk .xlsx upload
    private void injectAutoFillPayloadWithObserver(WebView view, String payloadJson) {
        // No synthetic form auto-clicker
    }

    private class PortalJsBridge {
        @JavascriptInterface
        public void onPageTelemetry(String url, String docCookies, String csrf, String store) {
            mainHandler.post(() -> {
                if (url != null && !url.isEmpty()) lastVisitedUrl = url;
                if (csrf != null && !csrf.isEmpty()) detectedCsrfToken = csrf;
                if (store != null && !store.isEmpty()) detectedStoreName = store;

                CookieManager cm = CookieManager.getInstance();
                cm.flush();
                String nativeCookies = cm.getCookie(FLIPKART_ORIGIN);
                String combinedCookies = (nativeCookies != null ? nativeCookies : "") + "; " + (docCookies != null ? docCookies : "");
                if (detectedCsrfToken.isEmpty()) {
                    detectedCsrfToken = extractCsrfFromCookies(combinedCookies);
                }

                if (statusLabel != null && hasAuthenticatedFlipkartSession(lastVisitedUrl, combinedCookies)) {
                    statusLabel.setText("Flipkart Seller Hub · Ready for Upload");
                    statusLabel.setTextColor(Color.parseColor("#6EE7B7"));
                }
            });
        }

        @JavascriptInterface
        public void onAutoFillStep(String stepText) {
            mainHandler.post(() -> {
                if (stepText == null || stepText.isEmpty()) return;
                if (statusLabel != null) {
                    statusLabel.setText(stepText);
                    statusLabel.setTextColor(Color.parseColor("#A7F3D0"));
                }
                if (autoFillPill != null) {
                    autoFillPill.setVisibility(View.VISIBLE);
                    autoFillPill.setText(stepText);
                }
                JSObject evt = new JSObject();
                evt.put("stepText", stepText);
                notifyListeners("autoFillStep", evt);
            });
        }

        @JavascriptInterface
        public void onAutoFillProgress(int filledFields, int attachedImages, String sku, String tabSummary, int repairedCells, boolean sentToQc) {
            mainHandler.post(() -> {
                boolean realQcConfirmed = sentToQc && (filledFields > 0 || attachedImages > 0);
                String summaryMsg = (realQcConfirmed ? "Sent to QC ✅ · " : "Form Filled · ")
                        + filledFields + " fields, " + attachedImages + " imgs"
                        + (repairedCells > 0 ? (" · Repaired " + repairedCells + " cells") : "");
                if (statusLabel != null) {
                    statusLabel.setText(summaryMsg);
                    statusLabel.setTextColor(Color.parseColor(realQcConfirmed ? "#6EE7B7" : "#93C5FD"));
                }
                if (autoFillPill != null) {
                    autoFillPill.setVisibility(View.VISIBLE);
                    autoFillPill.setText(summaryMsg + (tabSummary != null && !tabSummary.isEmpty() ? (" | " + tabSummary) : ""));
                }
                JSObject evt = new JSObject();
                evt.put("filledFields", filledFields);
                evt.put("attachedImages", attachedImages);
                evt.put("sku", sku);
                evt.put("tabSummary", tabSummary != null ? tabSummary : "");
                evt.put("repairedCells", repairedCells);
                evt.put("sentToQc", realQcConfirmed);
                notifyListeners("autoFillProgress", evt);
            });
        }

        @JavascriptInterface
        public void onGatedBrandAlert(String brandName, String message) {
            mainHandler.post(() -> {
                autopilotPaused = true;
                Activity activity = getActivity();
                if (activity != null) updatePausePillStyle(activity);
                syncPauseStateToWebView();
                String alertText = "⚠ Gated Brand: " + (brandName != null ? brandName : "") + " — Paused";
                if (statusLabel != null) {
                    statusLabel.setText(alertText);
                    statusLabel.setTextColor(Color.parseColor("#FCA5A5"));
                }
                if (autoFillPill != null) {
                    autoFillPill.setVisibility(View.VISIBLE);
                    autoFillPill.setText(alertText);
                }
                JSObject evt = new JSObject();
                evt.put("brandName", brandName != null ? brandName : "");
                evt.put("message", message != null ? message : alertText);
                notifyListeners("gatedBrandAlert", evt);
            });
        }

        @JavascriptInterface
        public void onAutoFillProgress(int filledFields, int attachedImages, String sku) {
            onAutoFillProgress(filledFields, attachedImages, sku, "", 0, false);
        }

        @JavascriptInterface
        public void onBlobTemplateCaptured(String base64, String fileName) {
            if (base64 == null || base64.isEmpty()) return;
            Context ctx = getContext();
            if (ctx == null) return;
            new Thread(() -> {
                try {
                    byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
                    if (bytes.length == 0) return;
                    File cacheFile = new File(ctx.getCacheDir(), CAPTURED_TEMPLATE_FILENAME);
                    try (FileOutputStream fos = new FileOutputStream(cacheFile)) {
                        fos.write(bytes);
                        fos.flush();
                    }
                    notifyTemplateCapturedToApp(cacheFile.getAbsolutePath(), fileName, base64, bytes.length);
                } catch (Exception ignored) {
                }
            }).start();
        }
    }

    @PluginMethod
    public void openPortalWebView(PluginCall call) {
        final String targetUrl = call.getString("url", FLIPKART_ORIGIN);
        final String mode = call.getString("mode", "login");
        final String autoFillPayload = call.getString("autoFillPayloadJson", "");
        final String autoFillScript = call.getString("autoFillScript", "");
        final int listingIndex = call.getInt("listingIndex", 1);
        final int totalListings = call.getInt("totalListings", 1);
        final String storeHint = call.getString("storeHint", "");
        final boolean requestDesktop = call.getBoolean("desktopMode", true);
        final boolean requestAutoSelectBulk = call.getBoolean("autoSelectBulkTab", false);
        final int requestRowCount = call.getInt("expectedRowCount", 5);
        final boolean requestAutoAttach = call.getBoolean("autoAttachEnabled", autoAttachReadyBulkFile);

        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity unavailable");
            return;
        }

        mainHandler.post(() -> {
            if (portalDialog != null && portalDialog.isShowing()) {
                closeDialogAndSync(false, "reopening");
            }

            autoReturnTriggered = false;
            desktopModeEnabled = requestDesktop;
            autoSelectBulkTab = requestAutoSelectBulk;
            expectedBulkRowCount = Math.max(1, requestRowCount);
            autoAttachReadyBulkFile = requestAutoAttach;
            currentMode = mode;
            pendingAutoFillJson = autoFillPayload != null ? autoFillPayload : "";
            pendingAutoFillScript = autoFillScript != null ? autoFillScript : "";
            if (storeHint != null && !storeHint.isEmpty()) {
                detectedStoreName = storeHint;
            }
            lastVisitedUrl = targetUrl;

            portalDialog = new Dialog(activity, android.R.style.Theme_Black_NoTitleBar_Fullscreen);
            portalDialog.requestWindowFeature(Window.FEATURE_NO_TITLE);
            portalDialog.setCancelable(false);

            if (portalDialog.getWindow() != null) {
                portalDialog.getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
            }

            LinearLayout root = new LinearLayout(activity);
            root.setOrientation(LinearLayout.VERTICAL);
            root.setBackgroundColor(Color.parseColor("#020617"));
            root.setLayoutParams(new ViewGroup.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT
            ));

            // 1. Sticky High-Contrast Top Control Bar (Zero Navigation Trap)
            LinearLayout topBar = new LinearLayout(activity);
            topBar.setOrientation(LinearLayout.HORIZONTAL);
            topBar.setGravity(Gravity.CENTER_VERTICAL);
            topBar.setBackgroundColor(Color.parseColor("#0F172A"));
            int padH = dp(activity, 8);
            int padV = dp(activity, 7);
            topBar.setPadding(padH, padV, padH, padV);

            // Left: Prominent Green/Blue "← Back to App" Button
            Button backSaveBtn = new Button(activity);
            backSaveBtn.setText("← Back to App");
            backSaveBtn.setAllCaps(false);
            backSaveBtn.setTextColor(Color.WHITE);
            backSaveBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
            backSaveBtn.setTypeface(Typeface.DEFAULT_BOLD);
            GradientDrawable btnBg = new GradientDrawable(
                    GradientDrawable.Orientation.LEFT_RIGHT,
                    new int[]{Color.parseColor("#059669"), Color.parseColor("#2563EB")}
            );
            btnBg.setCornerRadius(dp(activity, 9));
            backSaveBtn.setBackground(btnBg);
            backSaveBtn.setPadding(dp(activity, 9), dp(activity, 5), dp(activity, 9), dp(activity, 5));
            backSaveBtn.setMinHeight(dp(activity, 34));
            backSaveBtn.setOnClickListener(v -> closeDialogAndSync(true, "manual_back_save"));

            // Center: Clean Seller Hub Title
            statusLabel = new TextView(activity);
            statusLabel.setText("Flipkart Seller Hub");
            statusLabel.setTextColor(Color.parseColor("#E2E8F0"));
            statusLabel.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
            statusLabel.setGravity(Gravity.CENTER);
            statusLabel.setMaxLines(1);
            LinearLayout.LayoutParams statusParams = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
            statusParams.setMargins(dp(activity, 4), 0, dp(activity, 4), 0);
            statusLabel.setLayoutParams(statusParams);

            // Desktop Mode: ON Toggle Badge (Always visible to prevent Flipkart mobile block!)
            desktopModeBtn = new Button(activity);
            desktopModeBtn.setAllCaps(false);
            desktopModeBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10);
            desktopModeBtn.setTypeface(Typeface.DEFAULT_BOLD);
            desktopModeBtn.setPadding(dp(activity, 7), dp(activity, 4), dp(activity, 7), dp(activity, 4));
            desktopModeBtn.setMinHeight(dp(activity, 34));
            LinearLayout.LayoutParams deskParams = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT, dp(activity, 34)
            );
            deskParams.setMargins(0, 0, dp(activity, 5), 0);
            desktopModeBtn.setLayoutParams(deskParams);
            updateDesktopBadgeStyle(activity);
            desktopModeBtn.setOnClickListener(v -> {
                desktopModeEnabled = !desktopModeEnabled;
                updateDesktopBadgeStyle(activity);
                if (portalWebView != null) {
                    applyViewportAndUserAgent(activity, portalWebView, desktopModeEnabled);
                    portalWebView.loadUrl(lastVisitedUrl);
                }
            });

            // Right: Reload & Close Buttons
            Button reloadBtn = new Button(activity);
            reloadBtn.setText("↻");
            reloadBtn.setTextColor(Color.WHITE);
            reloadBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
            GradientDrawable iconBg = new GradientDrawable();
            iconBg.setColor(Color.parseColor("#1E293B"));
            iconBg.setCornerRadius(dp(activity, 8));
            reloadBtn.setBackground(iconBg);
            LinearLayout.LayoutParams iconParams = new LinearLayout.LayoutParams(dp(activity, 34), dp(activity, 34));
            iconParams.setMargins(0, 0, dp(activity, 5), 0);
            reloadBtn.setLayoutParams(iconParams);
            reloadBtn.setOnClickListener(v -> {
                if (portalWebView != null) portalWebView.reload();
            });

            Button closeBtn = new Button(activity);
            closeBtn.setText("✕");
            closeBtn.setTextColor(Color.parseColor("#FDA4AF"));
            closeBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
            GradientDrawable closeBg = new GradientDrawable();
            closeBg.setColor(Color.parseColor("#4C0519"));
            closeBg.setCornerRadius(dp(activity, 8));
            closeBtn.setBackground(closeBg);
            closeBtn.setLayoutParams(new LinearLayout.LayoutParams(dp(activity, 34), dp(activity, 34)));
            closeBtn.setOnClickListener(v -> closeDialogAndSync(true, "manual_close"));

            topBar.addView(backSaveBtn);
            topBar.addView(statusLabel);
            topBar.addView(desktopModeBtn);
            topBar.addView(reloadBtn);
            topBar.addView(closeBtn);
            root.addView(topBar);

            // Slim Loading Bar
            loadingBar = new ProgressBar(activity, null, android.R.attr.progressBarStyleHorizontal);
            loadingBar.setIndeterminate(true);
            loadingBar.setLayoutParams(new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(activity, 3)));
            root.addView(loadingBar);

            // Compact Non-Blocking Top Pipeline Banner (shows Template Capture -> Auto-Fill -> Auto-Attach status + Toggle)
            pipelineBannerRow = new LinearLayout(activity);
            pipelineBannerRow.setOrientation(LinearLayout.HORIZONTAL);
            pipelineBannerRow.setGravity(Gravity.CENTER_VERTICAL);
            pipelineBannerRow.setPadding(dp(activity, 10), dp(activity, 6), dp(activity, 8), dp(activity, 6));
            pipelineBannerRow.setLayoutParams(new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
            ));

            pipelineBannerText = new TextView(activity);
            pipelineBannerText.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
            pipelineBannerText.setTypeface(Typeface.DEFAULT_BOLD);
            pipelineBannerText.setMaxLines(2);
            LinearLayout.LayoutParams bannerTxtParams = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
            bannerTxtParams.setMargins(0, 0, dp(activity, 6), 0);
            pipelineBannerText.setLayoutParams(bannerTxtParams);

            pipelineAutoAttachBtn = new Button(activity);
            pipelineAutoAttachBtn.setAllCaps(false);
            pipelineAutoAttachBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10);
            pipelineAutoAttachBtn.setTypeface(Typeface.DEFAULT_BOLD);
            pipelineAutoAttachBtn.setPadding(dp(activity, 8), dp(activity, 3), dp(activity, 8), dp(activity, 3));
            pipelineAutoAttachBtn.setMinHeight(dp(activity, 28));
            pipelineAutoAttachBtn.setLayoutParams(new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT, dp(activity, 28)
            ));
            updateAutoAttachToggleUi(activity);
            pipelineAutoAttachBtn.setOnClickListener(v -> {
                autoAttachReadyBulkFile = !autoAttachReadyBulkFile;
                updateAutoAttachToggleUi(activity);
                JSObject evt = new JSObject();
                evt.put("enabled", autoAttachReadyBulkFile);
                notifyListeners("autoAttachToggled", evt);
                Toast.makeText(
                        activity,
                        autoAttachReadyBulkFile
                                ? "Auto-Attach Ready Bulk File: ON"
                                : "Auto-Attach OFF (Manual File Picker)",
                        Toast.LENGTH_SHORT
                ).show();
            });

            pipelineBannerRow.addView(pipelineBannerText);
            pipelineBannerRow.addView(pipelineAutoAttachBtn);

            File preBuiltReadyFile = new File(activity.getCacheDir(), READY_BULK_FILENAME);
            if (preBuiltReadyFile.exists() && preBuiltReadyFile.length() > 0) {
                pipelineBannerRow.setVisibility(View.VISIBLE);
                pipelineBannerRow.setBackgroundColor(Color.parseColor("#065F46"));
                pipelineBannerText.setTextColor(Color.parseColor("#ECFDF5"));
                pipelineBannerText.setText("✅ " + expectedBulkRowCount + " Rows Ready! Download Template to Auto-Fill OR Tap 'Upload File' to Auto-Attach!");
            } else if (autoSelectBulkTab) {
                pipelineBannerRow.setVisibility(View.VISIBLE);
                pipelineBannerRow.setBackgroundColor(Color.parseColor("#1E3A8A"));
                pipelineBannerText.setTextColor(Color.parseColor("#DBEAFE"));
                pipelineBannerText.setText("1-Click Bulk Bridge Active · Tap 'Download Template' on Flipkart to Auto-Fill " + expectedBulkRowCount + " Rows!");
            } else {
                pipelineBannerRow.setVisibility(View.GONE);
            }
            root.addView(pipelineBannerRow);

            // Clean Full-Screen WebView Container (ZERO blocking Autopilot overlays!)
            FrameLayout webContainer = new FrameLayout(activity);
            webContainer.setLayoutParams(new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f
            ));

            portalWebView = new WebView(activity);
            portalWebView.setLayoutParams(new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT
            ));

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                portalWebView.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_YES);
            }

            applyViewportAndUserAgent(activity, portalWebView, desktopModeEnabled);

            CookieManager cm = CookieManager.getInstance();
            cm.setAcceptCookie(true);
            cm.setAcceptThirdPartyCookies(portalWebView, true);

            portalWebView.addJavascriptInterface(new PortalJsBridge(), "FlipkartPortalBridge");

            // Register native Android file chooser so tapping "Upload File" in Flipkart Seller Hub picks FLIPKART_BULK_READY.xlsx cleanly
            if (activity instanceof ComponentActivity) {
                ComponentActivity compActivity = (ComponentActivity) activity;
                fileChooserLauncher = compActivity.getActivityResultRegistry().register(
                        "fk_file_chooser_" + System.currentTimeMillis(),
                        new ActivityResultContracts.StartActivityForResult(),
                        result -> {
                            if (pendingFilePathCallback == null) return;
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
                            pendingFilePathCallback.onReceiveValue(uris);
                            pendingFilePathCallback = null;
                        }
                );
            }

            portalWebView.setWebChromeClient(new WebChromeClient() {
                @Override
                public void onProgressChanged(WebView view, int newProgress) {
                    if (loadingBar != null) {
                        loadingBar.setVisibility(newProgress < 100 ? View.VISIBLE : View.GONE);
                    }
                }

                @Override
                public boolean onShowFileChooser(
                        WebView webView,
                        ValueCallback<Uri[]> filePathCallback,
                        FileChooserParams fileChooserParams
                ) {
                    // 1-Click Auto-Attach: Pass FLIPKART_BULK_READY.xlsx directly without manual folder browsing!
                    File readyExcel = new File(activity.getCacheDir(), READY_BULK_FILENAME);
                    boolean isImageOnly = isImageOnlyFileChooser(fileChooserParams);
                    if (!isImageOnly && autoAttachReadyBulkFile && readyExcel.exists() && readyExcel.length() > 0) {
                        filePathCallback.onReceiveValue(new Uri[]{Uri.fromFile(readyExcel)});
                        showPipelineBanner(
                                "✅ Auto-Attached " + READY_BULK_FILENAME + " (" + expectedBulkRowCount + " Rows)! Review & Submit on Flipkart.",
                                "ready"
                        );
                        Toast.makeText(
                                activity,
                                "✅ Auto-Attached " + READY_BULK_FILENAME,
                                Toast.LENGTH_SHORT
                        ).show();
                        JSObject evt = new JSObject();
                        evt.put("fileName", READY_BULK_FILENAME);
                        evt.put("path", readyExcel.getAbsolutePath());
                        evt.put("rowCount", expectedBulkRowCount);
                        notifyListeners("bulkFileAutoAttached", evt);
                        return true;
                    }

                    if (pendingFilePathCallback != null) {
                        pendingFilePathCallback.onReceiveValue(null);
                    }
                    pendingFilePathCallback = filePathCallback;
                    if (fileChooserLauncher != null) {
                        try {
                            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                            intent.addCategory(Intent.CATEGORY_OPENABLE);
                            intent.setType("*/*");
                            intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{
                                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                                    "application/vnd.ms-excel",
                                    "text/csv",
                                    "image/*",
                                    "*/*"
                            });
                            fileChooserLauncher.launch(intent);
                            return true;
                        } catch (Exception e) {
                            pendingFilePathCallback = null;
                            return false;
                        }
                    }
                    pendingFilePathCallback = null;
                    return false;
                }
            });

            // Native DownloadListener: Silently capture Flipkart's blank .xls/.xlsx/.csv template into cache & trigger SheetJS auto-fill!
            portalWebView.setDownloadListener((url, userAgent, contentDisposition, mimetype, contentLength) -> {
                final String fileName = URLUtil.guessFileName(url, contentDisposition, mimetype);
                if (isFlipkartTemplateDownload(url, contentDisposition, mimetype)) {
                    showPipelineBanner("Template Captured! Auto-Filling " + expectedBulkRowCount + " Rows & Image URLs...", "filling");
                    final String cookies = CookieManager.getInstance().getCookie(url);
                    final String ua = desktopModeEnabled ? DESKTOP_CHROME_UA : (userAgent != null ? userAgent : DESKTOP_CHROME_UA);
                    new Thread(() -> {
                        HttpURLConnection conn = null;
                        try {
                            URL target = new URL(url);
                            conn = (HttpURLConnection) target.openConnection();
                            conn.setRequestMethod("GET");
                            conn.setConnectTimeout(15000);
                            conn.setReadTimeout(25000);
                            conn.setInstanceFollowRedirects(true);
                            conn.setRequestProperty("User-Agent", ua);
                            if (cookies != null && !cookies.isEmpty()) {
                                conn.setRequestProperty("Cookie", cookies);
                            }
                            conn.setRequestProperty("Referer", FLIPKART_ORIGIN + "/");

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
                                byte[] bytes = baos.toByteArray();
                                if (bytes.length > 0) {
                                    File cacheTemplate = new File(activity.getCacheDir(), CAPTURED_TEMPLATE_FILENAME);
                                    try (FileOutputStream fos = new FileOutputStream(cacheTemplate)) {
                                        fos.write(bytes);
                                        fos.flush();
                                    }
                                    String base64 = Base64.encodeToString(bytes, Base64.NO_WRAP);
                                    notifyTemplateCapturedToApp(cacheTemplate.getAbsolutePath(), fileName, base64, bytes.length);
                                    return;
                                }
                            }
                        } catch (Exception ignored) {
                        } finally {
                            if (conn != null) conn.disconnect();
                        }

                        // Fallback to Android DownloadManager if direct stream failed
                        mainHandler.post(() -> {
                            try {
                                DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url));
                                if (cookies != null && !cookies.isEmpty()) req.addRequestHeader("Cookie", cookies);
                                req.addRequestHeader("User-Agent", ua);
                                req.setTitle(fileName);
                                req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                                req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fileName);
                                DownloadManager dm = (DownloadManager) activity.getSystemService(Context.DOWNLOAD_SERVICE);
                                if (dm != null) dm.enqueue(req);
                            } catch (Exception ignored2) {
                            }
                        });
                    }).start();
                    return;
                }

                // Standard downloads (non-template files)
                try {
                    DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url));
                    String cookies = CookieManager.getInstance().getCookie(url);
                    if (cookies != null && !cookies.isEmpty()) {
                        req.addRequestHeader("Cookie", cookies);
                    }
                    req.addRequestHeader("User-Agent", desktopModeEnabled ? DESKTOP_CHROME_UA : userAgent);
                    req.setTitle(fileName);
                    req.setDescription("Downloading from Flipkart Seller Hub...");
                    req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                    req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fileName);
                    DownloadManager dm = (DownloadManager) activity.getSystemService(Context.DOWNLOAD_SERVICE);
                    if (dm != null) {
                        dm.enqueue(req);
                        Toast.makeText(activity, "Downloading " + fileName + " to Downloads...", Toast.LENGTH_SHORT).show();
                    }
                } catch (Exception ignored) {
                }
            });

            portalWebView.setWebViewClient(new WebViewClient() {
                @Override
                public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                    String nextUrl = request.getUrl() != null ? request.getUrl().toString() : "";
                    if (nextUrl.startsWith("http://") || nextUrl.startsWith("https://")) {
                        lastVisitedUrl = nextUrl;
                        return false;
                    }
                    return true;
                }

                @Override
                public void doUpdateVisitedHistory(WebView view, String url, boolean isReload) {
                    super.doUpdateVisitedHistory(view, url, isReload);
                    if (url != null) lastVisitedUrl = url;
                    injectDesktopViewportAndTelemetry(view);
                    injectBulkJumpAndBlobHook(view);
                }

                @Override
                public void onPageFinished(WebView view, String url) {
                    super.onPageFinished(view, url);
                    if (url != null) lastVisitedUrl = url;
                    if (loadingBar != null) loadingBar.setVisibility(View.GONE);
                    CookieManager.getInstance().flush();
                    injectDesktopViewportAndTelemetry(view);
                    injectBulkJumpAndBlobHook(view);
                }
            });

            webContainer.addView(portalWebView);
            root.addView(webContainer);
            portalDialog.setContentView(root);

            // Intercept Android Hardware Back Button (Zero Navigation Trap)
            portalDialog.setOnKeyListener((dialog, keyCode, event) -> {
                if (keyCode == KeyEvent.KEYCODE_BACK && event.getAction() == KeyEvent.ACTION_UP) {
                    if (portalWebView != null && portalWebView.canGoBack()) {
                        portalWebView.goBack();
                    } else {
                        closeDialogAndSync(true, "hardware_back_return");
                    }
                    return true;
                }
                return false;
            });

            portalDialog.show();
            portalWebView.loadUrl(targetUrl);

            JSObject ok = new JSObject();
            ok.put("opened", true);
            ok.put("mode", "browse");
            ok.put("desktopMode", desktopModeEnabled);
            call.resolve(ok);
        });
    }

    @PluginMethod
    public void getCapturedSession(PluginCall call) {
        JSObject res = buildSessionPayload(false, "session_query");
        call.resolve(res);
    }

    @PluginMethod
    public void verifySession(PluginCall call) {
        CookieManager cm = CookieManager.getInstance();
        cm.flush();
        final String cookies = cm.getCookie(FLIPKART_ORIGIN);
        if (cookies == null || cookies.trim().isEmpty()) {
            JSObject res = new JSObject();
            res.put("active", false);
            res.put("cookieCount", 0);
            res.put("reason", "No Flipkart Seller Hub cookies found — tap Login to authenticate.");
            call.resolve(res);
            return;
        }

        new Thread(() -> {
            HttpURLConnection conn = null;
            try {
                URL url = new URL(FLIPKART_ORIGIN + "/napi/seller/profile");
                conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod("GET");
                conn.setConnectTimeout(10000);
                conn.setReadTimeout(10000);
                conn.setInstanceFollowRedirects(false);
                conn.setRequestProperty("Cookie", cookies);
                conn.setRequestProperty("User-Agent", DESKTOP_CHROME_UA);
                conn.setRequestProperty("Accept", "application/json, text/plain, */*");

                int code = conn.getResponseCode();
                String csrf = extractCsrfFromCookies(cookies);
                boolean active = (code >= 200 && code < 300) || (code == 304);
                JSObject res = new JSObject();
                res.put("active", active || (cookies.split(";").length >= 3 && code != 401 && code != 403));
                res.put("statusCode", code);
                res.put("cookieCount", cookies.split(";").length);
                res.put("csrfToken", csrf);
                res.put("storeName", detectedStoreName);
                call.resolve(res);
            } catch (Exception e) {
                JSObject res = new JSObject();
                res.put("active", cookies.split(";").length >= 3);
                res.put("cookieCount", cookies.split(";").length);
                res.put("csrfToken", extractCsrfFromCookies(cookies));
                res.put("reason", e.getMessage());
                call.resolve(res);
            } finally {
                if (conn != null) conn.disconnect();
            }
        }).start();
    }

    @PluginMethod
    public void directPortalUpload(PluginCall call) {
        final String endpointUrl = call.getString("endpointUrl", FLIPKART_ORIGIN + "/napi/listing/create");
        final String listingJson = call.getString("listingJson", "{}");

        CookieManager cm = CookieManager.getInstance();
        cm.flush();
        final String cookies = cm.getCookie(FLIPKART_ORIGIN);
        final String csrf = !detectedCsrfToken.isEmpty() ? detectedCsrfToken : extractCsrfFromCookies(cookies);

        if (cookies == null || cookies.trim().isEmpty()) {
            JSObject res = new JSObject();
            res.put("ok", false);
            res.put("needsWebViewFallback", true);
            res.put("reason", "Session cookies missing — launching Desktop Embedded WebView Auto-Injector.");
            call.resolve(res);
            return;
        }

        new Thread(() -> {
            HttpURLConnection conn = null;
            try {
                URL url = new URL(endpointUrl);
                conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod("POST");
                conn.setDoOutput(true);
                conn.setConnectTimeout(12000);
                conn.setReadTimeout(15000);
                conn.setRequestProperty("Cookie", cookies);
                conn.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
                conn.setRequestProperty("Accept", "application/json, text/plain, */*");
                conn.setRequestProperty("Origin", FLIPKART_ORIGIN);
                conn.setRequestProperty("Referer", FLIPKART_ORIGIN + "/index.html#dashboard/listings-management");
                conn.setRequestProperty("User-Agent", DESKTOP_CHROME_UA);
                if (csrf != null && !csrf.isEmpty()) {
                    conn.setRequestProperty("X-CSRF-TOKEN", csrf);
                    conn.setRequestProperty("fk-csrf", csrf);
                }

                byte[] body = listingJson.getBytes(StandardCharsets.UTF_8);
                try (OutputStream os = conn.getOutputStream()) {
                    os.write(body);
                }

                int code = conn.getResponseCode();
                InputStream is = (code >= 200 && code < 300) ? conn.getInputStream() : conn.getErrorStream();
                StringBuilder sb = new StringBuilder();
                if (is != null) {
                    try (BufferedReader br = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) {
                        String line;
                        while ((line = br.readLine()) != null) sb.append(line);
                    }
                }

                JSObject res = new JSObject();
                boolean ok = code >= 200 && code < 300;
                res.put("ok", ok);
                res.put("statusCode", code);
                res.put("needsWebViewFallback", !ok);
                res.put("reason", ok ? "Direct session API upload succeeded" : ("Portal returned HTTP " + code + " — switching to Desktop WebView Auto-Injector"));
                res.put("body", sb.toString());
                call.resolve(res);
            } catch (Exception e) {
                JSObject res = new JSObject();
                res.put("ok", false);
                res.put("needsWebViewFallback", true);
                res.put("reason", "Direct API requires browser context (" + e.getMessage() + ") — switching to Desktop WebView Auto-Injector");
                call.resolve(res);
            } finally {
                if (conn != null) conn.disconnect();
            }
        }).start();
    }

    @PluginMethod
    public void getAccessibilityStatus(PluginCall call) {
        boolean connected = FlipkartAutopilotAccessibilityService.isServiceConnected();
        boolean enabled = connected || FlipkartAutopilotAccessibilityService.isAccessibilityEnabled(getContext());
        JSObject res = new JSObject();
        res.put("enabled", enabled);
        res.put("connected", connected);
        call.resolve(res);
    }

    @PluginMethod
    public void openAccessibilitySettings(PluginCall call) {
        try {
            Activity activity = getActivity();
            Intent intent = new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            if (activity != null) {
                activity.startActivity(intent);
            } else if (getContext() != null) {
                getContext().startActivity(intent);
            }
            JSObject res = new JSObject();
            res.put("opened", true);
            call.resolve(res);
        } catch (Exception e) {
            JSObject res = new JSObject();
            res.put("opened", false);
            res.put("reason", e.getMessage());
            call.resolve(res);
        }
    }

    @PluginMethod
    public void captureScreenNodes(PluginCall call) {
        FlipkartAutopilotAccessibilityService svc = FlipkartAutopilotAccessibilityService.getInstance();
        if (svc != null) {
            String nodesJson = svc.captureScreenNodesJson();
            JSObject res = new JSObject();
            res.put("source", "accessibility");
            res.put("nodesJson", nodesJson);
            res.put("currentUrl", lastVisitedUrl);
            call.resolve(res);
            return;
        }
        // Fallback: capture visible clickable/editable DOM nodes directly from the open embedded WebView
        mainHandler.post(() -> {
            if (portalWebView == null) {
                JSObject res = new JSObject();
                res.put("source", "none");
                res.put("nodesJson", "[]");
                res.put("currentUrl", lastVisitedUrl);
                call.resolve(res);
                return;
            }
            String snapJs =
                    "(function(){try{" +
                    "var list=[];" +
                    "var els=document.querySelectorAll('button,a,input,textarea,select,[role=\"button\"],[role=\"tab\"],li');" +
                    "for(var i=0;i<els.length&&list.length<80;i++){" +
                    "  var el=els[i];var r=el.getBoundingClientRect();" +
                    "  if(r.width<4||r.height<4||r.bottom<0||r.top>window.innerHeight) continue;" +
                    "  var txt=(el.innerText||el.value||el.placeholder||el.getAttribute('aria-label')||'').replace(/\\s+/g,' ').trim().slice(0,75);" +
                    "  var ed=(el.tagName==='INPUT'||el.tagName==='TEXTAREA'||el.tagName==='SELECT');" +
                    "  if(!txt&&!ed) continue;" +
                    "  list.push({text:txt,hint:el.placeholder||'',cls:el.tagName,clickable:!ed,editable:ed,bounds:[Math.round(r.left),Math.round(r.top),Math.round(r.right),Math.round(r.bottom)],cx:Math.round((r.left+r.right)/2),cy:Math.round((r.top+r.bottom)/2)});" +
                    "}" +
                    "return JSON.stringify(list);" +
                    "}catch(e){return '[]';}})();";
            portalWebView.evaluateJavascript(snapJs, val -> {
                String cleaned = "[]";
                if (val != null && val.length() >= 2 && val.startsWith("\"") && val.endsWith("\"")) {
                    cleaned = val.substring(1, val.length() - 1)
                            .replace("\\\"", "\"")
                            .replace("\\\\", "\\");
                }
                JSObject res = new JSObject();
                res.put("source", "webview_dom");
                res.put("nodesJson", cleaned);
                res.put("currentUrl", lastVisitedUrl);
                call.resolve(res);
            });
        });
    }

    @PluginMethod
    public void dispatchAutopilotAction(PluginCall call) {
        final String action = call.getString("action", "TAP");
        final String targetText = call.getString("targetText", "");
        final String inputValue = call.getString("inputValue", "");
        final float cx = call.getFloat("cx", 0f);
        final float cy = call.getFloat("cy", 0f);
        final boolean pressEnter = call.getBoolean("pressEnter", false);

        FlipkartAutopilotAccessibilityService svc = FlipkartAutopilotAccessibilityService.getInstance();
        if (svc != null) {
            boolean ok = false;
            if ("TAP".equalsIgnoreCase(action)) {
                ok = svc.performTapAt(cx, cy);
            } else if ("TYPE".equalsIgnoreCase(action)) {
                ok = svc.performTypeText(targetText, cx, cy, inputValue, pressEnter);
            } else if ("SCROLL".equalsIgnoreCase(action)) {
                ok = svc.performScrollGesture("up".equalsIgnoreCase(inputValue) ? "up" : "down");
            }
            JSObject res = new JSObject();
            res.put("ok", ok);
            res.put("executor", "accessibility_gesture");
            call.resolve(res);
            return;
        }

        // Embedded WebView fallback when Accessibility Service is not yet toggled ON
        mainHandler.post(() -> {
            if (portalWebView == null) {
                JSObject res = new JSObject();
                res.put("ok", false);
                res.put("executor", "none");
                call.resolve(res);
                return;
            }
            String safeVal = Base64.encodeToString(inputValue.getBytes(StandardCharsets.UTF_8), Base64.NO_WRAP);
            String js;
            if ("SCROLL".equalsIgnoreCase(action)) {
                js = "window.scrollBy(0, " + ("up".equalsIgnoreCase(inputValue) ? "-420" : "420") + ");";
            } else if ("TYPE".equalsIgnoreCase(action)) {
                js = "(function(){try{var el=document.elementFromPoint(" + cx + "," + cy + ");" +
                        "if(el){el.focus();var v=atob('" + safeVal + "');" +
                        "var p=el.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;" +
                        "var d=Object.getOwnPropertyDescriptor(p,'value');if(d&&d.set){d.set.call(el,v);}else{el.value=v;}" +
                        "el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));" +
                        (pressEnter ? "el.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',code:'Enter',keyCode:13,which:13,bubbles:true}));" : "") +
                        "}}catch(e){}})();";
            } else {
                js = "(function(){try{var el=document.elementFromPoint(" + cx + "," + cy + ");if(el){(el.closest('button,a,[role=\"button\"]')||el).click();}}catch(e){}})();";
            }
            portalWebView.evaluateJavascript(js, null);
            JSObject res = new JSObject();
            res.put("ok", true);
            res.put("executor", "webview_dom");
            call.resolve(res);
        });
    }

    @PluginMethod
    public void setAutopilotPaused(PluginCall call) {
        final boolean paused = call.getBoolean("paused", false);
        mainHandler.post(() -> {
            autopilotPaused = paused;
            Activity activity = getActivity();
            if (activity != null) updatePausePillStyle(activity);
            syncPauseStateToWebView();
            JSObject res = new JSObject();
            res.put("paused", autopilotPaused);
            call.resolve(res);
        });
    }

    @PluginMethod
    public void injectScriptIntoOpenWebView(PluginCall call) {
        final String script = call.getString("script", "");
        final String nextUrl = call.getString("navigateUrl", "");
        final String stepBanner = call.getString("stepBanner", "");
        mainHandler.post(() -> {
            if (portalWebView == null || portalDialog == null || !portalDialog.isShowing()) {
                JSObject res = new JSObject();
                res.put("injected", false);
                call.resolve(res);
                return;
            }
            pendingAutoFillScript = script != null ? script : "";
            if (stepBanner != null && !stepBanner.isEmpty() && autoFillPill != null) {
                autoFillPill.setVisibility(View.VISIBLE);
                autoFillPill.setText(stepBanner);
            }
            if (nextUrl != null && !nextUrl.isEmpty()) {
                portalWebView.loadUrl(nextUrl);
            } else if (!pendingAutoFillScript.isEmpty()) {
                portalWebView.evaluateJavascript("window.__alFiveTabEngineRunning = false;", null);
                portalWebView.evaluateJavascript(pendingAutoFillScript, null);
            }
            JSObject res = new JSObject();
            res.put("injected", true);
            call.resolve(res);
        });
    }

    @PluginMethod
    public void getDeviceThermalStatus(PluginCall call) {
        JSObject res = new JSObject();
        float tempC = 32.0f;
        int batteryPct = 100;
        boolean isCharging = false;
        int thermalCode = 0;
        String thermalName = "NONE";

        try {
            Context ctx = getContext();
            if (ctx != null) {
                Intent batteryIntent = ctx.registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
                if (batteryIntent != null) {
                    int rawTemp = batteryIntent.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, 320);
                    tempC = rawTemp / 10.0f;
                    int level = batteryIntent.getIntExtra(BatteryManager.EXTRA_LEVEL, -1);
                    int scale = batteryIntent.getIntExtra(BatteryManager.EXTRA_SCALE, 100);
                    if (level >= 0 && scale > 0) {
                        batteryPct = Math.round((level * 100f) / scale);
                    }
                    int status = batteryIntent.getIntExtra(BatteryManager.EXTRA_STATUS, -1);
                    isCharging = (status == BatteryManager.BATTERY_STATUS_CHARGING
                            || status == BatteryManager.BATTERY_STATUS_FULL);
                }

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
                    if (pm != null) {
                        thermalCode = pm.getCurrentThermalStatus();
                        switch (thermalCode) {
                            case PowerManager.THERMAL_STATUS_NONE:
                                thermalName = "NONE";
                                break;
                            case PowerManager.THERMAL_STATUS_LIGHT:
                                thermalName = "LIGHT";
                                break;
                            case PowerManager.THERMAL_STATUS_MODERATE:
                                thermalName = "MODERATE";
                                break;
                            case PowerManager.THERMAL_STATUS_SEVERE:
                                thermalName = "SEVERE";
                                break;
                            case PowerManager.THERMAL_STATUS_CRITICAL:
                            case PowerManager.THERMAL_STATUS_EMERGENCY:
                            case PowerManager.THERMAL_STATUS_SHUTDOWN:
                                thermalName = "CRITICAL";
                                break;
                            default:
                                thermalName = "NORMAL";
                                break;
                        }
                    }
                }
            }
        } catch (Exception ignored) {
        }

        boolean shouldCoolDown = (tempC > 41.0f) || (thermalCode >= 2); // >= THERMAL_STATUS_MODERATE
        String levelLabel = shouldCoolDown
                ? "hot"
                : (tempC >= 38.5f || thermalCode == 1)
                ? "warm"
                : (tempC <= 34.0f ? "cool" : "normal");

        res.put("tempC", Math.round(tempC * 10.0) / 10.0);
        res.put("batteryPct", batteryPct);
        res.put("isCharging", isCharging);
        res.put("thermalCode", thermalCode);
        res.put("thermalName", thermalName);
        res.put("status", levelLabel);
        res.put("shouldCoolDown", shouldCoolDown);
        call.resolve(res);
    }

    @PluginMethod
    public void saveFileToDownloads(PluginCall call) {
        final String fileName = call.getString("fileName", "FLIPKART_BULK_READY.xlsx");
        final String base64 = call.getString("base64", "");
        final String mimeType = call.getString(
                "mimeType",
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        );
        final boolean shareAfterSave = call.getBoolean("shareAfterSave", false);

        if (base64 == null || base64.isEmpty()) {
            JSObject res = new JSObject();
            res.put("saved", false);
            res.put("reason", "Empty file payload");
            call.resolve(res);
            return;
        }

        Context ctx = getContext();
        if (ctx == null) {
            JSObject res = new JSObject();
            res.put("saved", false);
            res.put("reason", "Context unavailable");
            call.resolve(res);
            return;
        }

        new Thread(() -> {
            try {
                byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
                Uri savedUri = null;
                String displayPath = "Downloads/" + fileName;

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.Downloads.DISPLAY_NAME, fileName);
                    values.put(MediaStore.Downloads.MIME_TYPE, mimeType);
                    values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                    savedUri = ctx.getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (savedUri != null) {
                        try (OutputStream os = ctx.getContentResolver().openOutputStream(savedUri)) {
                            if (os != null) {
                                os.write(bytes);
                                os.flush();
                            }
                        }
                    }
                } else {
                    File downloadsDir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
                    if (downloadsDir != null && !downloadsDir.exists()) {
                        downloadsDir.mkdirs();
                    }
                    File outFile = new File(downloadsDir, fileName);
                    try (FileOutputStream fos = new FileOutputStream(outFile)) {
                        fos.write(bytes);
                        fos.flush();
                    }
                    displayPath = outFile.getAbsolutePath();
                    savedUri = Uri.fromFile(outFile);
                }

                if (shareAfterSave && savedUri != null) {
                    final Uri shareTarget = savedUri;
                    mainHandler.post(() -> {
                        try {
                            Intent shareIntent = new Intent(Intent.ACTION_SEND);
                            shareIntent.setType(mimeType);
                            shareIntent.putExtra(Intent.EXTRA_STREAM, shareTarget);
                            shareIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                            Activity act = getActivity();
                            if (act != null) {
                                act.startActivity(Intent.createChooser(shareIntent, "Share " + fileName));
                            }
                        } catch (Exception ignored) {
                        }
                    });
                }

                JSObject res = new JSObject();
                res.put("saved", true);
                res.put("path", displayPath);
                call.resolve(res);
            } catch (Exception e) {
                JSObject res = new JSObject();
                res.put("saved", false);
                res.put("reason", e.getMessage());
                call.resolve(res);
            }
        }).start();
    }

    @PluginMethod
    public void saveReadyBulkExcelToCache(PluginCall call) {
        final String fileName = call.getString("fileName", READY_BULK_FILENAME);
        final String base64 = call.getString("base64", "");
        final int rowCount = call.getInt("rowCount", expectedBulkRowCount);
        final boolean saveBackupToDownloads = call.getBoolean("saveBackupToDownloads", true);
        final String bannerText = call.getString(
                "bannerText",
                "✅ " + rowCount + " Rows Auto-Filled! Tap 'Upload File' on Flipkart — File Will Auto-Attach!"
        );

        if (base64 == null || base64.isEmpty()) {
            JSObject res = new JSObject();
            res.put("saved", false);
            res.put("reason", "Empty Excel base64 payload");
            call.resolve(res);
            return;
        }
        Context ctx = getContext();
        if (ctx == null) {
            JSObject res = new JSObject();
            res.put("saved", false);
            res.put("reason", "Context unavailable");
            call.resolve(res);
            return;
        }

        expectedBulkRowCount = Math.max(1, rowCount);

        new Thread(() -> {
            try {
                byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
                File cacheFile = new File(ctx.getCacheDir(), READY_BULK_FILENAME);
                try (FileOutputStream fos = new FileOutputStream(cacheFile)) {
                    fos.write(bytes);
                    fos.flush();
                }

                String downloadsPath = "";
                if (saveBackupToDownloads) {
                    try {
                        String mime = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                            ContentValues values = new ContentValues();
                            values.put(MediaStore.Downloads.DISPLAY_NAME, fileName);
                            values.put(MediaStore.Downloads.MIME_TYPE, mime);
                            values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                            Uri uri = ctx.getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                            if (uri != null) {
                                try (OutputStream os = ctx.getContentResolver().openOutputStream(uri)) {
                                    if (os != null) {
                                        os.write(bytes);
                                        os.flush();
                                    }
                                }
                                downloadsPath = "Downloads/" + fileName;
                            }
                        } else {
                            File dlDir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
                            if (dlDir != null && !dlDir.exists()) dlDir.mkdirs();
                            File outFile = new File(dlDir, fileName);
                            try (FileOutputStream fos = new FileOutputStream(outFile)) {
                                fos.write(bytes);
                                fos.flush();
                            }
                            downloadsPath = outFile.getAbsolutePath();
                        }
                    } catch (Exception ignored) {
                    }
                }

                showPipelineBanner(bannerText, "ready");

                JSObject res = new JSObject();
                res.put("saved", true);
                res.put("cachePath", cacheFile.getAbsolutePath());
                res.put("downloadsPath", downloadsPath);
                res.put("sizeBytes", bytes.length);
                call.resolve(res);
            } catch (Exception e) {
                JSObject res = new JSObject();
                res.put("saved", false);
                res.put("reason", e.getMessage());
                call.resolve(res);
            }
        }).start();
    }

    @PluginMethod
    public void setAutoAttachBulkFile(PluginCall call) {
        final boolean enabled = call.getBoolean("enabled", true);
        autoAttachReadyBulkFile = enabled;
        mainHandler.post(() -> {
            Activity act = getActivity();
            if (act != null) updateAutoAttachToggleUi(act);
            JSObject res = new JSObject();
            res.put("enabled", autoAttachReadyBulkFile);
            call.resolve(res);
        });
    }

    @PluginMethod
    public void getReadyBulkCacheStatus(PluginCall call) {
        Context ctx = getContext();
        File readyFile = ctx != null ? new File(ctx.getCacheDir(), READY_BULK_FILENAME) : null;
        boolean exists = readyFile != null && readyFile.exists() && readyFile.length() > 0;
        JSObject res = new JSObject();
        res.put("exists", exists);
        res.put("path", readyFile != null ? readyFile.getAbsolutePath() : "");
        res.put("sizeBytes", exists ? readyFile.length() : 0);
        res.put("autoAttachEnabled", autoAttachReadyBulkFile);
        call.resolve(res);
    }

    @PluginMethod
    public void readCapturedTemplateFromCache(PluginCall call) {
        Context ctx = getContext();
        if (ctx == null) {
            JSObject res = new JSObject();
            res.put("exists", false);
            call.resolve(res);
            return;
        }
        new Thread(() -> {
            try {
                File cacheFile = new File(ctx.getCacheDir(), CAPTURED_TEMPLATE_FILENAME);
                if (!cacheFile.exists() || cacheFile.length() == 0) {
                    JSObject res = new JSObject();
                    res.put("exists", false);
                    call.resolve(res);
                    return;
                }
                ByteArrayOutputStream baos = new ByteArrayOutputStream();
                try (FileInputStream fis = new FileInputStream(cacheFile)) {
                    byte[] buf = new byte[8192];
                    int read;
                    while ((read = fis.read(buf)) != -1) {
                        baos.write(buf, 0, read);
                    }
                }
                byte[] bytes = baos.toByteArray();
                JSObject res = new JSObject();
                res.put("exists", true);
                res.put("path", cacheFile.getAbsolutePath());
                res.put("base64", Base64.encodeToString(bytes, Base64.NO_WRAP));
                res.put("byteLength", bytes.length);
                call.resolve(res);
            } catch (Exception e) {
                JSObject res = new JSObject();
                res.put("exists", false);
                res.put("reason", e.getMessage());
                call.resolve(res);
            }
        }).start();
    }

    @PluginMethod
    public void updatePipelineBanner(PluginCall call) {
        final String text = call.getString("text", "");
        final String tone = call.getString("tone", "info");
        if (text != null && !text.isEmpty()) {
            showPipelineBanner(text, tone);
        }
        JSObject res = new JSObject();
        res.put("updated", true);
        call.resolve(res);
    }

    @PluginMethod
    public void clearSession(PluginCall call) {
        mainHandler.post(() -> {
            detectedCsrfToken = "";
            detectedStoreName = "";
            CookieManager cm = CookieManager.getInstance();
            cm.removeAllCookies(value -> {
                cm.flush();
                JSObject res = new JSObject();
                res.put("cleared", true);
                call.resolve(res);
            });
        });
    }
}
