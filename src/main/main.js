'use strict';

const path = require('path');
const { app, BrowserWindow, ipcMain, Menu, screen } = require('electron');
const { SettingsStore } = require('../shared/settingsStore');
const { SourceManager } = require('./sourceManager');

if (process.env.SSL_USER_DATA_DIR) {
  app.setPath('userData', process.env.SSL_USER_DATA_DIR);
}

let mainWindow = null;
let settingsStore = null;
let sourceManager = null;
let boundsSaveTimer = null;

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

function createMainWindow() {
  const settings = settingsStore.get();
  const bounds = settings.windowBounds;

  const winOptions = {
    width: bounds.width,
    height: bounds.height,
    minWidth: 280,
    minHeight: 260,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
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
    mainWindow = null;
  });

  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
}

function registerIpc() {
  ipcMain.handle('settings:get', () => settingsStore.get());

  ipcMain.handle('settings:update', (_event, patch) => {
    const updated = settingsStore.update(patch);
    if (patch && typeof patch.pinned === 'boolean') {
      applyPinnedState(mainWindow, updated.pinned);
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

  ipcMain.handle('window:close', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.close();
    }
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

  ipcMain.on('source:status', (event, status) => {
    sourceManager.handleSourceStatus(event.sender.id, status);
  });
}

app.whenReady().then(async () => {
  const settingsPath = path.join(app.getPath('userData'), 'settings.json');
  settingsStore = new SettingsStore(settingsPath);
  const loaded = settingsStore.load();

  sourceManager = new SourceManager({
    onMessage: (msg) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('chat:message', msg);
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

  // Auto-reconnect previously enabled channels
  await sourceManager.syncChannels(loaded.channels);
});

app.on('window-all-closed', () => {
  if (sourceManager) sourceManager.destroyAll();
  app.quit();
});

app.on('before-quit', () => {
  if (boundsSaveTimer) clearTimeout(boundsSaveTimer);
  if (sourceManager) sourceManager.destroyAll();
});
