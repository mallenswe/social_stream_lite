'use strict';

const path = require('path');
const { BrowserWindow, session } = require('electron');
const { PLATFORMS, PLATFORM_ORDER } = require('../shared/constants');
const { resolvePlatformUrl, extractYouTubeLiveVideoIdFromHtml } = require('../shared/urlResolver');
const { normalizeMessage, MessageDeduplicator, resolveReplyTargets } = require('../shared/messageFormatter');
const { buildYouTubeInjectedScript } = require('./captures/youtubeCapture');
const { buildKickInjectedScript } = require('./captures/kickCapture');
const { buildTwitchInjectedScript } = require('./captures/twitchCapture');
const { buildXInjectedScript } = require('./captures/xCapture');

const SOURCE_PARTITION = 'persist:sources';
const YOUTUBE_LIVE_POLL_INTERVAL_MS = 15000;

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

const SEND_BUTTON_SELECTORS = Object.freeze({
  kick: ['#send-message-button', 'button[aria-label="Chat" i]', 'button[type="submit"]'],
  twitch: ['[data-a-target="chat-send-button"]'],
  youtube: ['#send-button button', 'yt-button-renderer#send-button button'],
  x: ['button[aria-label="Send" i]', 'button[data-testid="sendMessageButton"]', 'button[type="submit"]']
});

function buildLocateElementExpression(selectors, doFocus = false) {
  return `(() => {
    const selectors = ${JSON.stringify(selectors)};
    for (const sel of selectors) {
      let el = null;
      try { el = document.querySelector(sel); } catch {}
      if (!el) continue;
      if (el.disabled || el.getAttribute('aria-disabled') === 'true') continue;
      try { el.scrollIntoView({ block: 'center', inline: 'center' }); } catch {}
      const rect = el.getBoundingClientRect();
      if (${doFocus ? 'true' : 'false'}) {
        try { el.focus(); } catch {}
      }
      if (rect && rect.width > 0 && rect.height > 0) {
        return {
          found: true,
          x: Math.round(rect.left + rect.width / 2),
          y: Math.round(rect.top + rect.height / 2),
          text: ((el.isContentEditable ? el.textContent : el.value) || '').trim()
        };
      }
      return {
        found: true,
        x: null,
        y: null,
        text: ((el.isContentEditable ? el.textContent : el.value) || '').trim()
      };
    }
    return { found: false, text: '' };
  })()`;
}

function buildPostSendCheckExpression(selectors) {
  return `(() => {
    const selectors = ${JSON.stringify(selectors)};
    let remainingText = '';
    for (const sel of selectors) {
      let el = null;
      try { el = document.querySelector(sel); } catch {}
      if (!el) continue;
      remainingText = ((el.isContentEditable ? el.textContent : el.value) || '').trim();
      break;
    }
    const dialogs = Array.from(document.querySelectorAll('[role="dialog"], .modal, [data-testid*="login" i]'));
    const loginModalVisible = dialogs.some((d) => {
      const rect = d.getBoundingClientRect();
      if (!rect || rect.width === 0 || rect.height === 0) return false;
      const t = (d.textContent || '').toLowerCase();
      return t.includes('log in') || t.includes('sign in') || t.includes('create an account');
    });
    return { remainingText, loginModalVisible };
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
  constructor({ onMessage, onDelete, onStatusChange, youtubeOAuth = null, getChannelInput = null }) {
    this.onMessage = onMessage || (() => {});
    this.onDelete = onDelete || (() => {});
    this.onStatusChange = onStatusChange || (() => {});
    this.youtubeOAuth = youtubeOAuth;
    this.getChannelInput = getChannelInput || (() => '');
    this.dedup = new MessageDeduplicator();
    this.windows = new Map();
    this.loginWindows = new Map();
    this.statuses = {};
    this.userAgent = '';
    this.destroyed = false;
    this.youtubeLivePollTimer = null;
    this.youtubeChannelLiveUrl = '';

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

  stopYouTubeLivePoller() {
    if (this.youtubeLivePollTimer) {
      clearInterval(this.youtubeLivePollTimer);
      this.youtubeLivePollTimer = null;
    }
  }

  startYouTubeLivePoller(channelLiveUrl) {
    this.stopYouTubeLivePoller();
    if (!channelLiveUrl || !channelLiveUrl.includes('youtube.com')) return;
    this.youtubeChannelLiveUrl = channelLiveUrl;

    const checkNow = async () => {
      if (this.destroyed) {
        this.stopYouTubeLivePoller();
        return;
      }
      const win = this.windows.get('youtube');
      if (!win || win.isDestroyed()) {
        this.stopYouTubeLivePoller();
        return;
      }
      if (this.statuses.youtube && this.statuses.youtube.state === 'connected') {
        this.stopYouTubeLivePoller();
        return;
      }

      try {
        const srcSession = session.fromPartition(SOURCE_PARTITION);
        const res = await srcSession.fetch(channelLiveUrl, {
          headers: { 'User-Agent': this.userAgent || '' },
          redirect: 'follow'
        });
        if (!res.ok) return;
        const html = await res.text();
        const videoId = extractYouTubeLiveVideoIdFromHtml(html, res.url || '');
        if (videoId && !this.destroyed && !win.isDestroyed()) {
          const popoutUrl = `https://www.youtube.com/live_chat?is_popout=1&v=${encodeURIComponent(videoId)}`;
          this.stopYouTubeLivePoller();
          this.setStatus('youtube', {
            state: 'connecting',
            detail: 'Live stream detected — opening chat...',
            url: popoutUrl
          });
          win.loadURL(popoutUrl, { userAgent: this.userAgent }).catch(() => {});
        }
      } catch {
        // Ignore transient network errors and retry on next tick
      }
    };

    this.youtubeLivePollTimer = setInterval(checkNow, YOUTUBE_LIVE_POLL_INTERVAL_MS);
  }

  handleSourceMessage(webContentsId, rawPayload) {
    const platform = this.findPlatformByWebContentsId(webContentsId);
    if (!platform) return;
    const normalized = normalizeMessage({ ...rawPayload, platform });
    if (!normalized) return;
    if (this.dedup.isDuplicate(normalized)) return;
    this.onMessage(normalized);
  }

  handleSourceDelete(webContentsId, rawPayload) {
    const platform = this.findPlatformByWebContentsId(webContentsId);
    if (!platform || !rawPayload || typeof rawPayload !== 'object') return;
    if (rawPayload.clearPlatform) {
      this.onDelete({ platform, clearPlatform: true });
      return;
    }
    const id = typeof rawPayload.id === 'string' ? rawPayload.id.trim() : '';
    if (!id) return;
    this.onDelete({ platform, id });
  }

  handleSourceStatus(webContentsId, status) {
    const platform = this.findPlatformByWebContentsId(webContentsId);
    if (!platform || !status || typeof status !== 'object') return;

    if (status.state === 'redirect' && typeof status.redirectUrl === 'string') {
      const win = this.windows.get(platform);
      if (win && !win.isDestroyed()) {
        if (platform === 'youtube') this.stopYouTubeLivePoller();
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

    if (platform === 'youtube') {
      if (status.state === 'connected') {
        this.stopYouTubeLivePoller();
      } else if (status.state === 'offline' && this.youtubeChannelLiveUrl) {
        this.startYouTubeLivePoller(this.youtubeChannelLiveUrl);
        this.setStatus(platform, {
          state: 'offline',
          detail: 'Offline (checking every 15s for live stream)'
        });
        return;
      }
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
    if (platform === 'youtube') {
      this.youtubeChannelLiveUrl = url.includes('/live_chat') ? '' : url;
    }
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
        if (platform === 'youtube') this.stopYouTubeLivePoller();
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
    if (platform === 'youtube') {
      this.stopYouTubeLivePoller();
      this.youtubeChannelLiveUrl = '';
    }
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

  async checkRealPlatformAuth(win, platform) {
    const currentUrl = win.webContents.getURL() || '';
    // Skip real-site auth check on local mock test servers
    if (currentUrl.startsWith('http://127.0.0.1') || currentUrl.startsWith('http://localhost')) {
      return { authenticated: true };
    }

    if (platform === 'kick' && currentUrl.includes('kick.com')) {
      try {
        const res = await win.webContents.executeJavaScript(`(async () => {
          try {
            const r = await fetch('/api/v1/user', { credentials: 'include' });
            return { status: r.status, ok: r.ok };
          } catch {
            return { status: 0, ok: false };
          }
        })()`, true);
        if (res && (res.status === 401 || res.status === 403)) {
          return {
            authenticated: false,
            error: 'Not signed in to Kick — open Connections and click Sign In for Kick first'
          };
        }
      } catch {}
    }

    return { authenticated: true };
  }

  async dispatchCdpClick(dbg, x, y) {
    await dbg.sendCommand('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x,
      y,
      button: 'left',
      clickCount: 1
    });
    await dbg.sendCommand('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x,
      y,
      button: 'left',
      clickCount: 1
    });
  }

  async sendReplyWithCdp(win, platform, text) {
    const auth = await this.checkRealPlatformAuth(win, platform);
    if (!auth.authenticated) {
      return { ok: false, error: auth.error };
    }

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
        expression: buildLocateElementExpression(selectors, true),
        returnByValue: true
      });
      const pos = evalRes && evalRes.result && evalRes.result.value;

      if (!pos || !pos.found) {
        return {
          ok: false,
          error: `Chat input not found — open Connections and Sign In to ${PLATFORMS[platform]?.label || platform}`
        };
      }

      if (typeof pos.x === 'number' && typeof pos.y === 'number') {
        await this.dispatchCdpClick(dbg, pos.x, pos.y);
        await new Promise((r) => setTimeout(r, 50));
      }

      await win.webContents.executeJavaScript(
        'typeof window.__sslFocusChat === "function" ? window.__sslFocusChat() : false',
        true
      ).catch(() => {});

      await new Promise((r) => setTimeout(r, 30));

      // Clear any leftover text via Ctrl+A + Backspace before inserting
      await dbg.sendCommand('Input.dispatchKeyEvent', {
        type: 'rawKeyDown',
        key: 'a',
        code: 'KeyA',
        windowsVirtualKeyCode: 65,
        nativeVirtualKeyCode: 65,
        modifiers: 2
      });
      await dbg.sendCommand('Input.dispatchKeyEvent', {
        type: 'keyUp',
        key: 'a',
        code: 'KeyA',
        windowsVirtualKeyCode: 65,
        nativeVirtualKeyCode: 65,
        modifiers: 2
      });
      await dbg.sendCommand('Input.dispatchKeyEvent', {
        type: 'rawKeyDown',
        key: 'Backspace',
        code: 'Backspace',
        windowsVirtualKeyCode: 8,
        nativeVirtualKeyCode: 8
      });
      await dbg.sendCommand('Input.dispatchKeyEvent', {
        type: 'keyUp',
        key: 'Backspace',
        code: 'Backspace',
        windowsVirtualKeyCode: 8,
        nativeVirtualKeyCode: 8
      });
      await new Promise((r) => setTimeout(r, 25));

      await dbg.sendCommand('Input.insertText', { text });
      await new Promise((r) => setTimeout(r, 70));

      if (platform === 'x') {
        await sendEnter();
        await new Promise((r) => setTimeout(r, 100));
      }

      await sendEnter();
      await new Promise((r) => setTimeout(r, 120));

      // Check if message is still sitting in the box — if so, click the Send button via trusted CDP click
      let checkRes = await dbg.sendCommand('Runtime.evaluate', {
        expression: buildPostSendCheckExpression(selectors),
        returnByValue: true
      });
      let state = (checkRes && checkRes.result && checkRes.result.value) || { remainingText: '', loginModalVisible: false };

      if (state.remainingText && !state.loginModalVisible) {
        const sendBtnSelectors = SEND_BUTTON_SELECTORS[platform] || [];
        const btnEval = await dbg.sendCommand('Runtime.evaluate', {
          expression: buildLocateElementExpression(sendBtnSelectors, false),
          returnByValue: true
        });
        const btnPos = btnEval && btnEval.result && btnEval.result.value;
        if (btnPos && btnPos.found && typeof btnPos.x === 'number' && typeof btnPos.y === 'number') {
          await this.dispatchCdpClick(dbg, btnPos.x, btnPos.y);
          await new Promise((r) => setTimeout(r, 150));
        } else {
          await win.webContents.executeJavaScript(
            'typeof window.__sslSubmitFallback === "function" ? window.__sslSubmitFallback() : false',
            true
          ).catch(() => {});
          await new Promise((r) => setTimeout(r, 150));
        }

        checkRes = await dbg.sendCommand('Runtime.evaluate', {
          expression: buildPostSendCheckExpression(selectors),
          returnByValue: true
        });
        state = (checkRes && checkRes.result && checkRes.result.value) || { remainingText: '', loginModalVisible: false };
      }

      if (state.loginModalVisible) {
        return {
          ok: false,
          error: `Sign in required for ${PLATFORMS[platform]?.label || platform}`
        };
      }

      if (state.remainingText && state.remainingText.includes(text.slice(0, Math.min(text.length, 24)))) {
        return {
          ok: false,
          error: `${PLATFORMS[platform]?.label || platform} did not submit the message (check Sign In / chat permissions)`
        };
      }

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
    if (platform === 'youtube') {
      if (this.youtubeOAuth && this.youtubeOAuth.getStatus().signedIn) {
        const currentUrl = (this.statuses.youtube && this.statuses.youtube.url) || '';
        const channelInput = this.getChannelInput('youtube') || '';
        return this.youtubeOAuth.sendChatMessage(text, channelInput, currentUrl);
      }
      const ytUrl = (this.statuses.youtube && this.statuses.youtube.url) || '';
      if (ytUrl.includes('youtube.com')) {
        return { ok: false, error: 'YouTube requires Google OAuth sign-in to send replies' };
      }
    }

    const win = this.windows.get(platform);
    if (!win || win.isDestroyed()) {
      return { ok: false, error: 'Not connected' };
    }

    try {
      return await this.sendReplyWithCdp(win, platform, text);
    } catch (cdpErr) {
      return { ok: false, error: cdpErr.message || 'Send failed' };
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
    this.stopYouTubeLivePoller();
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
