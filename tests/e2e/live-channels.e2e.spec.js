'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { test, expect, _electron: electron } = require('@playwright/test');

const APP_ROOT = path.resolve(__dirname, '..', '..');
const SCREENSHOT_DIR = path.join(APP_ROOT, 'test-results', 'screenshots');
const VIDEO_DIR = path.join(APP_ROOT, 'test-results', 'videos');

test.describe('Live Channel Connectivity Check (Kick & YouTube)', () => {
  test('connects to user Kick (unscodst) and YouTube (@UNSCODST) channels cleanly', async () => {
    const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ssl-live-'));
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
    fs.mkdirSync(VIDEO_DIR, { recursive: true });

    const electronApp = await electron.launch({
      args: [APP_ROOT],
      env: {
        ...process.env,
        SSL_USER_DATA_DIR: userDataDir
      },
      recordVideo: {
        dir: VIDEO_DIR,
        size: { width: 420, height: 640 }
      }
    });

    const page = await electronApp.firstWindow();
    try {
      await page.waitForSelector('#app-shell');
      await page.click('#btn-connections');
      await expect(page.locator('#panel-connections')).toBeVisible();

      await page.fill('#channel-input-kick', 'https://kick.com/unscodst');
      await page.click('#channel-toggle-kick');

      await page.fill('#channel-input-youtube', 'https://www.youtube.com/@UNSCODST');
      await page.click('#channel-toggle-youtube');

      // Wait for real network navigation & status resolution
      await page.waitForTimeout(8000);

      const statuses = await page.evaluate(() => window.sslApi.getStatuses());
      expect(statuses.kick.url).toBe('https://kick.com/popout/unscodst/chat');
      expect(statuses.youtube.url).toContain('youtube.com');

      // Neither channel should have crashed the app; state should be connected, connecting, or offline
      expect(['connected', 'connecting', 'offline']).toContain(statuses.kick.state);
      expect(['connected', 'connecting', 'offline']).toContain(statuses.youtube.state);

      // Ensure Kick does not emit duplicate rows for the same message
      const kickIds = await page.locator('.chat-row[data-platform="kick"]').evaluateAll((rows) =>
        rows.map((r) => r.dataset.messageId)
      );
      expect(new Set(kickIds).size).toBe(kickIds.length);

      await page.screenshot({ path: path.join(SCREENSHOT_DIR, '07-live-channels-unscodst.png') });
    } finally {
      await electronApp.close();
      try {
        fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 250 });
      } catch {
        // Ignore transient Windows temp-file lock after Electron exit
      }
    }
  });
});
