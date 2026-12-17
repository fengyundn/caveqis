package xyz.caveqis.mobile;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ComponentName;
import android.content.Intent;
import android.content.ServiceConnection;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Insets;
import android.graphics.Rect;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.Message;
import android.os.Messenger;
import android.os.RemoteException;
import android.view.WindowInsets;
import android.view.View;
import android.view.inputmethod.InputMethodManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;

public final class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String START = "https://" + HOST + "/index.html";
    private static final int OPEN_DOCUMENT = 1;
    private static final int SAVE_DOCUMENT = 2;
    private static final int MAX_EXPORT = 16 * 1024 * 1024;
    private static final String CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
        + "font-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; "
        + "base-uri 'none'; frame-ancestors 'none'; form-action 'none'";
    private static final Map<String, String> LOCAL_HEADERS = new HashMap<>();
    static {
        LOCAL_HEADERS.put("Content-Security-Policy", CSP);
        LOCAL_HEADERS.put("X-Content-Type-Options", "nosniff");
    }

    private final Handler main = new Handler(Looper.getMainLooper());
    private final Messenger results = new Messenger(new Handler(Looper.getMainLooper(), this::receive));
    private WebView web;
    private Messenger engine;
    private boolean bound;
    private boolean foreground;
    private boolean handlingBack;
    private int pendingId;
    private String pendingRequest;
    private ValueCallback<Uri[]> fileChooser;
    private byte[] pendingExport;
    private int lastKeyboardInsetCss = -1;

    private final ServiceConnection connection = new ServiceConnection() {
        @Override public void onServiceConnected(ComponentName name, IBinder binder) {
            engine = new Messenger(binder);
            sendPending();
        }

        @Override public void onServiceDisconnected(ComponentName name) {
            engine = null;
            dispatchMcpResult(0, "{\"enabled\":false}");
            if (pendingId != 0) finishCalculation(CalculationService.failure(CalculationService.UNAVAILABLE));
        }
    };

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        FrameLayout root = new FrameLayout(this);
        web = new WebView(this);
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        if (Build.VERSION.SDK_INT >= 30) {
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                if (Build.VERSION.SDK_INT >= 35) {
                    // Pad ONLY for system bars & display cutout — never IME — so the WebView
                    // and full-screen canvases never squish or forcibly jump when the OS keyboard opens.
                    Insets safe = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                    view.setPadding(safe.left, safe.top, safe.right, safe.bottom);
                }
                int imeBottom = insets.getInsets(WindowInsets.Type.ime()).bottom;
                int navBottom = insets.getInsets(WindowInsets.Type.systemBars()).bottom;
                dispatchKeyboardInset(Math.max(0, imeBottom - navBottom));
                return Build.VERSION.SDK_INT >= 35 ? insets : view.onApplyWindowInsets(insets);
            });
        } else {
            root.getViewTreeObserver().addOnGlobalLayoutListener(() -> {
                Rect visible = new Rect();
                root.getWindowVisibleDisplayFrame(visible);
                int rootHeight = root.getRootView().getHeight();
                int diff = Math.max(0, rootHeight - visible.bottom);
                dispatchKeyboardInset(diff > rootHeight * 0.15 ? diff : 0);
            });
        }
        setContentView(root);
        applySystemTheme(getResources().getConfiguration());
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        web.getSettings().setBlockNetworkLoads(true);
        web.setWebViewClient(new LocalContent());
        web.setWebChromeClient(new DocumentChooser());
        web.addJavascriptInterface(new NativeBridge(), "CaveqisNative");
        if (BuildConfig.DEBUG) WebView.setWebContentsDebuggingEnabled(true);
        bound = bindService(new Intent(this, CalculationService.class), connection, BIND_AUTO_CREATE);
        web.loadUrl(START);
    }

    private void dispatchKeyboardInset(int rawPx) {
        if (web == null) return;
        float density = Math.max(1f, getResources().getDisplayMetrics().density);
        int cssPx = Math.max(0, Math.round(rawPx / density));
        if (cssPx == lastKeyboardInsetCss) return;
        lastKeyboardInsetCss = cssPx;
        web.evaluateJavascript("window.CaveqisMobileSheet?.setKeyboardInset?.(" + cssPx + ")", null);
    }

    private static boolean systemDark(Configuration configuration) {
        return (configuration.uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
    }

    private void applySystemTheme(Configuration configuration) {
        applyBarTheme(systemDark(configuration));
    }

    private void applyBarTheme(boolean dark) {
        int background = Color.parseColor(dark ? "#121622" : "#E7EEFF");
        if (web != null) web.setBackgroundColor(background);
        getWindow().getDecorView().setBackgroundColor(background);
        if (Build.VERSION.SDK_INT < 35) {
            getWindow().setStatusBarColor(background);
            getWindow().setNavigationBarColor(background);
        }
        if (Build.VERSION.SDK_INT >= 30) {
            int bars = android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                | android.view.WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            android.view.WindowInsetsController controller = getWindow().getInsetsController();
            if (controller != null) controller.setSystemBarsAppearance(dark ? 0 : bars, bars);
        } else {
            int bars = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            if (Build.VERSION.SDK_INT >= 26) bars |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            View decor = getWindow().getDecorView();
            decor.setSystemUiVisibility((decor.getSystemUiVisibility() & ~bars) | (dark ? 0 : bars));
        }
    }

    @Override public void onConfigurationChanged(Configuration configuration) {
        super.onConfigurationChanged(configuration);
        if (web == null) return;
        web.evaluateJavascript("window.dispatchEvent(new Event('caveqis-system-theme'))", null);
    }

    private static boolean isAllowedRepoUrl(String raw) {
        if (raw == null || raw.isEmpty()) return false;
        Uri uri = Uri.parse(raw);
        if (!"https".equalsIgnoreCase(uri.getScheme())
            || !"github.com".equalsIgnoreCase(uri.getHost())
            || uri.getUserInfo() != null
            || uri.getPort() != -1) {
            return false;
        }
        String path = uri.getPath();
        if (path == null || path.contains("\\")) return false;
        for (String segment : path.split("/")) {
            if ("..".equals(segment)) return false;
        }
        return "/fengyundn/caveqis".equals(path) || path.startsWith("/fengyundn/caveqis/");
    }

    private static boolean isLocal(Uri uri) {
        return "https".equals(uri.getScheme()) && HOST.equals(uri.getHost())
            && (uri.getPort() == -1 || uri.getPort() == 443);
    }

    private final class LocalContent extends WebViewClient {
        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            return !isLocal(request.getUrl()) || !"/index.html".equals(request.getUrl().getPath());
        }

        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            String path = uri.getPath();
            if (isLocal(uri) && "GET".equals(request.getMethod()) && path != null
                && (path.equals("/index.html") || path.startsWith("/static/"))
                && !path.contains("..") && !path.contains("\\")) {
                try {
                    String mime = mimeFor(path);
                    String charset = mime.startsWith("text/") || mime.equals("application/javascript") ? "UTF-8" : null;
                    return new WebResourceResponse(mime, charset, 200, "OK", LOCAL_HEADERS,
                        getAssets().open(path.substring(1)));
                } catch (IOException ignored) {
                    // Unknown paths never fall back to a network request.
                }
            }
            return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found",
                Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
        }
    }

    private static String mimeFor(String path) {
        if (path.endsWith(".html")) return "text/html";
        if (path.endsWith(".js")) return "application/javascript";
        if (path.endsWith(".css")) return "text/css";
        if (path.endsWith(".png")) return "image/png";
        if (path.endsWith(".svg")) return "image/svg+xml";
        if (path.endsWith(".woff2")) return "font/woff2";
        if (path.endsWith(".woff")) return "font/woff";
        if (path.endsWith(".ttf")) return "font/ttf";
        return "application/octet-stream";
    }

    private final class DocumentChooser extends WebChromeClient {
        @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                                     FileChooserParams params) {
            if (fileChooser != null) fileChooser.onReceiveValue(null);
            fileChooser = callback;
            try {
                startActivityForResult(params.createIntent(), OPEN_DOCUMENT);
            } catch (ActivityNotFoundException error) {
                fileChooser = null;
                callback.onReceiveValue(null);
                notifyFile("open-error");
            }
            return true;
        }
    }

    public final class NativeBridge {
        @JavascriptInterface public void calculate(int id, String payload) {
            main.post(() -> {
                if (pendingId != 0) {
                    dispatchResult(id, CalculationService.failure(CalculationService.BUSY));
                    return;
                }
                pendingId = id;
                pendingRequest = payload;
                main.postDelayed(() -> {
                    if (pendingId == id) finishCalculation(CalculationService.failure(CalculationService.UNAVAILABLE));
                }, 18_000);
                sendPending();
            });
        }

        @JavascriptInterface public void copyText(String value) {
            main.post(() -> getSystemService(ClipboardManager.class)
                .setPrimaryClip(ClipData.newPlainText("CAVEQIS", value)));
        }

        @JavascriptInterface public boolean isSystemDark() {
            return systemDark(getResources().getConfiguration());
        }

        @JavascriptInterface public void setTheme(boolean dark) {
            main.post(() -> applyBarTheme(dark));
        }

        @JavascriptInterface public void hideKeyboard() {
            main.post(() -> {
                if (web == null) return;
                InputMethodManager imm = getSystemService(InputMethodManager.class);
                if (imm != null) imm.hideSoftInputFromWindow(web.getWindowToken(), 0);
            });
        }

        @JavascriptInterface public void configureMcp(int id, boolean enabled) {
            main.post(() -> {
                if (enabled) {
                    if (Build.VERSION.SDK_INT >= 33
                        && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                        requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 1001);
                    }
                    Intent fg = new Intent(MainActivity.this, CalculationService.class);
                    fg.setAction(CalculationService.ACTION_START_MCP_FG);
                    try {
                        if (Build.VERSION.SDK_INT >= 26) startForegroundService(fg);
                        else startService(fg);
                    } catch (RuntimeException ignored) {
                        // Fall back to bound service execution if OS restricts background start.
                    }
                }
                sendMcpConfiguration(id, enabled);
            });
        }

        @JavascriptInterface public void openExternal(String url) {
            if (!isAllowedRepoUrl(url)) return;
            main.post(() -> {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
                } catch (ActivityNotFoundException ignored) {
                    // Ignore when no browser is available on the device.
                }
            });
        }

        @JavascriptInterface public void checkUpdate(int id) {
            checkUpdateWithOptions(id, false);
        }

        @JavascriptInterface public void checkUpdateWithOptions(int id, boolean includePrerelease) {
            new Thread(() -> {
                String payload = fetchLatestReleaseJson(includePrerelease);
                main.post(() -> dispatchUpdateResult(id, payload));
            }, "caveqis-update-check").start();
        }

        @JavascriptInterface public void saveFile(String name, String type, String encoded) {
            if (name == null || !name.matches("[^\\x00-\\x1f/\\\\]{1,180}")
                || ".".equals(name) || "..".equals(name)
                || encoded == null || encoded.length() > MAX_EXPORT
                || !(type.equals("image/png") || type.equals("application/json") || type.equals("text/csv"))) {
                main.post(() -> notifyFile("save-error"));
                return;
            }
            try {
                byte[] contents = android.util.Base64.decode(encoded, android.util.Base64.DEFAULT);
                main.post(() -> chooseExport(name, type, contents));
            } catch (IllegalArgumentException error) {
                main.post(() -> notifyFile("save-error"));
            }
        }
    }

    private void sendPending() {
        if (engine == null || pendingRequest == null) return;
        Message task = Message.obtain(null, CalculationService.CALCULATE);
        task.arg1 = pendingId;
        task.replyTo = results;
        Bundle body = new Bundle();
        body.putString(CalculationService.BODY, pendingRequest);
        task.setData(body);
        pendingRequest = null;
        try {
            engine.send(task);
        } catch (RemoteException error) {
            finishCalculation(CalculationService.failure(CalculationService.UNAVAILABLE));
        }
    }

    private boolean receive(Message reply) {
        if (reply.what == CalculationService.MCP_RESULT) {
            dispatchMcpResult(reply.arg1, reply.getData().getString(CalculationService.BODY));
            return true;
        }
        if (reply.what != CalculationService.RESULT) return false;
        if (reply.arg1 == pendingId) finishCalculation(reply.getData().getString(CalculationService.BODY));
        return true;
    }

    private void finishCalculation(String result) {
        int id = pendingId;
        pendingId = 0;
        pendingRequest = null;
        dispatchResult(id, result);
    }

    private void dispatchResult(int id, String result) {
        if (web != null) web.evaluateJavascript("window.CaveqisPlatform.receive(" + id + ", "
            + JSONObject.quote(result) + ")", null);
    }

    private void sendMcpConfiguration(int id, boolean enabled) {
        if (engine != null) {
            Message task = Message.obtain(null, CalculationService.CONFIGURE_MCP);
            task.arg1 = id;
            task.arg2 = enabled ? 1 : 0;
            task.replyTo = results;
            try {
                engine.send(task);
                return;
            } catch (RemoteException ignored) {
                // An unavailable engine cannot accept new MCP connections.
            }
        }
        dispatchMcpResult(id, enabled ? "{\"enabled\":false,\"error\":true}" : "{\"enabled\":false}");
    }

    private void dispatchMcpResult(int id, String result) {
        if (web != null) web.evaluateJavascript("window.CaveqisPlatform?.receiveMcp(" + id + ", "
            + JSONObject.quote(result) + ")", null);
    }

    private void dispatchUpdateResult(int id, String result) {
        if (web != null) web.evaluateJavascript("window.CaveqisPlatform?.receiveUpdate(" + id + ", "
            + JSONObject.quote(result) + ")", null);
    }

    private static int compareSemver(String a, String b) {
        String cleanA = a == null ? "" : a.trim().replaceFirst("^[vV]", "").split("\\+", 2)[0];
        String cleanB = b == null ? "" : b.trim().replaceFirst("^[vV]", "").split("\\+", 2)[0];
        int dashA = cleanA.indexOf('-');
        int dashB = cleanB.indexOf('-');
        String[] coreA = (dashA >= 0 ? cleanA.substring(0, dashA) : cleanA).split("\\.");
        String[] coreB = (dashB >= 0 ? cleanB.substring(0, dashB) : cleanB).split("\\.");
        int coreLen = Math.max(Math.max(coreA.length, coreB.length), 3);
        for (int i = 0; i < coreLen; i++) {
            int va = i < coreA.length ? parseIntSafe(coreA[i]) : 0;
            int vb = i < coreB.length ? parseIntSafe(coreB[i]) : 0;
            if (va != vb) return va > vb ? 1 : -1;
        }
        String preStrA = dashA >= 0 ? cleanA.substring(dashA + 1) : "";
        String preStrB = dashB >= 0 ? cleanB.substring(dashB + 1) : "";
        if (preStrA.isEmpty() && preStrB.isEmpty()) return 0;
        if (preStrA.isEmpty()) return 1;
        if (preStrB.isEmpty()) return -1;
        String[] preA = preStrA.split("\\.");
        String[] preB = preStrB.split("\\.");
        int preLen = Math.max(preA.length, preB.length);
        for (int i = 0; i < preLen; i++) {
            if (i >= preA.length) return -1;
            if (i >= preB.length) return 1;
            String la = preA[i];
            String rb = preB[i];
            if (la.equals(rb)) continue;
            boolean numA = la.matches("\\d+");
            boolean numB = rb.matches("\\d+");
            if (numA && numB) {
                int na = parseIntSafe(la);
                int nb = parseIntSafe(rb);
                if (na != nb) return na > nb ? 1 : -1;
            } else if (numA != numB) {
                return numA ? -1 : 1;
            } else {
                int cmp = la.compareTo(rb);
                if (cmp != 0) return cmp > 0 ? 1 : -1;
            }
        }
        return 0;
    }

    private static int parseIntSafe(String part) {
        if (part == null) return 0;
        String digits = part.replaceAll("[^0-9]", "");
        if (digits.isEmpty()) return 0;
        try { return Integer.parseInt(digits); } catch (NumberFormatException ignored) { return 0; }
    }

    private static String fetchLatestReleaseJson(boolean includePrerelease) {
        String apiPayload = fetchLatestReleaseFromApi(includePrerelease);
        if (apiPayload != null) return apiPayload;
        String redirectPayload = fetchLatestReleaseFromRedirect();
        return redirectPayload != null ? redirectPayload : "{\"ok\":false}";
    }

    private static String preferredAndroidAbi() {
        if (Build.SUPPORTED_ABIS != null) {
            for (String abi : Build.SUPPORTED_ABIS) {
                if ("arm64-v8a".equalsIgnoreCase(abi)) return "arm64-v8a";
                if ("x86_64".equalsIgnoreCase(abi)) return "x86_64";
            }
        }
        return "arm64-v8a";
    }

    private static String defaultAndroidDownloadUrl(String tag) {
        String ver = tag.replaceFirst("^[vV]", "");
        String abi = preferredAndroidAbi();
        String candidate = "https://github.com/fengyundn/caveqis/releases/download/"
            + Uri.encode(tag) + "/CAVEQIS-" + ver + "-android-" + abi + ".apk";
        return isAllowedRepoUrl(candidate) ? candidate : "";
    }

    private static String matchAndroidDownloadUrl(JSONObject release, String tag) {
        JSONArray assets = release.optJSONArray("assets");
        if (assets != null) {
            String abi = preferredAndroidAbi().toLowerCase(java.util.Locale.ROOT);
            String fallbackApk = null;
            for (int i = 0; i < assets.length(); i++) {
                JSONObject asset = assets.optJSONObject(i);
                if (asset == null) continue;
                String name = asset.optString("name", "").toLowerCase(java.util.Locale.ROOT);
                String url = asset.optString("browser_download_url", "");
                if (!name.endsWith(".apk") || !isAllowedRepoUrl(url)) continue;
                if (name.contains(abi)) return url;
                if (fallbackApk == null) fallbackApk = url;
            }
            if (fallbackApk != null) return fallbackApk;
        }
        return defaultAndroidDownloadUrl(tag);
    }

    private static String fetchLatestReleaseFromApi(boolean includePrerelease) {
        HttpURLConnection conn = null;
        try {
            String endpoint = includePrerelease
                ? "https://api.github.com/repos/fengyundn/caveqis/releases?per_page=10"
                : "https://api.github.com/repos/fengyundn/caveqis/releases/latest";
            URL url = new URL(endpoint);
            conn = (HttpURLConnection) url.openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(6000);
            conn.setReadTimeout(6000);
            conn.setRequestMethod("GET");
            conn.setRequestProperty("Accept", "application/vnd.github+json");
            conn.setRequestProperty("User-Agent", "CAVEQIS/" + BuildConfig.VERSION_NAME);
            if (conn.getResponseCode() != 200 || !"api.github.com".equalsIgnoreCase(conn.getURL().getHost())) {
                return null;
            }
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            try (InputStream in = conn.getInputStream()) {
                byte[] buffer = new byte[4096];
                int read;
                int total = 0;
                while ((read = in.read(buffer)) != -1 && total < 524288) {
                    out.write(buffer, 0, read);
                    total += read;
                }
            }
            String rawText = new String(out.toByteArray(), StandardCharsets.UTF_8);
            JSONObject release = null;
            if (includePrerelease) {
                JSONArray list = new JSONArray(rawText);
                String bestTag = "";
                for (int i = 0; i < list.length(); i++) {
                    JSONObject candidate = list.optJSONObject(i);
                    if (candidate == null || candidate.optBoolean("draft", false)) continue;
                    String candidateTag = candidate.optString("tag_name", "").trim();
                    if (candidateTag.isEmpty()) continue;
                    if (release == null || compareSemver(candidateTag, bestTag) > 0) {
                        release = candidate;
                        bestTag = candidateTag;
                    }
                }
            } else {
                release = new JSONObject(rawText);
            }
            if (release == null) return null;
            String tag = release.optString("tag_name", "").trim();
            if (tag.isEmpty()) return null;
            String htmlUrl = release.optString("html_url", "");
            if (!isAllowedRepoUrl(htmlUrl)) {
                htmlUrl = "https://github.com/fengyundn/caveqis/releases";
            }
            String body = release.optString("body", "");
            if (body.length() > 32768) body = body.substring(0, 32768);
            JSONObject result = new JSONObject();
            result.put("ok", true);
            result.put("currentVersion", BuildConfig.VERSION_NAME);
            result.put("latestVersion", tag.replaceFirst("^[vV]", ""));
            result.put("releaseTag", tag);
            result.put("releaseName", release.optString("name", tag));
            result.put("releaseUrl", htmlUrl);
            result.put("downloadUrl", matchAndroidDownloadUrl(release, tag));
            result.put("platform", "android");
            result.put("prerelease", release.optBoolean("prerelease", false));
            result.put("body", body);
            result.put("publishedAt", release.optString("published_at", ""));
            return result.toString();
        } catch (Exception ignored) {
            return null;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static String fetchLatestReleaseFromRedirect() {
        HttpURLConnection conn = null;
        try {
            URL url = new URL("https://github.com/fengyundn/caveqis/releases/latest");
            conn = (HttpURLConnection) url.openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(7000);
            conn.setReadTimeout(7000);
            conn.setRequestMethod("GET");
            conn.setRequestProperty("User-Agent", "CAVEQIS/" + BuildConfig.VERSION_NAME);
            int code = conn.getResponseCode();
            String location = conn.getHeaderField("Location");
            if ((code < 300 || code >= 400) || !isAllowedRepoUrl(location)) {
                return null;
            }
            String path = Uri.parse(location).getPath();
            if (path == null) return null;
            int idx = path.indexOf("/releases/tag/");
            if (idx < 0) return null;
            String tag = path.substring(idx + "/releases/tag/".length()).trim();
            int slash = tag.indexOf('/');
            if (slash >= 0) tag = tag.substring(0, slash);
            if (tag.isEmpty()) return null;
            JSONObject result = new JSONObject();
            result.put("ok", true);
            result.put("currentVersion", BuildConfig.VERSION_NAME);
            result.put("latestVersion", tag.replaceFirst("^[vV]", ""));
            result.put("releaseTag", tag);
            result.put("releaseName", tag);
            result.put("releaseUrl", location);
            result.put("downloadUrl", defaultAndroidDownloadUrl(tag));
            result.put("platform", "android");
            result.put("prerelease", tag.contains("-"));
            result.put("body", "");
            result.put("publishedAt", "");
            return result.toString();
        } catch (Exception ignored) {
            return null;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    @Override protected void onStart() {
        super.onStart();
        foreground = true;
    }

    @Override protected void onStop() {
        foreground = false;
        super.onStop();
    }

    private void chooseExport(String name, String type, byte[] contents) {
        if (pendingExport != null || web == null) return;
        pendingExport = contents;
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(type);
        intent.putExtra(Intent.EXTRA_TITLE, name);
        try {
            startActivityForResult(intent, SAVE_DOCUMENT);
        } catch (ActivityNotFoundException error) {
            pendingExport = null;
            notifyFile("save-error");
        }
    }

    private void notifyFile(String message) {
        if (web != null) web.evaluateJavascript("window.CaveqisPlatform.fileStatus("
            + JSONObject.quote(message) + ")", null);
    }

    @Override protected void onActivityResult(int request, int state, Intent data) {
        super.onActivityResult(request, state, data);
        if (request == OPEN_DOCUMENT && fileChooser != null) {
            ValueCallback<Uri[]> callback = fileChooser;
            fileChooser = null;
            callback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(state, data));
        } else if (request == SAVE_DOCUMENT) {
            byte[] export = pendingExport;
            pendingExport = null;
            if (state == RESULT_OK && data != null && data.getData() != null && export != null) {
                Uri uri = data.getData();
                new Thread(() -> {
                    try (OutputStream stream = getContentResolver().openOutputStream(uri)) {
                        if (stream == null) throw new IOException("No output stream");
                        stream.write(export);
                        main.post(() -> notifyFile("saved"));
                    } catch (IOException | SecurityException error) {
                        main.post(() -> notifyFile("save-error"));
                    }
                }, "caveqis-export").start();
            }
        }
    }

    @Override public void onBackPressed() {
        if (handlingBack) return;
        handlingBack = true;
        web.evaluateJavascript("window.CaveqisPlatform?.handleBack()", action -> {
            handlingBack = false;
            if (isFinishing() || !foreground || "\"handled\"".equals(action)) return;
            if ("\"quit\"".equals(action) || !moveTaskToBack(true)) finishAndRemoveTask();
        });
    }

    @Override protected void onDestroy() {
        if (isFinishing()) sendMcpConfiguration(0, false);
        if (bound) unbindService(connection);
        if (fileChooser != null) fileChooser.onReceiveValue(null);
        main.removeCallbacksAndMessages(null);
        web.destroy();
        web = null;
        super.onDestroy();
    }
}
