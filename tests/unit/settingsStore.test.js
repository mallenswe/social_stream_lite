'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  SettingsStore,
  normalizeSettings,
  mergeSettings,
  sanitizeHexColor,
  hexToRgba
} = require('../../src/shared/settingsStore');

test('sanitizeHexColor and hexToRgba validate colors and clamp alpha', () => {
  assert.equal(sanitizeHexColor('#abc', '#000000'), '#aabbcc');
  assert.equal(sanitizeHexColor('#1A2B3C', '#000000'), '#1a2b3c');
  assert.equal(sanitizeHexColor('not-a-color', '#12141a'), '#12141a');

  assert.equal(hexToRgba('#00ff88', 0.5), 'rgba(0, 255, 136, 0.5)');
  assert.equal(hexToRgba('#ffffff', 2.5), 'rgba(255, 255, 255, 1)');
  assert.equal(hexToRgba('#000000', -0.4), 'rgba(0, 0, 0, 0)');
});

test('normalizeSettings enforces defaults, clamps ranges, and keeps only 4 platforms', () => {
  const s = normalizeSettings({
    pinned: false,
    soundEnabled: false,
    replyTarget: 'invalid_platform',
    appearance: {
      bgColor: '#0f0',
      bgAlpha: 5,
      borderEnabled: true,
      borderColor: 'bad',
      borderWidth: 99,
      fontSize: 4
    },
    channels: {
      youtube: { enabled: true, input: '  @UNSCODST  ' },
      tiktok: { enabled: true, input: 'should_be_ignored' }
    },
    windowBounds: {
      x: 100,
      y: 120,
      width: 120,
      height: 80
    }
  });

  assert.equal(s.pinned, false);
  assert.equal(s.soundEnabled, false);
  assert.equal(s.replyTarget, 'all');
  assert.equal(s.appearance.bgColor, '#00ff00');
  assert.equal(s.appearance.bgAlpha, 1);
  assert.equal(s.appearance.borderColor, '#3a4152');
  assert.equal(s.appearance.borderWidth, 8);
  assert.equal(s.appearance.fontSize, 11);
  assert.equal(s.windowBounds.width, 160);
  assert.equal(s.windowBounds.height, 100);
  assert.deepEqual(Object.keys(s.channels).sort(), ['kick', 'twitch', 'x', 'youtube']);
  assert.equal(s.channels.youtube.input, '@UNSCODST');
});

test('mergeSettings merges nested appearance and channels cleanly', () => {
  const base = normalizeSettings({});
  const next = mergeSettings(base, {
    appearance: { bgAlpha: 0.35, borderWidth: 3 },
    overlay: { enabled: true, hoverDelayMs: 4500 },
    channels: { kick: { enabled: true, input: 'unscodst' } }
  });

  assert.equal(next.appearance.bgAlpha, 0.35);
  assert.equal(next.appearance.borderWidth, 3);
  assert.equal(next.appearance.bgColor, base.appearance.bgColor);
  assert.equal(next.overlay.enabled, true);
  assert.equal(next.overlay.hoverDelayMs, 4500);
  assert.equal(next.channels.kick.enabled, true);
  assert.equal(next.channels.kick.input, 'unscodst');
  assert.equal(next.channels.youtube.enabled, false);
});

test('SettingsStore persists and reloads settings from disk and recovers from corrupt JSON', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ssl-settings-'));
  const file = path.join(tmpDir, 'settings.json');

  try {
    const store = new SettingsStore(file);
    store.update({
      pinned: false,
      soundEnabled: false,
      replyTarget: 'kick',
      appearance: { bgColor: '#223344', bgAlpha: 0.4, borderWidth: 2 }
    });

    const store2 = new SettingsStore(file);
    const loaded = store2.load();
    assert.equal(loaded.pinned, false);
    assert.equal(loaded.soundEnabled, false);
    assert.equal(loaded.replyTarget, 'kick');
    assert.equal(loaded.appearance.bgColor, '#223344');
    assert.equal(loaded.appearance.bgAlpha, 0.4);
    assert.equal(loaded.appearance.borderWidth, 2);

    fs.writeFileSync(file, '{corrupt json', 'utf8');
    const recovered = store2.load();
    assert.equal(recovered.pinned, true);
    assert.equal(recovered.soundEnabled, true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
