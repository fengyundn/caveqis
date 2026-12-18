const { app, BrowserWindow, Menu, Tray, dialog, ipcMain, nativeImage, nativeTheme, net, session, shell } = require("electron");
const { execFileSync, spawn } = require("node:child_process");
const { randomBytes } = require("node:crypto");
const { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync } = require("node:fs");
const nodeNet = require("node:net");
const { tmpdir } = require("node:os");
const path = require("node:path");
const readline = require("node:readline");

const smokeOption = process.argv.find((arg) => arg.startsWith("--smoke-report="));
const smokeReport = smokeOption?.slice("--smoke-report=".length);
const startBackground = process.argv.includes("--background");
const PREFERRED_PORT = 47831;
const MAX_STORAGE_KEYS = 256;
const MAX_STORAGE_BYTES = 2 * 1024 * 1024;
let port = 0;
let origin = "";
const token = randomBytes(32).toString("hex");
const resources = process.resourcesPath;
const iconPath = path.join(resources, "caveqis.png");
let window;
let engine;
let tray;
let updateSession;
let closing = false;
let closeBehavior = process.platform === "linux" ? "quit" : "background";
let windowLanguage = "en";
let persistedStorage = null;

function preferencesPath() {
  return path.join(app.getPath("userData"), "preferences.json");
}

function loadPersistedStorage() {
  if (persistedStorage !== null) return persistedStorage;
  const loaded = {};
  try {
    const file = preferencesPath();
    if (existsSync(file)) {
      const raw = readFileSync(file, "utf8");
      if (raw.length <= MAX_STORAGE_BYTES) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          let count = 0;
          for (const [k, v] of Object.entries(parsed)) {
            if (count >= MAX_STORAGE_KEYS) break;
            if (typeof k === "string" && k.length > 0 && k.length <= 128 && typeof v === "string") {
              loaded[k] = v;
              count++;
            }
          }
        }
      }
    }
  } catch { /* Fall back to empty preferences on unreadable file. */ }
  persistedStorage = loaded;
  return persistedStorage;
}

function flushPersistedStorage() {
  if (persistedStorage === null) return;
  try {
    const encoded = JSON.stringify(persistedStorage);
    if (Buffer.byteLength(encoded, "utf8") > MAX_STORAGE_BYTES) return;
    const file = preferencesPath();
    mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, encoded, "utf8");
    renameSync(tmp, file);
  } catch { /* Ignore non-fatal preference write failure. */ }
}

function probePort(candidate) {
  return new Promise((resolve, reject) => {
    const probe = nodeNet.createServer();
    probe.unref();
    probe.on("error", reject);
    probe.listen(candidate, "127.0.0.1", () => {
      const address = probe.address();
      const freePort = typeof address === "object" && address ? address.port : 0;
      probe.close((closeErr) => (closeErr ? reject(closeErr) : resolve(freePort)));
    });
  });
}

async function findFreePort() {
  if (!smokeReport) {
    try {
      return await probePort(PREFERRED_PORT);
    } catch { /* Preferred port busy; fall back to an ephemeral loopback port. */ }
  }
  return probePort(0);
}

if (smokeReport) {
  app.setPath("userData", mkdtempSync(path.join(tmpdir(), "caveqis-smoke-")));
  app.setAppLogsPath(path.join(app.getPath("userData"), "logs"));
}

async function startEngine() {
  port = await findFreePort();
  origin = `http://127.0.0.1:${port}`;
  return new Promise((resolve, reject) => {
    const executable = process.platform === "win32" ? "caveqis-engine.exe" : "caveqis-engine";
    engine = spawn(path.join(resources, "engine", executable), [], {
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
      env: {
        ...process.env,
        CAVEQIS_DESKTOP_PORT: String(port),
        CAVEQIS_DESKTOP_TOKEN: token,
        CAVEQIS_DESKTOP_PARENT: String(process.pid),
        MATH_TRUST_PROXY: "0",
      },
    });
    let ready = false;
    let diagnostics = "";
    engine.stderr.on("data", (chunk) => {
      diagnostics = (diagnostics + chunk).slice(-1800);
    });

    const timeout = setTimeout(() => reject(new Error("计算服务启动超时。")), 15000);
    engine.once("error", (error) => {
      clearTimeout(timeout);
      reject(error);
    });
    engine.once("close", (code) => {
      clearTimeout(timeout);
      const error = new Error(`本机计算服务已退出 (${code})。\n${diagnostics}`);
      if (!ready) reject(error);
      else if (!closing) fail(error);
    });
    const lines = readline.createInterface({ input: engine.stdout });
    lines.on("line", (line) => {
      if (line !== "CAVEQIS_READY") return;
      clearTimeout(timeout);
      ready = true;
      resolve();
    });
  });
}

function stopEngine() {
  const proc = engine;
  engine = null;
  if (!proc || proc.exitCode !== null) return;
  const pid = proc.pid;
  try {
    proc.kill();
  } catch { /* Ignore kill error if already exited. */ }
  if (process.platform === "win32" && Number.isInteger(pid) && pid > 0) {
    try {
      execFileSync("taskkill", ["/PID", String(pid), "/T", "/F"], {
        stdio: "ignore",
        windowsHide: true,
        timeout: 2500,
      });
    } catch { /* Process already exited. */ }
  }
}

function fail(error) {
  if (closing) return;
  if (smokeReport) {
    writeFileSync(smokeReport, JSON.stringify({ ok: false, error: String(error) }));
  } else {
    dialog.showErrorBox("CAVEQIS", String(error));
  }
  markClosing();
  stopEngine();
  app.exit(1);
}

function markClosing() {
  closing = true;
}

function restoreWindow() {
  if (!window) return;
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
  window.webContents?.executeJavaScript("window.dispatchEvent(new Event('caveqis-window-shown'))").catch(() => {});
}

function updateTrayMenu() {
  const chinese = windowLanguage === "zh";
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: chinese ? "打开 CAVEQIS" : "Open CAVEQIS", click: restoreWindow },
    { label: chinese ? "退出 CAVEQIS" : "Quit CAVEQIS", click: () => app.quit() },
  ]));
}

function desktopPlatformKey() {
  if (process.platform === "win32") return "windows";
  if (process.platform === "darwin") return "macos";
  if (process.platform === "linux") return "linux";
  return "";
}

function defaultDownloadUrl(platform, tag) {
  const cleanTag = String(tag || "").trim();
  const ver = cleanTag.replace(/^v/i, "");
  if (!cleanTag || !ver) return "";
  const isArm64 = process.arch === "arm64";
  const isAppImage = Boolean(process.env.APPIMAGE);
  const linuxFile = isAppImage
    ? `CAVEQIS-${ver}-linux-${isArm64 ? "arm64" : "x86_64"}.AppImage`
    : `CAVEQIS-${ver}-linux-${isArm64 ? "arm64" : "amd64"}.deb`;
  const names = {
    windows: `CAVEQIS-Setup-${ver}-win-x64.exe`,
    linux: linuxFile,
    macos: `CAVEQIS-${ver}-macos-arm64.dmg`,
    android: `CAVEQIS-${ver}-android-arm64-v8a.apk`,
    ios: `CAVEQIS-${ver}-ios.ipa`,
  };
  const file = names[platform];
  if (!file) return "";
  return isAllowedRepoUrl(`https://github.com/fengyundn/caveqis/releases/download/${encodeURIComponent(cleanTag)}/${file}`) || "";
}

function matchAssetDownloadUrl(assets, platform, tag) {
  if (Array.isArray(assets)) {
    const isArm64 = process.arch === "arm64";
    const isAppImage = Boolean(process.env.APPIMAGE);
    const matchers = {
      windows: (n) => n.endsWith(".exe"),
      macos: (n) => n.endsWith(".dmg"),
      android: (n) => n.endsWith(".apk"),
      ios: (n) => n.endsWith(".ipa"),
      linux: (n) => {
        const wantExt = isAppImage ? ".appimage" : ".deb";
        if (!n.endsWith(wantExt)) return false;
        return isArm64 ? n.includes("arm64") : !n.includes("arm64");
      },
    };
    const matcher = matchers[platform];
    if (matcher) {
      const matched = assets.find((asset) => matcher(String(asset?.name || "").toLowerCase()));
      const safe = isAllowedRepoUrl(matched?.browser_download_url);
      if (safe) return safe;
    }
    if (platform === "linux") {
      const fallbackMatched = assets.find((asset) => {
        const n = String(asset?.name || "").toLowerCase();
        return (n.endsWith(".deb") || n.endsWith(".appimage")) && (isArm64 ? n.includes("arm64") : !n.includes("arm64"));
      });
      const safeFallback = isAllowedRepoUrl(fallbackMatched?.browser_download_url);
      if (safeFallback) return safeFallback;
    }
  }
  return defaultDownloadUrl(platform, tag);
}

function compareSemver(a, b) {
  const parse = (version) => {
    const cleaned = String(version || "").trim().replace(/^v/i, "").split("+")[0];
    const dash = cleaned.indexOf("-");
    const coreStr = dash >= 0 ? cleaned.slice(0, dash) : cleaned;
    const preStr = dash >= 0 ? cleaned.slice(dash + 1) : "";
    const core = coreStr.split(".").map((part) => Number.parseInt(part, 10) || 0);
    while (core.length < 3) core.push(0);
    const pre = preStr ? preStr.split(".").filter(Boolean) : [];
    return { core, pre };
  };
  const left = parse(a);
  const right = parse(b);
  const coreLen = Math.max(left.core.length, right.core.length);
  for (let i = 0; i < coreLen; i++) {
    const diff = (left.core[i] || 0) - (right.core[i] || 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  if (!left.pre.length && !right.pre.length) return 0;
  if (!left.pre.length) return 1;
  if (!right.pre.length) return -1;
  const preLen = Math.max(left.pre.length, right.pre.length);
  for (let i = 0; i < preLen; i++) {
    if (i >= left.pre.length) return -1;
    if (i >= right.pre.length) return 1;
    const l = left.pre[i];
    const r = right.pre[i];
    if (l === r) continue;
    const lNum = /^\d+$/.test(l);
    const rNum = /^\d+$/.test(r);
    if (lNum && rNum) return Number(l) > Number(r) ? 1 : -1;
    if (lNum !== rNum) return lNum ? -1 : 1;
    return l > r ? 1 : -1;
  }
  return 0;
}

function pickRelease(payload, includePrerelease) {
  if (!Array.isArray(payload)) return payload && typeof payload === "object" ? payload : null;
  let best = null;
  let bestTag = "";
  for (const item of payload) {
    if (!item || typeof item !== "object" || item.draft) continue;
    if (!includePrerelease && item.prerelease) continue;
    const tag = String(item.tag_name || "").trim();
    if (!tag) continue;
    if (!best || compareSemver(tag, bestTag) > 0) {
      best = item;
      bestTag = tag;
    }
  }
  return best;
}

function isAllowedRepoUrl(rawUrl) {
  if (typeof rawUrl !== "string") return null;
  let parsed, decodedPath;
  try {
    parsed = new URL(rawUrl);
    decodedPath = decodeURIComponent(parsed.pathname);
  } catch { return null; }
  if (parsed.protocol !== "https:" || parsed.hostname !== "github.com") return null;
  if (parsed.username || parsed.password || parsed.port) return null;
  if (decodedPath.split("/").includes("..") || decodedPath.includes("\\")) return null;
  if (decodedPath !== "/fengyundn/caveqis" && !decodedPath.startsWith("/fengyundn/caveqis/")) return null;
  return parsed.toString();
}

function backgroundWindow() {
  if (!tray) {
    try {
      const traySize = process.platform === "darwin" ? 18 : 32;
      tray = new Tray(nativeImage.createFromPath(iconPath).resize({ width: traySize, height: traySize }));
      tray.setToolTip("CAVEQIS");
      tray.on("click", restoreWindow);
      updateTrayMenu();
    } catch {
      tray?.destroy();
      tray = null;
    }
  }
  if ((process.platform === "win32" || process.platform === "darwin") && tray) window.hide();
  else window.minimize();
}

async function openWindow() {
  await startEngine();
  const browserSession = session.defaultSession;
  await browserSession.setProxy({ mode: "direct" });
  browserSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  browserSession.webRequest.onBeforeRequest((details, callback) => {
    let local = false;
    try {
      const url = new URL(details.url);
      local = url.origin === origin || url.protocol === "data:";
    } catch { local = false; }
    callback({ cancel: !local });
  });
  browserSession.webRequest.onBeforeSendHeaders((details, callback) => {
    const headers = details.requestHeaders;
    try {
      if (new URL(details.url).origin === origin) headers["X-CAVEQIS-Session"] = token;
    } catch { /* Ignore malformed URLs. */ }
    callback({ requestHeaders: headers });
  });

  if (process.platform === "darwin") {
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      {
        label: "CAVEQIS",
        submenu: [
          { role: "about" },
          { type: "separator" },
          { role: "hide" },
          { role: "hideOthers" },
          { role: "unhide" },
          { type: "separator" },
          { role: "quit" },
        ],
      },
      {
        label: "Edit",
        submenu: [
          { role: "undo" },
          { role: "redo" },
          { type: "separator" },
          { role: "cut" },
          { role: "copy" },
          { role: "paste" },
          { role: "selectAll" },
        ],
      },
      {
        label: "Window",
        submenu: [{ role: "minimize" }, { role: "close" }],
      },
    ]));
  } else {
    Menu.setApplicationMenu(null);
  }
  window = new BrowserWindow({
    title: "CAVEQIS",
    width: 1340,
    height: 880,
    minWidth: 440,
    minHeight: 580,
    show: false,
    titleBarStyle: process.platform === "darwin" ? "default" : undefined,
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#121622" : "#f4f6fc",
    icon: iconPath,
    webPreferences: {
      contextIsolation: true, nodeIntegration: false, sandbox: true,
      backgroundThrottling: false,
      preload: path.join(__dirname, "preload.cjs"),
    },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-attach-webview", (event) => event.preventDefault());
  window.webContents.on("will-navigate", (event, url) => {
    try {
      if (new URL(url).origin !== origin) event.preventDefault();
    } catch {
      event.preventDefault();
    }
  });
  window.on("close", event => {
    if (closing || closeBehavior === "quit") {
      markClosing();
      return;
    }
    event.preventDefault();
    backgroundWindow();
  });
  window.once("closed", () => { window = null; });
  await window.loadURL(origin);
  if (!smokeReport) {
    if (startBackground) {
      backgroundWindow();
    } else {
      window.show();
      await window.webContents.executeJavaScript("window.dispatchEvent(new Event('caveqis-window-shown'))");
    }
  } else {
    const result = await window.webContents.executeJavaScript(`(async () => {
      const response = await fetch("/api/calculate", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category: "calculate", operation: "evaluate", expression: "1/3+2/5" }),
      });
      const result = await response.json();
      const icon = await fetch("/static/caveqis.png");
      document.querySelector('[data-category="graph"]').click();
      document.querySelector("#graph-examples").click();
      document.querySelector('[data-graph-example-group="trigonometry"]').click();
      document.querySelector('[data-graph-example="sliders"]').click();
      const graphLoaded = !document.querySelector("#graph-panel").hidden
        && !document.querySelector("#graph-parameters").hidden;
      const expectedClose = ${JSON.stringify(process.platform === "linux" ? "quit" : "background")};
      const closeSettingLoaded = !document.querySelector("#close-behavior-row").hidden
        && document.querySelector("#close-behavior").value === expectedClose;
      const ok = document.title.includes("CAVEQIS") && icon.ok
        && result.ok && result.items[0].text === "11/15" && graphLoaded && closeSettingLoaded;
      return { ok, title: document.title, icon: icon.status, calculation: result, graphLoaded, closeSettingLoaded };
    })()`);
    restoreWindow();
    if (process.platform !== "linux") {
      window.close();
      result.keptRunningOnClose = Boolean(window);
      if (result.keptRunningOnClose) {
        restoreWindow();
        await window.webContents.executeJavaScript('window.CaveqisDesktop?.setWindowOptions("quit","en")');
      }
      result.ok = result.ok && result.keptRunningOnClose && closeBehavior === "quit";
    } else {
      result.ok = result.ok && closeBehavior === "quit";
    }
    result.profile = app.getPath("userData");
    writeFileSync(smokeReport, JSON.stringify(result, null, 2));
    if (result.ok) window.close();
    else app.exit(1);
  }
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", restoreWindow);
  app.on("activate", restoreWindow);
  ipcMain.handle("caveqis:open-external", async (event, rawUrl) => {
    if (!window || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame) return false;
    const safeUrl = isAllowedRepoUrl(rawUrl);
    if (!safeUrl) return false;
    await shell.openExternal(safeUrl);
    return true;
  });
  ipcMain.handle("caveqis:check-update", async (event, includePrerelease = false) => {
    if (!window || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame) {
      return { ok: false };
    }
    const allowPrerelease = Boolean(includePrerelease);
    if (!updateSession) {
      updateSession = session.fromPartition("caveqis-update", { cache: false });
      updateSession.webRequest.onBeforeRequest((details, callback) => {
        let allowed = false;
        try {
          const parsed = new URL(details.url);
          allowed = parsed.protocol === "https:"
            && (parsed.hostname === "api.github.com" || parsed.hostname === "github.com");
        } catch { allowed = false; }
        callback({ cancel: !allowed });
      });
    }
    const currentVersion = app.getVersion();
    const userAgent = `CAVEQIS/${currentVersion}`;
    const apiUrl = allowPrerelease
      ? "https://api.github.com/repos/fengyundn/caveqis/releases?per_page=10"
      : "https://api.github.com/repos/fengyundn/caveqis/releases/latest";
    const fetchWithTimeout = async (url, options, timeoutMs) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        return await updateSession.fetch(url, { ...options, signal: controller.signal });
      } finally {
        clearTimeout(timer);
      }
    };
    try {
      try {
        const response = await fetchWithTimeout(apiUrl, {
          headers: {
            Accept: "application/vnd.github+json",
            "User-Agent": userAgent,
          },
        }, 6500);
        if (response.ok) {
          let finalHost = "";
          try { finalHost = new URL(response.url).hostname; } catch { finalHost = ""; }
          if (!finalHost || finalHost === "api.github.com") {
            const text = await response.text();
            if (text.length <= 524288) {
              const data = pickRelease(JSON.parse(text), allowPrerelease);
              const tag = String(data?.tag_name || "").trim();
              if (tag) {
                const platform = desktopPlatformKey();
                const htmlUrl = isAllowedRepoUrl(data?.html_url) || "https://github.com/fengyundn/caveqis/releases";
                const downloadUrl = matchAssetDownloadUrl(data?.assets, platform, tag);
                return {
                  ok: true,
                  currentVersion,
                  latestVersion: tag.replace(/^v/i, ""),
                  releaseTag: tag,
                  releaseName: String(data?.name || tag),
                  releaseUrl: htmlUrl,
                  downloadUrl,
                  platform,
                  prerelease: Boolean(data?.prerelease),
                  body: String(data?.body || "").slice(0, 32768),
                  publishedAt: String(data?.published_at || ""),
                };
              }
            }
          }
        }
      } catch { /* Fall through to GitHub release redirect fallback. */ }

      const fallback = await fetchWithTimeout("https://github.com/fengyundn/caveqis/releases/latest", {
        headers: { "User-Agent": userAgent },
        redirect: "manual",
      }, 7500);
      const candidate = fallback.headers.get("location") || fallback.url || "";
      const safeUrl = isAllowedRepoUrl(candidate);
      if (!safeUrl) return { ok: false };
      const match = /\/releases\/tag\/([^/?#]+)/i.exec(new URL(safeUrl).pathname);
      if (!match) return { ok: false };
      const tag = decodeURIComponent(match[1]).trim();
      if (!tag) return { ok: false };
      const platform = desktopPlatformKey();
      return {
        ok: true,
        currentVersion,
        latestVersion: tag.replace(/^v/i, ""),
        releaseTag: tag,
        releaseName: tag,
        releaseUrl: safeUrl,
        downloadUrl: defaultDownloadUrl(platform, tag),
        platform,
        prerelease: tag.includes("-"),
        body: "",
        publishedAt: "",
      };
    } catch {
      return { ok: false };
    }
  });
  ipcMain.on("caveqis:storage-load-sync", (event) => {
    if (!window || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame) {
      event.returnValue = {};
      return;
    }
    event.returnValue = { ...loadPersistedStorage() };
  });
  ipcMain.on("caveqis:storage-set", (event, key, value) => {
    if (!window || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame) return;
    if (typeof key !== "string" || !key || key.length > 128 || typeof value !== "string") return;
    if (Buffer.byteLength(value, "utf8") > 512 * 1024) return;
    const store = loadPersistedStorage();
    if (!(key in store) && Object.keys(store).length >= MAX_STORAGE_KEYS) return;
    store[key] = value;
    flushPersistedStorage();
  });
  ipcMain.on("caveqis:storage-remove", (event, key) => {
    if (!window || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame) return;
    if (typeof key !== "string" || !key) return;
    const store = loadPersistedStorage();
    if (key in store) {
      delete store[key];
      flushPersistedStorage();
    }
  });
  ipcMain.handle("caveqis:window-visibility", (event, visible) => {
    if (!window || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame) return false;
    if (visible) restoreWindow();
    else backgroundWindow();
    return true;
  });
  ipcMain.handle("caveqis:window-options", (event, behavior, language) => {
    if (!window || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame) return;
    if (!["background", "quit"].includes(behavior) || !["en", "zh"].includes(language)) return;
    closeBehavior = behavior;
    windowLanguage = language;
    if (!tray) return;
    if (closeBehavior === "quit") {
      tray.destroy();
      tray = null;
    } else {
      updateTrayMenu();
    }
  });
  app.on("window-all-closed", () => app.quit());
  app.on("before-quit", () => {
    markClosing();
    stopEngine();
  });
  app.on("will-quit", stopEngine);
  app.whenReady().then(openWindow).catch(fail);
}
