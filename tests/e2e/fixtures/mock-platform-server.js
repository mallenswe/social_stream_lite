'use strict';

const http = require('http');

function createPlatformHtml(platform) {
  const sendHelper = `
    function reportReply(text) {
      fetch('/api/reply/${platform}', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text })
      }).catch(() => {});
    }
  `;

  if (platform === 'youtube') {
    return `<!DOCTYPE html><html><head><title>YouTube Live Chat</title></head><body>
      <yt-live-chat-item-list-renderer><div id="items">
        <yt-live-chat-text-message-renderer id="yt-history-0">
          <span id="author-name">OldHistoryUser</span>
          <span id="message">Pre-existing message that should be ignored</span>
        </yt-live-chat-text-message-renderer>
      </div></yt-live-chat-item-list-renderer>
      <yt-live-chat-text-input-field-renderer>
        <div id="input" contenteditable="true"></div>
      </yt-live-chat-text-input-field-renderer>
      <div id="send-button"><button type="button">Send</button></div>
      <script>
        ${sendHelper}
        const items = document.getElementById('items');
        const input = document.getElementById('input');
        const sendBtn = document.querySelector('#send-button button');
        function appendMsg(id, user, text) {
          const el = document.createElement('yt-live-chat-text-message-renderer');
          el.id = id;
          el.innerHTML = '<span id="author-name"></span><span id="message"></span>';
          el.querySelector('#author-name').textContent = user;
          el.querySelector('#message').textContent = text;
          items.appendChild(el);
        }
        function handleSend() {
          const t = (input.textContent || '').trim();
          if (!t) return;
          input.textContent = '';
          reportReply(t);
          appendMsg('yt-self-' + Date.now(), 'Streamer', t);
        }
        input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); handleSend(); } });
        sendBtn.addEventListener('click', handleSend);
        const es = new EventSource('/events/youtube');
        es.onmessage = (ev) => {
          const m = JSON.parse(ev.data);
          appendMsg(m.id, m.username, m.text);
        };
      </script>
    </body></html>`;
  }

  if (platform === 'kick') {
    return `<!DOCTYPE html><html><head><title>Kick Chat</title></head><body>
      <div id="chatroom-messages"></div>
      <div data-input="true" contenteditable="true"></div>
      <button id="send-message-button" type="button">Send</button>
      <script>
        ${sendHelper}
        const list = document.getElementById('chatroom-messages');
        const input = document.querySelector('[data-input="true"]');
        const sendBtn = document.getElementById('send-message-button');
        function appendMsg(id, user, text) {
          const row = document.createElement('div');
          row.setAttribute('data-chat-entry', id);
          row.innerHTML = '<span class="chat-message-identity"><button class="inline font-bold" data-prevent-expand="true"></button></span><span class="chat-entry-content font-normal"></span>';
          const btn = row.querySelector('button');
          btn.setAttribute('title', user);
          btn.textContent = user;
          row.querySelector('.chat-entry-content').textContent = text;
          list.appendChild(row);
        }
        function handleSend() {
          const t = (input.textContent || '').trim();
          if (!t) return;
          input.textContent = '';
          reportReply(t);
          appendMsg('kick-self-' + Date.now(), 'Streamer', t);
        }
        input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); handleSend(); } });
        sendBtn.addEventListener('click', handleSend);
        const es = new EventSource('/events/kick');
        es.onmessage = (ev) => {
          const m = JSON.parse(ev.data);
          if (m.action === 'delete') {
            const target = list.querySelector('[data-chat-entry="' + m.id + '"]');
            if (target) {
              const content = target.querySelector('.chat-entry-content');
              if (content) content.textContent = 'Deleted by a moderator';
            }
            return;
          }
          appendMsg(m.id, m.username, m.text);
        };
      </script>
    </body></html>`;
  }

  if (platform === 'twitch') {
    return `<!DOCTYPE html><html><head><title>Twitch Chat</title></head><body>
      <div class="chat-scrollable-area__message-container" role="log"></div>
      <div data-a-target="chat-input" contenteditable="true"></div>
      <button data-a-target="chat-send-button" type="button">Chat</button>
      <script>
        ${sendHelper}
        const list = document.querySelector('.chat-scrollable-area__message-container');
        const input = document.querySelector('[data-a-target="chat-input"]');
        const sendBtn = document.querySelector('[data-a-target="chat-send-button"]');
        function appendMsg(id, user, text) {
          const row = document.createElement('div');
          row.className = 'chat-line__message';
          row.setAttribute('data-a-message-id', id);
          row.innerHTML = '<span data-a-target="chat-message-username"></span><span data-a-target="chat-line-message-body"></span>';
          row.querySelector('[data-a-target="chat-message-username"]').textContent = user;
          row.querySelector('[data-a-target="chat-line-message-body"]').textContent = text;
          list.appendChild(row);
        }
        function handleSend() {
          const t = (input.textContent || '').trim();
          if (!t) return;
          input.textContent = '';
          reportReply(t);
          appendMsg('tw-self-' + Date.now(), 'Streamer', t);
        }
        input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); handleSend(); } });
        sendBtn.addEventListener('click', handleSend);
        const es = new EventSource('/events/twitch');
        es.onmessage = (ev) => {
          const m = JSON.parse(ev.data);
          appendMsg(m.id, m.username, m.text);
        };
      </script>
    </body></html>`;
  }

  return `<!DOCTYPE html><html><head><title>X Live Chat</title></head><body>
    <div data-testid="chatContainer"></div>
    <textarea aria-label="Send a message" placeholder="Send a message"></textarea>
    <button aria-label="Send" type="button">Send</button>
    <script>
      ${sendHelper}
      const list = document.querySelector('[data-testid="chatContainer"]');
      const input = document.querySelector("textarea[aria-label='Send a message']");
      const sendBtn = document.querySelector('button[aria-label="Send"]');
      function appendMsg(id, user, text) {
        const row = document.createElement('div');
        row.setAttribute('data-x-row', '1');
        row.setAttribute('data-message-id', id);
        row.innerHTML = '<div data-testid="UserAvatar-Container-' + user + '"></div><a href="/' + user + '"><span></span></a><span data-x-message="1"></span>';
        row.querySelector('a span').textContent = user;
        row.querySelector('[data-x-message]').textContent = text;
        list.appendChild(row);
      }
      function handleSend() {
        const t = (input.value || '').trim();
        if (!t) return;
        input.value = '';
        reportReply(t);
        appendMsg('x-self-' + Date.now(), 'Streamer', t);
      }
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); handleSend(); } });
      sendBtn.addEventListener('click', handleSend);
      const es = new EventSource('/events/x');
      es.onmessage = (ev) => {
        const m = JSON.parse(ev.data);
        appendMsg(m.id, m.username, m.text);
      };
    </script>
  </body></html>`;
}

function startMockPlatformServer() {
  const clients = { youtube: new Set(), kick: new Set(), twitch: new Set(), x: new Set() };
  const receivedReplies = { youtube: [], kick: [], twitch: [], x: [] };

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');

    if (url.pathname.startsWith('/events/')) {
      const platform = url.pathname.replace('/events/', '');
      if (!clients[platform]) {
        res.writeHead(404);
        res.end();
        return;
      }
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive'
      });
      res.write(': connected\n\n');
      clients[platform].add(res);
      req.on('close', () => clients[platform].delete(res));
      return;
    }

    if (req.method === 'POST' && url.pathname.startsWith('/api/reply/')) {
      const platform = url.pathname.replace('/api/reply/', '');
      let body = '';
      req.on('data', (chunk) => { body += chunk; });
      req.on('end', () => {
        try {
          const parsed = JSON.parse(body);
          if (receivedReplies[platform] && parsed.text) {
            receivedReplies[platform].push(parsed.text);
          }
        } catch {}
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{"ok":true}');
      });
      return;
    }

    const platform = url.pathname.replace(/^\/+/, '');
    if (['youtube', 'kick', 'twitch', 'x'].includes(platform)) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(createPlatformHtml(platform));
      return;
    }

    res.writeHead(404);
    res.end('Not found');
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      const baseUrl = `http://127.0.0.1:${port}`;
      resolve({
        baseUrl,
        receivedReplies,
        pushMessage(platform, msg) {
          const payload = `data: ${JSON.stringify(msg)}\n\n`;
          for (const res of clients[platform]) {
            res.write(payload);
          }
        },
        deleteMessage(platform, id) {
          const payload = `data: ${JSON.stringify({ action: 'delete', id })}\n\n`;
          for (const res of clients[platform]) {
            res.write(payload);
          }
        },
        close() {
          for (const set of Object.values(clients)) {
            for (const res of set) res.end();
            set.clear();
          }
          if (typeof server.closeAllConnections === 'function') {
            server.closeAllConnections();
          }
          return new Promise((r) => server.close(() => r()));
        }
      });
    });
  });
}

module.exports = { startMockPlatformServer };
