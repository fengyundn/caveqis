const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("CaveqisDesktop", {
  setWindowOptions(behavior, language) {
    return ipcRenderer.invoke("caveqis:window-options", behavior, language);
  },
  openExternal(url) {
    return ipcRenderer.invoke("caveqis:open-external", url);
  },
  checkUpdate(options = {}) {
    return ipcRenderer.invoke("caveqis:check-update", Boolean(options?.prerelease));
  },
});
