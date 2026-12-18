'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { _electron: electron } = require('@playwright/test');
const { startMockPlatformServer } = require('../tests/e2e/fixtures/mock-platform-server');

const APP_ROOT = path.resolve(__dirname, '..');
const MEDIA_DIR = path.join(APP_ROOT, 'docs', 'media');

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function run() {
  fs.mkdirSync(MEDIA_DIR, { recursive: true });
  const tmpUserData = fs.mkdtempSync(path.join(os.tmpdir(), 'ssl-readme-media-'));
  const tmpVideoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ssl-readme-video-'));
  const mockServer = await startMockPlatformServer();

  const electronApp = await electron.launch({
    args: [APP_ROOT],
    env: {
      ...process.env,
      SSL_USER_DATA_DIR: tmpUserData
    },
    recordVideo: {
      dir: tmpVideoDir,
      size: { width: 400, height: 620 }
    }
  });

  const page = await electronApp.firstWindow();
  let videoPath = '';

  try {
    await page.waitForSelector('#app-shell', { timeout: 15000 });
    await sleep(900);

    // 1. Open Connections panel and enter realistic channel handles/URLs
    await page.click('#btn-connections');
    await page.waitForSelector('#panel-connections:not(.hidden)');
    await sleep(600);

    const demoInputs = {
      youtube: 'https://www.youtube.com/@yourchannel',
      kick: 'https://kick.com/yourchannel',
      x: '@yourhandle',
      twitch: 'yourchannel'
    };

    for (const [platform, displayVal] of Object.entries(demoInputs)) {
      await page.fill(`#channel-input-${platform}`, displayVal);
      await sleep(250);
    }

    // Connect real local mock capture windows so statuses turn green cleanly
    await page.evaluate(async (baseUrl) => {
      for (const platform of ['youtube', 'kick', 'x', 'twitch']) {
        await window.sslApi.connectPlatform(platform, `${baseUrl}/${platform}`);
      }
    }, mockServer.baseUrl);

    // Wait for all 4 green connected dots
    for (const platform of ['youtube', 'kick', 'x', 'twitch']) {
      await page.waitForSelector(`.status-chip[data-platform="${platform}"].connected`, { timeout: 15000 });
    }

    // Keep realistic URLs displayed in the input fields for the setup guide
    for (const [platform, displayVal] of Object.entries(demoInputs)) {
      await page.fill(`#channel-input-${platform}`, displayVal);
    }
    await sleep(900);
    await page.screenshot({ path: path.join(MEDIA_DIR, '01-connections-setup.png') });

    // 2. Close Connections and stream consolidated chat messages from all 4 platforms
    await page.click('#close-connections');
    await sleep(600);

    const demoMessages = [
      ['youtube', { id: 'demo-yt-1', username: 'AlexYT', text: 'YouTube stream is crystal clear!' }],
      ['kick', { id: 'demo-kick-1', username: 'SamKick', text: 'Checking in from Kick!' }],
      ['x', { id: 'demo-x-1', username: 'JordanX', text: 'Watching live over on X!' }],
      ['twitch', { id: 'demo-tw-1', username: 'CaseyTV', text: 'Hype! Twitch chat is here too!' }]
    ];

    for (const [platform, msg] of demoMessages) {
      mockServer.pushMessage(platform, msg);
      await sleep(750);
    }

    await sleep(600);
    await page.screenshot({ path: path.join(MEDIA_DIR, '02-consolidated-chat.png') });

    // 3. Show Appearance controls (background color, alpha slider, border)
    await page.click('#btn-appearance');
    await page.waitForSelector('#panel-appearance:not(.hidden)');
    await sleep(600);

    await page.locator('#input-bg-alpha').fill('65');
    await page.locator('#input-bg-alpha').dispatchEvent('input');
    await sleep(450);

    await page.locator('#input-border-color').fill('#4c8dff');
    await page.locator('#input-border-color').dispatchEvent('input');
    await sleep(350);

    await page.locator('#input-border-width').fill('2');
    await page.locator('#input-border-width').dispatchEvent('input');
    await sleep(700);

    await page.screenshot({ path: path.join(MEDIA_DIR, '03-appearance-controls.png') });

    await page.click('#close-appearance');
    await sleep(400);

    // 3b. Show OBS Overlay & Dock panel
    await page.click('#btn-obs');
    await page.waitForSelector('#panel-obs:not(.hidden)');
    await sleep(600);
    await page.screenshot({ path: path.join(MEDIA_DIR, '06-obs-panel.png') });
    await page.click('#close-obs');
    await sleep(400);

    // 4. Open icon-only reply dropdown, send to Kick, then broadcast to All
    await page.click('#reply-target-btn');
    await page.waitForSelector('#reply-target-menu:not(.hidden)');
    await sleep(700);
    await page.screenshot({ path: path.join(MEDIA_DIR, '04-reply-dropdown.png') });

    await page.click('.reply-option[data-target="kick"]');
    await sleep(400);
    await page.fill('#reply-input', 'Hey Kick chat!');
    await sleep(350);
    await page.click('#reply-send-btn');
    await sleep(900);

    await page.click('#reply-target-btn');
    await sleep(350);
    await page.click('.reply-option[data-target="all"]');
    await sleep(350);
    await page.fill('#reply-input', 'Welcome everyone across all 4 platforms!');
    await sleep(350);
    await page.click('#reply-send-btn');
    await sleep(1400);

    const video = page.video();
    await electronApp.close();
    if (video) {
      videoPath = await video.path();
      const destWebm = path.join(MEDIA_DIR, 'setup-walkthrough.webm');
      fs.copyFileSync(videoPath, destWebm);
      console.log('Saved setup video:', destWebm);
    }
  } finally {
    await mockServer.close();
    try { fs.rmSync(tmpUserData, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
    try { fs.rmSync(tmpVideoDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
