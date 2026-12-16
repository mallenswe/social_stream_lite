'use strict';

function extractXMessage(ele) {
  if (!ele || !ele.querySelectorAll) return null;

  let nameEl = null;
  const linkSpans = ele.querySelectorAll('a[href^="/"] span');
  for (const span of linkSpans) {
    const text = (span.textContent || '').trim();
    if (!text || text.startsWith('@')) continue;
    if (span.closest('[data-testid^="UserAvatar-Container-"]')) continue;
    nameEl = span;
    break;
  }
  if (!nameEl) {
    nameEl = ele.querySelector('[data-x-username], span[style*="color"]');
  }

  const username = nameEl ? (nameEl.textContent || '').split(':')[0].trim() : '';
  if (!username) return null;

  const explicitMsg = ele.querySelector('[data-x-message]');
  let text = '';
  if (explicitMsg) {
    text = (explicitMsg.textContent || '').replace(/\s+/g, ' ').trim();
  } else {
    const spans = ele.querySelectorAll('span');
    let best = '';
    for (const span of spans) {
      if (span === nameEl) continue;
      if (span.closest('a[href^="/"]')) continue;
      if (span.closest('[data-testid^="UserAvatar-Container-"]')) continue;
      if (span.closest('button')) continue;
      if (span.querySelector('[data-testid="icon-verified"]')) continue;
      const t = (span.textContent || '').replace(/\s+/g, ' ').trim();
      if (t && t.length > best.length) {
        best = t;
      }
    }
    text = best;
  }

  if (!text) return null;

  const rawId = ele.getAttribute('data-message-id') || ele.id || '';
  return {
    id: rawId ? `x:${rawId}` : '',
    platform: 'x',
    username,
    text,
    timestamp: Date.now()
  };
}

function findXChatInput(doc) {
  if (!doc || !doc.querySelector) return null;
  return (
    doc.querySelector("textarea[aria-label='Send a message']") ||
    doc.querySelector("textarea[placeholder='Send a message']") ||
    doc.querySelector("textarea[inputmode='text']")
  );
}

function findXSendButton(doc) {
  if (!doc || !doc.querySelector) return null;
  return (
    doc.querySelector('button[aria-label="Send" i]') ||
    doc.querySelector('button[data-testid="sendMessageButton"]') ||
    doc.querySelector('button[type="submit"]')
  );
}

function buildXInjectedScript() {
  return `(function () {
    if (window.__sslXInstalled) return;
    window.__sslXInstalled = true;

    const extractMessage = ${extractXMessage.toString()};
    const findInput = ${findXChatInput.toString()};
    const findSendButton = ${findXSendButton.toString()};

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

    function findRow(node) {
      if (!node || node.nodeType !== 1) return null;
      if (node.matches && node.matches('[data-x-row]')) return node;
      const avatar = node.matches && node.matches('[data-testid^="UserAvatar-Container-"]')
        ? node
        : (node.querySelector ? node.querySelector('[data-testid^="UserAvatar-Container-"]') : null);
      if (!avatar) return null;
      let cur = avatar.parentElement;
      while (cur && cur !== document.body) {
        if (cur.querySelectorAll('[data-testid^="UserAvatar-Container-"]').length === 1 && cur.querySelector('span')) {
          if (cur.parentElement && cur.parentElement.querySelectorAll('[data-testid^="UserAvatar-Container-"]').length > 1) {
            return cur;
          }
          if (cur.getAttribute('data-x-row') !== null || cur.parentElement?.getAttribute('data-testid') === 'chatContainer') {
            return cur;
          }
        }
        cur = cur.parentElement;
      }
      return avatar.parentElement;
    }

    function scan(node, suppressEmit) {
      if (!node || node.nodeType !== 1) return;
      const candidates = new Set();
      if (node.matches && node.matches('[data-x-row]')) candidates.add(node);
      if (node.querySelectorAll) {
        node.querySelectorAll('[data-x-row]').forEach((r) => candidates.add(r));
        node.querySelectorAll('[data-testid^="UserAvatar-Container-"]').forEach((av) => {
          const r = findRow(av);
          if (r) candidates.add(r);
        });
      }
      for (const row of candidates) {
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
        document.querySelector('[data-testid="chatContainer"]') ||
        (findInput(document) ? document.body : null);

      if (!container) return false;

      scan(container, true);
      emitStatus({ state: 'connected', detail: 'Connected to X live chat' });

      const observer = new MutationObserver((mutations) => {
        for (const m of mutations) {
          for (const added of m.addedNodes) {
            scan(added, false);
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
      const hasText = input && (input.value || '').trim().length > 0;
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
  extractXMessage,
  findXChatInput,
  findXSendButton,
  buildXInjectedScript
};
