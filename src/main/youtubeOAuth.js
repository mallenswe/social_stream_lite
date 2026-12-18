'use strict';

const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const YOUTUBE_API_BASE = 'https://www.googleapis.com/youtube/v3';
const YOUTUBE_SCOPES = [
  'https://www.googleapis.com/auth/youtube',
  'https://www.googleapis.com/auth/youtube.readonly'
];

function base64UrlEncode(buf) {
  return Buffer.from(buf)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function generatePkcePair() {
  const verifier = base64UrlEncode(crypto.randomBytes(48));
  const challenge = base64UrlEncode(crypto.createHash('sha256').update(verifier).digest());
  return { verifier, challenge };
}

function buildGoogleAuthUrl({ clientId, redirectUri, state, codeChallenge }) {
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: YOUTUBE_SCOPES.join(' '),
    access_type: 'offline',
    prompt: 'consent',
    state,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256'
  });
  return `${GOOGLE_AUTH_URL}?${params.toString()}`;
}

function extractVideoIdFromInput(raw) {
  const str = String(raw || '').trim();
  if (!str) return '';
  const watchMatch = str.match(/[?&]v=([A-Za-z0-9_-]{11})/);
  if (watchMatch) return watchMatch[1];
  const liveMatch = str.match(/(?:youtu\.be\/|\/live\/)([A-Za-z0-9_-]{11})/);
  if (liveMatch) return liveMatch[1];
  if (/^[A-Za-z0-9_-]{11}$/.test(str)) return str;
  return '';
}

class YouTubeOAuthManager {
  constructor({ tokenFilePath, safeStorage = null, openExternal = null, fetchImpl = null, onStatusChange = null }) {
    this.tokenFilePath = tokenFilePath;
    this.safeStorage = safeStorage;
    this.openExternal = openExternal;
    this.fetchImpl = fetchImpl || global.fetch.bind(global);
    this.onStatusChange = onStatusChange || (() => {});

    this.tokens = null;
    this.channelTitle = '';
    this.activeServer = null;
    this.cachedLiveChatId = '';
    this.cachedLiveChatAt = 0;

    this.loadTokens();
  }

  getStatus() {
    const signedIn = Boolean(this.tokens && (this.tokens.access_token || this.tokens.refresh_token));
    return {
      signedIn,
      channelTitle: this.channelTitle || '',
      expiresAt: this.tokens ? this.tokens.expires_at || 0 : 0
    };
  }

  emitStatus() {
    this.onStatusChange(this.getStatus());
  }

  loadTokens() {
    try {
      if (!fs.existsSync(this.tokenFilePath)) return;
      const raw = JSON.parse(fs.readFileSync(this.tokenFilePath, 'utf8'));
      let payload = raw;
      if (raw && raw.encrypted && this.safeStorage && this.safeStorage.isEncryptionAvailable()) {
        const decrypted = this.safeStorage.decryptString(Buffer.from(raw.encrypted, 'base64'));
        payload = JSON.parse(decrypted);
      }
      if (payload && payload.tokens) {
        this.tokens = payload.tokens;
        this.channelTitle = payload.channelTitle || '';
      }
    } catch {
      this.tokens = null;
      this.channelTitle = '';
    }
  }

  saveTokens() {
    const dir = path.dirname(this.tokenFilePath);
    fs.mkdirSync(dir, { recursive: true });
    const data = { tokens: this.tokens, channelTitle: this.channelTitle };
    if (this.safeStorage && this.safeStorage.isEncryptionAvailable()) {
      const encrypted = this.safeStorage.encryptString(JSON.stringify(data)).toString('base64');
      fs.writeFileSync(this.tokenFilePath, JSON.stringify({ encrypted }), 'utf8');
    } else {
      fs.writeFileSync(this.tokenFilePath, JSON.stringify(data, null, 2), 'utf8');
    }
  }

  signOut() {
    this.tokens = null;
    this.channelTitle = '';
    this.cachedLiveChatId = '';
    this.cachedLiveChatAt = 0;
    try {
      if (fs.existsSync(this.tokenFilePath)) fs.unlinkSync(this.tokenFilePath);
    } catch {}
    this.emitStatus();
    return this.getStatus();
  }

  cancelPendingAuth() {
    if (this.activeServer) {
      try {
        if (typeof this.activeServer.closeAllConnections === 'function') {
          this.activeServer.closeAllConnections();
        }
        this.activeServer.close();
      } catch {}
      this.activeServer = null;
    }
  }

  async startSignIn({ clientId, clientSecret = '' }) {
    const trimmedClientId = String(clientId || '').trim();
    const trimmedSecret = String(clientSecret || '').trim();
    if (!trimmedClientId) {
      return { ok: false, needsClientId: true, error: 'Enter your Google Desktop OAuth Client ID to sign in via browser.' };
    }

    this.cancelPendingAuth();

    const { verifier, challenge } = generatePkcePair();
    const state = base64UrlEncode(crypto.randomBytes(24));

    return new Promise((resolve) => {
      let settled = false;
      const finish = (result) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeoutId);
        this.cancelPendingAuth();
        resolve(result);
      };

      const server = http.createServer(async (req, res) => {
        const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
        if (reqUrl.pathname !== '/oauth/youtube/callback') {
          res.writeHead(404);
          res.end('Not found');
          return;
        }

        const errParam = reqUrl.searchParams.get('error');
        const code = reqUrl.searchParams.get('code');
        const returnedState = reqUrl.searchParams.get('state');

        if (errParam) {
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end('<html><body style="font-family:Segoe UI,sans-serif;background:#12141a;color:#fff;padding:32px;"><h2>Sign-in cancelled</h2><p>You can close this browser tab and return to GlassChat.</p></body></html>');
          finish({ ok: false, error: `Google OAuth error: ${errParam}` });
          return;
        }

        if (!code || returnedState !== state) {
          res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end('<html><body style="font-family:Segoe UI,sans-serif;background:#12141a;color:#fff;padding:32px;"><h2>Invalid OAuth response</h2><p>Please try signing in again from GlassChat.</p></body></html>');
          finish({ ok: false, error: 'Invalid OAuth state or missing authorization code.' });
          return;
        }

        try {
          const redirectUri = `http://127.0.0.1:${server.address().port}/oauth/youtube/callback`;
          const tokenBody = new URLSearchParams({
            client_id: trimmedClientId,
            code,
            code_verifier: verifier,
            grant_type: 'authorization_code',
            redirect_uri: redirectUri
          });
          if (trimmedSecret) {
            tokenBody.set('client_secret', trimmedSecret);
          }

          const tokenRes = await this.fetchImpl(GOOGLE_TOKEN_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: tokenBody.toString()
          });
          const tokenJson = await tokenRes.json();
          if (!tokenRes.ok || !tokenJson.access_token) {
            throw new Error(tokenJson.error_description || tokenJson.error || 'Token exchange failed');
          }

          this.tokens = {
            access_token: tokenJson.access_token,
            refresh_token: tokenJson.refresh_token || (this.tokens && this.tokens.refresh_token) || '',
            expires_at: Date.now() + (Number(tokenJson.expires_in || 3600) * 1000) - 60000,
            client_id: trimmedClientId,
            client_secret: trimmedSecret
          };

          this.channelTitle = await this.fetchChannelTitle(this.tokens.access_token);
          this.saveTokens();
          this.emitStatus();

          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end('<html><body style="font-family:Segoe UI,sans-serif;background:#12141a;color:#fff;padding:32px;"><h2>Connected to GlassChat</h2><p>YouTube sign-in succeeded. You can close this tab and return to GlassChat.</p></body></html>');
          finish({ ok: true, status: this.getStatus() });
        } catch (err) {
          res.writeHead(500, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(`<html><body style="font-family:Segoe UI,sans-serif;background:#12141a;color:#fff;padding:32px;"><h2>Sign-in failed</h2><p>${String(err.message || err)}</p></body></html>`);
          finish({ ok: false, error: err.message || 'OAuth token exchange failed' });
        }
      });

      const timeoutId = setTimeout(() => {
        finish({ ok: false, error: 'Google sign-in timed out after 3 minutes.' });
      }, 3 * 60 * 1000);

      server.on('error', (err) => {
        finish({ ok: false, error: err.message || 'Could not start local OAuth callback server.' });
      });

      server.listen(0, '127.0.0.1', async () => {
        this.activeServer = server;
        const port = server.address().port;
        const redirectUri = `http://127.0.0.1:${port}/oauth/youtube/callback`;
        const authUrl = buildGoogleAuthUrl({
          clientId: trimmedClientId,
          redirectUri,
          state,
          codeChallenge: challenge
        });

        try {
          if (this.openExternal) {
            await this.openExternal(authUrl);
          }
        } catch (err) {
          finish({ ok: false, error: err.message || 'Could not open system browser.' });
        }
      });
    });
  }

  async fetchChannelTitle(accessToken) {
    try {
      const res = await this.fetchImpl(`${YOUTUBE_API_BASE}/channels?part=snippet&mine=true`, {
        headers: { Authorization: `Bearer ${accessToken}` }
      });
      if (!res.ok) return '';
      const json = await res.json();
      return (json.items && json.items[0] && json.items[0].snippet && json.items[0].snippet.title) || '';
    } catch {
      return '';
    }
  }

  async getValidAccessToken() {
    if (!this.tokens) return null;
    if (this.tokens.access_token && Date.now() < (this.tokens.expires_at || 0)) {
      return this.tokens.access_token;
    }
    if (!this.tokens.refresh_token || !this.tokens.client_id) {
      return this.tokens.access_token || null;
    }

    const body = new URLSearchParams({
      client_id: this.tokens.client_id,
      refresh_token: this.tokens.refresh_token,
      grant_type: 'refresh_token'
    });
    if (this.tokens.client_secret) {
      body.set('client_secret', this.tokens.client_secret);
    }

    const res = await this.fetchImpl(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString()
    });
    const json = await res.json();
    if (!res.ok || !json.access_token) {
      throw new Error(json.error_description || json.error || 'Could not refresh YouTube token — please sign in again');
    }

    this.tokens.access_token = json.access_token;
    this.tokens.expires_at = Date.now() + (Number(json.expires_in || 3600) * 1000) - 60000;
    this.saveTokens();
    this.emitStatus();
    return this.tokens.access_token;
  }

  async resolveLiveChatId(channelInput = '', currentSourceUrl = '') {
    if (this.cachedLiveChatId && Date.now() - this.cachedLiveChatAt < 60000) {
      return this.cachedLiveChatId;
    }

    const token = await this.getValidAccessToken();
    if (!token) return '';

    const videoId = extractVideoIdFromInput(currentSourceUrl) || extractVideoIdFromInput(channelInput);
    if (videoId) {
      const res = await this.fetchImpl(
        `${YOUTUBE_API_BASE}/videos?part=liveStreamingDetails&id=${encodeURIComponent(videoId)}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (res.ok) {
        const json = await res.json();
        const chatId = json.items?.[0]?.liveStreamingDetails?.activeLiveChatId || '';
        if (chatId) {
          this.cachedLiveChatId = chatId;
          this.cachedLiveChatAt = Date.now();
          return chatId;
        }
      }
    }

    const bRes = await this.fetchImpl(
      `${YOUTUBE_API_BASE}/liveBroadcasts?part=snippet&broadcastStatus=active&mine=true`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (bRes.ok) {
      const bJson = await bRes.json();
      const chatId = bJson.items?.[0]?.snippet?.liveChatId || '';
      if (chatId) {
        this.cachedLiveChatId = chatId;
        this.cachedLiveChatAt = Date.now();
        return chatId;
      }
    }

    return '';
  }

  async sendChatMessage(text, channelInput = '', currentSourceUrl = '') {
    const token = await this.getValidAccessToken();
    if (!token) {
      return { ok: false, error: 'Sign in with YouTube OAuth to send messages' };
    }

    const liveChatId = await this.resolveLiveChatId(channelInput, currentSourceUrl);
    if (!liveChatId) {
      return { ok: false, error: 'No active YouTube live broadcast chat found' };
    }

    const res = await this.fetchImpl(`${YOUTUBE_API_BASE}/liveChat/messages?part=snippet`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        snippet: {
          liveChatId,
          type: 'textMessageEvent',
          textMessageDetails: { messageText: text }
        }
      })
    });

    if (!res.ok) {
      const errJson = await res.json().catch(() => ({}));
      const msg = errJson.error?.message || `YouTube API error (${res.status})`;
      if (res.status === 403 || res.status === 404) {
        this.cachedLiveChatId = '';
      }
      return { ok: false, error: msg };
    }

    return { ok: true };
  }
}

module.exports = {
  YouTubeOAuthManager,
  generatePkcePair,
  buildGoogleAuthUrl,
  extractVideoIdFromInput,
  YOUTUBE_SCOPES
};
