(() => {
  "use strict";

  const bridge = window.webkit?.messageHandlers?.caveqis;
  if (!bridge && !window.__caveqisIOS) return;

  const pendingCalc = new Map();
  const pendingMcp = new Map();
  const pendingUpdates = new Map();
  let nextId = 1;
  let worker = null;
  const localized = (en, zh) => document.documentElement.lang.startsWith("zh") ? zh : en;

  document.documentElement.classList.add("mobile-app", "ios-app");
  window.CaveqisMobileSheet?.init?.();

  function response(payload) {
    return { json: async () => (typeof payload === "string" ? JSON.parse(payload) : payload) };
  }

  function ensureWorker() {
    if (worker) return worker;
    worker = new Worker("static/ios-worker.js");
    worker.addEventListener("message", (event) => {
      const { id, type, ok, payload } = event.data || {};
      const entry = pendingCalc.get(id);
      if (!entry) return;
      pendingCalc.delete(id);
      clearTimeout(entry.timer);
      if (type === "health") {
        entry.resolve(response({ ok: Boolean(ok), engine: "SymPy", timeout: 12, version: "2.8.0" }));
      } else if (type === "mcp") {
        entry.resolve(payload);
      } else {
        entry.resolve(response(payload));
      }
    });
    worker.addEventListener("error", () => {
      resetWorker('{"ok":false,"error":"无法连接计算服务，请确认工具箱服务正在运行。"}');
    });
    return worker;
  }

  function resetWorker(fallbackPayload) {
    if (worker) {
      try { worker.terminate(); } catch { /* Ignore termination errors. */ }
      worker = null;
    }
    for (const [id, entry] of pendingCalc.entries()) {
      clearTimeout(entry.timer);
      pendingCalc.delete(id);
      entry.resolve(entry.isMcp ? JSON.stringify({ status: 500, body: "" }) : response(fallbackPayload));
    }
  }

  function postNative(action, data = {}) {
    bridge?.postMessage({ action, ...data });
  }

  window.CaveqisNative = {
    isSystemDark() {
      if (typeof window.__caveqisSystemDark === "boolean") return window.__caveqisSystemDark;
      return window.matchMedia("(prefers-color-scheme: dark)").matches;
    },
  };

  window.CaveqisPlatform = {
    request(url, options = {}) {
      if (url === "api/health") {
        const id = nextId++;
        return new Promise((resolve) => {
          const timer = setTimeout(() => {
            pendingCalc.delete(id);
            resolve(response({ ok: true, engine: "SymPy", timeout: 12, version: "2.8.0" }));
          }, 25000);
          pendingCalc.set(id, { resolve, timer });
          ensureWorker().postMessage({ id, type: "health" });
        });
      }
      if (url !== "api/calculate") return null;
      const id = nextId++;
      return new Promise((resolve, reject) => {
        const abort = () => {
          const entry = pendingCalc.get(id);
          if (entry) clearTimeout(entry.timer);
          pendingCalc.delete(id);
          reject(new DOMException("Aborted", "AbortError"));
        };
        if (options.signal?.aborted) {
          abort();
          return;
        }
        options.signal?.addEventListener("abort", abort, { once: true });
        const timer = setTimeout(() => {
          options.signal?.removeEventListener("abort", abort);
          resetWorker('{"ok":false,"error":"计算超过 12 秒已停止，请减小问题规模或简化表达式。"}');
        }, 16000);
        pendingCalc.set(id, {
          timer,
          resolve: (res) => {
            options.signal?.removeEventListener("abort", abort);
            resolve(res);
          },
        });
        ensureWorker().postMessage({ id, type: "calculate", payload: options.body });
      });
    },
    isSystemDark() {
      return window.CaveqisNative.isSystemDark();
    },
    setTheme(dark) {
      postNative("setTheme", { dark: Boolean(dark) });
    },
    hideKeyboard() {
      postNative("hideKeyboard");
    },
    configureMcp(enabled) {
      const id = nextId++;
      return new Promise((resolve) => {
        const timer = setTimeout(() => {
          pendingMcp.delete(id);
          resolve({ enabled: false, error: true });
        }, 6000);
        pendingMcp.set(id, (status) => {
          clearTimeout(timer);
          resolve(status);
        });
        postNative("configureMcp", { id, enabled: Boolean(enabled) });
      });
    },
    receiveMcp(id, payload) {
      const status = typeof payload === "string" ? JSON.parse(payload) : payload;
      const finish = pendingMcp.get(id);
      pendingMcp.delete(id);
      finish?.(status);
      if (id === 0) window.dispatchEvent(new CustomEvent("caveqis-mcp-status", { detail: status }));
    },
    handleMcpRequest(reqId, bodyText) {
      const id = nextId++;
      const timer = setTimeout(() => {
        pendingCalc.delete(id);
        postNative("mcpReply", { reqId, status: 504, body: "" });
      }, 15000);
      pendingCalc.set(id, {
        isMcp: true,
        timer,
        resolve: (raw) => {
          try {
            const parsed = JSON.parse(raw);
            postNative("mcpReply", { reqId, status: parsed.status || 200, body: parsed.body || "" });
          } catch {
            postNative("mcpReply", { reqId, status: 500, body: "" });
          }
        },
      });
      ensureWorker().postMessage({ id, type: "mcp", payload: bodyText });
    },
    copyText(text) {
      postNative("copyText", { text });
    },
    setStorageItem(key, value) {
      postNative("storageSet", { key: String(key), value: String(value) });
    },
    removeStorageItem(key) {
      postNative("storageRemove", { key: String(key) });
    },
    openExternal(url) {
      postNative("openExternal", { url });
    },
    checkUpdate(options = {}) {
      const id = nextId++;
      return new Promise((resolve) => {
        const timer = setTimeout(() => {
          pendingUpdates.delete(id);
          resolve({ ok: false });
        }, 16000);
        pendingUpdates.set(id, (payload) => {
          clearTimeout(timer);
          resolve(payload);
        });
        postNative("checkUpdate", { id, prerelease: Boolean(options?.prerelease) });
      });
    },
    receiveUpdate(id, payload) {
      const finish = pendingUpdates.get(id);
      pendingUpdates.delete(id);
      try {
        finish?.(typeof payload === "string" ? JSON.parse(payload) : payload);
      } catch {
        finish?.({ ok: false });
      }
    },
    saveFile(name, blob) {
      const reader = new FileReader();
      reader.addEventListener("load", () => {
        const encoded = String(reader.result || "").split(",", 2)[1] || "";
        postNative("saveFile", { name, type: blob.type.split(";", 1)[0], data: encoded });
      });
      reader.addEventListener("error", () => this.fileStatus("save-error"));
      reader.readAsDataURL(blob);
    },
    fileStatus(code) {
      const messages = {
        saved: localized("File saved", "文件已保存"),
        "save-error": localized("Could not save the file", "无法保存文件"),
      };
      if (messages[code]) window.toast?.(messages[code]);
    },
  };
})();
