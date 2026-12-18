"""Local / VPS WSGI app. Calculations run in a pre-warmed, time-limited child process."""
from __future__ import annotations

import atexit
import collections
import json
import multiprocessing as mp
import os
from pathlib import Path
import queue
import secrets
import threading
import time

from flask import Flask, jsonify, request, send_from_directory
from calculation import clear_sympy_cache, compute_result, warmup_engine

ROOT = Path(__file__).resolve().parent
DEV_PREVIEW = os.environ.get("CAVEQIS_DEV_PREVIEW") == "1"
app = Flask(__name__, static_folder="static", static_url_path="/static")
app.config["MAX_CONTENT_LENGTH"] = 24 * 1024
if os.environ.get("MATH_TRUST_PROXY") == "1":
    from werkzeug.middleware.proxy_fix import ProxyFix
    # Enable only when bound to loopback behind one configured reverse proxy.
    app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1, x_proto=1, x_host=0, x_port=0, x_prefix=0)
TIMEOUT = min(30, max(2, float(os.environ.get("MATH_TIMEOUT", "12"))))
WORKER_COUNT = min(2, max(1, int(os.environ.get("MATH_WORKERS", "1"))))
WORKER_MAX_JOBS = 60
RATE_LIMIT = 40
SERVER_OPTIONS = {
    "threads": 6,
    "max_request_body_size": 24 * 1024,
    "channel_timeout": 30,
    "connection_limit": 64,
}
visits = collections.OrderedDict()
visits_lock = threading.Lock()
update_visits = collections.OrderedDict()
update_cache: dict[bool, tuple[float, dict]] = {}
update_lock = threading.Lock()
UPDATE_RATE_LIMIT = 12
UPDATE_CACHE_TTL = 30.0


def calculation_worker(req_reader, resp_writer):
    """Persistent isolated worker that preloads SymPy once and serves bounded requests."""
    try:
        if os.name == "posix":
            import resource
            resource.setrlimit(resource.RLIMIT_AS, (384 * 1024**2, 384 * 1024**2))
        warmup_engine()
        for _ in range(WORKER_MAX_JOBS):
            try:
                data = req_reader.recv()
            except (EOFError, OSError):
                break
            if data is None:
                break
            resp_writer.send(compute_result(data))
            clear_sympy_cache()
    except (MemoryError, OSError):
        pass
    finally:
        req_reader.close()
        resp_writer.close()


class _WarmWorker:
    def __init__(self):
        self._lock = threading.Lock()
        self._process = None
        self._req_writer = None
        self._resp_reader = None
        self._jobs = 0

    def _dispose(self, graceful=False):
        req_writer, resp_reader, process = self._req_writer, self._resp_reader, self._process
        self._req_writer = self._resp_reader = self._process = None
        self._jobs = 0
        if graceful and req_writer is not None:
            try:
                req_writer.send(None)
            except (BrokenPipeError, EOFError, OSError):
                pass
        for handle in (req_writer, resp_reader):
            if handle is not None:
                try:
                    handle.close()
                except OSError:
                    pass
        if process is not None and process.pid is not None:
            process.join(timeout=0.15 if graceful else 0.05)
            if process.is_alive():
                process.terminate()
                process.join(timeout=1)
                if process.is_alive():
                    process.kill()
                    process.join()

    def ensure_started(self):
        with self._lock:
            if self._process is not None and self._process.is_alive() and self._jobs < WORKER_MAX_JOBS:
                return
            self._dispose(graceful=False)
            context = mp.get_context("spawn")
            req_reader, req_writer = context.Pipe(duplex=False)
            resp_reader, resp_writer = context.Pipe(duplex=False)
            process = context.Process(target=calculation_worker, args=(req_reader, resp_writer), daemon=True)
            process.start()
            req_reader.close()
            resp_writer.close()
            self._process = process
            self._req_writer = req_writer
            self._resp_reader = resp_reader
            self._jobs = 0

    def _respawn_async(self):
        threading.Thread(target=self._safe_warmup, daemon=True, name="caveqis-warmup").start()

    def _safe_warmup(self):
        try:
            self.ensure_started()
        except Exception:
            pass

    def execute(self, data, timeout):
        with self._lock:
            for attempt in range(2):
                if self._process is None or not self._process.is_alive() or self._jobs >= WORKER_MAX_JOBS:
                    self._dispose(graceful=False)
                    context = mp.get_context("spawn")
                    req_reader, req_writer = context.Pipe(duplex=False)
                    resp_reader, resp_writer = context.Pipe(duplex=False)
                    process = context.Process(target=calculation_worker, args=(req_reader, resp_writer), daemon=True)
                    process.start()
                    req_reader.close()
                    resp_writer.close()
                    self._process = process
                    self._req_writer = req_writer
                    self._resp_reader = resp_reader
                    self._jobs = 0
                try:
                    self._req_writer.send(data)
                    break
                except (BrokenPipeError, EOFError, OSError):
                    self._dispose(graceful=False)
                    if attempt == 1:
                        return "resource", None

            if not self._resp_reader.poll(timeout):
                self._dispose(graceful=False)
                self._respawn_async()
                return "timeout", None
            try:
                answer = self._resp_reader.recv()
            except (EOFError, OSError):
                self._dispose(graceful=False)
                self._respawn_async()
                return "resource", None

            self._jobs += 1
            if self._jobs >= WORKER_MAX_JOBS:
                self._dispose(graceful=True)
                self._respawn_async()
            return "ok", answer

    def shutdown(self):
        with self._lock:
            self._dispose(graceful=True)


_ALL_WORKERS = [_WarmWorker() for _ in range(WORKER_COUNT)]
_WORKER_POOL: queue.Queue[_WarmWorker] = queue.Queue()
for _worker in _ALL_WORKERS:
    _WORKER_POOL.put(_worker)


def start_warmup():
    """Pre-warm the first calculation worker in the background without blocking startup."""
    if _ALL_WORKERS:
        _ALL_WORKERS[0]._respawn_async()


def shutdown_workers():
    for worker in _ALL_WORKERS:
        worker.shutdown()


atexit.register(shutdown_workers)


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
    hideKeyboard() {},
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
  <title>CAVEQIS 2.8.0 · Android 实时预览</title>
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
      <span><strong>CAVEQIS 2.8.0</strong> · Android 版实时交互预览（同款 android.css 与滑块同屏布局）</span>
      <a class="pill" href="/">切换到桌面版视图</a>
      <a class="pill" href="/?platform=android#graph" target="android-frame">直接看图表+3D+滑块</a>
      <a class="pill" href="/?platform=android#geometry" target="android-frame">直接看几何画板</a>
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
    return jsonify(ok=True, engine="SymPy", timeout=TIMEOUT, version="2.8.0", liveBridge=True)


# ---------------------------------------------------------------------------
# Authenticated Loopback Live App Control Bridge (for MCP -> Running UI)
# ---------------------------------------------------------------------------
_LIVE_BRIDGE_TOKEN = secrets.token_urlsafe(32)
_LIVE_ALLOWED_ACTIONS = frozenset({"calculate", "plot_graph", "draw_geometry", "navigate", "get_state", "show", "hide"})
_LIVE_ACTIVE_WINDOW_SECONDS = 8.0
_live_lock = threading.Lock()
_live_queue: collections.deque = collections.deque(maxlen=20)
_live_pending: dict[str, tuple[threading.Event, dict | None]] = {}
_live_last_poll: float = 0.0
_live_bridge_path: Path | None = None


def _default_live_bridge_path() -> Path:
    override = os.environ.get("CAVEQIS_LIVE_BRIDGE_FILE", "").strip()
    if override:
        return Path(override)
    return Path.home() / ".caveqis" / "live-bridge.json"


def register_live_bridge(host: str, port: int) -> None:
    """Publish a user-private loopback descriptor so local MCP stdio processes can drive this window."""
    global _live_bridge_path
    if os.environ.get("CAVEQIS_DISABLE_LIVE_BRIDGE") == "1":
        return
    if host not in ("127.0.0.1", "localhost", "::1"):
        host = "127.0.0.1"
    path = _default_live_bridge_path()
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        if os.name == "posix":
            os.chmod(path.parent, 0o700)
        payload = json.dumps({
            "url": f"http://{host}:{int(port)}",
            "token": _LIVE_BRIDGE_TOKEN,
            "pid": os.getpid(),
            "version": "2.8.0",
        })
        tmp = path.with_suffix(".tmp")
        tmp.write_text(payload, encoding="utf-8")
        if os.name == "posix":
            os.chmod(tmp, 0o600)
        tmp.replace(path)
        _live_bridge_path = path
    except OSError:
        pass


def unregister_live_bridge() -> None:
    global _live_bridge_path
    path = _live_bridge_path
    _live_bridge_path = None
    if path is None:
        return
    try:
        if path.exists():
            data = json.loads(path.read_text(encoding="utf-8"))
            if data.get("pid") == os.getpid():
                path.unlink(missing_ok=True)
    except Exception:
        pass


atexit.register(unregister_live_bridge)


def _is_loopback_request() -> bool:
    return (request.remote_addr or "") in ("127.0.0.1", "::1", "::ffff:127.0.0.1")


_live_cmd_times: collections.deque = collections.deque(maxlen=120)


def _is_loopback_host() -> bool:
    host = (request.host or "").split(":", 1)[0].strip("[]").lower()
    return host in ("127.0.0.1", "localhost", "::1")


@app.get("/api/live/status")
def live_bridge_status():
    if not _is_loopback_request() or not _is_loopback_host() or request.headers.get("Origin"):
        return jsonify(ok=False, error="Forbidden"), 403
    auth = request.headers.get("Authorization", "")
    expected = "Bearer " + _LIVE_BRIDGE_TOKEN
    if not secrets.compare_digest(auth.encode("latin-1", "ignore"), expected.encode("ascii")):
        return jsonify(ok=False, error="Unauthorized"), 401
    now = time.monotonic()
    with _live_lock:
        age = (now - _live_last_poll) if _live_last_poll > 0 else None
        active = age is not None and age < _LIVE_ACTIVE_WINDOW_SECONDS
    return jsonify(ok=True, active=active, lastPollAge=round(age, 3) if age is not None else None, version="2.8.0")


@app.post("/api/live/command")
def live_bridge_command():
    if not _is_loopback_request() or not _is_loopback_host() or request.headers.get("Origin"):
        return jsonify(ok=False, error="Forbidden"), 403
    auth = request.headers.get("Authorization", "")
    expected = "Bearer " + _LIVE_BRIDGE_TOKEN
    if not secrets.compare_digest(auth.encode("latin-1", "ignore"), expected.encode("ascii")):
        return jsonify(ok=False, error="Unauthorized"), 401
    if not request.is_json:
        return jsonify(ok=False, error="JSON required"), 415
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return jsonify(ok=False, error="Invalid JSON object"), 400
    action = body.get("action")
    if action not in _LIVE_ALLOWED_ACTIONS:
        return jsonify(ok=False, error="Unsupported live action"), 400
    payload = body.get("payload", {})
    if not isinstance(payload, dict):
        return jsonify(ok=False, error="Invalid payload"), 400
    try:
        wait_timeout = min(10.0, max(1.0, float(body.get("waitSeconds", 5.0))))
    except (TypeError, ValueError):
        return jsonify(ok=False, error="Invalid waitSeconds"), 400

    cmd_id = secrets.token_hex(12)
    wait_event = threading.Event()
    now = time.monotonic()
    with _live_lock:
        while _live_cmd_times and _live_cmd_times[0] < now - 60:
            _live_cmd_times.popleft()
        if len(_live_cmd_times) >= 120:
            return jsonify(ok=False, error="Live command rate limit exceeded"), 429
        _live_cmd_times.append(now)
        active = (now - _live_last_poll) < _LIVE_ACTIVE_WINDOW_SECONDS
        if not active:
            return jsonify(ok=True, delivered=False, reason="no_active_client"), 200
        _live_pending[cmd_id] = (wait_event, None)
        _live_queue.append({"id": cmd_id, "action": action, "payload": payload})

    wait_event.wait(timeout=wait_timeout)
    with _live_lock:
        entry = _live_pending.pop(cmd_id, None)
    ack = entry[1] if entry else None
    if ack is None:
        return jsonify(ok=True, delivered=True, acknowledged=False), 200
    return jsonify(ok=True, delivered=True, acknowledged=True, ack=ack), 200


@app.get("/api/live/poll")
def live_bridge_poll():
    if not _is_loopback_request():
        return jsonify(ok=False, error="Forbidden"), 403
    if request.headers.get("Sec-Fetch-Site") == "cross-site":
        return jsonify(ok=False, error="Forbidden"), 403
    origin = request.headers.get("Origin")
    if origin and origin.rstrip("/") != request.host_url.rstrip("/"):
        return jsonify(ok=False, error="Forbidden"), 403
    global _live_last_poll
    with _live_lock:
        _live_last_poll = time.monotonic()
        commands = list(_live_queue)
        _live_queue.clear()
    return jsonify(ok=True, commands=commands)


@app.post("/api/live/ack")
def live_bridge_ack():
    if not _is_loopback_request():
        return jsonify(ok=False, error="Forbidden"), 403
    if request.headers.get("Sec-Fetch-Site") == "cross-site":
        return jsonify(ok=False, error="Forbidden"), 403
    origin = request.headers.get("Origin")
    if origin and origin.rstrip("/") != request.host_url.rstrip("/"):
        return jsonify(ok=False, error="Forbidden"), 403
    body = request.get_json(silent=True)
    if not isinstance(body, dict) or not isinstance(body.get("id"), str):
        return jsonify(ok=False, error="Invalid ack"), 400
    cmd_id = body["id"]
    with _live_lock:
        entry = _live_pending.get(cmd_id)
        if entry is not None:
            ev, _ = entry
            _live_pending[cmd_id] = (ev, {
                "ok": bool(body.get("ok", True)),
                "state": body.get("state"),
                "result": body.get("result"),
                "error": body.get("error"),
            })
            ev.set()
    return jsonify(ok=True)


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
        "linux_arm64": f"https://github.com/fengyundn/caveqis/releases/download/{encoded_tag}/CAVEQIS-{ver}-linux-arm64.deb",
        "macos": f"https://github.com/fengyundn/caveqis/releases/download/{encoded_tag}/CAVEQIS-{ver}-macos-arm64.dmg",
        "android": f"https://github.com/fengyundn/caveqis/releases/download/{encoded_tag}/CAVEQIS-{ver}-android-arm64-v8a.apk",
        "android_x86_64": f"https://github.com/fengyundn/caveqis/releases/download/{encoded_tag}/CAVEQIS-{ver}-android-x86_64.apk",
        "ios": f"https://github.com/fengyundn/caveqis/releases/download/{encoded_tag}/CAVEQIS-{ver}-ios.ipa",
    }
    matchers = {
        "windows": lambda n: n.endswith(".exe"),
        "linux": lambda n: n.endswith(".deb") and "arm64" not in n,
        "linux_arm64": lambda n: n.endswith(".deb") and "arm64" in n,
        "macos": lambda n: n.endswith(".dmg"),
        "android": lambda n: n.endswith(".apk") and ("arm64-v8a" in n or "x86_64" not in n),
        "android_x86_64": lambda n: n.endswith(".apk") and "x86_64" in n,
        "ios": lambda n: n.endswith(".ipa"),
    }
    result = {k: v for k, v in defaults.items() if _is_allowed_repo_url(v)}
    if isinstance(assets, list):
        for platform_key, matcher in matchers.items():
            for asset in assets:
                if not isinstance(asset, dict):
                    continue
                name = str(asset.get("name") or "").lower()
                url = str(asset.get("browser_download_url") or "")
                if matcher(name) and _is_allowed_repo_url(url):
                    result[platform_key] = url
                    break
    return result


def _parse_semver(version: str):
    cleaned = str(version or "").strip().lstrip("vV")
    cleaned = cleaned.split("+", 1)[0]
    core_part, _, pre_part = cleaned.partition("-")
    core = []
    for part in core_part.split("."):
        digits = "".join(ch for ch in part if ch.isdigit())
        core.append(int(digits) if digits else 0)
    while len(core) < 3:
        core.append(0)
    pre = [p for p in pre_part.split(".") if p] if pre_part else []
    return core, pre


def _compare_semver(a: str, b: str) -> int:
    core_a, pre_a = _parse_semver(a)
    core_b, pre_b = _parse_semver(b)
    for x, y in zip(core_a, core_b):
        if x != y:
            return 1 if x > y else -1
    if len(core_a) != len(core_b):
        return 1 if len(core_a) > len(core_b) else -1
    if not pre_a and not pre_b:
        return 0
    if not pre_a:
        return 1
    if not pre_b:
        return -1
    for left, right in zip(pre_a, pre_b):
        if left == right:
            continue
        left_num, right_num = left.isdigit(), right.isdigit()
        if left_num and right_num:
            return 1 if int(left) > int(right) else -1
        if left_num != right_num:
            return -1 if left_num else 1
        return 1 if left > right else -1
    if len(pre_a) != len(pre_b):
        return 1 if len(pre_a) > len(pre_b) else -1
    return 0


def _pick_release(releases, include_prerelease: bool):
    if isinstance(releases, dict):
        return releases
    if not isinstance(releases, list):
        return None
    best = None
    best_tag = ""
    for item in releases:
        if not isinstance(item, dict) or item.get("draft"):
            continue
        if not include_prerelease and item.get("prerelease"):
            continue
        tag = str(item.get("tag_name") or "").strip()
        if not tag:
            continue
        if best is None or _compare_semver(tag, best_tag) > 0:
            best = item
            best_tag = tag
    return best


@app.get("/api/check-update")
def check_update():
    import re
    import urllib.error
    import urllib.request
    from urllib.parse import unquote, urlsplit

    if request.headers.get("Sec-Fetch-Site") == "cross-site":
        return jsonify(ok=False, error="不接受跨站请求。"), 403
    include_prerelease = str(request.args.get("prerelease") or "").lower() in ("1", "true", "yes")
    now = time.monotonic()
    address = request.remote_addr or "unknown"
    with update_lock:
        cached = update_cache.get(include_prerelease)
        if cached and now - cached[0] < UPDATE_CACHE_TTL:
            return jsonify(cached[1])
        history = update_visits.pop(address, collections.deque())
        while history and history[0] < now - 60:
            history.popleft()
        allowed = len(history) < UPDATE_RATE_LIMIT
        if allowed:
            history.append(now)
        update_visits[address] = history
        while len(update_visits) > 2048:
            update_visits.popitem(last=False)
    if not allowed:
        return jsonify(ok=False, error="检查更新过于频繁，请稍后再试。"), 429

    current_version = "2.8.0"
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
    api_url = (
        "https://api.github.com/repos/fengyundn/caveqis/releases?per_page=10"
        if include_prerelease
        else "https://api.github.com/repos/fengyundn/caveqis/releases/latest"
    )
    req = urllib.request.Request(
        api_url,
        headers={
            "Accept": "application/vnd.github+json",
            "User-Agent": user_agent,
        },
    )
    try:
        with opener.open(req, timeout=6) as resp:
            raw_bytes = resp.read(524289)
            if len(raw_bytes) > 524288:
                raise ValueError("Response too large")
            raw_payload = json.loads(raw_bytes.decode("utf-8", errors="replace"))
        payload = _pick_release(raw_payload, include_prerelease)
        tag = str((payload or {}).get("tag_name") or "").strip()
        if tag:
            html_url = str(payload.get("html_url") or "")
            if not _is_allowed_repo_url(html_url):
                html_url = "https://github.com/fengyundn/caveqis/releases"
            result = {
                "ok": True,
                "currentVersion": current_version,
                "latestVersion": tag.lstrip("vV"),
                "releaseTag": tag,
                "releaseName": str(payload.get("name") or tag),
                "releaseUrl": html_url,
                "assets": _release_asset_urls(tag, payload.get("assets")),
                "prerelease": bool(payload.get("prerelease")),
                "body": str(payload.get("body") or "")[:32768],
                "publishedAt": str(payload.get("published_at") or ""),
            }
            with update_lock:
                update_cache[include_prerelease] = (time.monotonic(), result)
            return jsonify(result)
    except Exception:
        pass

    fallback_opener = urllib.request.build_opener(_NoRedirect())
    fallback_req = urllib.request.Request(
        "https://github.com/fengyundn/caveqis/releases/latest",
        headers={"User-Agent": user_agent},
    )
    location = ""
    try:
        with fallback_opener.open(fallback_req, timeout=7) as resp:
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
    result = {
        "ok": True,
        "currentVersion": current_version,
        "latestVersion": tag.lstrip("vV"),
        "releaseTag": tag,
        "releaseName": tag,
        "releaseUrl": location,
        "assets": _release_asset_urls(tag),
        "prerelease": "-" in tag,
        "body": "",
        "publishedAt": "",
    }
    with update_lock:
        update_cache[include_prerelease] = (time.monotonic(), result)
    return jsonify(result)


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
    try:
        worker = _WORKER_POOL.get(timeout=min(4.0, TIMEOUT / 2))
    except queue.Empty:
        lang = data.get("lang") if isinstance(data, dict) else None
        msg = "Another calculation is currently running; please try again shortly." if lang == "en" else "当前有计算正在进行，请稍后重试。"
        return jsonify(ok=False, error=msg), 429
    started = time.perf_counter()
    try:
        status, answer = worker.execute(data, TIMEOUT)
        if status == "timeout":
            return jsonify(ok=False, error=f"计算超过 {TIMEOUT:g} 秒已停止，请减小问题规模或简化表达式。"), 408
        if status != "ok" or answer is None:
            return jsonify(ok=False, error="计算超出资源限制，请简化表达式或缩小矩阵。"), 422
        answer["elapsed_ms"] = max(1, round((time.perf_counter() - started) * 1000))
        return jsonify(answer), 200 if answer["ok"] else 422
    finally:
        _WORKER_POOL.put(worker)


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
    register_live_bridge(options.host, options.port)
    start_warmup()
    serve(app, host=options.host, port=options.port, **SERVER_OPTIONS)
