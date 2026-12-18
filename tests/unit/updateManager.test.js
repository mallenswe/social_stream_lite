'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { UpdateManager, compareVersions } = require('../../src/main/updateManager');

test('compareVersions accurately compares semver strings with or without v prefix', () => {
  assert.equal(compareVersions('1.3.0', '1.2.0'), 1);
  assert.equal(compareVersions('v1.3.0', '1.3.0'), 0);
  assert.equal(compareVersions('1.2.9', '1.3.0'), -1);
  assert.equal(compareVersions('2.0.0', '1.99.99'), 1);
});

test('UpdateManager checks GitHub Releases API, detects available update, and toggles autoUpdate', async () => {
  const emitted = [];
  const mgr = new UpdateManager({
    currentVersion: '1.2.0',
    isPackaged: false,
    autoUpdate: true,
    onStatusChange: (s) => emitted.push(s),
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        tag_name: 'v1.3.0',
        html_url: 'https://github.com/mallenswe/social_stream_lite/releases/tag/v1.3.0'
      })
    })
  });

  mgr.init();
  const res = await mgr.checkForUpdates();
  assert.equal(res.state, 'available');
  assert.equal(res.latestVersion, '1.3.0');
  assert.equal(res.autoUpdate, true);
  assert.ok(emitted.some((s) => s.state === 'available'));

  const toggled = mgr.setAutoUpdate(false);
  assert.equal(toggled.autoUpdate, false);

  // When already at latest version
  const upToDateMgr = new UpdateManager({
    currentVersion: '1.3.0',
    isPackaged: false,
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({ tag_name: 'v1.3.0', html_url: 'https://github.com/mallenswe/social_stream_lite/releases/tag/v1.3.0' })
    })
  });
  const latest = await upToDateMgr.checkForUpdates();
  assert.equal(latest.state, 'up-to-date');
  mgr.destroy();
  upToDateMgr.destroy();
});
