package com.autolister.pro.ai;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.GestureDescription;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ComponentName;
import android.content.Context;
import android.graphics.Path;
import android.graphics.Rect;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.text.TextUtils;
import android.util.DisplayMetrics;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import android.view.accessibility.AccessibilityWindowInfo;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * Flipkart Auto-Lister Pro Max — Native Android Accessibility Screen-Reader & Touch Gesture Autopilot.
 * Reads live AccessibilityNodeInfo hierarchies across WebView/Chrome/Seller Hub windows
 * and dispatches genuine human finger gestures (dispatchGesture) + text entry with clipboard paste fallback.
 */
public class FlipkartAutopilotAccessibilityService extends AccessibilityService {

    private static volatile FlipkartAutopilotAccessibilityService instance;
    private static final int MAX_CAPTURED_NODES = 160;

    public static FlipkartAutopilotAccessibilityService getInstance() {
        return instance;
    }

    public static boolean isServiceConnected() {
        return instance != null;
    }

    public static boolean isAccessibilityEnabled(Context context) {
        if (instance != null) return true;
        if (context == null) return false;
        try {
            int enabled = Settings.Secure.getInt(
                    context.getContentResolver(),
                    Settings.Secure.ACCESSIBILITY_ENABLED,
                    0
            );
            if (enabled != 1) return false;
            String enabledServices = Settings.Secure.getString(
                    context.getContentResolver(),
                    Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES
            );
            if (TextUtils.isEmpty(enabledServices)) return false;
            ComponentName expected = new ComponentName(context, FlipkartAutopilotAccessibilityService.class);
            String fullFlat = expected.flattenToString();
            String shortFlat = expected.flattenToShortString();
            for (String s : enabledServices.split(":")) {
                if (s.equalsIgnoreCase(fullFlat)
                        || s.equalsIgnoreCase(shortFlat)
                        || s.endsWith("/.FlipkartAutopilotAccessibilityService")
                        || s.contains("FlipkartAutopilotAccessibilityService")) {
                    return true;
                }
            }
        } catch (Exception ignored) {
        }
        return false;
    }

    @Override
    protected void onServiceConnected() {
        super.onServiceConnected();
        instance = this;
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        // On-demand live tree polling is triggered by the Read -> Decide -> Act -> Verify loop.
    }

    @Override
    public void onInterrupt() {
        // Gracefully yield when system interrupts accessibility feedback.
    }

    @Override
    public void onDestroy() {
        if (instance == this) {
            instance = null;
        }
        super.onDestroy();
    }

    private List<AccessibilityNodeInfo> getCandidateRoots() {
        List<AccessibilityNodeInfo> roots = new ArrayList<>();
        try {
            AccessibilityNodeInfo activeRoot = getRootInActiveWindow();
            if (activeRoot != null) {
                roots.add(activeRoot);
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                List<AccessibilityWindowInfo> windows = getWindows();
                if (windows != null) {
                    for (AccessibilityWindowInfo win : windows) {
                        if (win == null) continue;
                        if (win.getType() != AccessibilityWindowInfo.TYPE_APPLICATION) continue;
                        AccessibilityNodeInfo root = win.getRoot();
                        if (root != null && !roots.contains(root)) {
                            roots.add(root);
                        }
                    }
                }
            }
        } catch (Exception ignored) {
        }
        return roots;
    }

    /**
     * Captures visible interactive & labeled UI nodes with exact screen bounding boxes [l, t, r, b] and center (cx, cy).
     */
    public String captureScreenNodesJson() {
        JSONArray out = new JSONArray();
        List<AccessibilityNodeInfo> roots = getCandidateRoots();
        for (AccessibilityNodeInfo root : roots) {
            collectNodesRecursive(root, out, 0);
            if (out.length() >= MAX_CAPTURED_NODES) break;
        }
        return out.toString();
    }

    private void collectNodesRecursive(AccessibilityNodeInfo node, JSONArray out, int depth) {
        if (node == null || out.length() >= MAX_CAPTURED_NODES || depth > 28) return;
        try {
            if (node.isVisibleToUser()) {
                Rect rect = new Rect();
                node.getBoundsInScreen(rect);
                if (rect.width() > 4 && rect.height() > 4) {
                    String text = node.getText() != null ? node.getText().toString().trim() : "";
                    String desc = node.getContentDescription() != null ? node.getContentDescription().toString().trim() : "";
                    String hint = "";
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && node.getHintText() != null) {
                        hint = node.getHintText().toString().trim();
                    }
                    boolean clickable = node.isClickable();
                    boolean editable = node.isEditable();
                    boolean scrollable = node.isScrollable();

                    if (!text.isEmpty() || !desc.isEmpty() || !hint.isEmpty() || editable || clickable) {
                        JSONObject item = new JSONObject();
                        item.put("text", text.length() > 90 ? text.substring(0, 90) : text);
                        if (!desc.isEmpty()) {
                            item.put("desc", desc.length() > 90 ? desc.substring(0, 90) : desc);
                        }
                        if (!hint.isEmpty()) {
                            item.put("hint", hint.length() > 60 ? hint.substring(0, 60) : hint);
                        }
                        CharSequence clsSeq = node.getClassName();
                        String cls = clsSeq != null ? clsSeq.toString() : "";
                        int lastDot = cls.lastIndexOf('.');
                        item.put("cls", lastDot >= 0 ? cls.substring(lastDot + 1) : cls);
                        item.put("clickable", clickable);
                        item.put("editable", editable);
                        item.put("scrollable", scrollable);

                        JSONArray bounds = new JSONArray();
                        bounds.put(rect.left);
                        bounds.put(rect.top);
                        bounds.put(rect.right);
                        bounds.put(rect.bottom);
                        item.put("bounds", bounds);
                        item.put("cx", rect.centerX());
                        item.put("cy", rect.centerY());
                        out.put(item);
                    }
                }
            }

            int childCount = node.getChildCount();
            for (int i = 0; i < childCount && out.length() < MAX_CAPTURED_NODES; i++) {
                AccessibilityNodeInfo child = node.getChild(i);
                if (child != null) {
                    collectNodesRecursive(child, out, depth + 1);
                }
            }
        } catch (Exception ignored) {
        }
    }

    /**
     * Dispatches a genuine human finger tap gesture at exact screen coordinates (x, y).
     */
    public boolean performTapAt(float x, float y) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return false;
        if (x <= 0 || y <= 0) return false;
        try {
            Path path = new Path();
            path.moveTo(x, y);
            GestureDescription.StrokeDescription stroke = new GestureDescription.StrokeDescription(path, 0, 75);
            GestureDescription gesture = new GestureDescription.Builder().addStroke(stroke).build();
            return dispatchGesture(gesture, null, null);
        } catch (Exception e) {
            return false;
        }
    }

    /**
     * Dispatches a smooth human swipe gesture to scroll down or up across Seller Hub forms.
     */
    public boolean performScrollGesture(String direction) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return false;
        try {
            DisplayMetrics dm = getResources().getDisplayMetrics();
            float cx = dm.widthPixels * 0.5f;
            float startY = "up".equalsIgnoreCase(direction) ? dm.heightPixels * 0.32f : dm.heightPixels * 0.74f;
            float endY = "up".equalsIgnoreCase(direction) ? dm.heightPixels * 0.74f : dm.heightPixels * 0.28f;
            Path path = new Path();
            path.moveTo(cx, startY);
            path.lineTo(cx, endY);
            GestureDescription.StrokeDescription stroke = new GestureDescription.StrokeDescription(path, 0, 320);
            GestureDescription gesture = new GestureDescription.Builder().addStroke(stroke).build();
            return dispatchGesture(gesture, null, null);
        } catch (Exception e) {
            return false;
        }
    }

    private AccessibilityNodeInfo findEditableNode(AccessibilityNodeInfo node, String targetText, float cx, float cy, int depth) {
        if (node == null || depth > 28) return null;
        try {
            if (node.isVisibleToUser() && node.isEditable()) {
                Rect rect = new Rect();
                node.getBoundsInScreen(rect);
                if (cx > 0 && cy > 0 && rect.contains(Math.round(cx), Math.round(cy))) {
                    return node;
                }
                if (targetText != null && !targetText.trim().isEmpty()) {
                    String needle = targetText.trim().toLowerCase();
                    String txt = node.getText() != null ? node.getText().toString().toLowerCase() : "";
                    String desc = node.getContentDescription() != null ? node.getContentDescription().toString().toLowerCase() : "";
                    String hint = (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && node.getHintText() != null)
                            ? node.getHintText().toString().toLowerCase()
                            : "";
                    if (txt.contains(needle) || desc.contains(needle) || hint.contains(needle)) {
                        return node;
                    }
                }
            }
            int childCount = node.getChildCount();
            for (int i = 0; i < childCount; i++) {
                AccessibilityNodeInfo found = findEditableNode(node.getChild(i), targetText, cx, cy, depth + 1);
                if (found != null) return found;
            }
        } catch (Exception ignored) {
        }
        return null;
    }

    /**
     * Populates editable text inputs via ACTION_FOCUS + ACTION_SET_TEXT, with automatic
     * ClipboardManager + ACTION_PASTE fallback for React/WebView inputs that ignore ACTION_SET_TEXT,
     * and optional Enter / IME_ENTER dispatch for Flipkart keyword pills.
     */
    public boolean performTypeText(String targetText, float cx, float cy, String value, boolean pressEnter) {
        if (value == null) return false;
        AccessibilityNodeInfo target = null;
        for (AccessibilityNodeInfo root : getCandidateRoots()) {
            target = findEditableNode(root, targetText, cx, cy, 0);
            if (target != null) break;
        }

        // If we couldn't locate an editable node directly, tap the coordinates first to focus WebView input
        if (target == null && cx > 0 && cy > 0) {
            performTapAt(cx, cy);
            try {
                Thread.sleep(180);
            } catch (InterruptedException ignored) {
            }
            for (AccessibilityNodeInfo root : getCandidateRoots()) {
                AccessibilityNodeInfo focused = root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT);
                if (focused != null) {
                    target = focused;
                    break;
                }
            }
        }

        if (target == null) return false;

        try {
            target.performAction(AccessibilityNodeInfo.ACTION_FOCUS);
            target.performAction(AccessibilityNodeInfo.ACTION_CLICK);

            Bundle args = new Bundle();
            args.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, value);
            boolean setOk = target.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args);

            // Clipboard paste fallback for React/WebView controlled inputs that ignore ACTION_SET_TEXT
            if (!setOk) {
                ClipboardManager clipboard = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                if (clipboard != null) {
                    clipboard.setPrimaryClip(ClipData.newPlainText("AutoListerInput", value));
                    setOk = target.performAction(AccessibilityNodeInfo.ACTION_PASTE);
                }
            }

            if (pressEnter && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                target.performAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_IME_ENTER.getId());
            }
            return setOk;
        } catch (Exception e) {
            return false;
        }
    }
}
