'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { test, expect, _electron: electron } = require('@playwright/test');
const { startMockPlatformServer } = require('./fixtures/mock-platform-server');

const APP_ROOT = path.resolve(__dirname, '..', '..');
const SCREENSHOT_DIR = path.join(APP_ROOT, 'test-results', 'screenshots');
const VIDEO_DIR = path.join(APP_ROOT, 'test-results', 'videos');

async function launchApp(userDataDir, videoNamePrefix) {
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

  let page = await electronApp.firstWindow();
  for (let i = 0; i < 20; i++) {
    const match = electronApp.windows().find((w) => w.url().includes('renderer/index.html'));
    if (match) {
      page = match;
      break;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  await page.waitForSelector('#app-shell');
  return { electronApp, page, videoNamePrefix };
}

test.describe('Social Stream Lite - Electron E2E Suite', () => {
  let mockServer;
  let userDataDir;

  test.beforeAll(async () => {
    mockServer = await startMockPlatformServer();
    userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ssl-e2e-'));
  });

  test.afterAll(async () => {
    if (mockServer) await mockServer.close();
    if (userDataDir) {
      try {
        fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 250 });
      } catch {
        // Ignore transient Windows temp-file lock after Electron exit
      }
    }
  });

  test('full end-to-end feature verification with screenshots and video', async () => {
    const { electronApp, page } = await launchApp(userDataDir, 'full-suite');

    try {
      // 1. Verify GlassChat branding, frameless window with no menu bar, and default pinned state
      await expect(page).toHaveTitle('GlassChat');
      const windowMeta = await electronApp.evaluate(({ BrowserWindow, Menu }) => {
        const win = BrowserWindow.getAllWindows().find((w) => w.isVisible()) || BrowserWindow.getAllWindows()[0];
        return {
          hasAppMenu: Menu.getApplicationMenu() !== null,
          isAlwaysOnTop: win.isAlwaysOnTop(),
          isResizable: win.isResizable()
        };
      });
      expect(windowMeta.hasAppMenu).toBe(false);
      expect(windowMeta.isAlwaysOnTop).toBe(true);
      expect(windowMeta.isResizable).toBe(true);

      await page.screenshot({ path: path.join(SCREENSHOT_DIR, '01-initial-floating-window.png') });

      // 2. Verify Pin / Unpin toggle controls Electron's native always-on-top
      await page.click('#btn-pin');
      await expect(page.locator('#btn-pin')).toHaveAttribute('aria-pressed', 'false');
      const unpinnedState = await electronApp.evaluate(({ BrowserWindow }) => {
        const win = BrowserWindow.getAllWindows().find((w) => w.isVisible());
        return win.isAlwaysOnTop();
      });
      expect(unpinnedState).toBe(false);

      await page.click('#btn-pin');
      await expect(page.locator('#btn-pin')).toHaveAttribute('aria-pressed', 'true');
      const repinnedState = await electronApp.evaluate(({ BrowserWindow }) => {
        const win = BrowserWindow.getAllWindows().find((w) => w.isVisible());
        return win.isAlwaysOnTop();
      });
      expect(repinnedState).toBe(true);

      // 3. Open Connections panel and verify ONLY YouTube, Kick, X, Twitch exist
      await page.click('#btn-connections');
      await expect(page.locator('#panel-connections')).toBeVisible();
      const platforms = await page.locator('.connection-card').evaluateAll((els) =>
        els.map((e) => e.getAttribute('data-platform'))
      );
      expect(platforms).toEqual(['youtube', 'kick', 'x', 'twitch']);

      // Connect all 4 platforms to the local mock platform server
      for (const platform of ['youtube', 'kick', 'x', 'twitch']) {
        await page.fill(`#channel-input-${platform}`, `${mockServer.baseUrl}/${platform}`);
        await page.click(`#channel-toggle-${platform}`);
      }

      // Wait until all 4 source windows report connected
      for (const platform of ['youtube', 'kick', 'x', 'twitch']) {
        await expect(page.locator(`.status-chip[data-platform="${platform}"]`)).toHaveClass(/connected/, {
          timeout: 15000
        });
      }

      await page.screenshot({ path: path.join(SCREENSHOT_DIR, '02-connections-panel.png') });
      await page.click('#close-connections');

      // Ensure pre-existing YouTube history was NOT emitted
      await expect(page.locator('.chat-row')).toHaveCount(0);

      // Verify audio source uses the kept tone.mp3
      const audioSrc = await page.locator('#notification-audio source').first().getAttribute('src');
      expect(audioSrc).toContain('tone.mp3');

      // 4. Push messages from all 4 platforms and verify bottom-anchored consolidated rendering + sound
      mockServer.pushMessage('youtube', { id: 'yt-1', username: 'MasterChief', text: 'YouTube checking in!' });
      await expect(page.locator('.chat-row')).toHaveCount(1, { timeout: 10000 });

      // Verify messages start at the bottom of the viewport
      const firstRowPos = await page.evaluate(() => {
        const vp = document.getElementById('chat-viewport').getBoundingClientRect();
        const row = document.querySelector('.chat-row').getBoundingClientRect();
        return { viewportBottom: vp.bottom, viewportMid: vp.top + vp.height / 2, rowBottom: row.bottom };
      });
      expect(firstRowPos.rowBottom).toBeGreaterThan(firstRowPos.viewportMid);

      // Push Kick, X, and Twitch messages sequentially so arrival order is deterministic
      mockServer.pushMessage('kick', { id: 'kick-1', username: 'ODST_Rookie', text: 'Kick stream looks clean!' });
      await expect(page.locator('.chat-row')).toHaveCount(2, { timeout: 10000 });
      mockServer.pushMessage('x', { id: 'x-1', username: 'CortanaX', text: 'Hello from X live!' });
      await expect(page.locator('.chat-row')).toHaveCount(3, { timeout: 10000 });
      mockServer.pushMessage('twitch', { id: 'tw-1', username: 'ArbiterTV', text: 'Twitch chat is live!' });
      await expect(page.locator('.chat-row')).toHaveCount(4, { timeout: 10000 });

      // Verify each message shows its platform icon, username, and message
      const renderedRows = await page.locator('.chat-row').evaluateAll((rows) =>
        rows.map((r) => ({
          platform: r.dataset.platform,
          iconSrc: r.querySelector('.chat-platform-icon')?.getAttribute('src'),
          username: r.querySelector('.chat-username')?.textContent,
          text: r.querySelector('.chat-text')?.textContent
        }))
      );
      expect(renderedRows).toEqual([
        { platform: 'youtube', iconSrc: '../../assets/icons/youtube.png', username: 'MasterChief:', text: 'YouTube checking in!' },
        { platform: 'kick', iconSrc: '../../assets/icons/kick.png', username: 'ODST_Rookie:', text: 'Kick stream looks clean!' },
        { platform: 'x', iconSrc: '../../assets/icons/x.png', username: 'CortanaX:', text: 'Hello from X live!' },
        { platform: 'twitch', iconSrc: '../../assets/icons/twitch.png', username: 'ArbiterTV:', text: 'Twitch chat is live!' }
      ]);

      // Verify notification sound played 4 times while enabled
      const soundCountEnabled = await page.evaluate(() => window.__sslSoundPlayCount);
      expect(soundCountEnabled).toBe(4);

      // Mute notification sound and verify new message does NOT play sound
      await page.click('#btn-sound');
      await expect(page.locator('#btn-sound')).toHaveAttribute('aria-pressed', 'false');
      mockServer.pushMessage('kick', { id: 'kick-2', username: 'QuietViewer', text: 'Muted sound check' });
      await expect(page.locator('.chat-row')).toHaveCount(5, { timeout: 10000 });
      const soundCountMuted = await page.evaluate(() => window.__sslSoundPlayCount);
      expect(soundCountMuted).toBe(4);

      // Verify live Kick message deletion removes the deleted message from GlassChat immediately
      mockServer.pushMessage('kick', { id: 'kick-del-1', username: 'Spammer', text: 'Message to be deleted' });
      await expect(page.locator('.chat-row[data-message-id="kick:kick-del-1"]')).toHaveCount(1, { timeout: 10000 });
      mockServer.deleteMessage('kick', 'kick-del-1');
      await expect(page.locator('.chat-row[data-message-id="kick:kick-del-1"]')).toHaveCount(0, { timeout: 10000 });
      await expect(page.locator('.chat-row')).toHaveCount(5);

      // Re-enable sound
      await page.click('#btn-sound');
      await expect(page.locator('#btn-sound')).toHaveAttribute('aria-pressed', 'true');

      // 5. Verify clicking a message does NOT highlight it green
      const targetRow = page.locator('.chat-row').first();
      await targetRow.click();
      const clickedBg = await targetRow.evaluate((el) => getComputedStyle(el).backgroundColor);
      expect(clickedBg).toBe('rgba(0, 0, 0, 0)');

      await page.screenshot({ path: path.join(SCREENSHOT_DIR, '03-consolidated-4-platform-chat.png') });

      // 6. Verify Appearance panel: background color, alpha slider, border color/width/toggle
      await page.click('#btn-appearance');
      await expect(page.locator('#panel-appearance')).toBeVisible();

      await page.locator('#input-bg-color').fill('#1a2b3c');
      await page.locator('#input-bg-color').dispatchEvent('input');

      await page.locator('#input-bg-alpha').fill('45');
      await page.locator('#input-bg-alpha').dispatchEvent('input');

      await page.locator('#input-border-color').fill('#ff5500');
      await page.locator('#input-border-color').dispatchEvent('input');

      await page.locator('#input-border-width').fill('3');
      await page.locator('#input-border-width').dispatchEvent('input');

      const styledShell = await page.locator('#app-shell').evaluate((el) => {
        const cs = getComputedStyle(el);
        return {
          bg: cs.backgroundColor,
          borderWidthPx: parseFloat(cs.borderTopWidth),
          borderVar: getComputedStyle(document.documentElement).getPropertyValue('--border-width').trim(),
          borderColor: cs.borderTopColor
        };
      });
      expect(styledShell.bg).toBe('rgba(26, 43, 60, 0.45)');
      expect(styledShell.borderVar).toBe('3px');
      expect(styledShell.borderWidthPx).toBeGreaterThanOrEqual(2);
      expect(styledShell.borderColor).toBe('rgb(255, 85, 0)');

      await page.screenshot({ path: path.join(SCREENSHOT_DIR, '04-appearance-transparency-border.png') });

      // Toggle border OFF and verify 0px border
      await page.uncheck('#input-border-enabled');
      const noBorderWidth = await page.locator('#app-shell').evaluate((el) => getComputedStyle(el).borderTopWidth);
      expect(noBorderWidth).toBe('0px');

      // Re-enable border and configure Game Overlay (click-through) + hover wake delay
      await page.check('#input-border-enabled');
      await page.check('#input-overlay-enabled');
      await page.fill('#input-hover-delay-ms', '2500');
      await page.locator('#input-hover-delay-ms').dispatchEvent('change');
      await expect(page.locator('#btn-overlay-mode')).toHaveAttribute('aria-pressed', 'true');
      await page.click('#close-appearance');

      // 6b. Verify Game Overlay click-through mode hides header & reply bar and wakes after hover delay
      await electronApp.evaluate(() => {
        global.__sslOverlayTestHooks.setSimulatedCursorInside(false);
        global.__sslOverlayTestHooks.enterPassthroughNow();
      });

      await expect(page.locator('#app-shell')).toHaveClass(/overlay-passthrough/);
      const passthroughCheck = await electronApp.evaluate(({ BrowserWindow }) => {
        const win = BrowserWindow.getAllWindows().find((w) => w.isVisible());
        return {
          ignoreMouse: global.__sslOverlayTestHooks.getIgnoreMouseEvents(),
          resizable: win.isResizable(),
          title: win.getTitle()
        };
      });
      expect(passthroughCheck.ignoreMouse).toBe(true);
      expect(passthroughCheck.resizable).toBe(true);
      expect(passthroughCheck.title).toBe('GlassChat');

      await expect(page.locator('#titlebar')).toHaveCSS('opacity', '0');
      await expect(page.locator('#titlebar')).toHaveCSS('visibility', 'hidden');
      await expect(page.locator('#reply-bar')).toHaveCSS('opacity', '0');

      // Verify zero empty gap at top and bottom when header & reply bar are collapsed
      const passthroughLayout = await page.evaluate(() => {
        const shell = document.getElementById('app-shell').getBoundingClientRect();
        const titlebar = document.getElementById('titlebar').getBoundingClientRect();
        const replyBar = document.getElementById('reply-bar').getBoundingClientRect();
        const rows = document.querySelectorAll('.chat-row');
        const lastRow = rows[rows.length - 1].getBoundingClientRect();
        return {
          titleHeight: titlebar.height,
          replyHeight: replyBar.height,
          bottomGap: shell.bottom - lastRow.bottom
        };
      });
      expect(passthroughLayout.titleHeight).toBe(0);
      expect(passthroughLayout.replyHeight).toBe(0);
      expect(passthroughLayout.bottomGap).toBeLessThan(24);

      // Hover for 1000ms (< 2500ms) -> stays click-through and shows hover wake progress
      await electronApp.evaluate(() => {
        global.__sslOverlayTestHooks.setSimulatedCursorInside(true);
        global.__sslOverlayTestHooks.tickNow(true, 10000);
        global.__sslOverlayTestHooks.tickNow(true, 11000);
      });
      await expect(page.locator('#app-shell')).toHaveClass(/overlay-passthrough/);
      await expect(page.locator('#hover-wake-bar')).toHaveClass(/active/);

      // Hover for full 2500ms -> wakes up and becomes interactive again!
      await electronApp.evaluate(() => {
        global.__sslOverlayTestHooks.tickNow(true, 12500);
      });
      await expect(page.locator('#app-shell')).not.toHaveClass(/overlay-passthrough/);
      const awakeState = await electronApp.evaluate(({ BrowserWindow }) => {
        const win = BrowserWindow.getAllWindows().find((w) => w.isVisible());
        return {
          ignoreMouse: global.__sslOverlayTestHooks.getIgnoreMouseEvents(),
          resizable: win.isResizable(),
          title: win.getTitle()
        };
      });
      expect(awakeState.ignoreMouse).toBe(false);
      expect(awakeState.resizable).toBe(true);
      expect(awakeState.title).toBe('GlassChat');
      await expect(page.locator('#titlebar')).toHaveCSS('opacity', '1');
      await expect(page.locator('#reply-bar')).toHaveCSS('opacity', '1');

      // 6b2. Verify version tooltip on GlassChat header/title and compact resizing below 280x260
      const appVersion = await electronApp.evaluate(({ app }) => app.getVersion());
      await expect(page.locator('#app-title')).toHaveAttribute('title', `GlassChat v${appVersion}`);
      await expect(page.locator('#app-title')).toHaveAttribute('data-version', `GlassChat v${appVersion}`);
      await expect(page.locator('#titlebar')).toHaveAttribute('title', `GlassChat v${appVersion}`);

      const resizeCheck = await electronApp.evaluate(({ BrowserWindow }) => {
        const win = BrowserWindow.getAllWindows().find((w) => w.isVisible());
        const prev = win.getBounds();
        win.setBounds({ x: prev.x, y: prev.y, width: 180, height: 120 });
        const shrunk = win.getBounds();
        win.setBounds(prev);
        return shrunk;
      });
      expect(resizeCheck.width).toBeLessThanOrEqual(190);
      expect(resizeCheck.height).toBeLessThanOrEqual(130);

      // 6c. Verify OBS Overlay & Dock panel and live local OBS endpoints
      await page.click('#btn-obs');
      await expect(page.locator('#panel-obs')).toBeVisible();
      const obsOverlayUrl = await page.locator('#input-obs-overlay-url').inputValue();
      const obsDockUrl = await page.locator('#input-obs-dock-url').inputValue();
      expect(obsOverlayUrl).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/obs$/);
      expect(obsDockUrl).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/dock$/);

      const obsRes = await fetch(obsOverlayUrl);
      expect(obsRes.status).toBe(200);
      const obsHtml = await obsRes.text();
      expect(obsHtml).toContain('GlassChat OBS Overlay');

      const dockRes = await fetch(obsDockUrl);
      expect(dockRes.status).toBe(200);
      const dockHtml = await dockRes.text();
      expect(dockHtml).toContain('GlassChat OBS Dock');

      await page.screenshot({ path: path.join(SCREENSHOT_DIR, '04b-obs-overlay-dock-panel.png') });
      await page.click('#close-obs');

      // 6d. Verify Updates panel & Auto-update toggle
      await page.click('#btn-updates');
      await expect(page.locator('#panel-updates')).toBeVisible();
      await expect(page.locator('#update-version-label')).toContainText('GlassChat v');
      await expect(page.locator('#input-auto-update')).toBeChecked();
      await page.uncheck('#input-auto-update');
      await expect(page.locator('#input-auto-update')).not.toBeChecked();
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, '04c-updates-panel.png') });
      await page.click('#close-updates');

      // 6e. Verify YouTube Sign In uses Google OAuth setup drawer (never an insecure embedded window)
      await page.click('#btn-connections');
      await expect(page.locator('#channel-login-youtube')).toHaveText('Google OAuth');
      await page.click('#channel-login-youtube');
      await expect(page.locator('#yt-oauth-setup-box')).toBeVisible();
      await page.click('#close-connections');

      // Keep cursor inside so window stays interactive for reply tests
      await electronApp.evaluate(() => {
        global.__sslOverlayTestHooks.setSimulatedCursorInside(true);
      });

      // 7. Verify Icon-Only Platform Dropdown + All Reply Sending
      await page.click('#reply-target-btn');
      await expect(page.locator('#reply-target-menu')).toBeVisible();

      const dropdownOptions = await page.locator('.reply-option').evaluateAll((opts) =>
        opts.map((o) => ({
          target: o.dataset.target,
          text: o.textContent.trim(),
          hasIcon: Boolean(o.querySelector('img.option-icon'))
        }))
      );
      expect(dropdownOptions).toEqual([
        { target: 'all', text: 'All', hasIcon: false },
        { target: 'youtube', text: '', hasIcon: true },
        { target: 'kick', text: '', hasIcon: true },
        { target: 'x', text: '', hasIcon: true },
        { target: 'twitch', text: '', hasIcon: true }
      ]);

      await page.screenshot({ path: path.join(SCREENSHOT_DIR, '05-reply-dropdown-open.png') });

      // Send to Kick ONLY
      await page.click('.reply-option[data-target="kick"]');
      await expect(page.locator('#reply-target-btn')).toHaveAttribute('data-target', 'kick');
      await page.fill('#reply-input', 'Reply to Kick only');
      await page.click('#reply-send-btn');

      await expect.poll(() => mockServer.receivedReplies.kick.length, { timeout: 5000 }).toBe(1);
      expect(mockServer.receivedReplies.kick).toEqual(['Reply to Kick only']);
      expect(mockServer.receivedReplies.youtube).toEqual([]);
      expect(mockServer.receivedReplies.x).toEqual([]);
      expect(mockServer.receivedReplies.twitch).toEqual([]);

      // Send to YouTube ONLY
      await page.click('#reply-target-btn');
      await page.click('.reply-option[data-target="youtube"]');
      await page.fill('#reply-input', 'Reply to YouTube only');
      await page.press('#reply-input', 'Enter');

      await expect.poll(() => mockServer.receivedReplies.youtube.length, { timeout: 5000 }).toBe(1);
      expect(mockServer.receivedReplies.youtube).toEqual(['Reply to YouTube only']);

      // Send to ALL platforms
      await page.click('#reply-target-btn');
      await page.click('.reply-option[data-target="all"]');
      await page.fill('#reply-input', 'Broadcast to all 4 platforms!');
      await page.click('#reply-send-btn');

      await expect.poll(() => mockServer.receivedReplies.youtube.length, { timeout: 5000 }).toBe(2);
      await expect.poll(() => mockServer.receivedReplies.kick.length, { timeout: 5000 }).toBe(2);
      await expect.poll(() => mockServer.receivedReplies.x.length, { timeout: 5000 }).toBe(1);
      await expect.poll(() => mockServer.receivedReplies.twitch.length, { timeout: 5000 }).toBe(1);

      expect(mockServer.receivedReplies.youtube[1]).toBe('Broadcast to all 4 platforms!');
      expect(mockServer.receivedReplies.kick[1]).toBe('Broadcast to all 4 platforms!');
      expect(mockServer.receivedReplies.x[0]).toBe('Broadcast to all 4 platforms!');
      expect(mockServer.receivedReplies.twitch[0]).toBe('Broadcast to all 4 platforms!');

      await page.screenshot({ path: path.join(SCREENSHOT_DIR, '06-after-replies-sent.png') });
    } finally {
      const video = page.video();
      await electronApp.close();
      if (video) {
        const videoPath = await video.path();
        expect(fs.existsSync(videoPath)).toBe(true);
      }
    }

    // 8. Relaunch with same userDataDir and verify settings persistence
    const relaunched = await launchApp(userDataDir, 'persistence');
    try {
      const persistedShell = await relaunched.page.locator('#app-shell').evaluate((el) => {
        const cs = getComputedStyle(el);
        return {
          bg: cs.backgroundColor,
          borderWidthPx: parseFloat(cs.borderTopWidth),
          borderVar: getComputedStyle(document.documentElement).getPropertyValue('--border-width').trim(),
          borderColor: cs.borderTopColor
        };
      });
      expect(persistedShell.bg).toBe('rgba(26, 43, 60, 0.45)');
      expect(persistedShell.borderVar).toBe('3px');
      expect(persistedShell.borderWidthPx).toBeGreaterThanOrEqual(2);
      expect(persistedShell.borderColor).toBe('rgb(255, 85, 0)');
      await expect(relaunched.page.locator('#btn-pin')).toHaveAttribute('aria-pressed', 'true');
      await expect(relaunched.page.locator('#btn-overlay-mode')).toHaveAttribute('aria-pressed', 'true');
      const persistedSettings = await relaunched.page.evaluate(() => window.sslApi.getSettings());
      expect(persistedSettings.overlay.enabled).toBe(true);
      expect(persistedSettings.overlay.hoverDelayMs).toBe(2500);
      expect(persistedSettings.updates.autoUpdate).toBe(false);
      // Verify saved Connections persisted across restart!
      expect(persistedSettings.channels.youtube.input).toContain('/youtube');
      expect(persistedSettings.channels.kick.input).toContain('/kick');
      expect(persistedSettings.channels.x.input).toContain('/x');
      expect(persistedSettings.channels.twitch.input).toContain('/twitch');
      await expect(relaunched.page.locator('#reply-target-btn')).toHaveAttribute('data-target', 'all');
    } finally {
      await relaunched.electronApp.close();
    }
  });
});
