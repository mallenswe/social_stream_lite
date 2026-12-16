'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('__sslBridge', {
  emitMessage(payload) {
    ipcRenderer.send('source:message', payload);
  },
  emitStatus(status) {
    ipcRenderer.send('source:status', status);
  }
});
