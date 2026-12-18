const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("CaveqisDesktop", {
  setWindowOptions(behavior, language) {
    return ipcRenderer.invoke("caveqis:window-options", behavior, language);
  },
  setWindowVisibility(visible) {
    return ipcRenderer.invoke("caveqis:window-visibility", Boolean(visible));
  },
  openExternal(url) {
    return ipcRenderer.invoke("caveqis:open-external", url);
  },
  checkUpdate(options = {}) {
    return ipcRenderer.invoke("caveqis:check-update", Boolean(options?.prerelease));
  },
  loadStorageSync() {
    try {
      const data = ipcRenderer.sendSync("caveqis:storage-load-sync");
      return data && typeof data === "object" ? data : {};
    } catch {
      return {};
    }
  },
  setStorageItem(key, value) {
    ipcRenderer.send("caveqis:storage-set", String(key), String(value));
  },
  removeStorageItem(key) {
    ipcRenderer.send("caveqis:storage-remove", String(key));
  },
});
