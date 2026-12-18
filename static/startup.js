(() => {
  "use strict";
  function hydratePersistentStorage() {
    try {
      const persisted = window.CaveqisDesktop?.loadStorageSync?.() ?? window.__caveqisBootstrapStorage;
      if (persisted && typeof persisted === "object") {
        for (const [key, value] of Object.entries(persisted)) {
          if (typeof key === "string" && typeof value === "string") {
            localStorage.setItem(key, value);
          }
        }
        // Seed native storage from any existing localStorage keys (e.g. first launch after upgrade).
        const mirror = window.CaveqisDesktop?.setStorageItem
          ? (k, v) => window.CaveqisDesktop.setStorageItem(k, v)
          : (window.CaveqisPlatform?.setStorageItem ? (k, v) => window.CaveqisPlatform.setStorageItem(k, v) : null);
        if (mirror) {
          for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (!key || Object.hasOwn(persisted, key)) continue;
            if (key.startsWith("caveqis-") || key.startsWith("shuyan-")) {
              const raw = localStorage.getItem(key);
              if (typeof raw === "string") mirror(key, raw);
            }
          }
        }
      }
    } catch { /* Ignore storage hydration errors in restricted environments. */ }
  }
  hydratePersistentStorage();

  function preference(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
    catch { return fallback; }
  }

  const theme = preference("shuyan-theme", "system");
  const dark = theme === "dark" || theme === "system" &&
    (window.CaveqisNative?.isSystemDark?.() ?? window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.body.classList.toggle("dark", dark);
  if (preference("caveqis-startup-animation", true) === false) return;

  const splash = document.getElementById("app-splash");
  if (!splash) return;
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  const duration = reduced ? 320 : 1350;
  let started = false;
  const play = () => {
    if (started) return;
    started = true;
    splash.classList.add("playing");
    window.setTimeout(() => {
      splash.hidden = true;
      splash.classList.remove("playing");
    }, duration);
  };
  splash.hidden = false;
  if (/\bElectron\//.test(navigator.userAgent)) {
    window.addEventListener("caveqis-window-shown", play, {once:true});
    // Safety fallback if the host window shown event already fired before startup ran.
    window.setTimeout(play, 1200);
  } else {
    play();
  }
})();
