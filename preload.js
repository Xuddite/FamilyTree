/* preload.js — the only bridge between the screens and the computer.
 * The page gets these few functions and nothing else (no general file or system access). */
'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('ftNative', {
  openDialog: () => ipcRenderer.invoke('openDialog'),
  openPath: (p) => ipcRenderer.invoke('openPath', p),
  save: (p, text) => ipcRenderer.invoke('save', p, text),
  saveAsDialog: (name, text) => ipcRenderer.invoke('saveAsDialog', name, text),
  exportDialog: (name, text, kind) => ipcRenderer.invoke('exportDialog', name, text, kind),
  getStartup: () => ipcRenderer.invoke('getStartup'),
  recent: () => ipcRenderer.invoke('recent'),
  printToPDF: (name) => ipcRenderer.invoke('printToPDF', name),
  setTitle: (t) => ipcRenderer.send('setTitle', t),
  setTreePath: (p) => ipcRenderer.send('setTreePath', p),
  addPhotos: (base, many) => ipcRenderer.invoke('addPhotos', base, many),
  openPhoto: (base, file) => ipcRenderer.invoke('openPhoto', base, file),
  setDirty: (d) => ipcRenderer.send('setDirty', d),
  closeNow: () => ipcRenderer.send('closeNow'),
  pathForFile: (file) => { try { return webUtils.getPathForFile(file) || null; } catch (e) { return null; } },
  logError: (msg) => ipcRenderer.send('logError', String(msg)),
  saveRecovery: (text, info) => ipcRenderer.send('saveRecovery', text, info),
  clearRecovery: () => ipcRenderer.send('clearRecovery'),
  getRecovery: () => ipcRenderer.invoke('getRecovery'),
  restoreRecovery: () => ipcRenderer.invoke('restoreRecovery'),
  recoveryRestored: () => ipcRenderer.send('recoveryRestored'),
  getSettings: () => ipcRenderer.invoke('getSettings'),
  setSetting: (key, value) => ipcRenderer.invoke('setSetting', key, value),
  chooseFolder: (kind) => ipcRenderer.invoke('chooseFolder', kind),
  clearFolder: (kind) => ipcRenderer.invoke('clearFolder', kind),
  openFolder: (kind) => ipcRenderer.invoke('openFolder', kind),
  getTreeColor: () => ipcRenderer.invoke('getTreeColor'),
  setTreeColor: (color) => ipcRenderer.invoke('setTreeColor', color),
  version: () => ipcRenderer.invoke('version'),
  onMenu: (cb) => ipcRenderer.on('menu', (e, cmd, arg) => cb(cmd, arg)),
  onCloseRequest: (cb) => ipcRenderer.on('close-request', () => cb()),
});
