'use strict';

function extractYouTubeMessage(ele) {
  if (!ele || !ele.tagName) return null;
  const tag = ele.tagName.toUpperCase();
  if (
    tag !== 'YT-LIVE-CHAT-TEXT-MESSAGE-RENDERER' &&
    tag !== 'YT-LIVE-CHAT-PAID-MESSAGE-RENDERER'
  ) {
    return null;
  }

  const authorEl = ele.querySelector('#author-name-v2, #author-name');
  const messageEl = ele.querySelector('#message-v2, #message');
  const username = authorEl ? (authorEl.textContent || '').trim() : '';
  if (!username) return null;

  let text = '';
  if (messageEl) {
    const parts = [];
    for (const node of messageEl.childNodes) {
      if (node.nodeType === 3) {
        parts.push(node.textContent || '');
      } else if (node.nodeType === 1) {
        if (node.tagName === 'IMG') {
          parts.push(node.getAttribute('alt') || '');
        } else {
          parts.push(node.textContent || '');
        }
      }
    }
    text = parts.join('').replace(/\s+/g, ' ').trim();
  }
  if (!text) return null;

  const id = ele.id ? `youtube:${ele.id}` : '';
  return {
    id,
    platform: 'youtube',
    username,
    text,
    timestamp: Date.now()
  };
}

function findYouTubeChatInput(doc) {
  if (!doc || !doc.querySelector) return null;
  return (
    doc.querySelector('yt-live-chat-text-input-field-renderer div#input[contenteditable]') ||
    doc.querySelector('div#input[contenteditable]') ||
    doc.querySelector('div#input')
  );
}

function findYouTubeSendButton(doc) {
  if (!doc || !doc.querySelector) return null;
  return doc.querySelector('#send-button button, yt-button-renderer#send-button button');
}

function detectYouTubeLiveRedirect(doc, currentHref) {
  if (!doc) return null;
  const href = String(currentHref || '');
  if (href.includes('/live_chat')) return null;

  const chatFrame = doc.querySelector('iframe#chatframe');
  if (chatFrame && chatFrame.src && chatFrame.src.includes('/live_chat')) {
    return chatFrame.src;
  }

  const canonical = doc.querySelector('link[rel="canonical"]');
  const canonicalHref = canonical ? canonical.href || canonical.getAttribute('href') || '' : '';
  const watchMatch =
    href.match(/[?&]v=([A-Za-z0-9_-]{11})/) ||
    canonicalHref.match(/[?&]v=([A-Za-z0-9_-]{11})/) ||
    canonicalHref.match(/\/live\/([A-Za-z0-9_-]{11})/);

  const hasLiveChatHost = Boolean(
    doc.querySelector('ytd-live-chat-frame, #chat-container ytd-live-chat-frame')
  );
  if (watchMatch && hasLiveChatHost) {
    return `https://www.youtube.com/live_chat?is_popout=1&v=${encodeURIComponent(watchMatch[1])}`;
  }
  return null;
}

function buildYouTubeInjectedScript() {
  return `(function () {
    if (window.__sslYouTubeInstalled) return;
    window.__sslYouTubeInstalled = true;

    const extractMessage = ${extractYouTubeMessage.toString()};
    const findInput = ${findYouTubeChatInput.toString()};
    const findSendButton = ${findYouTubeSendButton.toString()};
    const detectRedirect = ${detectYouTubeLiveRedirect.toString()};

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
        window.__sslBridge.emitDelete({ platform: 'youtube', id });
      }
    };

    const ROW_SELECTOR = 'yt-live-chat-text-message-renderer, yt-live-chat-paid-message-renderer';

    function scan(node, suppressEmit) {
      if (!node || node.nodeType !== 1) return;
      const rows = [];
      if (node.matches && node.matches(ROW_SELECTOR)) rows.push(node);
      if (node.querySelectorAll) {
        node.querySelectorAll(ROW_SELECTOR).forEach((el) => rows.push(el));
      }
      for (const row of rows) {
        if (row.hasAttribute && row.hasAttribute('is-deleted')) {
          if (row.id) emitDelete('youtube:' + row.id);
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
        document.querySelector('yt-live-chat-item-list-renderer #items') ||
        document.querySelector('#items.yt-live-chat-item-list-renderer') ||
        document.querySelector('#chat-messages') ||
        document.body;

      if (!container) return false;
      const isChatDom = Boolean(
        document.querySelector('yt-live-chat-item-list-renderer, #chat-messages, yt-live-chat-text-input-field-renderer')
      );
      if (!isChatDom) return false;

      // Mark already-loaded history so we only emit new messages after connect
      scan(container, true);
      emitStatus({ state: 'connected', detail: 'Connected to YouTube live chat' });

      const observer = new MutationObserver((mutations) => {
        for (const m of mutations) {
          if (m.type === 'attributes' && m.attributeName === 'is-deleted' && m.target && m.target.id) {
            emitDelete('youtube:' + m.target.id);
          }
          for (const added of m.addedNodes) {
            scan(added, false);
          }
        }
      });
      observer.observe(container, { childList: true, subtree: true, attributes: true, attributeFilter: ['is-deleted'] });
      return true;
    }

    window.__sslFocusChat = function () {
      const input = findInput(document);
      if (!input) return false;
      input.focus();
      if (input.isContentEditable) {
        input.textContent = '';
        input.dispatchEvent(new InputEvent('input', { bubbles: true, cancelable: true }));
      } else if ('value' in input) {
        input.value = '';
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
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
      const redirectUrl = detectRedirect(document, location.href);
      if (redirectUrl) {
        emitStatus({ state: 'redirect', redirectUrl, detail: 'Opening live chat...' });
        return;
      }
      if (startObserver()) return;

      const isChannelOrWatchPage = /youtube\\.com/.test(location.hostname) && !location.pathname.startsWith('/live_chat');
      if (isChannelOrWatchPage) {
        emitStatus({ state: 'offline', detail: 'Offline (waiting for live stream)' });
      }

      let attempts = 0;
      const timer = setInterval(() => {
        attempts++;
        const nextRedirect = detectRedirect(document, location.href);
        if (nextRedirect) {
          clearInterval(timer);
          emitStatus({ state: 'redirect', redirectUrl: nextRedirect, detail: 'Opening live chat...' });
          return;
        }
        if (startObserver()) {
          clearInterval(timer);
          return;
        }
        if (attempts >= 15 && isChannelOrWatchPage) {
          emitStatus({ state: 'offline', detail: 'Offline (waiting for live stream)' });
        }
      }, 2000);
    }

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', boot, { once: true });
    } else {
      boot();
    }
  })();`;
}

module.exports = {
  extractYouTubeMessage,
  findYouTubeChatInput,
  findYouTubeSendButton,
  detectYouTubeLiveRedirect,
  buildYouTubeInjectedScript
};
