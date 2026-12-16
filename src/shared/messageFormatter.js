'use strict';

const { PLATFORM_ORDER } = require('./constants');

const VALID_PLATFORMS = new Set(PLATFORM_ORDER);

function sanitizeText(value) {
  if (value === null || value === undefined) return '';
  return String(value).replace(/\s+/g, ' ').trim();
}

function normalizeMessage(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const platform = typeof raw.platform === 'string' ? raw.platform.toLowerCase().trim() : '';
  if (!VALID_PLATFORMS.has(platform)) return null;

  const username = sanitizeText(raw.username);
  const text = sanitizeText(raw.text);
  if (!username || !text) return null;

  const timestamp = Number.isFinite(Number(raw.timestamp)) ? Number(raw.timestamp) : Date.now();
  const id = typeof raw.id === 'string' && raw.id.trim()
    ? raw.id.trim()
    : `${platform}:${timestamp}:${username.toLowerCase()}:${text.slice(0, 64)}`;

  return {
    id,
    platform,
    username,
    text,
    timestamp
  };
}

class MessageDeduplicator {
  constructor(maxEntries = 500, ttlMs = 5 * 60 * 1000) {
    this.maxEntries = maxEntries;
    this.ttlMs = ttlMs;
    this.seen = new Map();
  }

  isDuplicate(message, now = Date.now()) {
    if (!message || !message.id) return true;
    this.prune(now);

    if (this.seen.has(message.id)) {
      return true;
    }

    this.seen.set(message.id, now);
    if (this.seen.size > this.maxEntries) {
      const oldestKey = this.seen.keys().next().value;
      if (oldestKey !== undefined) {
        this.seen.delete(oldestKey);
      }
    }
    return false;
  }

  prune(now = Date.now()) {
    for (const [key, ts] of this.seen.entries()) {
      if (now - ts > this.ttlMs) {
        this.seen.delete(key);
      }
    }
  }

  clear() {
    this.seen.clear();
  }
}

function resolveReplyTargets(target, connectedPlatforms) {
  const connectedSet = new Set(
    (Array.isArray(connectedPlatforms) ? connectedPlatforms : [])
      .map((p) => String(p).toLowerCase())
      .filter((p) => VALID_PLATFORMS.has(p))
  );

  if (target === 'all') {
    return PLATFORM_ORDER.filter((p) => connectedSet.has(p));
  }

  if (VALID_PLATFORMS.has(target) && connectedSet.has(target)) {
    return [target];
  }

  return [];
}

module.exports = {
  sanitizeText,
  normalizeMessage,
  MessageDeduplicator,
  resolveReplyTargets
};
