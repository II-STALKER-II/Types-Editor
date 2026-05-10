const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('electronAPI', {
  saveFile: (content, defaultName, filters) => ipcRenderer.invoke('save-file-dialog', { content, defaultName, filters }),
  openFile: () => ipcRenderer.invoke('open-file-dialog'),
  openFolder: () => ipcRenderer.invoke('open-folder-dialog'),
  exportFolder: (files) => ipcRenderer.invoke('export-folder-dialog', { files }),
  onFileOpened: (cb) => ipcRenderer.on('file-opened', (e, d) => cb(d)),
  onRequestSave: (cb) => ipcRenderer.on('request-save', () => cb()),
  onRequestOpenFolder: (cb) => ipcRenderer.on('request-open-folder', () => cb()),
  removeAllListeners: (ch) => ipcRenderer.removeAllListeners(ch)
});
