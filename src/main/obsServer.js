'use strict';

const fs = require('fs');
const http = require('http');
const path = require('path');

const ALLOWED_ICONS = new Set(['youtube.png', 'kick.png', 'x.png', 'twitch.png', 'app-icon.png']);

function renderObsOverlayHtml() {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>GlassChat OBS Overlay</title>
  <style>
    :root { --font-size: 16px; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: 100%;
      height: 100%;
      overflow: hidden;
      background: transparent;
      font-family: 'Segoe UI', system-ui, -apple-system, sans-serif;
      color: #f3f5f8;
    }
    .viewport {
      width: 100%;
      height: 100%;
      display: flex;
      flex-direction: column;
      overflow: hidden;
      padding: 8px 10px;
    }
    .list {
      margin-top: auto;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .row {
      display: block;
      font-size: var(--font-size);
      line-height: 1.4;
      word-wrap: break-word;
      overflow-wrap: anywhere;
      text-shadow: 0 1px 3px rgba(0, 0, 0, 0.95), 0 0 6px rgba(0, 0, 0, 0.75);
      animation: fadeIn 0.16s ease-out;
    }
    @keyframes fadeIn {
      from { opacity: 0; transform: translateY(4px); }
      to { opacity: 1; transform: translateY(0); }
    }
    .icon {
      display: inline-block;
      width: 1em;
      height: 1em;
      object-fit: contain;
      vertical-align: -0.14em;
      margin-right: 0.4em;
    }
    .user { font-weight: 700; margin-right: 0.35em; }
    .platform-youtube { color: #ff6b6b; }
    .platform-kick { color: #53fc18; }
    .platform-x { color: #e2e8f0; }
    .platform-twitch { color: #b983ff; }
    .text { color: #ffffff; }
  </style>
</head>
<body>
  <div class="viewport"><div id="chat-list" class="list"></div></div>
  <script>
    (function () {
      const params = new URLSearchParams(location.search);
      const customFont = Number(params.get('fontSize'));
      const maxMessages = Math.max(5, Math.min(200, Number(params.get('maxMessages')) || 60));
      const showHistory = params.get('history') !== '0';
      if (Number.isFinite(customFont) && customFont >= 10 && customFont <= 48) {
        document.documentElement.style.setProperty('--font-size', customFont + 'px');
      }

      const list = document.getElementById('chat-list');
      const seen = new Set();
      let currentSessionId = null;

      function clearAll() {
        list.textContent = '';
        seen.clear();
      }

      function applyAppearance(app) {
        if (!app || Number.isFinite(customFont) && customFont >= 10) return;
        if (app.fontSize) {
          document.documentElement.style.setProperty('--font-size', app.fontSize + 'px');
        }
      }

      function addMessage(msg) {
        if (!msg || !msg.platform || !msg.username || !msg.text) return;
        if (msg.id && seen.has(msg.id)) return;
        if (msg.id) seen.add(msg.id);

        const row = document.createElement('div');
        row.className = 'row';
        row.dataset.platform = msg.platform;
        row.dataset.messageId = msg.id || '';

        const img = document.createElement('img');
        img.className = 'icon';
        img.src = '/assets/icons/' + msg.platform + '.png';
        img.alt = msg.platform;

        const user = document.createElement('span');
        user.className = 'user platform-' + msg.platform;
        user.textContent = msg.username + ':';

        const text = document.createElement('span');
        text.className = 'text';
        text.textContent = msg.text;

        row.append(img, user, text);
        list.appendChild(row);

        while (list.children.length > maxMessages) {
          list.removeChild(list.firstChild);
        }
      }

      function removeMessage(payload) {
        if (!payload) return;
        if (payload.clearPlatform && payload.platform) {
          list.querySelectorAll('.row[data-platform="' + payload.platform + '"]').forEach((el) => el.remove());
          return;
        }
        if (payload.id) {
          seen.delete(payload.id);
          list.querySelectorAll('.row').forEach((el) => {
            if (el.dataset.messageId === payload.id) el.remove();
          });
        }
      }

      const es = new EventSource('/events');
      es.onmessage = (ev) => {
        try {
          const payload = JSON.parse(ev.data);
          if (payload.type === 'init') {
            if (payload.sessionId && payload.sessionId !== currentSessionId) {
              clearAll();
              currentSessionId = payload.sessionId;
            }
            applyAppearance(payload.appearance);
            if (showHistory && Array.isArray(payload.messages)) {
              payload.messages.forEach(addMessage);
            }
          } else if (payload.type === 'clear') {
            clearAll();
          } else if (payload.type === 'message') {
            addMessage(payload.message);
          } else if (payload.type === 'delete') {
            removeMessage(payload);
          } else if (payload.type === 'appearance') {
            applyAppearance(payload.appearance);
          }
        } catch {}
      };
    })();
  </script>
</body>
</html>`;
}

function renderObsDockHtml() {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>GlassChat OBS Dock</title>
  <style>
    :root { --font-size: 14px; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: 100%;
      height: 100%;
      overflow: hidden;
      background: #14171f;
      color: #f3f5f8;
      font-family: 'Segoe UI', system-ui, -apple-system, sans-serif;
    }
    .shell { display: flex; flex-direction: column; width: 100%; height: 100%; }
    .viewport {
      flex: 1;
      display: flex;
      flex-direction: column;
      overflow-y: auto;
      padding: 8px 10px;
    }
    .list { margin-top: auto; display: flex; flex-direction: column; gap: 6px; }
    .row {
      display: block;
      font-size: var(--font-size);
      line-height: 1.4;
      word-wrap: break-word;
      overflow-wrap: anywhere;
    }
    .icon {
      display: inline-block;
      width: 15px;
      height: 15px;
      object-fit: contain;
      vertical-align: -2px;
      margin-right: 6px;
    }
    .user { font-weight: 700; margin-right: 5px; }
    .platform-youtube { color: #ff6b6b; }
    .platform-kick { color: #53fc18; }
    .platform-x { color: #d6dde8; }
    .platform-twitch { color: #b983ff; }
    .feedback {
      display: none;
      padding: 4px 10px;
      font-size: 11px;
      color: #fca5a5;
      background: rgba(127, 29, 29, 0.45);
    }
    .feedback.ok { color: #86efac; background: rgba(20, 83, 45, 0.45); }
    .feedback.show { display: block; }
    .reply-bar {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 6px 8px;
      background: rgba(0, 0, 0, 0.32);
      border-top: 1px solid rgba(255, 255, 255, 0.08);
    }
    .target-wrap { position: relative; }
    .target-btn {
      display: inline-flex; align-items: center; justify-content: center; gap: 4px;
      height: 30px; min-width: 44px; padding: 0 7px; border-radius: 6px;
      border: 1px solid rgba(255,255,255,0.16); background: rgba(255,255,255,0.08);
      color: #fff; cursor: pointer; font-size: 11px; font-weight: 700;
    }
    .target-btn img { width: 16px; height: 16px; object-fit: contain; }
    .target-menu {
      display: none; position: absolute; left: 0; bottom: 36px; flex-direction: column; gap: 3px;
      padding: 4px; border-radius: 7px; background: #181c26; border: 1px solid rgba(255,255,255,0.16);
    }
    .target-menu.open { display: flex; }
    .opt {
      display: inline-flex; align-items: center; justify-content: center;
      width: 38px; height: 30px; border: none; border-radius: 5px;
      background: transparent; color: #fff; cursor: pointer; font-size: 11px; font-weight: 700;
    }
    .opt:hover { background: rgba(255,255,255,0.15); }
    .opt img { width: 17px; height: 17px; object-fit: contain; }
    .reply-input {
      flex: 1; height: 30px; padding: 0 10px; border-radius: 6px;
      border: 1px solid rgba(255,255,255,0.14); background: rgba(0,0,0,0.35);
      color: #fff; font-size: 13px; outline: none;
    }
    .send-btn {
      height: 30px; padding: 0 12px; border: none; border-radius: 6px;
      background: #4c8dff; color: #fff; font-size: 12px; font-weight: 600; cursor: pointer;
    }
  </style>
</head>
<body>
  <div class="shell">
    <div id="viewport" class="viewport"><div id="chat-list" class="list"></div></div>
    <div id="feedback" class="feedback"></div>
    <div class="reply-bar">
      <div class="target-wrap">
        <button id="target-btn" class="target-btn" type="button" data-target="all">All</button>
        <div id="target-menu" class="target-menu">
          <button class="opt" type="button" data-target="all" title="All platforms">All</button>
          <button class="opt" type="button" data-target="youtube" title="YouTube"><img src="/assets/icons/youtube.png" alt="YouTube" /></button>
          <button class="opt" type="button" data-target="kick" title="Kick"><img src="/assets/icons/kick.png" alt="Kick" /></button>
          <button class="opt" type="button" data-target="x" title="X"><img src="/assets/icons/x.png" alt="X" /></button>
          <button class="opt" type="button" data-target="twitch" title="Twitch"><img src="/assets/icons/twitch.png" alt="Twitch" /></button>
        </div>
      </div>
      <input id="reply-input" class="reply-input" type="text" placeholder="Send a message..." autocomplete="off" />
      <button id="send-btn" class="send-btn" type="button">Send</button>
    </div>
  </div>
  <script>
    (function () {
      const viewport = document.getElementById('viewport');
      const list = document.getElementById('chat-list');
      const feedback = document.getElementById('feedback');
      const targetBtn = document.getElementById('target-btn');
      const targetMenu = document.getElementById('target-menu');
      const replyInput = document.getElementById('reply-input');
      const sendBtn = document.getElementById('send-btn');
      const seen = new Set();
      let currentSessionId = null;
      let timer = null;

      function clearAll() {
        list.textContent = '';
        seen.clear();
      }

      function showFeedback(text, ok) {
        if (timer) clearTimeout(timer);
        feedback.textContent = text;
        feedback.className = 'feedback show' + (ok ? ' ok' : '');
        timer = setTimeout(() => { feedback.className = 'feedback'; }, 3000);
      }

      function addMessage(msg) {
        if (!msg || !msg.platform || !msg.username || !msg.text) return;
        if (msg.id && seen.has(msg.id)) return;
        if (msg.id) seen.add(msg.id);

        const row = document.createElement('div');
        row.className = 'row';
        row.dataset.platform = msg.platform;
        row.dataset.messageId = msg.id || '';

        const img = document.createElement('img');
        img.className = 'icon';
        img.src = '/assets/icons/' + msg.platform + '.png';
        img.alt = msg.platform;

        const user = document.createElement('span');
        user.className = 'user platform-' + msg.platform;
        user.textContent = msg.username + ':';

        const text = document.createElement('span');
        text.textContent = msg.text;

        row.append(img, user, text);
        list.appendChild(row);
        while (list.children.length > 200) list.removeChild(list.firstChild);
        viewport.scrollTop = viewport.scrollHeight;
      }

      targetBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        targetMenu.classList.toggle('open');
      });
      targetMenu.addEventListener('click', (e) => {
        const opt = e.target.closest('.opt');
        if (!opt) return;
        const t = opt.dataset.target;
        targetBtn.dataset.target = t;
        targetBtn.textContent = '';
        if (t === 'all') {
          targetBtn.textContent = 'All';
        } else {
          const img = document.createElement('img');
          img.src = '/assets/icons/' + t + '.png';
          img.alt = t;
          targetBtn.appendChild(img);
        }
        targetMenu.classList.remove('open');
      });
      document.addEventListener('click', () => targetMenu.classList.remove('open'));

      async function sendReply() {
        const text = replyInput.value.trim();
        if (!text) return;
        sendBtn.disabled = true;
        try {
          const res = await fetch('/api/reply', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ target: targetBtn.dataset.target || 'all', text })
          });
          const data = await res.json();
          if (data.ok) {
            replyInput.value = '';
            showFeedback('Sent!', true);
          } else {
            showFeedback(data.error || 'Could not send', false);
          }
        } catch {
          showFeedback('Connection error', false);
        } finally {
          sendBtn.disabled = false;
        }
      }

      sendBtn.addEventListener('click', sendReply);
      replyInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') sendReply(); });

      function removeMessage(payload) {
        if (!payload) return;
        if (payload.clearPlatform && payload.platform) {
          list.querySelectorAll('.row[data-platform="' + payload.platform + '"]').forEach((el) => el.remove());
          return;
        }
        if (payload.id) {
          seen.delete(payload.id);
          list.querySelectorAll('.row').forEach((el) => {
            if (el.dataset.messageId === payload.id) el.remove();
          });
        }
      }

      const es = new EventSource('/events');
      es.onmessage = (ev) => {
        try {
          const payload = JSON.parse(ev.data);
          if (payload.type === 'init') {
            if (payload.sessionId && payload.sessionId !== currentSessionId) {
              clearAll();
              currentSessionId = payload.sessionId;
            }
            if (Array.isArray(payload.messages)) {
              payload.messages.forEach(addMessage);
            }
          } else if (payload.type === 'clear') {
            clearAll();
          } else if (payload.type === 'message') {
            addMessage(payload.message);
          } else if (payload.type === 'delete') {
            removeMessage(payload);
          }
        } catch {}
      };
    })();
  </script>
</body>
</html>`;
}

class ObsLocalServer {
  constructor({ iconsDir, getAppearance, onReply, onClientCountChange, maxHistory = 30 }) {
    this.iconsDir = iconsDir;
    this.getAppearance = getAppearance || (() => ({}));
    this.onReply = onReply || (async () => ({ ok: false, error: 'Not ready' }));
    this.onClientCountChange = onClientCountChange || (() => {});
    this.maxHistory = maxHistory;

    this.server = null;
    this.port = null;
    this.sessionId = '';
    this.clients = new Set();
    this.recentMessages = [];
    this.keepaliveTimer = null;
  }

  getInfo() {
    const running = Boolean(this.server && this.port);
    const baseUrl = running ? `http://127.0.0.1:${this.port}` : '';
    return {
      running,
      port: this.port,
      overlayUrl: running ? `${baseUrl}/obs` : '',
      dockUrl: running ? `${baseUrl}/dock` : '',
      clientCount: this.clients.size
    };
  }

  broadcast(payload) {
    const line = `data: ${JSON.stringify(payload)}\n\n`;
    for (const res of this.clients) {
      try {
        res.write(line);
      } catch {
        this.clients.delete(res);
      }
    }
  }

  pushMessage(message) {
    if (!message) return;
    this.recentMessages.push(message);
    if (this.recentMessages.length > this.maxHistory) {
      this.recentMessages.shift();
    }
    this.broadcast({ type: 'message', message });
  }

  clearAll() {
    this.recentMessages = [];
    this.broadcast({ type: 'clear' });
  }

  deleteMessage(payload) {
    if (!payload) return;
    if (payload.clearPlatform && payload.platform) {
      this.recentMessages = this.recentMessages.filter((m) => m.platform !== payload.platform);
      this.broadcast({ type: 'delete', platform: payload.platform, clearPlatform: true });
      return;
    }
    if (payload.id) {
      this.recentMessages = this.recentMessages.filter((m) => m.id !== payload.id);
      this.broadcast({ type: 'delete', id: payload.id, platform: payload.platform || '' });
    }
  }

  pushAppearance(appearance) {
    if (!appearance) return;
    this.broadcast({ type: 'appearance', appearance });
  }

  handleRequest(req, res) {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = url.pathname;

    if (req.method === 'GET' && (pathname === '/' || pathname === '/obs' || pathname === '/overlay')) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(renderObsOverlayHtml());
      return;
    }

    if (req.method === 'GET' && pathname === '/dock') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(renderObsDockHtml());
      return;
    }

    if (req.method === 'GET' && pathname === '/events') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive'
      });
      this.clients.add(res);
      this.onClientCountChange(this.getInfo());

      const initPayload = {
        type: 'init',
        sessionId: this.sessionId,
        messages: this.recentMessages,
        appearance: this.getAppearance()
      };
      res.write(`data: ${JSON.stringify(initPayload)}\n\n`);

      req.on('close', () => {
        this.clients.delete(res);
        this.onClientCountChange(this.getInfo());
      });
      return;
    }

    if (req.method === 'GET' && pathname.startsWith('/assets/icons/')) {
      const filename = path.basename(pathname);
      if (!ALLOWED_ICONS.has(filename)) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const iconPath = path.join(this.iconsDir, filename);
      if (!fs.existsSync(iconPath)) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=3600' });
      fs.createReadStream(iconPath).pipe(res);
      return;
    }

    if (req.method === 'POST' && pathname === '/api/reply') {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
        if (body.length > 16384) req.destroy();
      });
      req.on('end', async () => {
        try {
          const parsed = JSON.parse(body || '{}');
          const result = await this.onReply(parsed.target || 'all', parsed.text || '');
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(result));
        } catch (err) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, error: err.message || 'Bad request' }));
        }
      });
      return;
    }

    res.writeHead(404);
    res.end('Not found');
  }

  listenOnPort(port) {
    return new Promise((resolve, reject) => {
      const server = http.createServer((req, res) => this.handleRequest(req, res));
      const onError = (err) => {
        server.removeListener('listening', onListening);
        reject(err);
      };
      const onListening = () => {
        server.removeListener('error', onError);
        resolve(server);
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(port, '127.0.0.1');
    });
  }

  async start(preferredPort = 17890) {
    if (this.server) return this.getInfo();

    let server;
    try {
      server = await this.listenOnPort(preferredPort);
    } catch {
      // Fallback to an available localhost port if preferredPort is already busy
      server = await this.listenOnPort(0);
    }

    this.server = server;
    this.port = server.address().port;
    this.sessionId = `${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;

    this.keepaliveTimer = setInterval(() => {
      for (const res of this.clients) {
        try {
          res.write(': ping\n\n');
        } catch {
          this.clients.delete(res);
        }
      }
    }, 25000);

    return this.getInfo();
  }

  stop() {
    if (this.keepaliveTimer) {
      clearInterval(this.keepaliveTimer);
      this.keepaliveTimer = null;
    }
    // Notify OBS overlays & docks to clear stale chat when GlassChat closes
    this.broadcast({ type: 'clear' });
    this.recentMessages = [];
    this.sessionId = '';
    for (const res of this.clients) {
      try { res.end(); } catch {}
    }
    this.clients.clear();

    if (!this.server) return Promise.resolve();
    const s = this.server;
    this.server = null;
    this.port = null;
    if (typeof s.closeAllConnections === 'function') {
      s.closeAllConnections();
    }
    return new Promise((resolve) => s.close(() => resolve()));
  }
}

module.exports = { ObsLocalServer };
