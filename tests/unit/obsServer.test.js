'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const path = require('path');
const { ObsLocalServer } = require('../../src/main/obsServer');

function fetchText(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let body = '';
      res.on('data', (c) => { body += c; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    }).on('error', reject);
  });
}

function postJson(url, data) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(data);
    const u = new URL(url);
    const req = http.request({
      hostname: u.hostname,
      port: u.port,
      path: u.pathname,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload)
      }
    }, (res) => {
      let body = '';
      res.on('data', (c) => { body += c; });
      res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(body) }));
    });
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

test('ObsLocalServer serves OBS overlay, OBS dock, icons, SSE messages, and dock replies', async () => {
  const replies = [];
  const server = new ObsLocalServer({
    iconsDir: path.resolve(__dirname, '..', '..', 'assets', 'icons'),
    getAppearance: () => ({ fontSize: 16 }),
    onReply: async (target, text) => {
      replies.push({ target, text });
      return { ok: true };
    }
  });

  const info = await server.start(0);
  try {
    assert.equal(info.running, true);
    assert.ok(info.overlayUrl.endsWith('/obs'));
    assert.ok(info.dockUrl.endsWith('/dock'));

    const overlayRes = await fetchText(info.overlayUrl);
    assert.equal(overlayRes.status, 200);
    assert.ok(overlayRes.body.includes('GlassChat OBS Overlay'));
    assert.ok(overlayRes.body.includes('background: transparent'));

    const dockRes = await fetchText(info.dockUrl);
    assert.equal(dockRes.status, 200);
    assert.ok(dockRes.body.includes('GlassChat OBS Dock'));
    assert.ok(dockRes.body.includes('/api/reply'));

    const iconRes = await fetchText(`http://127.0.0.1:${info.port}/assets/icons/kick.png`);
    assert.equal(iconRes.status, 200);
    assert.equal(iconRes.headers['content-type'], 'image/png');

    // Reject path traversal / disallowed filenames
    const badIconRes = await fetchText(`http://127.0.0.1:${info.port}/assets/icons/../../package.json`);
    assert.equal(badIconRes.status, 404);

    // Push a message before connecting SSE and verify init replay + live broadcast
    server.pushMessage({ id: 'm1', platform: 'youtube', username: 'Alex', text: 'First!' });

    const events = await new Promise((resolve, reject) => {
      const received = [];
      const req = http.get(`http://127.0.0.1:${info.port}/events`, (res) => {
        res.setEncoding('utf8');
        let buf = '';
        res.on('data', (chunk) => {
          buf += chunk;
          const parts = buf.split('\n\n');
          buf = parts.pop();
          for (const part of parts) {
            const line = part.trim();
            if (line.startsWith('data: ')) {
              received.push(JSON.parse(line.slice(6)));
              if (received.length === 1) {
                server.pushMessage({ id: 'm2', platform: 'kick', username: 'Sam', text: 'Second!' });
              } else if (received.length === 2) {
                server.deleteMessage({ id: 'm2', platform: 'kick' });
              } else if (received.length === 3) {
                req.destroy();
                resolve(received);
              }
            }
          }
        });
      });
      req.on('error', (err) => {
        if (received.length >= 3) resolve(received);
        else reject(err);
      });
    });

    assert.equal(events[0].type, 'init');
    assert.ok(events[0].sessionId);
    assert.equal(events[0].messages[0].text, 'First!');
    assert.equal(events[1].type, 'message');
    assert.equal(events[1].message.text, 'Second!');
    assert.equal(events[2].type, 'delete');
    assert.equal(events[2].id, 'm2');
    assert.equal(server.recentMessages.some((m) => m.id === 'm2'), false);

    // Verify stop() sends a clear event to connected OBS clients so stale chat disappears on close
    const closeEvents = await new Promise((resolve, reject) => {
      const received = [];
      const req = http.get(`http://127.0.0.1:${info.port}/events`, (res) => {
        res.setEncoding('utf8');
        let buf = '';
        res.on('data', (chunk) => {
          buf += chunk;
          const parts = buf.split('\n\n');
          buf = parts.pop();
          for (const part of parts) {
            const line = part.trim();
            if (line.startsWith('data: ')) {
              received.push(JSON.parse(line.slice(6)));
              if (received.length === 1) {
                server.stop();
              }
            }
          }
        });
        res.on('end', () => resolve(received));
      });
      req.on('error', () => resolve(received));
    });
    assert.ok(closeEvents.some((e) => e.type === 'clear'));

    // Restart server to verify a fresh sessionId is issued and reply API works
    const info2 = await server.start(0);
    assert.notEqual(server.sessionId, events[0].sessionId);

    // Verify OBS dock reply endpoint
    const replyRes = await postJson(`http://127.0.0.1:${info2.port}/api/reply`, {
      target: 'kick',
      text: 'Hello from OBS Dock!'
    });
    assert.equal(replyRes.status, 200);
    assert.equal(replyRes.json.ok, true);
    assert.deepEqual(replies, [{ target: 'kick', text: 'Hello from OBS Dock!' }]);
  } finally {
    await server.stop();
  }
});
