const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  listClips: () => ipcRenderer.invoke('clips:list'),
  clipThumb: (file) => ipcRenderer.invoke('clips:thumb', file),
  clipDuration: (file) => ipcRenderer.invoke('clips:duration', file),
  deleteClip: (file) => ipcRenderer.invoke('clips:delete', file),
  revealClip: (file) => ipcRenderer.invoke('clips:reveal', file),
  openExternal: (file) => ipcRenderer.invoke('clips:open-external', file),
  saveClip: () => ipcRenderer.invoke('clips:save'),
  openFolder: () => ipcRenderer.invoke('folder:open'),
  chooseFolder: () => ipcRenderer.invoke('folder:choose'),
  bufferStatus: () => ipcRenderer.invoke('buffer:status'),
  startBuffer: () => ipcRenderer.invoke('buffer:start'),
  stopBuffer: () => ipcRenderer.invoke('buffer:stop'),
  listMonitors: () => ipcRenderer.invoke('monitors:list'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (patch) => ipcRenderer.invoke('settings:set', patch),
  appInfo: () => ipcRenderer.invoke('app:info'),
  hideWindow: () => ipcRenderer.invoke('app:hide'),
  onClipsChanged: (cb) => {
    const handler = () => cb();
    ipcRenderer.on('clips:changed', handler);
    return () => ipcRenderer.removeListener('clips:changed', handler);
  },
  onBufferStatus: (cb) => {
    const handler = (_e, status) => cb(status);
    ipcRenderer.on('buffer:status', handler);
    return () => ipcRenderer.removeListener('buffer:status', handler);
  },
  onClipSaved: (cb) => {
    const handler = (_e, clip) => cb(clip);
    ipcRenderer.on('clip:saved', handler);
    return () => ipcRenderer.removeListener('clip:saved', handler);
  },
  onToast: (cb) => {
    const handler = (_e, message) => cb(message);
    ipcRenderer.on('toast', handler);
    return () => ipcRenderer.removeListener('toast', handler);
  }
});
