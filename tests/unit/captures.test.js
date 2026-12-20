'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');

const {
  extractYouTubeMessage,
  findYouTubeChatInput,
  detectYouTubeLiveRedirect
} = require('../../src/main/captures/youtubeCapture');
const {
  extractKickMessage,
  isKickDeletedRow,
  findKickChatInput
} = require('../../src/main/captures/kickCapture');
const {
  extractTwitchMessage,
  findTwitchChatInput
} = require('../../src/main/captures/twitchCapture');
const {
  extractXMessage,
  findXChatInput
} = require('../../src/main/captures/xCapture');

test('YouTube capture extracts chat messages, emotes, input box, and live chat redirect', () => {
  const dom = new JSDOM(`
    <yt-live-chat-item-list-renderer>
      <div id="items">
        <yt-live-chat-text-message-renderer id="yt-msg-42">
          <span id="author-name">UNSC_Fan</span>
          <span id="message">Hello <img alt=":fire:" src="x.png"> chat!</span>
        </yt-live-chat-text-message-renderer>
      </div>
    </yt-live-chat-item-list-renderer>
    <yt-live-chat-text-input-field-renderer>
      <div id="input" contenteditable="true"></div>
    </yt-live-chat-text-input-field-renderer>
  `);
  const doc = dom.window.document;
  const row = doc.querySelector('yt-live-chat-text-message-renderer');
  const msg = extractYouTubeMessage(row);

  assert.equal(msg.id, 'youtube:yt-msg-42');
  assert.equal(msg.platform, 'youtube');
  assert.equal(msg.username, 'UNSC_Fan');
  assert.equal(msg.text, 'Hello :fire: chat!');
  assert.ok(findYouTubeChatInput(doc));

  const watchDom = new JSDOM(`
    <link rel="canonical" href="https://www.youtube.com/watch?v=abcDEF12345">
    <iframe id="chatframe" src="https://www.youtube.com/live_chat?v=abcDEF12345&is_popout=1"></iframe>
  `);
  assert.equal(
    detectYouTubeLiveRedirect(watchDom.window.document, 'https://www.youtube.com/@UNSCODST/live'),
    'https://www.youtube.com/live_chat?v=abcDEF12345&is_popout=1'
  );
});

test('Kick capture extracts chat messages and finds popout chat input', () => {
  const dom = new JSDOM(`
    <div id="chatroom-messages">
      <div data-index="99" data-chat-entry="kick-entry-99">
        <span class="chat-message-identity">
          <button class="inline font-bold" data-prevent-expand="true" title="Spartan117">Spartan117</button>
        </span>
        <span class="chat-entry-content font-normal">Let's go Kick!</span>
      </div>
    </div>
    <div data-input="true" contenteditable="true"></div>
  `);
  const doc = dom.window.document;
  const row = doc.querySelector('[data-chat-entry]');
  const msg = extractKickMessage(row);

  assert.equal(msg.id, 'kick:kick-entry-99');
  assert.equal(msg.platform, 'kick');
  assert.equal(msg.username, 'Spartan117');
  assert.equal(msg.text, "Let's go Kick!");
  assert.ok(findKickChatInput(doc));

  // Nested [data-index] wrapper around [data-chat-entry] must be skipped so messages aren't duplicated
  const nestedDom = new JSDOM(`
    <div data-index="0">
      <div data-chat-entry="uuid-123">
        <span class="chat-message-identity"><button title="unscodst">unscodst</button></span>
        <span class="chat-entry-content font-normal">Hi all, welcome to the chat!</span>
      </div>
    </div>
    <div data-input="true"><div data-lexical-editor="true" contenteditable="true" role="textbox"></div></div>
  `);
  const wrapper = nestedDom.window.document.querySelector('[data-index="0"]');
  const inner = nestedDom.window.document.querySelector('[data-chat-entry="uuid-123"]');
  assert.equal(extractKickMessage(wrapper), null);
  assert.equal(extractKickMessage(inner).id, 'kick:uuid-123');
  assert.equal(findKickChatInput(nestedDom.window.document).getAttribute('data-lexical-editor'), 'true');

  // Deleted Kick rows must be detected and ignored by extractKickMessage
  const deletedDom = new JSDOM(`
    <div data-chat-entry="uuid-del">
      <span class="chat-message-identity"><button title="someone">someone</button></span>
      <span class="font-semibold">Deleted by a moderator</span>
    </div>
  `);
  const delRow = deletedDom.window.document.querySelector('[data-chat-entry="uuid-del"]');
  assert.equal(isKickDeletedRow(delRow), true);
  assert.equal(extractKickMessage(delRow), null);
});

test('Twitch capture extracts chat messages and finds chat input', () => {
  const dom = new JSDOM(`
    <div class="chat-scrollable-area__message-container">
      <div class="chat-line__message" data-a-message-id="tw-77">
        <span data-a-target="chat-message-username">TwitchViewer</span>
        <span data-a-target="chat-line-message-body">
          <span>Pog stream</span> <img alt="Kappa" src="k.png">
        </span>
      </div>
    </div>
    <div data-a-target="chat-input" contenteditable="true"></div>
  `);
  const doc = dom.window.document;
  const row = doc.querySelector('.chat-line__message');
  const msg = extractTwitchMessage(row);

  assert.equal(msg.id, 'twitch:tw-77');
  assert.equal(msg.platform, 'twitch');
  assert.equal(msg.username, 'TwitchViewer');
  assert.equal(msg.text, 'Pog stream Kappa');
  assert.ok(findTwitchChatInput(doc));
});

test('X capture extracts chat messages and finds reply textarea', () => {
  const dom = new JSDOM(`
    <div data-testid="chatContainer">
      <div data-x-row="1" data-message-id="x-12">
        <div data-testid="UserAvatar-Container-xuser"><img src="a.png"></div>
        <a href="/xuser"><span>XChatter</span></a>
        <span>Watching live on X!</span>
      </div>
    </div>
    <textarea aria-label="Send a message" placeholder="Send a message"></textarea>
  `);
  const doc = dom.window.document;
  const row = doc.querySelector('[data-x-row]');
  const msg = extractXMessage(row);

  assert.equal(msg.id, 'x:x-12');
  assert.equal(msg.platform, 'x');
  assert.equal(msg.username, 'XChatter');
  assert.equal(msg.text, 'Watching live on X!');
  assert.ok(findXChatInput(doc));
});
