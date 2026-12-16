'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizeMessage,
  MessageDeduplicator,
  resolveReplyTargets
} = require('../../src/shared/messageFormatter');

test('normalizeMessage accepts valid messages from the 4 supported platforms', () => {
  for (const platform of ['youtube', 'kick', 'x', 'twitch']) {
    const msg = normalizeMessage({
      id: `${platform}:1`,
      platform,
      username: '  Alice  ',
      text: 'Hello   world!\n',
      timestamp: 1700000000000
    });
    assert.deepEqual(msg, {
      id: `${platform}:1`,
      platform,
      username: 'Alice',
      text: 'Hello world!',
      timestamp: 1700000000000
    });
  }
});

test('normalizeMessage rejects unsupported platforms and empty fields', () => {
  assert.equal(normalizeMessage({ platform: 'tiktok', username: 'A', text: 'Hi' }), null);
  assert.equal(normalizeMessage({ platform: 'youtube', username: '', text: 'Hi' }), null);
  assert.equal(normalizeMessage({ platform: 'kick', username: 'A', text: '   ' }), null);
  assert.equal(normalizeMessage(null), null);
});

test('MessageDeduplicator prevents duplicate IDs, expires after TTL, and evicts oldest', () => {
  const dedup = new MessageDeduplicator(2, 1000);
  const m1 = normalizeMessage({ id: 'k:1', platform: 'kick', username: 'u', text: 'a' });
  const m2 = normalizeMessage({ id: 'k:2', platform: 'kick', username: 'u', text: 'b' });
  const m3 = normalizeMessage({ id: 'k:3', platform: 'kick', username: 'u', text: 'c' });

  assert.equal(dedup.isDuplicate(m1, 100), false);
  assert.equal(dedup.isDuplicate(m1, 200), true);
  assert.equal(dedup.isDuplicate(m2, 300), false);
  assert.equal(dedup.isDuplicate(m3, 400), false);
  // m1 evicted when maxEntries = 2
  assert.equal(dedup.isDuplicate(m1, 450), false);
  // After TTL expires, m3 can be seen again
  assert.equal(dedup.isDuplicate(m3, 2000), false);
});

test('resolveReplyTargets routes single platform and All targets accurately', () => {
  const connected = ['kick', 'youtube', 'twitch'];
  assert.deepEqual(resolveReplyTargets('all', connected), ['youtube', 'kick', 'twitch']);
  assert.deepEqual(resolveReplyTargets('kick', connected), ['kick']);
  assert.deepEqual(resolveReplyTargets('x', connected), []);
  assert.deepEqual(resolveReplyTargets('all', []), []);
  assert.deepEqual(resolveReplyTargets('tiktok', connected), []);
});
