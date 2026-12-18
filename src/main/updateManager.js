'use strict';

const fs = require('fs');
const path = require('path');

const GITHUB_OWNER = 'mallenswe';
const GITHUB_REPO = 'social_stream_lite';
const RELEASES_PAGE_URL = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`;
const RELEASES_API_URL = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`;

function parseSemver(version) {
  const clean = String(version || '').trim().replace(/^v/i, '').split('-')[0];
  const parts = clean.split('.').map((n) => parseInt(n, 10));
  return [parts[0] || 0, parts[1] || 0, parts[2] || 0];
}

function compareVersions(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  for (let i = 0; i < 3; i++) {
    if (pa[i] > pb[i]) return 1;
    if (pa[i] < pb[i]) return -1;
  }
  return 0;
}

class UpdateManager {
  constructor({ currentVersion, isPackaged, resourcesPath = '', autoUpdate = true, fetchImpl = null, onStatusChange = null }) {
    this.currentVersion = currentVersion || '0.0.0';
    this.isPackaged = Boolean(isPackaged);
    this.resourcesPath = resourcesPath;
    this.autoUpdate = Boolean(autoUpdate);
    this.fetchImpl = fetchImpl || global.fetch.bind(global);
    this.onStatusChange = onStatusChange || (() => {});

    this.autoUpdater = null;
    this.periodicTimer = null;
    this.startupTimer = null;
    this.canNativeInstall = false;

    this.status = {
      state: 'idle', // idle | checking | available | downloading | downloaded | up-to-date | error
      currentVersion: this.currentVersion,
      latestVersion: '',
      releaseUrl: RELEASES_PAGE_URL,
      percent: 0,
      message: `Version ${this.currentVersion}`,
      autoUpdate: this.autoUpdate,
      canNativeInstall: false
    };
  }

  getStatus() {
    return { ...this.status };
  }

  setStatus(patch) {
    this.status = {
      ...this.status,
      ...patch,
      currentVersion: this.currentVersion,
      autoUpdate: this.autoUpdate,
      canNativeInstall: this.canNativeInstall
    };
    this.onStatusChange(this.getStatus());
  }

  init() {
    const updateConfigPath = this.resourcesPath
      ? path.join(this.resourcesPath, 'app-update.yml')
      : '';
    this.canNativeInstall = Boolean(this.isPackaged && updateConfigPath && fs.existsSync(updateConfigPath));

    if (this.canNativeInstall) {
      try {
        const { autoUpdater } = require('electron-updater');
        this.autoUpdater = autoUpdater;
        this.autoUpdater.autoDownload = this.autoUpdate;
        this.autoUpdater.autoInstallOnAppQuit = this.autoUpdate;
        this.autoUpdater.allowPrerelease = false;

        this.autoUpdater.on('checking-for-update', () => {
          this.setStatus({ state: 'checking', message: 'Checking GitHub for updates...' });
        });

        this.autoUpdater.on('update-available', (info) => {
          const ver = (info && info.version) || '';
          this.setStatus({
            state: 'available',
            latestVersion: ver,
            releaseUrl: ver
              ? `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases/tag/v${ver}`
              : RELEASES_PAGE_URL,
            message: this.autoUpdate
              ? `Update v${ver} found — downloading...`
              : `Update v${ver} is available`
          });
        });

        this.autoUpdater.on('update-not-available', () => {
          this.setStatus({
            state: 'up-to-date',
            latestVersion: this.currentVersion,
            percent: 0,
            message: `GlassChat v${this.currentVersion} is up to date`
          });
        });

        this.autoUpdater.on('download-progress', (progress) => {
          const pct = Math.round(Number(progress && progress.percent) || 0);
          this.setStatus({
            state: 'downloading',
            percent: pct,
            message: `Downloading update... ${pct}%`
          });
        });

        this.autoUpdater.on('update-downloaded', (info) => {
          const ver = (info && info.version) || this.status.latestVersion;
          this.setStatus({
            state: 'downloaded',
            latestVersion: ver,
            percent: 100,
            message: `Update v${ver} ready — restart to install`
          });
        });

        this.autoUpdater.on('error', (err) => {
          this.setStatus({
            state: 'error',
            message: (err && err.message) ? `Update error: ${err.message.split('\n')[0]}` : 'Update check failed'
          });
        });
      } catch {
        this.canNativeInstall = false;
        this.autoUpdater = null;
      }
    }

    this.setStatus({});
    this.scheduleAutoChecks();
  }

  setAutoUpdate(enabled) {
    this.autoUpdate = Boolean(enabled);
    if (this.autoUpdater) {
      this.autoUpdater.autoDownload = this.autoUpdate;
      this.autoUpdater.autoInstallOnAppQuit = this.autoUpdate;
    }
    this.setStatus({ autoUpdate: this.autoUpdate });
    this.scheduleAutoChecks();
    return this.getStatus();
  }

  scheduleAutoChecks() {
    if (this.startupTimer) {
      clearTimeout(this.startupTimer);
      this.startupTimer = null;
    }
    if (this.periodicTimer) {
      clearInterval(this.periodicTimer);
      this.periodicTimer = null;
    }
    if (!this.autoUpdate || !this.isPackaged) return;

    this.startupTimer = setTimeout(() => {
      this.checkForUpdates().catch(() => {});
    }, 8000);

    this.periodicTimer = setInterval(() => {
      this.checkForUpdates().catch(() => {});
    }, 4 * 60 * 60 * 1000);
  }

  async checkForUpdates() {
    if (this.autoUpdater && this.canNativeInstall) {
      try {
        this.setStatus({ state: 'checking', message: 'Checking GitHub for updates...' });
        await this.autoUpdater.checkForUpdates();
        return this.getStatus();
      } catch (err) {
        this.setStatus({
          state: 'error',
          message: err && err.message ? err.message.split('\n')[0] : 'Update check failed'
        });
        return this.getStatus();
      }
    }

    // Fallback for portable / unpackaged runs: query GitHub Releases API directly
    this.setStatus({ state: 'checking', message: 'Checking GitHub for updates...' });
    try {
      const res = await this.fetchImpl(RELEASES_API_URL, {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': `GlassChat/${this.currentVersion}`
        }
      });
      if (!res.ok) {
        throw new Error(`GitHub returned HTTP ${res.status}`);
      }
      const data = await res.json();
      const latestTag = String(data.tag_name || '').replace(/^v/i, '');
      const releaseUrl = data.html_url || RELEASES_PAGE_URL;
      if (latestTag && compareVersions(latestTag, this.currentVersion) > 0) {
        this.setStatus({
          state: 'available',
          latestVersion: latestTag,
          releaseUrl,
          message: `Update v${latestTag} is available on GitHub`
        });
      } else {
        this.setStatus({
          state: 'up-to-date',
          latestVersion: latestTag || this.currentVersion,
          releaseUrl,
          message: `GlassChat v${this.currentVersion} is up to date`
        });
      }
    } catch (err) {
      this.setStatus({
        state: 'error',
        message: err && err.message ? err.message : 'Could not reach GitHub'
      });
    }
    return this.getStatus();
  }

  async downloadUpdate() {
    if (this.autoUpdater && this.canNativeInstall) {
      try {
        this.setStatus({ state: 'downloading', percent: 0, message: 'Downloading update...' });
        await this.autoUpdater.downloadUpdate();
        return { ok: true, status: this.getStatus() };
      } catch (err) {
        this.setStatus({ state: 'error', message: err.message || 'Download failed' });
        return { ok: false, error: err.message || 'Download failed' };
      }
    }
    return { ok: false, openReleaseUrl: this.status.releaseUrl || RELEASES_PAGE_URL };
  }

  installUpdateNow() {
    if (this.autoUpdater && this.canNativeInstall && this.status.state === 'downloaded') {
      this.autoUpdater.quitAndInstall(false, true);
      return { ok: true };
    }
    return { ok: false, error: 'No downloaded update ready to install' };
  }

  destroy() {
    if (this.startupTimer) clearTimeout(this.startupTimer);
    if (this.periodicTimer) clearInterval(this.periodicTimer);
    this.startupTimer = null;
    this.periodicTimer = null;
  }
}

module.exports = {
  UpdateManager,
  parseSemver,
  compareVersions,
  RELEASES_PAGE_URL,
  RELEASES_API_URL
};
