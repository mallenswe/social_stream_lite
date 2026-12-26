'use strict';

const fs = require('fs');
const path = require('path');
const { app, BrowserWindow, ipcMain, Menu, screen, shell, safeStorage } = require('electron');
const { SettingsStore } = require('../shared/settingsStore');
const { OverlayController } = require('../shared/overlayController');
const { SourceManager } = require('./sourceManager');
const { ObsLocalServer } = require('./obsServer');
const { YouTubeOAuthManager } = require('./youtubeOAuth');
const { UpdateManager } = require('./updateManager');

// Prevent Windows Security "Choose a passkey" popups inside embedded login windows
app.commandLine.appendSwitch('disable-features', 'WebAuthentication,WebAuthnRemoteDesktopSupport');

if (process.env.SSL_USER_DATA_DIR) {
  app.setPath('userData', process.env.SSL_USER_DATA_DIR);
}

let mainWindow = null;
let settingsStore = null;
let sourceManager = null;
let obsServer = null;
let youtubeOAuth = null;
let updateManager = null;
let overlayController = null;
let overlayPollTimer = null;
let lastOverlayStateKey = '';
let lastIgnoreMouseEvents = null;
let simulatedCursorInside = null; // Used by automated tests for deterministic hover verification
let boundsSaveTimer = null;
let titleDragState = null;

function migrateLegacySettingsIfNeeded(targetSettingsPath) {
  try {
    if (process.env.SSL_USER_DATA_DIR || fs.existsSync(targetSettingsPath)) return;
    const legacyPath = path.join(app.getPath('appData'), 'social-stream-lite', 'settings.json');
    if (fs.existsSync(legacyPath)) {
      fs.mkdirSync(path.dirname(targetSettingsPath), { recursive: true });
      fs.copyFileSync(legacyPath, targetSettingsPath);
    }
  } catch {
    // Best-effort migration only
  }
}

function isBoundsVisible(bounds) {
  if (!bounds || bounds.x === null || bounds.y === null) return false;
  const displays = screen.getAllDisplays();
  return displays.some((display) => {
    const area = display.workArea;
    return (
      bounds.x < area.x + area.width - 40 &&
      bounds.x + bounds.width > area.x + 40 &&
      bounds.y < area.y + area.height - 40 &&
      bounds.y + bounds.height > area.y + 40
    );
  });
}

function applyPinnedState(win, pinned) {
  if (!win || win.isDestroyed()) return;
  if (pinned) {
    win.setAlwaysOnTop(true, 'screen-saver');
  } else {
    win.setAlwaysOnTop(false);
  }
}

function applyOverlayState(state, forceEmit = false) {
  if (!mainWindow || mainWindow.isDestroyed()) return;

  if (lastIgnoreMouseEvents !== state.ignoreMouseEvents) {
    lastIgnoreMouseEvents = state.ignoreMouseEvents;
    if (state.ignoreMouseEvents) {
      mainWindow.setIgnoreMouseEvents(true, { forward: true });
    } else {
      mainWindow.setIgnoreMouseEvents(false);
    }
  }

  const key = `${state.enabled}|${state.mode}|${state.passthrough}|${state.hoverDelayMs}|${Math.round(state.hoverProgress * 50)}`;
  if (forceEmit || key !== lastOverlayStateKey) {
    lastOverlayStateKey = key;
    mainWindow.webContents.send('overlay:state', state);
  }
}

function startOverlayPolling() {
  if (overlayPollTimer) return;
  overlayPollTimer = setInterval(() => {
    if (!mainWindow || mainWindow.isDestroyed() || !overlayController) return;
    if (!overlayController.enabled) return;
    if (typeof simulatedCursorInside === 'boolean') return;

    const point = screen.getCursorScreenPoint();
    const bounds = mainWindow.getBounds();
    const isInside = OverlayController.isPointInBounds(point, bounds);

    const state = overlayController.tick(isInside, Date.now());
    applyOverlayState(state);
  }, 80);
}

function stopOverlayPolling() {
  if (overlayPollTimer) {
    clearInterval(overlayPollTimer);
    overlayPollTimer = null;
  }
}

function syncOverlayPolling() {
  if (overlayController && overlayController.enabled) {
    startOverlayPolling();
  } else {
    stopOverlayPolling();
  }
}

function createMainWindow() {
  const settings = settingsStore.get();
  const bounds = settings.windowBounds;

  const winOptions = {
    title: 'GlassChat',
    width: bounds.width,
    height: bounds.height,
    minWidth: 160,
    minHeight: 100,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    roundedCorners: false,
    resizable: true,
    autoHideMenuBar: true,
    icon: path.join(__dirname, '..', '..', 'assets', 'icons', 'app-icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  };

  if (isBoundsVisible(bounds)) {
    winOptions.x = bounds.x;
    winOptions.y = bounds.y;
  }

  mainWindow = new BrowserWindow(winOptions);
  Menu.setApplicationMenu(null);
  applyPinnedState(mainWindow, settings.pinned);

  const scheduleBoundsSave = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (boundsSaveTimer) clearTimeout(boundsSaveTimer);
    boundsSaveTimer = setTimeout(() => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      const b = mainWindow.getBounds();
      settingsStore.update({
        windowBounds: { x: b.x, y: b.y, width: b.width, height: b.height }
      });
    }, 250);
  };

  mainWindow.on('move', scheduleBoundsSave);
  mainWindow.on('resize', scheduleBoundsSave);
  mainWindow.on('closed', () => {
    stopOverlayPolling();
    mainWindow = null;
    if (sourceManager) sourceManager.destroyAll();
    if (youtubeOAuth) youtubeOAuth.cancelPendingAuth();
    if (updateManager) updateManager.destroy();
    if (obsServer) obsServer.stop().catch(() => {});
    app.quit();
  });

  mainWindow.webContents.once('did-finish-load', () => {
    if (overlayController) {
      applyOverlayState(overlayController.getState(0), true);
      syncOverlayPolling();
    }
    const current = settingsStore.get();
    sourceManager.syncChannels(current.channels).catch(() => {});
  });

  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
}

// Exposed on global for Playwright main-process evaluation in E2E tests
global.__sslOverlayTestHooks = {
  getState: () => (overlayController ? overlayController.getState(0) : null),
  getIgnoreMouseEvents: () => Boolean(lastIgnoreMouseEvents),
  getObsInfo: () => (obsServer ? obsServer.getInfo() : null),
  getUpdateStatus: () => (updateManager ? updateManager.getStatus() : null),
  setSimulatedCursorInside: (val) => {
    simulatedCursorInside = typeof val === 'boolean' ? val : null;
  },
  tickNow: (isInside, now) => {
    if (!overlayController) return null;
    const state = overlayController.tick(Boolean(isInside), typeof now === 'number' ? now : Date.now());
    applyOverlayState(state, true);
    return state;
  },
  enterPassthroughNow: () => {
    if (!overlayController) return null;
    const state = overlayController.setImmediatePassthrough();
    applyOverlayState(state, true);
    return state;
  }
};

function registerIpc() {
  ipcMain.handle('app:getVersion', () => app.getVersion());

  ipcMain.handle('settings:get', () => settingsStore.get());

  ipcMain.handle('settings:update', (_event, patch) => {
    const updated = settingsStore.update(patch);
    if (patch && typeof patch.pinned === 'boolean') {
      applyPinnedState(mainWindow, updated.pinned);
    }
    if (patch && patch.overlay && overlayController) {
      const state = overlayController.configure(updated.overlay);
      applyOverlayState(state, true);
      syncOverlayPolling();
    }
    if (patch && patch.appearance && obsServer) {
      obsServer.pushAppearance(updated.appearance);
    }
    if (patch && patch.updates && typeof patch.updates.autoUpdate === 'boolean' && updateManager) {
      updateManager.setAutoUpdate(updated.updates.autoUpdate);
    }
    return updated;
  });

  ipcMain.handle('window:setPinned', (_event, pinned) => {
    const updated = settingsStore.update({ pinned: Boolean(pinned) });
    applyPinnedState(mainWindow, updated.pinned);
    return { pinned: updated.pinned, isAlwaysOnTop: mainWindow ? mainWindow.isAlwaysOnTop() : false };
  });

  ipcMain.handle('window:minimize', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.minimize();
    }
  });

  ipcMain.on('window:beginTitleDrag', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const cursor = screen.getCursorScreenPoint();
    const bounds = mainWindow.getBounds();
    titleDragState = {
      cursorX: cursor.x,
      cursorY: cursor.y,
      winX: bounds.x,
      winY: bounds.y
    };
  });

  ipcMain.on('window:updateTitleDrag', () => {
    if (!titleDragState || !mainWindow || mainWindow.isDestroyed()) return;
    const cursor = screen.getCursorScreenPoint();
    const nextX = Math.round(titleDragState.winX + (cursor.x - titleDragState.cursorX));
    const nextY = Math.round(titleDragState.winY + (cursor.y - titleDragState.cursorY));
    mainWindow.setPosition(nextX, nextY);
  });

  ipcMain.on('window:endTitleDrag', () => {
    titleDragState = null;
  });

  ipcMain.handle('window:close', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.close();
    }
  });

  ipcMain.handle('overlay:getState', () => (overlayController ? overlayController.getState(0) : null));

  ipcMain.on('overlay:setUiBusy', (_event, busy) => {
    if (overlayController) {
      overlayController.setUiBusy(Boolean(busy));
    }
  });

  ipcMain.handle('overlay:enterPassthrough', () => {
    if (!overlayController) return null;
    const state = overlayController.setImmediatePassthrough();
    applyOverlayState(state, true);
    syncOverlayPolling();
    return state;
  });

  ipcMain.handle('obs:getInfo', () => (obsServer ? obsServer.getInfo() : null));

  ipcMain.handle('obs:sendTestMessage', () => {
    const platforms = ['youtube', 'kick', 'x', 'twitch'];
    const platform = platforms[Math.floor(Math.random() * platforms.length)];
    const testMsg = {
      id: `test:${Date.now()}:${Math.random().toString(16).slice(2, 6)}`,
      platform,
      username: 'GlassChat',
      text: 'Test message — OBS overlay is connected!',
      timestamp: Date.now()
    };
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('chat:message', testMsg);
    }
    if (obsServer) {
      obsServer.pushMessage(testMsg);
    }
    return { ok: true, message: testMsg };
  });

  // Google / YouTube RFC 8252 System-Browser OAuth 2.0
  ipcMain.handle('youtube:getAuthStatus', () => (youtubeOAuth ? youtubeOAuth.getStatus() : { signedIn: false, channelTitle: '' }));

  ipcMain.handle('youtube:signIn', async (_event, creds = {}) => {
    const saved = settingsStore.get().youtubeOAuth || {};
    const clientId = (creds && creds.clientId) || saved.clientId || process.env.GLASSCHAT_YOUTUBE_CLIENT_ID || '';
    const clientSecret = (creds && creds.clientSecret) || saved.clientSecret || process.env.GLASSCHAT_YOUTUBE_CLIENT_SECRET || '';
    if (creds && (creds.clientId !== undefined || creds.clientSecret !== undefined)) {
      settingsStore.update({
        youtubeOAuth: {
          clientId: String(clientId).trim(),
          clientSecret: String(clientSecret).trim()
        }
      });
    }
    return youtubeOAuth.startSignIn({ clientId, clientSecret });
  });

  ipcMain.handle('youtube:signOut', () => (youtubeOAuth ? youtubeOAuth.signOut() : { signedIn: false, channelTitle: '' }));

  // GitHub Auto-Updater
  ipcMain.handle('updates:getStatus', () => (updateManager ? updateManager.getStatus() : null));
  ipcMain.handle('updates:check', () => (updateManager ? updateManager.checkForUpdates() : null));
  ipcMain.handle('updates:download', async () => {
    if (!updateManager) return { ok: false };
    const res = await updateManager.downloadUpdate();
    if (!res.ok && res.openReleaseUrl) {
      await shell.openExternal(res.openReleaseUrl);
    }
    return res;
  });
  ipcMain.handle('updates:install', () => (updateManager ? updateManager.installUpdateNow() : { ok: false }));
  ipcMain.handle('updates:setAutoUpdate', (_event, enabled) => {
    settingsStore.update({ updates: { autoUpdate: Boolean(enabled) } });
    return updateManager ? updateManager.setAutoUpdate(Boolean(enabled)) : null;
  });

  ipcMain.handle('app:openExternal', async (_event, rawUrl) => {
    try {
      const parsed = new URL(String(rawUrl || ''));
      if (parsed.protocol === 'https:') {
        await shell.openExternal(parsed.toString());
        return { ok: true };
      }
    } catch {}
    return { ok: false, error: 'Invalid URL' };
  });

  ipcMain.handle('sources:getStatuses', () => sourceManager.getStatuses());

  ipcMain.handle('sources:connect', async (_event, { platform, input }) => {
    const trimmed = typeof input === 'string' ? input.trim() : '';
    settingsStore.update({
      channels: {
        [platform]: { enabled: Boolean(trimmed), input: trimmed }
      }
    });
    if (!trimmed) {
      sourceManager.disconnect(platform);
      return { ok: true, disconnected: true };
    }
    return sourceManager.connect(platform, trimmed);
  });

  ipcMain.handle('sources:disconnect', (_event, { platform }) => {
    const current = settingsStore.get().channels[platform] || { input: '' };
    settingsStore.update({
      channels: {
        [platform]: { enabled: false, input: current.input }
      }
    });
    sourceManager.disconnect(platform);
    return { ok: true };
  });

  ipcMain.handle('sources:openLogin', (_event, { platform }) => sourceManager.openLoginWindow(platform));
  ipcMain.handle('sources:showWindow', (_event, { platform }) => sourceManager.showSourceWindow(platform));

  ipcMain.handle('chat:sendReply', async (_event, { target, text }) => {
    settingsStore.update({ replyTarget: target });
    return sourceManager.sendReply(target, text);
  });

  ipcMain.on('source:message', (event, payload) => {
    sourceManager.handleSourceMessage(event.sender.id, payload);
  });

  ipcMain.on('source:delete', (event, payload) => {
    sourceManager.handleSourceDelete(event.sender.id, payload);
  });

  ipcMain.on('source:status', (event, status) => {
    sourceManager.handleSourceStatus(event.sender.id, status);
  });
}

app.whenReady().then(async () => {
  const settingsPath = path.join(app.getPath('userData'), 'settings.json');
  migrateLegacySettingsIfNeeded(settingsPath);
  settingsStore = new SettingsStore(settingsPath);
  const loaded = settingsStore.load();

  overlayController = new OverlayController({
    enabled: loaded.overlay.enabled,
    hoverDelayMs: loaded.overlay.hoverDelayMs
  });

  youtubeOAuth = new YouTubeOAuthManager({
    tokenFilePath: path.join(app.getPath('userData'), 'youtube-oauth.json'),
    safeStorage,
    openExternal: (url) => shell.openExternal(url),
    onStatusChange: (status) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('youtube:authStatus', status);
      }
    }
  });

  updateManager = new UpdateManager({
    currentVersion: app.getVersion(),
    isPackaged: app.isPackaged,
    resourcesPath: process.resourcesPath || '',
    autoUpdate: loaded.updates.autoUpdate,
    onStatusChange: (status) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('updates:status', status);
      }
    }
  });
  updateManager.init();

  obsServer = new ObsLocalServer({
    iconsDir: path.join(__dirname, '..', '..', 'assets', 'icons'),
    getAppearance: () => settingsStore.get().appearance,
    onReply: (target, text) => sourceManager.sendReply(target, text),
    onClientCountChange: (info) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('obs:status', info);
      }
    }
  });
  await obsServer.start(loaded.obs.port);

  sourceManager = new SourceManager({
    youtubeOAuth,
    getChannelInput: (platform) => {
      const ch = settingsStore.get().channels[platform];
      return ch ? ch.input : '';
    },
    onMessage: (msg) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('chat:message', msg);
      }
      if (obsServer) {
        obsServer.pushMessage(msg);
      }
    },
    onDelete: (payload) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('chat:delete', payload);
      }
      if (obsServer) {
        obsServer.deleteMessage(payload);
      }
    },
    onStatusChange: (statuses) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('sources:statuses', statuses);
      }
    }
  });
  sourceManager.initSession();

  registerIpc();
  createMainWindow();
});

app.on('window-all-closed', () => {
  stopOverlayPolling();
  if (sourceManager) sourceManager.destroyAll();
  if (youtubeOAuth) youtubeOAuth.cancelPendingAuth();
  if (updateManager) updateManager.destroy();
  if (obsServer) obsServer.stop().catch(() => {});
  app.quit();
});

app.on('before-quit', () => {
  stopOverlayPolling();
  if (boundsSaveTimer) clearTimeout(boundsSaveTimer);
  if (sourceManager) sourceManager.destroyAll();
  if (youtubeOAuth) youtubeOAuth.cancelPendingAuth();
  if (updateManager) updateManager.destroy();
  if (obsServer) obsServer.stop().catch(() => {});
});
