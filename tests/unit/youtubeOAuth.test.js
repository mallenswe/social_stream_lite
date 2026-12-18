'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const {
  YouTubeOAuthManager,
  generatePkcePair,
  buildGoogleAuthUrl,
  extractVideoIdFromInput
} = require('../../src/main/youtubeOAuth');

test('PKCE generator, auth URL builder, and videoId extractor work cleanly', () => {
  const { verifier, challenge } = generatePkcePair();
  assert.ok(verifier.length >= 43);
  assert.ok(challenge.length >= 43);
  assert.notEqual(verifier, challenge);

  const authUrl = buildGoogleAuthUrl({
    clientId: '12345.apps.googleusercontent.com',
    redirectUri: 'http://127.0.0.1:45678/oauth/youtube/callback',
    state: 'abc123',
    codeChallenge: challenge
  });
  const parsed = new URL(authUrl);
  assert.equal(parsed.hostname, 'accounts.google.com');
  assert.equal(parsed.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(parsed.searchParams.get('client_id'), '12345.apps.googleusercontent.com');
  assert.equal(parsed.searchParams.get('access_type'), 'offline');

  assert.equal(extractVideoIdFromInput('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(extractVideoIdFromInput('https://youtu.be/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(extractVideoIdFromInput('https://www.youtube.com/live_chat?v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(extractVideoIdFromInput('@yourchannel'), '');
});

test('YouTubeOAuthManager completes RFC 8252 loopback OAuth flow, persists tokens, and sends chat message', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gc-yt-oauth-'));
  const tokenFile = path.join(tmpDir, 'youtube-oauth.json');
  const sentRequests = [];

  const mockFetch = async (url, opts = {}) => {
    sentRequests.push({ url, method: opts.method || 'GET', body: opts.body || '' });
    if (url.includes('oauth2.googleapis.com/token')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          access_token: 'mock-access-token',
          refresh_token: 'mock-refresh-token',
          expires_in: 3600
        })
      };
    }
    if (url.includes('/channels?part=snippet&mine=true')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ items: [{ snippet: { title: 'TestCreatorYT' } }] })
      };
    }
    if (url.includes('/liveBroadcasts?')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ items: [{ snippet: { liveChatId: 'live-chat-999' } }] })
      };
    }
    if (url.includes('/liveChat/messages?part=snippet')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ id: 'yt-sent-1' })
      };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };

  try {
    const mgr = new YouTubeOAuthManager({
      tokenFilePath: tokenFile,
      fetchImpl: mockFetch,
      openExternal: async (authUrl) => {
        // Simulate Google redirecting back to our loopback server in the user's browser
        const parsed = new URL(authUrl);
        const redirectUri = parsed.searchParams.get('redirect_uri');
        const state = parsed.searchParams.get('state');
        const cbUrl = `${redirectUri}?code=test-auth-code&state=${encodeURIComponent(state)}`;
        await new Promise((resolve, reject) => {
          http.get(cbUrl, (res) => {
            res.resume();
            res.on('end', resolve);
          }).on('error', reject);
        });
      }
    });

    const missing = await mgr.startSignIn({ clientId: '' });
    assert.equal(missing.ok, false);
    assert.equal(missing.needsClientId, true);

    const signInRes = await mgr.startSignIn({ clientId: 'test-client.apps.googleusercontent.com' });
    assert.equal(signInRes.ok, true);
    assert.equal(signInRes.status.signedIn, true);
    assert.equal(signInRes.status.channelTitle, 'TestCreatorYT');

    // Verify token reloads cleanly on next startup
    const mgrReloaded = new YouTubeOAuthManager({ tokenFilePath: tokenFile, fetchImpl: mockFetch });
    assert.equal(mgrReloaded.getStatus().signedIn, true);
    assert.equal(mgrReloaded.getStatus().channelTitle, 'TestCreatorYT');

    // Verify sending a live chat message via official YouTube Data API v3
    const sendRes = await mgrReloaded.sendChatMessage('Hello YouTube OAuth!');
    assert.equal(sendRes.ok, true);
    const postCall = sentRequests.find((r) => r.url.includes('/liveChat/messages'));
    assert.ok(postCall);
    assert.ok(postCall.body.includes('live-chat-999'));
    assert.ok(postCall.body.includes('Hello YouTube OAuth!'));

    // Sign out clears persisted tokens
    mgrReloaded.signOut();
    assert.equal(mgrReloaded.getStatus().signedIn, false);
    assert.equal(fs.existsSync(tokenFile), false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
