'use strict';

const KICK_DELETE_TEXTS = new Set(['deleted by a moderator', '(deleted)', 'message deleted']);

function isKickWrapperRow(ele) {
  if (!ele || !ele.matches || !ele.querySelector) return false;
  if (ele.matches('[data-index]') && !ele.hasAttribute('data-chat-entry') && ele.querySelector('[data-chat-entry]')) {
    return true;
  }
  return false;
}

function isKickDeletedRow(ele) {
  if (!ele || !ele.textContent) return false;
  const full = ele.textContent.replace(/\s+/g, ' ').trim().toLowerCase();
  if (KICK_DELETE_TEXTS.has(full)) return true;
  if (ele.querySelectorAll) {
    const labels = ele.querySelectorAll('span.font-semibold, span, p, div');
    for (const node of labels) {
      if (node.children && node.children.length > 0) continue;
      const t = (node.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase();
      if (KICK_DELETE_TEXTS.has(t)) return true;
    }
  }
  return false;
}

function getKickRowEntryId(ele) {
  if (!ele || !ele.getAttribute) return '';
  const entryEl = ele.hasAttribute('data-chat-entry')
    ? ele
    : (ele.closest ? ele.closest('[data-chat-entry]') : null);
  const entryId = entryEl ? entryEl.getAttribute('data-chat-entry') : '';
  return entryId ? `kick:${entryId}` : '';
}

function extractKickMessage(ele) {
  if (!ele || !ele.querySelector) return null;
  if (isKickWrapperRow(ele)) return null;
  if (isKickDeletedRow(ele)) return null;

  const usernameBtn =
    ele.querySelector('button.inline.font-bold[data-prevent-expand]') ||
    ele.querySelector('button[title]') ||
    ele.querySelector('button.font-bold.inline') ||
    ele.querySelector('.chat-message-identity button') ||
    ele.querySelector('[data-chat-username]');

  const username = usernameBtn
    ? (usernameBtn.getAttribute('title') || usernameBtn.textContent || '').replace(/:$/, '').trim()
    : '';
  if (!username) return null;

  const contentSelectors =
    '.chat-entry-content, .break-all, span[class*="font-normal"], [data-chat-message]';
  const candidates = Array.from(ele.querySelectorAll(contentSelectors)).filter((node) => {
    if (node.closest('button, .chat-message-identity, .seventv-badge-list')) return false;
    return true;
  });

  const roots = candidates.filter(
    (node) => !candidates.some((parent) => parent !== node && parent.contains(node))
  );

  const parts = [];
  for (const root of roots) {
    const piece = [];
    for (const child of root.childNodes) {
      if (child.nodeType === 3) {
        piece.push(child.textContent || '');
      } else if (child.nodeType === 1) {
        if (child.tagName === 'IMG') {
          piece.push(child.getAttribute('alt') || '');
        } else {
          piece.push(child.textContent || '');
        }
      }
    }
    const joined = piece.join('').replace(/\s+/g, ' ').trim();
    if (joined) parts.push(joined);
  }

  const text = parts.join(' ').replace(/\s+/g, ' ').trim();
  if (!text || KICK_DELETE_TEXTS.has(text.toLowerCase())) return null;

  const entryId = getKickRowEntryId(ele);
  const stableId = entryId || `kick:${username.toLowerCase()}:${text.slice(0, 120)}`;

  return {
    id: stableId,
    platform: 'kick',
    username,
    text,
    timestamp: Date.now()
  };
}

function findKickChatInput(doc) {
  if (!doc || !doc.querySelector) return null;
  return (
    doc.querySelector("[data-lexical-editor='true']") ||
    doc.querySelector("[data-input='true'] [contenteditable='true']") ||
    doc.querySelector("[data-input='true'] [role='textbox']") ||
    doc.querySelector("#message-input [contenteditable='true']") ||
    doc.querySelector("#message-input [role='textbox']") ||
    doc.querySelector("[data-input='true']") ||
    doc.querySelector('#message-input') ||
    doc.querySelector('[contenteditable="true"][role="textbox"]') ||
    doc.querySelector('textarea[placeholder*="message" i], input[placeholder*="message" i]')
  );
}

function findKickSendButton(doc) {
  if (!doc || !doc.querySelector) return null;
  return (
    doc.querySelector('#send-message-button') ||
    doc.querySelector('button[aria-label="Chat" i]') ||
    doc.querySelector('button[type="submit"]')
  );
}

function buildKickInjectedScript() {
  return `(function () {
    if (window.__sslKickInstalled) return;
    window.__sslKickInstalled = true;

    const KICK_DELETE_TEXTS = new Set(['deleted by a moderator', '(deleted)', 'message deleted']);
    const isKickWrapperRow = ${isKickWrapperRow.toString()};
    const isKickDeletedRow = ${isKickDeletedRow.toString()};
    const getKickRowEntryId = ${getKickRowEntryId.toString()};
    const extractMessage = ${extractKickMessage.toString()};
    const findInput = ${findKickChatInput.toString()};
    const findSendButton = ${findKickSendButton.toString()};

    const seenNodes = new WeakSet();
    const nodeToMsgId = new WeakMap();
    const seenIds = new Set();

    const emit = (msg) => {
      if (window.__sslBridge && typeof window.__sslBridge.emitMessage === 'function') {
        window.__sslBridge.emitMessage(msg);
      }
    };
    const emitDelete = (id) => {
      if (id && window.__sslBridge && typeof window.__sslBridge.emitDelete === 'function') {
        window.__sslBridge.emitDelete({ platform: 'kick', id });
      }
    };
    const emitStatus = (status) => {
      if (window.__sslBridge && typeof window.__sslBridge.emitStatus === 'function') {
        window.__sslBridge.emitStatus(status);
      }
    };

    const ROW_SELECTOR = '[data-chat-entry], [data-index]';

    function checkRowDeleted(node) {
      if (!node || node.nodeType !== 1) return;
      const row = node.matches && node.matches(ROW_SELECTOR)
        ? node
        : (node.closest ? node.closest(ROW_SELECTOR) : null);
      if (!row || isKickWrapperRow(row)) return;
      if (isKickDeletedRow(row)) {
        const id = nodeToMsgId.get(row) || getKickRowEntryId(row);
        if (id) emitDelete(id);
      }
    }

    function handleRemovedNode(node) {
      if (!node || node.nodeType !== 1) return;
      const rows = [];
      if (node.matches && node.matches('[data-chat-entry]')) rows.push(node);
      if (node.querySelectorAll) {
        node.querySelectorAll('[data-chat-entry]').forEach((el) => rows.push(el));
      }
      for (const row of rows) {
        const id = nodeToMsgId.get(row) || getKickRowEntryId(row);
        if (id && seenIds.has(id)) {
          emitDelete(id);
        }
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
        if (isKickWrapperRow(row)) continue;
        if (isKickDeletedRow(row)) {
          const delId = nodeToMsgId.get(row) || getKickRowEntryId(row);
          if (delId) emitDelete(delId);
          continue;
        }
        if (seenNodes.has(row)) continue;
        const msg = extractMessage(row);
        if (msg) {
          seenNodes.add(row);
          nodeToMsgId.set(row, msg.id);
          if (seenIds.has(msg.id)) continue;
          seenIds.add(msg.id);
          if (seenIds.size > 500) {
            const first = seenIds.values().next().value;
            seenIds.delete(first);
          }
          if (!suppressEmit) emit(msg);
        }
      }
    }

    function startObserver() {
      const container =
        document.querySelector('#chatroom-messages') ||
        document.querySelector('[data-chatroom-messages]') ||
        document.querySelector('.chatroom-messages') ||
        (document.querySelector(ROW_SELECTOR) && document.querySelector(ROW_SELECTOR).parentElement) ||
        (findInput(document) ? document.body : null);

      if (!container) return false;

      scan(container, true);
      emitStatus({ state: 'connected', detail: 'Connected to Kick chat' });

      const observer = new MutationObserver((mutations) => {
        for (const m of mutations) {
          if (m.type === 'childList') {
            for (const added of m.addedNodes) {
              scan(added, false);
              checkRowDeleted(added);
            }
            for (const removed of m.removedNodes) {
              handleRemovedNode(removed);
            }
            if (m.target && m.target.nodeType === 1) {
              checkRowDeleted(m.target);
            }
          } else if (m.type === 'characterData') {
            if (m.target && m.target.parentElement) {
              checkRowDeleted(m.target.parentElement);
            }
          }
        }
      });
      observer.observe(container, { childList: true, subtree: true, characterData: true });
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
  isKickWrapperRow,
  isKickDeletedRow,
  getKickRowEntryId,
  extractKickMessage,
  findKickChatInput,
  findKickSendButton,
  buildKickInjectedScript
};
