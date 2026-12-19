'use strict';

const path = require('path');
const { BrowserWindow, session } = require('electron');
const { PLATFORMS, PLATFORM_ORDER } = require('../shared/constants');
const { resolvePlatformUrl } = require('../shared/urlResolver');
const { normalizeMessage, MessageDeduplicator, resolveReplyTargets } = require('../shared/messageFormatter');
const { buildYouTubeInjectedScript } = require('./captures/youtubeCapture');
const { buildKickInjectedScript } = require('./captures/kickCapture');
const { buildTwitchInjectedScript } = require('./captures/twitchCapture');
const { buildXInjectedScript } = require('./captures/xCapture');

const SOURCE_PARTITION = 'persist:sources';

const POINTER_FOCUS_SELECTORS = Object.freeze({
  kick: [
    "[data-lexical-editor='true']",
    "[data-input='true'] [contenteditable='true']",
    "[data-input='true'] [role='textbox']",
    "#message-input [contenteditable='true']",
    "#message-input [role='textbox']",
    "[data-input='true']",
    "#message-input",
    "[contenteditable='true'][role='textbox']"
  ],
  twitch: [
    "[data-a-target='chat-input'] [contenteditable='true']",
    "[data-slate-editor='true']",
    "[data-a-target='chat-input']",
    "textarea[data-a-target='chat-input']"
  ],
  youtube: [
    "yt-live-chat-text-input-field-renderer div#input[contenteditable]",
    "div#input[contenteditable]",
    "div#input"
  ],
  x: [
    "textarea[aria-label='Send a message']",
    "textarea[placeholder='Send a message']",
    "textarea[inputmode='text']"
  ]
});

function buildLocateComposerExpression(selectors) {
  return `(() => {
    const selectors = ${JSON.stringify(selectors)};
    for (const sel of selectors) {
      let el = null;
      try { el = document.querySelector(sel); } catch {}
      if (!el) continue;
      if (el.disabled || el.getAttribute('aria-disabled') === 'true') continue;
      try { el.scrollIntoView({ block: 'center', inline: 'center' }); } catch {}
      const rect = el.getBoundingClientRect();
      if (rect && rect.width > 0 && rect.height > 0) {
        try { el.focus(); } catch {}
        return {
          found: true,
          x: Math.round(rect.left + rect.width / 2),
          y: Math.round(rect.top + rect.height / 2)
        };
      }
      try { el.focus(); } catch {}
      return { found: true, x: null, y: null };
    }
    return { found: false };
  })()`;
}

function getCleanChromeUserAgent(defaultUserAgent) {
  return String(defaultUserAgent || '')
    .replace(/\s*Electron\/[\d.]+/gi, '')
    .replace(/\s*(social-stream-lite|glasschat)\/[\d.]+/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function getInjectedScript(platform) {
  switch (platform) {
    case 'youtube':
      return buildYouTubeInjectedScript();
    case 'kick':
      return buildKickInjectedScript();
    case 'twitch':
      return buildTwitchInjectedScript();
    case 'x':
      return buildXInjectedScript();
    default:
      return '';
  }
}

class SourceManager {
  constructor({ onMessage, onStatusChange, youtubeOAuth = null, getChannelInput = null }) {
    this.onMessage = onMessage || (() => {});
    this.onStatusChange = onStatusChange || (() => {});
    this.youtubeOAuth = youtubeOAuth;
    this.getChannelInput = getChannelInput || (() => '');
    this.dedup = new MessageDeduplicator();
    this.windows = new Map();
    this.loginWindows = new Map();
    this.statuses = {};
    this.userAgent = '';
    this.destroyed = false;

    for (const p of PLATFORM_ORDER) {
      this.statuses[p] = {
        platform: p,
        state: 'disconnected',
        detail: 'Disconnected',
        url: ''
      };
    }
  }

  initSession() {
    const srcSession = session.fromPartition(SOURCE_PARTITION);
    this.userAgent = getCleanChromeUserAgent(srcSession.getUserAgent());
    srcSession.setUserAgent(this.userAgent);
  }

  getStatuses() {
    return { ...this.statuses };
  }

  setStatus(platform, patch) {
    if (!this.statuses[platform]) return;
    this.statuses[platform] = {
      ...this.statuses[platform],
      ...patch,
      platform
    };
    this.onStatusChange(this.getStatuses());
  }

  getConnectedPlatforms() {
    return PLATFORM_ORDER.filter((p) => {
      if (p === 'youtube' && this.youtubeOAuth && this.youtubeOAuth.getStatus().signedIn) {
        return true;
      }
      const win = this.windows.get(p);
      const st = this.statuses[p];
      return Boolean(win && !win.isDestroyed() && st && st.state === 'connected');
    });
  }

  handleSourceMessage(webContentsId, rawPayload) {
    const platform = this.findPlatformByWebContentsId(webContentsId);
    if (!platform) return;
    const normalized = normalizeMessage({ ...rawPayload, platform });
    if (!normalized) return;
    if (this.dedup.isDuplicate(normalized)) return;
    this.onMessage(normalized);
  }

  handleSourceStatus(webContentsId, status) {
    const platform = this.findPlatformByWebContentsId(webContentsId);
    if (!platform || !status || typeof status !== 'object') return;

    if (status.state === 'redirect' && typeof status.redirectUrl === 'string') {
      const win = this.windows.get(platform);
      if (win && !win.isDestroyed()) {
        this.setStatus(platform, {
          state: 'connecting',
          detail: status.detail || 'Opening live chat...',
          url: status.redirectUrl
        });
        win.loadURL(status.redirectUrl, { userAgent: this.userAgent }).catch((err) => {
          this.setStatus(platform, { state: 'error', detail: err.message || 'Navigation failed' });
        });
      }
      return;
    }

    this.setStatus(platform, {
      state: status.state || 'connected',
      detail: status.detail || ''
    });
  }

  findPlatformByWebContentsId(webContentsId) {
    for (const [platform, win] of this.windows.entries()) {
      if (win && !win.isDestroyed() && win.webContents.id === webContentsId) {
        return platform;
      }
    }
    return null;
  }

  async connect(platform, rawInput) {
    if (this.destroyed) {
      return { ok: false, error: 'Shutting down' };
    }
    if (!PLATFORMS[platform]) {
      return { ok: false, error: 'Unsupported platform' };
    }

    const url = resolvePlatformUrl(platform, rawInput);
    if (!url) {
      this.disconnect(platform);
      this.setStatus(platform, { state: 'error', detail: 'Invalid channel or URL', url: '' });
      return { ok: false, error: 'Invalid channel or URL' };
    }

    this.disconnect(platform, false);
    this.setStatus(platform, { state: 'connecting', detail: 'Connecting...', url });

    const win = new BrowserWindow({
      width: 480,
      height: 700,
      show: false,
      autoHideMenuBar: true,
      webPreferences: {
        partition: SOURCE_PARTITION,
        preload: path.join(__dirname, 'sourcePreload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
        backgroundThrottling: false
      }
    });

    win.webContents.setAudioMuted(true);
    this.windows.set(platform, win);

    const inject = () => {
      if (win.isDestroyed()) return;
      const script = getInjectedScript(platform);
      if (!script) return;
      win.webContents.executeJavaScript(script, true).catch(() => {});
    };

    win.webContents.on('did-finish-load', inject);
    win.webContents.on('did-navigate-in-page', inject);
    win.webContents.on('did-fail-load', (_event, errorCode, errorDesc, _validatedUrl, isMainFrame) => {
      if (!isMainFrame || errorCode === -3) return;
      this.setStatus(platform, { state: 'error', detail: errorDesc || `Load error (${errorCode})` });
    });

    win.on('closed', () => {
      if (this.windows.get(platform) === win) {
        this.windows.delete(platform);
        this.setStatus(platform, { state: 'disconnected', detail: 'Disconnected' });
      }
    });

    try {
      await win.loadURL(url, { userAgent: this.userAgent });
      return { ok: true, url };
    } catch (err) {
      if (err && err.code === 'ERR_ABORTED') {
        return { ok: true, url };
      }
      this.setStatus(platform, { state: 'error', detail: err.message || 'Failed to load' });
      return { ok: false, error: err.message || 'Failed to load' };
    }
  }

  disconnect(platform, emitUpdate = true) {
    const existing = this.windows.get(platform);
    if (existing) {
      this.windows.delete(platform);
      if (!existing.isDestroyed()) {
        existing.destroy();
      }
    }
    if (emitUpdate) {
      this.setStatus(platform, { state: 'disconnected', detail: 'Disconnected', url: '' });
    }
  }

  openLoginWindow(platform) {
    const info = PLATFORMS[platform];
    if (!info) return { ok: false, error: 'Unsupported platform' };

    const existing = this.loginWindows.get(platform);
    if (existing && !existing.isDestroyed()) {
      existing.focus();
      return { ok: true };
    }

    const win = new BrowserWindow({
      width: 520,
      height: 700,
      title: `Sign in to ${info.label}`,
      autoHideMenuBar: true,
      webPreferences: {
        partition: SOURCE_PARTITION,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true
      }
    });

    this.loginWindows.set(platform, win);
    win.on('closed', () => {
      this.loginWindows.delete(platform);
      // Reload active hidden source window so fresh login cookies apply immediately
      const activeWin = this.windows.get(platform);
      if (activeWin && !activeWin.isDestroyed()) {
        activeWin.webContents.reload();
      }
    });

    win.loadURL(info.loginUrl, { userAgent: this.userAgent }).catch(() => {});
    return { ok: true };
  }

  showSourceWindow(platform) {
    const win = this.windows.get(platform);
    if (!win || win.isDestroyed()) {
      return this.openLoginWindow(platform);
    }
    win.show();
    win.focus();
    return { ok: true };
  }

  async sendReplyWithCdp(win, platform, text) {
    const dbg = win.webContents.debugger;
    let attachedHere = false;

    const sendEnter = async () => {
      const keyEvent = {
        key: 'Enter',
        code: 'Enter',
        windowsVirtualKeyCode: 13,
        nativeVirtualKeyCode: 13
      };
      await dbg.sendCommand('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...keyEvent });
      await new Promise((r) => setTimeout(r, 15));
      await dbg.sendCommand('Input.dispatchKeyEvent', { type: 'char', ...keyEvent, text: '\r', unmodifiedText: '\r' });
      await new Promise((r) => setTimeout(r, 15));
      await dbg.sendCommand('Input.dispatchKeyEvent', { type: 'keyUp', ...keyEvent });
    };

    try {
      if (!dbg.isAttached()) {
        dbg.attach('1.3');
        attachedHere = true;
      }

      const selectors = POINTER_FOCUS_SELECTORS[platform] || [];
      const evalRes = await dbg.sendCommand('Runtime.evaluate', {
        expression: buildLocateComposerExpression(selectors),
        returnByValue: true
      });
      const pos = evalRes && evalRes.result && evalRes.result.value;

      if (!pos || !pos.found) {
        return {
          ok: false,
          error: `Chat input not found — open Connections and Sign In to ${PLATFORMS[platform]?.label || platform}`
        };
      }

      // Trusted CDP pointer click establishes real Chromium browser focus even on hidden windows
      if (typeof pos.x === 'number' && typeof pos.y === 'number') {
        await dbg.sendCommand('Input.dispatchMouseEvent', {
          type: 'mousePressed',
          x: pos.x,
          y: pos.y,
          button: 'left',
          clickCount: 1
        });
        await dbg.sendCommand('Input.dispatchMouseEvent', {
          type: 'mouseReleased',
          x: pos.x,
          y: pos.y,
          button: 'left',
          clickCount: 1
        });
        await new Promise((r) => setTimeout(r, 50));
      }

      // Also call platform focus helper to clear any stale placeholder/draft state
      await win.webContents.executeJavaScript(
        'typeof window.__sslFocusChat === "function" ? window.__sslFocusChat() : false',
        true
      ).catch(() => {});

      await new Promise((r) => setTimeout(r, 30));

      // Insert text via CDP Input.insertText (works natively with Lexical, Slate, Polymer, and React)
      await dbg.sendCommand('Input.insertText', { text });
      await new Promise((r) => setTimeout(r, 60));

      // X.com often requires a priming Enter before submit
      if (platform === 'x') {
        await sendEnter();
        await new Promise((r) => setTimeout(r, 100));
      }

      await sendEnter();
      await new Promise((r) => setTimeout(r, 90));

      // If text is still sitting in the composer, click the platform's submit button as a fallback
      await win.webContents.executeJavaScript(
        'typeof window.__sslSubmitFallback === "function" ? window.__sslSubmitFallback() : false',
        true
      ).catch(() => {});

      return { ok: true };
    } finally {
      if (attachedHere) {
        try {
          if (dbg.isAttached()) dbg.detach();
        } catch {}
      }
    }
  }

  async sendReplyToPlatform(platform, text) {
    if (platform === 'youtube' && this.youtubeOAuth && this.youtubeOAuth.getStatus().signedIn) {
      const currentUrl = (this.statuses.youtube && this.statuses.youtube.url) || '';
      const channelInput = this.getChannelInput('youtube') || '';
      return this.youtubeOAuth.sendChatMessage(text, channelInput, currentUrl);
    }

    const win = this.windows.get(platform);
    if (!win || win.isDestroyed()) {
      return { ok: false, error: 'Not connected' };
    }

    try {
      return await this.sendReplyWithCdp(win, platform, text);
    } catch (cdpErr) {
      // Fallback if CDP debugger cannot attach
      try {
        win.webContents.focus();
        const focused = await win.webContents.executeJavaScript(
          'typeof window.__sslFocusChat === "function" ? window.__sslFocusChat() : false',
          true
        );
        if (!focused) {
          return {
            ok: false,
            error: `Chat input not found — open Connections and Sign In to ${PLATFORMS[platform]?.label || platform}`
          };
        }
        await win.webContents.insertText(text);
        await new Promise((r) => setTimeout(r, 50));
        win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Return' });
        win.webContents.sendInputEvent({ type: 'char', keyCode: '\r' });
        win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Return' });
        await new Promise((r) => setTimeout(r, 90));
        await win.webContents.executeJavaScript(
          'typeof window.__sslSubmitFallback === "function" ? window.__sslSubmitFallback() : false',
          true
        );
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err.message || cdpErr.message || 'Send failed' };
      }
    }
  }

  async sendReply(target, rawText) {
    const text = typeof rawText === 'string' ? rawText.trim() : '';
    if (!text) {
      return { ok: false, error: 'Message is empty', results: {} };
    }

    const targets = resolveReplyTargets(target, this.getConnectedPlatforms());
    if (targets.length === 0) {
      return {
        ok: false,
        error: target === 'all' ? 'No platforms connected' : `${PLATFORMS[target]?.label || target} is not connected`,
        results: {}
      };
    }

    const results = {};
    for (const platform of targets) {
      results[platform] = await this.sendReplyToPlatform(platform, text);
    }

    const anyOk = Object.values(results).some((r) => r.ok);
    const failed = Object.entries(results)
      .filter(([, r]) => !r.ok)
      .map(([p, r]) => `${PLATFORMS[p].label}: ${r.error}`);

    return {
      ok: anyOk && failed.length === 0,
      partial: anyOk && failed.length > 0,
      targets,
      results,
      error: failed.length ? failed.join('; ') : ''
    };
  }

  async syncChannels(channels) {
    if (!channels || typeof channels !== 'object') return;
    for (const platform of PLATFORM_ORDER) {
      if (this.destroyed) return;
      const cfg = channels[platform];
      if (cfg && cfg.enabled && cfg.input && !this.windows.has(platform)) {
        await this.connect(platform, cfg.input);
      }
    }
  }

  destroyAll() {
    this.destroyed = true;
    for (const platform of PLATFORM_ORDER) {
      this.disconnect(platform, false);
    }
    for (const [, win] of this.loginWindows.entries()) {
      if (win && !win.isDestroyed()) win.destroy();
    }
    this.loginWindows.clear();
  }
}

module.exports = {
  SourceManager,
  getCleanChromeUserAgent,
  SOURCE_PARTITION
};
