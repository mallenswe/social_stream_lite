'use strict';

const { contextBridge, ipcRenderer, webFrame } = require('electron');

contextBridge.exposeInMainWorld('__sslBridge', {
  emitMessage(payload) {
    ipcRenderer.send('source:message', payload);
  },
  emitDelete(payload) {
    ipcRenderer.send('source:delete', payload);
  },
  emitStatus(status) {
    ipcRenderer.send('source:status', status);
  }
});

// Intercept Kick's Pusher WebSocket in MAIN world before Kick scripts open it,
// so moderator message deletions and chatroom clears sync instantly.
try {
  const host = (typeof location !== 'undefined' && location.hostname) ? location.hostname.toLowerCase() : '';
  if (host.includes('kick.com') || host === '127.0.0.1' || host === 'localhost') {
    webFrame.executeJavaScript(`(function () {
      if (window.__sslKickWsHooked || typeof window.WebSocket !== 'function') return;
      window.__sslKickWsHooked = true;
      const NativeWebSocket = window.WebSocket;
      function parsePusherDelete(raw) {
        if (typeof raw !== 'string' || !raw.includes('Event')) return;
        try {
          const frame = JSON.parse(raw);
          const ev = String(frame.event || '');
          if (ev === 'App\\\\Events\\\\MessageDeletedEvent' || ev === 'App\\\\Events\\\\ChatMessageDeletedEvent') {
            const inner = typeof frame.data === 'string' ? JSON.parse(frame.data) : (frame.data || {});
            const msgId = (inner.message && inner.message.id) || inner.message_id || inner.id || '';
            if (msgId && window.__sslBridge && typeof window.__sslBridge.emitDelete === 'function') {
              window.__sslBridge.emitDelete({ platform: 'kick', id: 'kick:' + String(msgId) });
            }
          } else if (ev === 'App\\\\Events\\\\ChatroomClearEvent') {
            if (window.__sslBridge && typeof window.__sslBridge.emitDelete === 'function') {
              window.__sslBridge.emitDelete({ platform: 'kick', clearPlatform: true });
            }
          }
        } catch {}
      }
      function HookedWebSocket(url, protocols) {
        const ws = protocols !== undefined ? new NativeWebSocket(url, protocols) : new NativeWebSocket(url);
        try {
          ws.addEventListener('message', (event) => parsePusherDelete(event && event.data));
        } catch {}
        return ws;
      }
      HookedWebSocket.prototype = NativeWebSocket.prototype;
      Object.defineProperties(HookedWebSocket, {
        CONNECTING: { value: NativeWebSocket.CONNECTING },
        OPEN: { value: NativeWebSocket.OPEN },
        CLOSING: { value: NativeWebSocket.CLOSING },
        CLOSED: { value: NativeWebSocket.CLOSED }
      });
      window.WebSocket = HookedWebSocket;
    })();`).catch(() => {});
  }
} catch {}
