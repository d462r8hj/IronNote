const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('ironnoteNative', {
  platform: process.platform === 'darwin' ? 'macOS' : process.platform === 'linux' ? 'Linux' : process.platform,
  pickFolder: () => ipcRenderer.invoke('ironnote:pickFolder'),
  readText: (dir, name) => ipcRenderer.invoke('ironnote:readText', dir, name),
  writeText: (dir, name, text) => ipcRenderer.invoke('ironnote:writeText', dir, name, text),
});
