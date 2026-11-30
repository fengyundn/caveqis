"""Local / VPS WSGI app. Each calculation runs in a time-limited child process."""
from __future__ import annotations

import collections
import json
import multiprocessing as mp
import os
from pathlib import Path
import threading
import time

from flask import Flask, jsonify, request, send_from_directory
from calculation import compute_result

ROOT = Path(__file__).resolve().parent
DEV_PREVIEW = os.environ.get("CAVEQIS_DEV_PREVIEW") == "1"
app = Flask(__name__, static_folder="static", static_url_path="/static")
app.config["MAX_CONTENT_LENGTH"] = 24 * 1024
if os.environ.get("MATH_TRUST_PROXY") == "1":
    from werkzeug.middleware.proxy_fix import ProxyFix
    # Enable only when bound to loopback behind one configured reverse proxy.
    app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1, x_proto=1, x_host=0, x_port=0, x_prefix=0)
TIMEOUT = min(30, max(2, float(os.environ.get("MATH_TIMEOUT", "12"))))
SLOTS = threading.BoundedSemaphore(min(2, max(1, int(os.environ.get("MATH_WORKERS", "1")))))
RATE_LIMIT = 40
SERVER_OPTIONS = {
    "threads": 6,
    "max_request_body_size": 24 * 1024,
    "channel_timeout": 30,
    "connection_limit": 64,
}
visits = collections.OrderedDict()
visits_lock = threading.Lock()


def calculation_worker(connection, data):
    try:
        if os.name == "posix":
            import resource
            resource.setrlimit(resource.RLIMIT_AS, (384 * 1024**2, 384 * 1024**2))
            resource.setrlimit(resource.RLIMIT_CPU, (int(TIMEOUT) + 1, int(TIMEOUT) + 2))
        connection.send(compute_result(data))
    except (MemoryError, OSError):
        pass
    finally:
        connection.close()


@app.after_request
def headers(response):
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "same-origin"
    response.headers["X-Frame-Options"] = "SAMEORIGIN"
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
        "font-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'self'"
    )
    if request.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    return response


@app.get("/")
def home():
    if DEV_PREVIEW and request.args.get("platform") == "android":
        html = (ROOT / "static" / "index.html").read_text(encoding="utf-8")
        needle = '  <script defer src="static/app.js"></script>'
        inject = (
            '  <link rel="stylesheet" href="preview/android.css">\n'
            '  <script defer src="preview/android-bridge.js"></script>\n'
            + needle
        )
        return app.response_class(html.replace(needle, inject, 1), mimetype="text/html")
    return send_from_directory(ROOT / "static", "index.html")


@app.get("/preview/android.css")
def preview_android_css():
    if not DEV_PREVIEW:
        return not_found(None)
    return send_from_directory(ROOT / "android" / "app" / "src" / "main" / "web", "android.css")


@app.get("/preview/android-bridge.js")
def preview_android_bridge():
    if not DEV_PREVIEW:
        return not_found(None)
    script = """(() => {
  document.documentElement.classList.add("mobile-app");
  const chart = document.querySelector(".graph-chart-card");
  const parameters = document.getElementById("graph-parameters");
  if (chart && parameters) parameters.before(chart);
  window.CaveqisPlatform = {
    request() { return null; },
    isSystemDark() { return window.matchMedia("(prefers-color-scheme: dark)").matches; },
    setTheme() {},
    configureMcp(enabled) {
      if (!enabled) return Promise.resolve({ enabled: false });
      return Promise.resolve({
        enabled: true,
        url: "http://127.0.0.1:48765/mcp",
        headers: { Authorization: "Bearer preview-local-token" },
      });
    },
    copyText(text) { navigator.clipboard?.writeText(text).catch(() => {}); },
    openExternal(url) { window.open(url, "_blank", "noopener,noreferrer"); },
    handleBack() { return document.getElementById("close-behavior")?.value === "quit" ? "quit" : "background"; },
  };
})();"""
    return app.response_class(script, mimetype="application/javascript")


@app.get("/preview/android")
def preview_android_shell():
    if not DEV_PREVIEW:
        return not_found(None)
    page = """<!doctype html>
<html lang="zh-CN" translate="no" class="notranslate">
<head>
  <meta charset="UTF-8">
  <meta name="google" content="notranslate">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>CAVEQIS 1.6.0 · Android 实时预览</title>
  <style>
    *{box-sizing:border-box}
    body{margin:0;min-height:100vh;display:grid;place-items:center;padding:20px;font-family:"Segoe UI","Microsoft YaHei",system-ui,sans-serif;
      background:radial-gradient(46rem 34rem at 15% 10%,rgba(124,134,255,.32),transparent 60%),
      radial-gradient(40rem 32rem at 85% 85%,rgba(82,224,206,.28),transparent 60%),#101524;color:#eef1ff}
    .stage{display:grid;justify-items:center;gap:14px}
    .toolbar{display:flex;gap:10px;align-items:center;flex-wrap:wrap;justify-content:center}
    .pill{padding:7px 14px;border-radius:999px;background:rgba(255,255,255,.12);border:1px solid rgba(255,255,255,.22);
      color:#fff;text-decoration:none;font-size:13px;backdrop-filter:blur(16px)}
    .pill:hover{background:rgba(108,102,242,.45)}
    .phone{width:396px;height:min(844px,88vh);padding:12px;border-radius:46px;
      background:linear-gradient(155deg,#2a314c,#15192a);
      box-shadow:0 32px 90px rgba(0,0,0,.55),inset 0 1px 1px rgba(255,255,255,.3);position:relative}
    .notch{position:absolute;top:18px;left:50%;transform:translateX(-50%);width:108px;height:24px;border-radius:999px;
      background:#0b0e18;z-index:5;box-shadow:0 2px 8px rgba(0,0,0,.4)}
    iframe{width:100%;height:100%;border:0;border-radius:36px;background:#e8efff;display:block}
  </style>
</head>
<body>
  <div class="stage">
    <div class="toolbar">
      <span><strong>CAVEQIS 1.6.0</strong> · Android 版实时交互预览（同款 android.css 与滑块同屏布局）</span>
      <a class="pill" href="/">切换到桌面版视图</a>
      <a class="pill" href="/?platform=android#graph" target="android-frame">直接看图表+滑块</a>
      <a class="pill" href="/?platform=android#settings" target="android-frame">直接看设置</a>
    </div>
    <div class="phone">
      <div class="notch" aria-hidden="true"></div>
      <iframe name="android-frame" src="/?platform=android#calculate" title="CAVEQIS Android Preview"></iframe>
    </div>
  </div>
</body>
</html>"""
    return app.response_class(page, mimetype="text/html")


@app.get("/api/health")
def health():
    return jsonify(ok=True, engine="SymPy", timeout=TIMEOUT, version="1.6.0")


def _is_allowed_repo_url(raw: str) -> bool:
    from urllib.parse import unquote, urlsplit

    if not isinstance(raw, str) or not raw:
        return False
    parsed = urlsplit(raw)
    if parsed.scheme != "https" or parsed.hostname != "github.com":
        return False
    if parsed.username or parsed.password or parsed.port is not None:
        return False
    decoded_path = unquote(parsed.path)
    if ".." in decoded_path.split("/") or "\\" in decoded_path:
        return False
    return decoded_path == "/fengyundn/caveqis" or decoded_path.startswith("/fengyundn/caveqis/")


def _release_asset_urls(tag: str, assets=None) -> dict:
    from urllib.parse import quote

    ver = tag.lstrip("vV")
    encoded_tag = quote(tag, safe="")
    defaults = {
        "windows": f"https://github.com/fengyundn/caveqis/releases/download/{encoded_tag}/CAVEQIS-Setup-{ver}-win-x64.exe",
        "linux": f"https://github.com/fengyundn/caveqis/releases/download/{encoded_tag}/CAVEQIS-{ver}-linux-amd64.deb",
        "macos": f"https://github.com/fengyundn/caveqis/releases/download/{encoded_tag}/CAVEQIS-{ver}-macos-arm64.dmg",
        "android": f"https://github.com/fengyundn/caveqis/releases/download/{encoded_tag}/CAVEQIS-{ver}-android.apk",
        "ios": f"https://github.com/fengyundn/caveqis/releases/download/{encoded_tag}/CAVEQIS-{ver}-ios.ipa",
    }
    extensions = {"windows": ".exe", "linux": ".deb", "macos": ".dmg", "android": ".apk", "ios": ".ipa"}
    result = {k: v for k, v in defaults.items() if _is_allowed_repo_url(v)}
    if isinstance(assets, list):
        for platform, ext in extensions.items():
            for asset in assets:
                if not isinstance(asset, dict):
                    continue
                name = str(asset.get("name") or "").lower()
                url = str(asset.get("browser_download_url") or "")
                if name.endswith(ext) and _is_allowed_repo_url(url):
                    result[platform] = url
                    break
    return result


@app.get("/api/check-update")
def check_update():
    import re
    import urllib.error
    import urllib.request
    from urllib.parse import unquote, urlsplit

    current_version = "1.6.0"
    user_agent = f"CAVEQIS/{current_version}"

    class _StrictGithubRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, req, fp, code, msg, headers, newurl):
            parsed = urlsplit(newurl)
            if parsed.scheme != "https" or parsed.hostname != "api.github.com":
                raise ValueError("Blocked redirect outside api.github.com")
            return super().redirect_request(req, fp, code, msg, headers, newurl)

    class _NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, req, fp, code, msg, headers, newurl):
            return None

    opener = urllib.request.build_opener(_StrictGithubRedirect())
    req = urllib.request.Request(
        "https://api.github.com/repos/fengyundn/caveqis/releases/latest",
        headers={
            "Accept": "application/vnd.github+json",
            "User-Agent": user_agent,
        },
    )
    try:
        with opener.open(req, timeout=8) as resp:
            payload = json.loads(resp.read(131072).decode("utf-8", errors="replace"))
        tag = str(payload.get("tag_name") or "").strip()
        if tag:
            html_url = str(payload.get("html_url") or "")
            if not _is_allowed_repo_url(html_url):
                html_url = "https://github.com/fengyundn/caveqis/releases"
            return jsonify(
                ok=True,
                currentVersion=current_version,
                latestVersion=tag.lstrip("vV"),
                releaseTag=tag,
                releaseName=str(payload.get("name") or tag),
                releaseUrl=html_url,
                assets=_release_asset_urls(tag, payload.get("assets")),
                publishedAt=str(payload.get("published_at") or ""),
            )
    except Exception:
        pass

    fallback_opener = urllib.request.build_opener(_NoRedirect())
    fallback_req = urllib.request.Request(
        "https://github.com/fengyundn/caveqis/releases/latest",
        headers={"User-Agent": user_agent},
    )
    location = ""
    try:
        with fallback_opener.open(fallback_req, timeout=8) as resp:
            location = resp.geturl()
    except urllib.error.HTTPError as err:
        location = str(err.headers.get("Location") or "")
    except Exception:
        return jsonify(ok=False, error="Update check failed"), 502

    if not _is_allowed_repo_url(location):
        return jsonify(ok=False, error="Update check failed"), 502
    match = re.search(r"/releases/tag/([^/?#]+)", urlsplit(location).path, re.IGNORECASE)
    if not match:
        return jsonify(ok=False, error="No release found"), 502
    tag = unquote(match.group(1)).strip()
    if not tag:
        return jsonify(ok=False, error="No release found"), 502
    return jsonify(
        ok=True,
        currentVersion=current_version,
        latestVersion=tag.lstrip("vV"),
        releaseTag=tag,
        releaseName=tag,
        releaseUrl=location,
        assets=_release_asset_urls(tag),
        publishedAt="",
    )


@app.post("/api/calculate")
def calculate():
    # JSON-only and no permissive CORS. The proxy must retain the same origin.
    if not request.is_json:
        return jsonify(ok=False, error="请使用 JSON 格式提交计算。"), 415
    if request.headers.get("Sec-Fetch-Site") == "cross-site":
        return jsonify(ok=False, error="不接受跨站请求。"), 403
    origin = request.headers.get("Origin")
    if origin and origin.rstrip("/") != request.host_url.rstrip("/"):
        return jsonify(ok=False, error="请求来源与工具箱地址不一致。"), 403
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify(ok=False, error="请求格式须为 JSON 对象。"), 400
    if any(not isinstance(v, (str, int, float, bool)) for v in data.values()) or len(data) > 24:
        return jsonify(ok=False, error="请求字段格式不正确。"), 400
    # Use connection IP only. Never trust arbitrary X-Forwarded-For headers.
    address = request.remote_addr or "unknown"
    now = time.monotonic()
    with visits_lock:
        history = visits.pop(address, collections.deque())
        while history and history[0] < now - 60:
            history.popleft()
        allowed = len(history) < RATE_LIMIT
        if allowed:
            history.append(now)
        visits[address] = history
        while len(visits) > 2048:
            visits.popitem(last=False)
    if not allowed:
        return jsonify(ok=False, error="计算较频繁，请稍后再试（每分钟最多 40 次）。"), 429
    if not SLOTS.acquire(blocking=False):
        return jsonify(ok=False, error="当前有计算正在进行，请稍后重试。"), 429
    process = None
    receiver = sender = None
    started = time.perf_counter()
    try:
        context = mp.get_context("spawn")
        receiver, sender = context.Pipe(duplex=False)
        process = context.Process(target=calculation_worker, args=(sender, data), daemon=True)
        process.start()
        sender.close()
        if not receiver.poll(TIMEOUT):
            return jsonify(ok=False, error=f"计算超过 {TIMEOUT:g} 秒已停止，请减小问题规模或简化表达式。"), 408
        try:
            answer = receiver.recv()
        except EOFError:
            return jsonify(ok=False, error="计算超出资源限制，请简化表达式或缩小矩阵。"), 422
        answer["elapsed_ms"] = round((time.perf_counter() - started) * 1000)
        return jsonify(answer), 200 if answer["ok"] else 422
    finally:
        if process is not None and process.pid is not None:
            process.join(timeout=0.1)
            if process.is_alive():
                process.terminate()
                process.join(timeout=1)
                if process.is_alive():
                    process.kill()
                    process.join()
        if receiver is not None:
            receiver.close()
        if sender is not None:
            sender.close()
        SLOTS.release()


@app.errorhandler(413)
def too_large(_):
    return jsonify(ok=False, error="输入内容超过 24 KB，请拆分计算。"), 413


@app.errorhandler(404)
def not_found(_):
    return jsonify(ok=False, error="页面不存在。"), 404


if __name__ == "__main__":
    import argparse
    from waitress import serve
    mp.freeze_support()
    parser = argparse.ArgumentParser(description="数学工具箱")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8765)
    options = parser.parse_args()
    print(f"Math Toolbox: http://{options.host}:{options.port}", flush=True)
    serve(app, host=options.host, port=options.port, **SERVER_OPTIONS)
