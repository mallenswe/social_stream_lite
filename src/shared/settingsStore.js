'use strict';

const fs = require('fs');
const path = require('path');
const { DEFAULT_SETTINGS, PLATFORM_ORDER } = require('./constants');

function clamp(num, min, max, fallback) {
  const n = Number(num);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function sanitizeHexColor(value, fallback) {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) {
    return trimmed.toLowerCase();
  }
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const [, r, g, b] = trimmed;
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return fallback;
}

function hexToRgba(hex, alpha) {
  const clean = sanitizeHexColor(hex, '#12141a');
  const a = clamp(alpha, 0, 1, 0.85);
  const r = parseInt(clean.slice(1, 3), 16);
  const g = parseInt(clean.slice(3, 5), 16);
  const b = parseInt(clean.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${Number(a.toFixed(2))})`;
}

function normalizeSettings(raw) {
  const input = raw && typeof raw === 'object' ? raw : {};
  const rawApp = input.appearance && typeof input.appearance === 'object' ? input.appearance : {};
  const rawOverlay = input.overlay && typeof input.overlay === 'object' ? input.overlay : {};
  const rawObs = input.obs && typeof input.obs === 'object' ? input.obs : {};
  const rawUpdates = input.updates && typeof input.updates === 'object' ? input.updates : {};
  const rawYtOAuth = input.youtubeOAuth && typeof input.youtubeOAuth === 'object' ? input.youtubeOAuth : {};
  const rawBounds = input.windowBounds && typeof input.windowBounds === 'object' ? input.windowBounds : {};
  const rawChannels = input.channels && typeof input.channels === 'object' ? input.channels : {};

  const validTargets = new Set(['all', ...PLATFORM_ORDER]);
  const replyTarget = validTargets.has(input.replyTarget) ? input.replyTarget : DEFAULT_SETTINGS.replyTarget;

  const channels = {};
  for (const platform of PLATFORM_ORDER) {
    const entry = rawChannels[platform] && typeof rawChannels[platform] === 'object' ? rawChannels[platform] : {};
    channels[platform] = {
      enabled: Boolean(entry.enabled),
      input: typeof entry.input === 'string' ? entry.input.trim().slice(0, 512) : ''
    };
  }

  return {
    pinned: typeof input.pinned === 'boolean' ? input.pinned : DEFAULT_SETTINGS.pinned,
    soundEnabled: typeof input.soundEnabled === 'boolean' ? input.soundEnabled : DEFAULT_SETTINGS.soundEnabled,
    replyTarget,
    appearance: {
      bgColor: sanitizeHexColor(rawApp.bgColor, DEFAULT_SETTINGS.appearance.bgColor),
      bgAlpha: clamp(rawApp.bgAlpha, 0, 1, DEFAULT_SETTINGS.appearance.bgAlpha),
      borderEnabled: typeof rawApp.borderEnabled === 'boolean'
        ? rawApp.borderEnabled
        : DEFAULT_SETTINGS.appearance.borderEnabled,
      borderColor: sanitizeHexColor(rawApp.borderColor, DEFAULT_SETTINGS.appearance.borderColor),
      borderWidth: Math.round(clamp(rawApp.borderWidth, 0, 8, DEFAULT_SETTINGS.appearance.borderWidth)),
      fontSize: Math.round(clamp(rawApp.fontSize, 11, 24, DEFAULT_SETTINGS.appearance.fontSize))
    },
    overlay: {
      enabled: typeof rawOverlay.enabled === 'boolean'
        ? rawOverlay.enabled
        : DEFAULT_SETTINGS.overlay.enabled,
      hoverDelayMs: Math.round(clamp(rawOverlay.hoverDelayMs, 0, 15000, DEFAULT_SETTINGS.overlay.hoverDelayMs))
    },
    obs: {
      port: Math.round(clamp(rawObs.port, 1024, 65535, DEFAULT_SETTINGS.obs.port))
    },
    updates: {
      autoUpdate: typeof rawUpdates.autoUpdate === 'boolean'
        ? rawUpdates.autoUpdate
        : DEFAULT_SETTINGS.updates.autoUpdate
    },
    youtubeOAuth: {
      clientId: typeof rawYtOAuth.clientId === 'string' ? rawYtOAuth.clientId.trim().slice(0, 256) : '',
      clientSecret: typeof rawYtOAuth.clientSecret === 'string' ? rawYtOAuth.clientSecret.trim().slice(0, 256) : ''
    },
    windowBounds: {
      x: Number.isFinite(Number(rawBounds.x)) && rawBounds.x !== null ? Math.round(Number(rawBounds.x)) : null,
      y: Number.isFinite(Number(rawBounds.y)) && rawBounds.y !== null ? Math.round(Number(rawBounds.y)) : null,
      width: Math.round(clamp(rawBounds.width, 280, 2400, DEFAULT_SETTINGS.windowBounds.width)),
      height: Math.round(clamp(rawBounds.height, 260, 2400, DEFAULT_SETTINGS.windowBounds.height))
    },
    channels
  };
}

function mergeSettings(current, patch) {
  const base = normalizeSettings(current);
  const p = patch && typeof patch === 'object' ? patch : {};
  const merged = {
    ...base,
    ...p,
    appearance: {
      ...base.appearance,
      ...(p.appearance && typeof p.appearance === 'object' ? p.appearance : {})
    },
    overlay: {
      ...base.overlay,
      ...(p.overlay && typeof p.overlay === 'object' ? p.overlay : {})
    },
    obs: {
      ...base.obs,
      ...(p.obs && typeof p.obs === 'object' ? p.obs : {})
    },
    updates: {
      ...base.updates,
      ...(p.updates && typeof p.updates === 'object' ? p.updates : {})
    },
    youtubeOAuth: {
      ...base.youtubeOAuth,
      ...(p.youtubeOAuth && typeof p.youtubeOAuth === 'object' ? p.youtubeOAuth : {})
    },
    windowBounds: {
      ...base.windowBounds,
      ...(p.windowBounds && typeof p.windowBounds === 'object' ? p.windowBounds : {})
    },
    channels: { ...base.channels }
  };

  if (p.channels && typeof p.channels === 'object') {
    for (const platform of PLATFORM_ORDER) {
      if (p.channels[platform] && typeof p.channels[platform] === 'object') {
        merged.channels[platform] = {
          ...base.channels[platform],
          ...p.channels[platform]
        };
      }
    }
  }

  return normalizeSettings(merged);
}

class SettingsStore {
  constructor(filePath) {
    this.filePath = filePath;
    this.settings = normalizeSettings(DEFAULT_SETTINGS);
  }

  load() {
    try {
      if (fs.existsSync(this.filePath)) {
        const text = fs.readFileSync(this.filePath, 'utf8');
        const parsed = JSON.parse(text);
        this.settings = normalizeSettings(parsed);
        return this.settings;
      }
    } catch {
      // Fall back to defaults on corrupt or unreadable file
    }
    this.settings = normalizeSettings(DEFAULT_SETTINGS);
    return this.settings;
  }

  save(nextSettings) {
    this.settings = normalizeSettings(nextSettings);
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(this.filePath, JSON.stringify(this.settings, null, 2), 'utf8');
    return this.settings;
  }

  update(patch) {
    return this.save(mergeSettings(this.settings, patch));
  }

  get() {
    return normalizeSettings(this.settings);
  }
}

module.exports = {
  SettingsStore,
  normalizeSettings,
  mergeSettings,
  sanitizeHexColor,
  hexToRgba,
  clamp
};
