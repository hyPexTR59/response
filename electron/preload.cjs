const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("movaDesktop", {
  getAppInfo: () => ipcRenderer.invoke("desktop:get-app-info"),
  openExternal: (url) => ipcRenderer.invoke("desktop:open-external", url),
  showError: (payload) => ipcRenderer.invoke("desktop:show-error", payload),
  minimizeToTray: () => ipcRenderer.invoke("desktop:minimize-to-tray"),
  autoDetectChatroom: (payload) => ipcRenderer.invoke("desktop:auto-detect-chatroom", payload),
});
