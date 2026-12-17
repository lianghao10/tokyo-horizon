const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktopApp', {
  isDesktop: true,
  toggleFullscreen: () => ipcRenderer.send('app:toggle-fullscreen'),
  quitApp: () => ipcRenderer.send('app:quit'),
  onNativeKey: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('native-key', handler);
    return () => ipcRenderer.removeListener('native-key', handler);
  },
});
