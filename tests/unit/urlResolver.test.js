'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  resolvePlatformUrl,
  resolveYouTubeUrl,
  resolveKickUrl,
  resolveTwitchUrl,
  resolveXUrl,
  extractYouTubeLiveVideoIdFromHtml
} = require('../../src/shared/urlResolver');

test('YouTube URL resolution supports @handles, channel URLs, watch URLs, and popout URLs', () => {
  assert.equal(
    resolveYouTubeUrl('https://www.youtube.com/@UNSCODST'),
    'https://www.youtube.com/@UNSCODST/live'
  );
  assert.equal(
    resolveYouTubeUrl('@UNSCODST'),
    'https://www.youtube.com/@UNSCODST/live'
  );
  assert.equal(
    resolveYouTubeUrl('UNSCODST'),
    'https://www.youtube.com/@UNSCODST/live'
  );
  assert.equal(
    resolveYouTubeUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ'),
    'https://www.youtube.com/live_chat?is_popout=1&v=dQw4w9WgXcQ'
  );
  assert.equal(
    resolveYouTubeUrl('https://youtu.be/dQw4w9WgXcQ'),
    'https://www.youtube.com/live_chat?is_popout=1&v=dQw4w9WgXcQ'
  );
  assert.equal(
    resolveYouTubeUrl('https://www.youtube.com/live/dQw4w9WgXcQ'),
    'https://www.youtube.com/live_chat?is_popout=1&v=dQw4w9WgXcQ'
  );
  assert.equal(
    resolveYouTubeUrl('UC1234567890123456789012'),
    'https://www.youtube.com/channel/UC1234567890123456789012/live'
  );
  assert.equal(resolveYouTubeUrl('http://127.0.0.1:4123/youtube'), 'http://127.0.0.1:4123/youtube');
  assert.equal(resolveYouTubeUrl(''), null);
  assert.equal(resolveYouTubeUrl('https://example.com/notyoutube'), null);
});

test('Kick URL resolution supports channel URLs, popout URLs, and handles', () => {
  assert.equal(
    resolveKickUrl('https://kick.com/unscodst'),
    'https://kick.com/popout/unscodst/chat'
  );
  assert.equal(
    resolveKickUrl('unscodst'),
    'https://kick.com/popout/unscodst/chat'
  );
  assert.equal(
    resolveKickUrl('@UNSCODST'),
    'https://kick.com/popout/unscodst/chat'
  );
  assert.equal(
    resolveKickUrl('https://kick.com/popout/unscodst/chat'),
    'https://kick.com/popout/unscodst/chat'
  );
  assert.equal(resolveKickUrl('http://127.0.0.1:4123/kick'), 'http://127.0.0.1:4123/kick');
  assert.equal(resolveKickUrl('https://example.com/unscodst'), null);
});

test('Twitch URL resolution supports channel URLs, popout URLs, and handles', () => {
  assert.equal(
    resolveTwitchUrl('https://www.twitch.tv/MyChannel'),
    'https://www.twitch.tv/popout/mychannel/chat?popout='
  );
  assert.equal(
    resolveTwitchUrl('MyChannel'),
    'https://www.twitch.tv/popout/mychannel/chat?popout='
  );
  assert.equal(
    resolveTwitchUrl('https://www.twitch.tv/popout/MyChannel/chat?popout='),
    'https://www.twitch.tv/popout/mychannel/chat?popout='
  );
  assert.equal(resolveTwitchUrl('http://127.0.0.1:4123/twitch'), 'http://127.0.0.1:4123/twitch');
  assert.equal(resolveTwitchUrl('https://example.com/twitch'), null);
});

test('X URL resolution supports handles, live URLs, broadcast URLs, and twitter.com', () => {
  assert.equal(resolveXUrl('@unscodst'), 'https://x.com/unscodst/live');
  assert.equal(resolveXUrl('unscodst'), 'https://x.com/unscodst/live');
  assert.equal(resolveXUrl('https://x.com/unscodst'), 'https://x.com/unscodst/live');
  assert.equal(resolveXUrl('https://x.com/unscodst/chat'), 'https://x.com/unscodst/chat');
  assert.equal(resolveXUrl('https://twitter.com/unscodst/live'), 'https://x.com/unscodst/live');
  assert.equal(
    resolveXUrl('https://x.com/i/broadcasts/1OyKAWvWQXNKb'),
    'https://x.com/i/broadcasts/1OyKAWvWQXNKb'
  );
  assert.equal(resolveXUrl('http://127.0.0.1:4123/x'), 'http://127.0.0.1:4123/x');
  assert.equal(resolveXUrl('https://example.com/x'), null);
});

test('resolvePlatformUrl rejects unsupported platforms', () => {
  assert.equal(resolvePlatformUrl('tiktok', 'someone'), null);
  assert.equal(resolvePlatformUrl('facebook', 'someone'), null);
  assert.equal(resolvePlatformUrl('youtube', '@UNSCODST'), 'https://www.youtube.com/@UNSCODST/live');
});

test('extractYouTubeLiveVideoIdFromHtml detects offline vs live broadcasts accurately', () => {
  const offlineHtml = '<html><head><link rel="canonical" href="https://www.youtube.com/@UNSCODST"></head><body>Offline channel</body></html>';
  assert.equal(extractYouTubeLiveVideoIdFromHtml(offlineHtml), null);

  const liveHtml = '<html><head><link rel="canonical" href="https://www.youtube.com/watch?v=AbCdEf12345"></head><script>var x={"isLiveNow":true,"videoId":"AbCdEf12345"};</script></html>';
  assert.equal(extractYouTubeLiveVideoIdFromHtml(liveHtml), 'AbCdEf12345');

  const liveJsonOnly = '<html><script>{"videoDetails":{"videoId":"ZyXwVu98765","isLive":true}}</script></html>';
  assert.equal(extractYouTubeLiveVideoIdFromHtml(liveJsonOnly), 'ZyXwVu98765');
});
