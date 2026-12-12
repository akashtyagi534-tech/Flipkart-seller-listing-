package com.autolister.pro.ai;

import android.app.Activity;
import android.app.Dialog;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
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

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@CapacitorPlugin(name = "FlipkartPortal")
public class FlipkartPortalPlugin extends Plugin {

    private static final String FLIPKART_ORIGIN = "https://seller.flipkart.com";
    // Standard Windows Desktop Chrome 131 User-Agent to bypass Flipkart Seller Hub mobile block ("Request desktop site")
    private static final String DESKTOP_CHROME_UA =
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
    private static final String MOBILE_CHROME_UA =
            "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

    private Dialog portalDialog;
    private WebView portalWebView;
    private TextView statusLabel;
    private TextView autoFillPill;
    private Button pauseAutopilotBtn;
    private Button desktopModeBtn;
    private ProgressBar loadingBar;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private boolean autoReturnTriggered = false;
    private boolean desktopModeEnabled = true;
    private boolean autopilotPaused = false;
    private String currentMode = "login";
    private String pendingAutoFillJson = "";
    private String pendingAutoFillScript = "";
    private String detectedStoreName = "";
    private String detectedCsrfToken = "";
    private String lastVisitedUrl = FLIPKART_ORIGIN;
    private Runnable loginPoller;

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

    // Real Flipkart 5-Tab Form Automation Injector (executes full JS 5-Tab engine when provided, with observer fallback)
    private void injectAutoFillPayloadWithObserver(WebView view, String payloadJson) {
        if (view == null) return;
        if (pendingAutoFillScript != null && !pendingAutoFillScript.isEmpty()) {
            view.evaluateJavascript(pendingAutoFillScript, null);
            return;
        }
        if (payloadJson == null || payloadJson.isEmpty()) return;
        String encoded = Base64.encodeToString(payloadJson.getBytes(StandardCharsets.UTF_8), Base64.NO_WRAP);
        String js =
                "(function(){" +
                "if(window.__alAutoFillObserverActive){ return; }" +
                "window.__alAutoFillObserverActive = true;" +
                "try{" +
                "  var raw = atob('" + encoded + "');" +
                "  var bytes = new Uint8Array(raw.length);" +
                "  for(var i=0;i<raw.length;i++){ bytes[i] = raw.charCodeAt(i); }" +
                "  var d = JSON.parse(new TextDecoder('utf-8').decode(bytes));" +
                "  var setVal = function(selectors, val){" +
                "    if(val === undefined || val === null || val === '') return false;" +
                "    for(var s=0;s<selectors.length;s++){" +
                "      var el = document.querySelector(selectors[s]);" +
                "      if(el && !el.disabled && el.offsetParent !== null){" +
                "        var proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;" +
                "        var desc = Object.getOwnPropertyDescriptor(proto, 'value');" +
                "        if(desc && desc.set){ desc.set.call(el, String(val)); } else { el.value = String(val); }" +
                "        el.dispatchEvent(new Event('input', { bubbles: true }));" +
                "        el.dispatchEvent(new Event('change', { bubbles: true }));" +
                "        el.dispatchEvent(new Event('blur', { bubbles: true }));" +
                "        return true;" +
                "      }" +
                "    }" +
                "    return false;" +
                "  };" +
                "  var tryInject = function(){" +
                "    var filled = 0;" +
                "    if(setVal(['input[name*=\"sku\" i]','input[placeholder*=\"SKU\" i]','input[id*=\"sku\" i]'], d.sku)) filled++;" +
                "    if(setVal(['input[name*=\"title\" i]','input[placeholder*=\"Title\" i]','input[placeholder*=\"Product Name\" i]'], d.title)) filled++;" +
                "    if(setVal(['input[name*=\"brand\" i]','input[placeholder*=\"Brand\" i]'], d.brand)) filled++;" +
                "    if(setVal(['input[name*=\"mrp\" i]','input[placeholder*=\"MRP\" i]'], d.mrp)) filled++;" +
                "    if(setVal(['input[name*=\"selling\" i]','input[name*=\"price\" i]','input[placeholder*=\"Selling Price\" i]'], d.sellingPrice)) filled++;" +
                "    if(setVal(['input[name*=\"stock\" i]','input[name*=\"inventory\" i]','input[placeholder*=\"Stock\" i]'], d.stock)) filled++;" +
                "    if(setVal(['input[name*=\"hsn\" i]','input[placeholder*=\"HSN\" i]'], d.hsn)) filled++;" +
                "    if(setVal(['input[name*=\"gst\" i]','input[name*=\"tax\" i]'], d.gst)) filled++;" +
                "    if(setVal(['input[name*=\"weight\" i]'], d.weight)) filled++;" +
                "    if(setVal(['textarea[name*=\"desc\" i]','textarea[placeholder*=\"Description\" i]'], d.description)) filled++;" +
                "    if(setVal(['input[name*=\"keyword\" i]','textarea[name*=\"keyword\" i]'], d.keywords)) filled++;" +
                "    var imgCount = 0;" +
                "    var fileInputs = document.querySelectorAll('input[type=\"file\"]');" +
                "    if(Array.isArray(d.images) && d.images.length > 0 && fileInputs.length > 0 && typeof DataTransfer !== 'undefined'){" +
                "      var dt = new DataTransfer();" +
                "      for(var k=0;k<d.images.length;k++){" +
                "        var dataUrl = d.images[k];" +
                "        if(!dataUrl || dataUrl.indexOf(',') === -1) continue;" +
                "        var parts = dataUrl.split(',');" +
                "        var mimeMatch = parts[0].match(/:(.*?);/);" +
                "        var mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';" +
                "        var bin = atob(parts[1]);" +
                "        var arr = new Uint8Array(bin.length);" +
                "        for(var b=0;b<bin.length;b++){ arr[b] = bin.charCodeAt(b); }" +
                "        dt.items.add(new File([arr], 'flipkart-studio-' + (k+1) + '.jpg', { type: mime }));" +
                "        imgCount++;" +
                "      }" +
                "      fileInputs.forEach(function(fi){" +
                "        try{" +
                "          fi.files = dt.files;" +
                "          fi.dispatchEvent(new Event('change', { bubbles: true }));" +
                "          fi.dispatchEvent(new Event('input', { bubbles: true }));" +
                "        }catch(fe){}" +
                "      });" +
                "    }" +
                "    if(filled > 0 || imgCount > 0){" +
                "      if(window.FlipkartPortalBridge){ window.FlipkartPortalBridge.onAutoFillProgress(filled, imgCount, d.sku || ''); }" +
                "      return true;" +
                "    }" +
                "    return false;" +
                "  };" +
                "  if(tryInject()){ window.__alAutoFillObserverActive = false; return; }" +
                "  var obs = new MutationObserver(function(){" +
                "    if(tryInject()){ obs.disconnect(); window.__alAutoFillObserverActive = false; }" +
                "  });" +
                "  if(document.body){ obs.observe(document.body, { childList: true, subtree: true }); }" +
                "  setTimeout(function(){ try{ obs.disconnect(); }catch(e){} window.__alAutoFillObserverActive = false; }, 30000);" +
                "}catch(e){" +
                "  window.__alAutoFillObserverActive = false;" +
                "}" +
                "})();";
        view.evaluateJavascript(js, null);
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

                if ("login".equals(currentMode) && !autoReturnTriggered && hasAuthenticatedFlipkartSession(lastVisitedUrl, combinedCookies)) {
                    autoReturnTriggered = true;
                    if (statusLabel != null) {
                        statusLabel.setText("Flipkart Connected! Returning to Listing Studio...");
                        statusLabel.setTextColor(Color.parseColor("#6EE7B7"));
                    }
                    mainHandler.postDelayed(() -> closeDialogAndSync(true, "auto_login_detected"), 1500);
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
                String summaryMsg = (sentToQc ? "Sent to QC ✅ · " : "Validated Draft ✅ · ")
                        + filledFields + " fields, " + attachedImages + " imgs"
                        + (repairedCells > 0 ? (" · Repaired " + repairedCells + " cells") : "");
                if (statusLabel != null) {
                    statusLabel.setText(summaryMsg);
                    statusLabel.setTextColor(Color.parseColor("#6EE7B7"));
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
                evt.put("sentToQc", sentToQc);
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

            // Left: Prominent Green/Blue "← Back to App & Save Session" Button
            Button backSaveBtn = new Button(activity);
            backSaveBtn.setText("← Back & Save");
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

            // Center: Live Status Indicator
            statusLabel = new TextView(activity);
            statusLabel.setText(
                    "autofill".equals(mode)
                            ? ("Auto-Filling " + listingIndex + "/" + totalListings + "...")
                            : "Log in, then tap Back"
            );
            statusLabel.setTextColor(Color.parseColor("#E2E8F0"));
            statusLabel.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10);
            statusLabel.setGravity(Gravity.CENTER);
            statusLabel.setMaxLines(2);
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
            closeBtn.setOnClickListener(v -> closeDialogAndSync(false, "manual_close"));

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

            // WebView Container + Optional Floating Auto-Fill Progress Pill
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

            portalWebView.setWebChromeClient(new WebChromeClient() {
                @Override
                public void onProgressChanged(WebView view, int newProgress) {
                    if (loadingBar != null) {
                        loadingBar.setVisibility(newProgress < 100 ? View.VISIBLE : View.GONE);
                    }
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
                    if ("autofill".equals(currentMode) && (!pendingAutoFillScript.isEmpty() || !pendingAutoFillJson.isEmpty())) {
                        injectAutoFillPayloadWithObserver(view, pendingAutoFillJson);
                    }
                }

                @Override
                public void onPageFinished(WebView view, String url) {
                    super.onPageFinished(view, url);
                    if (url != null) lastVisitedUrl = url;
                    if (loadingBar != null) loadingBar.setVisibility(View.GONE);
                    CookieManager.getInstance().flush();
                    injectDesktopViewportAndTelemetry(view);

                    if ("autofill".equals(currentMode) && (!pendingAutoFillScript.isEmpty() || !pendingAutoFillJson.isEmpty())) {
                        mainHandler.postDelayed(() -> injectAutoFillPayloadWithObserver(view, pendingAutoFillJson), 600);
                    }
                }
            });

            webContainer.addView(portalWebView);

            // Floating Auto-Fill Progress + Emergency Pause Pill Container (Bottom-Left — zero header overlap)
            LinearLayout floatingOverlayRow = new LinearLayout(activity);
            floatingOverlayRow.setOrientation(LinearLayout.HORIZONTAL);
            floatingOverlayRow.setGravity(Gravity.CENTER_VERTICAL);
            FrameLayout.LayoutParams overlayRowParams = new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT
            );
            overlayRowParams.gravity = Gravity.BOTTOM | Gravity.START;
            overlayRowParams.leftMargin = dp(activity, 12);
            overlayRowParams.bottomMargin = dp(activity, 22);
            floatingOverlayRow.setLayoutParams(overlayRowParams);

            autoFillPill = new TextView(activity);
            autoFillPill.setText("Autopilot " + listingIndex + "/" + totalListings + "...");
            autoFillPill.setTextColor(Color.WHITE);
            autoFillPill.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
            autoFillPill.setTypeface(Typeface.DEFAULT_BOLD);
            GradientDrawable pillBg = new GradientDrawable();
            pillBg.setColor(Color.parseColor("#4F46E5"));
            pillBg.setCornerRadius(dp(activity, 20));
            pillBg.setStroke(dp(activity, 1), Color.parseColor("#A5B4FC"));
            autoFillPill.setBackground(pillBg);
            autoFillPill.setPadding(dp(activity, 12), dp(activity, 7), dp(activity, 12), dp(activity, 7));
            autoFillPill.setVisibility("autofill".equals(mode) ? View.VISIBLE : View.GONE);
            floatingOverlayRow.addView(autoFillPill);

            // Floating Emergency Stop / Pause Autopilot Pill
            autopilotPaused = false;
            pauseAutopilotBtn = new Button(activity);
            pauseAutopilotBtn.setAllCaps(false);
            pauseAutopilotBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
            pauseAutopilotBtn.setTypeface(Typeface.DEFAULT_BOLD);
            pauseAutopilotBtn.setPadding(dp(activity, 12), dp(activity, 5), dp(activity, 12), dp(activity, 5));
            pauseAutopilotBtn.setMinHeight(dp(activity, 32));
            LinearLayout.LayoutParams pauseParams = new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT, dp(activity, 32)
            );
            pauseParams.setMargins(dp(activity, 6), 0, 0, 0);
            pauseAutopilotBtn.setLayoutParams(pauseParams);
            updatePausePillStyle(activity);
            pauseAutopilotBtn.setVisibility("autofill".equals(mode) ? View.VISIBLE : View.GONE);
            pauseAutopilotBtn.setOnClickListener(v -> {
                autopilotPaused = !autopilotPaused;
                updatePausePillStyle(activity);
                syncPauseStateToWebView();
                if (statusLabel != null) {
                    statusLabel.setText(autopilotPaused ? "⏸ Autopilot Paused by User" : "▶ Autopilot Resumed...");
                    statusLabel.setTextColor(Color.parseColor(autopilotPaused ? "#FDE68A" : "#A7F3D0"));
                }
                JSObject evt = new JSObject();
                evt.put("paused", autopilotPaused);
                notifyListeners("autopilotPauseToggled", evt);
            });
            floatingOverlayRow.addView(pauseAutopilotBtn);

            webContainer.addView(floatingOverlayRow);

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

            // Continuous lightweight login & cookie monitor (every 1.5s)
            loginPoller = new Runnable() {
                @Override
                public void run() {
                    if (portalDialog != null && portalDialog.isShowing() && portalWebView != null && !autoReturnTriggered) {
                        injectDesktopViewportAndTelemetry(portalWebView);
                        mainHandler.postDelayed(this, 1500);
                    }
                }
            };
            mainHandler.postDelayed(loginPoller, 1800);

            JSObject ok = new JSObject();
            ok.put("opened", true);
            ok.put("mode", mode);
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
