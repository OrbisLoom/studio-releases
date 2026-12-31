const { contextBridge, ipcRenderer } = require('electron');

const platform =
  process.platform === 'darwin' || process.platform === 'win32' || process.platform === 'linux'
    ? process.platform
    : 'linux';

contextBridge.exposeInMainWorld('orbisDesktop', {
  platform,
  getDaemonConfig: () => ipcRenderer.invoke('orbis:getDaemonConfig'),
  pickFolder: () => ipcRenderer.invoke('orbis:pickFolder'),
  openExternal: (url) => ipcRenderer.invoke('orbis:openExternal', url),
  installAgentConfig: (tool) => ipcRenderer.invoke('orbis:installAgentConfig', tool),
  getWindowState: () => ipcRenderer.invoke('orbis:getWindowState'),
  minimizeWindow: () => ipcRenderer.invoke('orbis:windowMinimize'),
  toggleMaximizeWindow: () => ipcRenderer.invoke('orbis:windowToggleMaximize'),
  closeWindow: () => ipcRenderer.invoke('orbis:windowClose'),
  setTheme: (theme) => ipcRenderer.invoke('orbis:setTheme', theme),
  onWindowStateChange: (listener) => {
    if (typeof listener !== 'function') return () => {};
    const handler = (_ev, state) => listener(state);
    ipcRenderer.on('orbis:windowStateChanged', handler);
    return () => {
      ipcRenderer.removeListener('orbis:windowStateChanged', handler);
    };
  },
  // Dual-layer zero-interruption hot-upgrade API
  getUpdateState: () => ipcRenderer.invoke('orbis:getUpdateState'),
  checkForUpdates: () => ipcRenderer.invoke('orbis:checkForUpdates'),
  applyUpdate: () => ipcRenderer.invoke('orbis:applyUpdate'),
  onUpdateStateChange: (listener) => {
    if (typeof listener !== 'function') return () => {};
    const handler = (_ev, state) => listener(state);
    ipcRenderer.on('orbis:updateStateChanged', handler);
    return () => {
      ipcRenderer.removeListener('orbis:updateStateChanged', handler);
    };
  },
});
