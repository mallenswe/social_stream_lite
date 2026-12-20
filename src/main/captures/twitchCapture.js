'use strict';

function extractTwitchMessage(ele) {
  if (!ele || !ele.querySelector) return null;

  const userEl =
    ele.querySelector('[data-a-target="chat-message-username"]') ||
    ele.querySelector('.chat-author__display-name') ||
    ele.querySelector('.chat-line__username');
  const username = userEl ? (userEl.textContent || '').trim() : '';
  if (!username) return null;

  const bodyEl =
    ele.querySelector('[data-a-target="chat-line-message-body"]') ||
    ele.querySelector('[data-test-selector="chat-line-message-body"]') ||
    ele.querySelector('.message') ||
    ele.querySelector('[data-a-target="chat-message-text"]');

  let text = '';
  if (bodyEl) {
    const parts = [];
    const walk = (node) => {
      if (node.nodeType === 3) {
        parts.push(node.textContent || '');
      } else if (node.nodeType === 1) {
        if (node.tagName === 'IMG') {
          parts.push(node.getAttribute('alt') || '');
        } else {
          for (const child of node.childNodes) walk(child);
        }
      }
    };
    walk(bodyEl);
    text = parts.join('').replace(/\s+/g, ' ').trim();
  }
  if (!text) return null;

  const rawId =
    ele.getAttribute('data-a-message-id') ||
    ele.getAttribute('data-message-id') ||
    ele.id ||
    '';

  return {
    id: rawId ? `twitch:${rawId}` : '',
    platform: 'twitch',
    username,
    text,
    timestamp: Date.now()
  };
}

function findTwitchChatInput(doc) {
  if (!doc || !doc.querySelector) return null;
  return (
    doc.querySelector('[data-a-target="chat-input"] [contenteditable="true"]') ||
    doc.querySelector('[data-slate-editor="true"]') ||
    doc.querySelector('[data-a-target="chat-input"]') ||
    doc.querySelector('textarea[data-a-target="chat-input"]') ||
    doc.querySelector('[role="textbox"][data-a-target="chat-input"]')
  );
}

function findTwitchSendButton(doc) {
  if (!doc || !doc.querySelector) return null;
  return doc.querySelector('[data-a-target="chat-send-button"]');
}

function buildTwitchInjectedScript() {
  return `(function () {
    if (window.__sslTwitchInstalled) return;
    window.__sslTwitchInstalled = true;

    const extractMessage = ${extractTwitchMessage.toString()};
    const findInput = ${findTwitchChatInput.toString()};
    const findSendButton = ${findTwitchSendButton.toString()};

    const seen = new WeakSet();
    const emit = (msg) => {
      if (window.__sslBridge && typeof window.__sslBridge.emitMessage === 'function') {
        window.__sslBridge.emitMessage(msg);
      }
    };
    const emitStatus = (status) => {
      if (window.__sslBridge && typeof window.__sslBridge.emitStatus === 'function') {
        window.__sslBridge.emitStatus(status);
      }
    };
    const emitDelete = (id) => {
      if (id && window.__sslBridge && typeof window.__sslBridge.emitDelete === 'function') {
        window.__sslBridge.emitDelete({ platform: 'twitch', id });
      }
    };

    const ROW_SELECTOR = '.chat-line__message, [data-a-target="chat-line-message"]';
    const DELETE_SELECTOR = '[data-a-target="chat-deleted-message-placeholder"], .chat-line__message--deleted-notice';

    function checkDeleted(node) {
      if (!node || node.nodeType !== 1) return;
      const row = node.matches && node.matches(ROW_SELECTOR)
        ? node
        : (node.closest ? node.closest(ROW_SELECTOR) : null);
      if (!row) return;
      if (row.querySelector && row.querySelector(DELETE_SELECTOR)) {
        const rawId = row.getAttribute('data-a-message-id') || row.getAttribute('data-message-id') || row.id || '';
        if (rawId) emitDelete('twitch:' + rawId);
      }
    }

    function scan(node, suppressEmit) {
      if (!node || node.nodeType !== 1) return;
      const rows = [];
      if (node.matches && node.matches(ROW_SELECTOR)) rows.push(node);
      if (node.querySelectorAll) {
        node.querySelectorAll(ROW_SELECTOR).forEach((el) => rows.push(el));
      }
      for (const row of rows) {
        if (row.querySelector && row.querySelector(DELETE_SELECTOR)) {
          checkDeleted(row);
          continue;
        }
        if (seen.has(row)) continue;
        const msg = extractMessage(row);
        if (msg) {
          seen.add(row);
          if (!suppressEmit) emit(msg);
        }
      }
    }

    function startObserver() {
      const container =
        document.querySelector('.chat-scrollable-area__message-container') ||
        document.querySelector('[role="log"]') ||
        (findInput(document) ? document.body : null);

      if (!container) return false;

      scan(container, true);
      emitStatus({ state: 'connected', detail: 'Connected to Twitch chat' });

      const observer = new MutationObserver((mutations) => {
        for (const m of mutations) {
          for (const added of m.addedNodes) {
            scan(added, false);
            checkDeleted(added);
          }
          if (m.target && m.target.nodeType === 1) {
            checkDeleted(m.target);
          }
        }
      });
      observer.observe(container, { childList: true, subtree: true });
      return true;
    }

    window.__sslFocusChat = function () {
      const input = findInput(document);
      if (!input) return false;
      input.focus();
      return true;
    };

    window.__sslSubmitFallback = function () {
      const input = findInput(document);
      const hasText = input && ((input.isContentEditable ? input.textContent : input.value) || '').trim().length > 0;
      if (!hasText) return false;
      const btn = findSendButton(document);
      if (btn && !btn.disabled) {
        btn.click();
        return true;
      }
      return false;
    };

    function boot() {
      if (startObserver()) return;
      const timer = setInterval(() => {
        if (startObserver()) clearInterval(timer);
      }, 1500);
    }

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', boot, { once: true });
    } else {
      boot();
    }
  })();`;
}

module.exports = {
  extractTwitchMessage,
  findTwitchChatInput,
  findTwitchSendButton,
  buildTwitchInjectedScript
};
