'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('sslApi', {
  getAppVersion: () => ipcRenderer.invoke('app:getVersion'),

  getSettings: () => ipcRenderer.invoke('settings:get'),
  updateSettings: (patch) => ipcRenderer.invoke('settings:update', patch),

  setPinned: (pinned) => ipcRenderer.invoke('window:setPinned', Boolean(pinned)),
  minimizeWindow: () => ipcRenderer.invoke('window:minimize'),
  closeWindow: () => ipcRenderer.invoke('window:close'),
  beginTitleDrag: () => ipcRenderer.send('window:beginTitleDrag'),
  updateTitleDrag: () => ipcRenderer.send('window:updateTitleDrag'),
  endTitleDrag: () => ipcRenderer.send('window:endTitleDrag'),

  getOverlayState: () => ipcRenderer.invoke('overlay:getState'),
  setOverlayUiBusy: (busy) => ipcRenderer.send('overlay:setUiBusy', Boolean(busy)),
  enterOverlayPassthrough: () => ipcRenderer.invoke('overlay:enterPassthrough'),

  getObsInfo: () => ipcRenderer.invoke('obs:getInfo'),
  sendObsTestMessage: () => ipcRenderer.invoke('obs:sendTestMessage'),

  getYouTubeAuthStatus: () => ipcRenderer.invoke('youtube:getAuthStatus'),
  signInYouTube: (creds) => ipcRenderer.invoke('youtube:signIn', creds),
  signOutYouTube: () => ipcRenderer.invoke('youtube:signOut'),

  getUpdateStatus: () => ipcRenderer.invoke('updates:getStatus'),
  checkForUpdates: () => ipcRenderer.invoke('updates:check'),
  downloadUpdate: () => ipcRenderer.invoke('updates:download'),
  installUpdateNow: () => ipcRenderer.invoke('updates:install'),
  setAutoUpdate: (enabled) => ipcRenderer.invoke('updates:setAutoUpdate', Boolean(enabled)),
  openExternalUrl: (url) => ipcRenderer.invoke('app:openExternal', url),

  getStatuses: () => ipcRenderer.invoke('sources:getStatuses'),
  connectPlatform: (platform, input) => ipcRenderer.invoke('sources:connect', { platform, input }),
  disconnectPlatform: (platform) => ipcRenderer.invoke('sources:disconnect', { platform }),
  openLogin: (platform) => ipcRenderer.invoke('sources:openLogin', { platform }),
  showSourceWindow: (platform) => ipcRenderer.invoke('sources:showWindow', { platform }),

  sendReply: (target, text) => ipcRenderer.invoke('chat:sendReply', { target, text }),

  onMessage: (callback) => {
    const handler = (_event, msg) => callback(msg);
    ipcRenderer.on('chat:message', handler);
    return () => ipcRenderer.removeListener('chat:message', handler);
  },
  onDelete: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('chat:delete', handler);
    return () => ipcRenderer.removeListener('chat:delete', handler);
  },
  onStatuses: (callback) => {
    const handler = (_event, statuses) => callback(statuses);
    ipcRenderer.on('sources:statuses', handler);
    return () => ipcRenderer.removeListener('sources:statuses', handler);
  },
  onOverlayState: (callback) => {
    const handler = (_event, state) => callback(state);
    ipcRenderer.on('overlay:state', handler);
    return () => ipcRenderer.removeListener('overlay:state', handler);
  },
  onObsStatus: (callback) => {
    const handler = (_event, info) => callback(info);
    ipcRenderer.on('obs:status', handler);
    return () => ipcRenderer.removeListener('obs:status', handler);
  },
  onYouTubeAuthStatus: (callback) => {
    const handler = (_event, status) => callback(status);
    ipcRenderer.on('youtube:authStatus', handler);
    return () => ipcRenderer.removeListener('youtube:authStatus', handler);
  },
  onUpdateStatus: (callback) => {
    const handler = (_event, status) => callback(status);
    ipcRenderer.on('updates:status', handler);
    return () => ipcRenderer.removeListener('updates:status', handler);
  }
});
