'use strict';

(() => {
  const PLATFORM_LIST = [
    { id: 'youtube', label: 'YouTube', icon: '../../assets/icons/youtube.png', placeholder: '@yourchannel or youtube.com/@yourchannel' },
    { id: 'kick', label: 'Kick', icon: '../../assets/icons/kick.png', placeholder: 'yourchannel or kick.com/yourchannel' },
    { id: 'x', label: 'X', icon: '../../assets/icons/x.png', placeholder: '@yourhandle or x.com/yourhandle/live' },
    { id: 'twitch', label: 'Twitch', icon: '../../assets/icons/twitch.png', placeholder: 'yourchannel or twitch.tv/yourchannel' }
  ];

  const PLATFORM_MAP = Object.fromEntries(PLATFORM_LIST.map((p) => [p.id, p]));
  const MAX_RENDERED_MESSAGES = 300;

  let settings = null;
  let statuses = {};
  let youtubeAuthStatus = { signedIn: false, channelTitle: '' };
  let updateStatus = null;
  let showYouTubeOAuthConfig = false;
  let ytOAuthError = '';
  let autoScroll = true;
  let feedbackTimer = null;
  const channelSaveTimers = {};

  // Exposed for automated test verification of sound playback triggers
  window.__sslSoundPlayCount = 0;

  const els = {
    appShell: document.getElementById('app-shell'),
    hoverWakeBar: document.getElementById('hover-wake-bar'),
    titlebar: document.getElementById('titlebar'),
    appTitle: document.getElementById('app-title'),
    statusDots: document.getElementById('status-dots'),
    btnOverlayMode: document.getElementById('btn-overlay-mode'),
    btnPin: document.getElementById('btn-pin'),
    btnSound: document.getElementById('btn-sound'),
    iconSoundOn: document.getElementById('icon-sound-on'),
    iconSoundOff: document.getElementById('icon-sound-off'),
    btnAppearance: document.getElementById('btn-appearance'),
    btnConnections: document.getElementById('btn-connections'),
    btnObs: document.getElementById('btn-obs'),
    btnUpdates: document.getElementById('btn-updates'),
    updateDot: document.getElementById('update-dot'),
    btnMinimize: document.getElementById('btn-minimize'),
    btnClose: document.getElementById('btn-close'),

    panelAppearance: document.getElementById('panel-appearance'),
    closeAppearance: document.getElementById('close-appearance'),
    inputBgColor: document.getElementById('input-bg-color'),
    inputBgAlpha: document.getElementById('input-bg-alpha'),
    labelBgAlpha: document.getElementById('label-bg-alpha'),
    inputBorderEnabled: document.getElementById('input-border-enabled'),
    inputBorderColor: document.getElementById('input-border-color'),
    inputBorderWidth: document.getElementById('input-border-width'),
    labelBorderWidth: document.getElementById('label-border-width'),
    inputFontSize: document.getElementById('input-font-size'),
    labelFontSize: document.getElementById('label-font-size'),
    inputOverlayEnabled: document.getElementById('input-overlay-enabled'),
    inputHoverDelay: document.getElementById('input-hover-delay'),
    inputHoverDelayMs: document.getElementById('input-hover-delay-ms'),

    panelConnections: document.getElementById('panel-connections'),
    closeConnections: document.getElementById('close-connections'),
    connectionsList: document.getElementById('connections-list'),

    panelObs: document.getElementById('panel-obs'),
    closeObs: document.getElementById('close-obs'),
    obsStatusBadge: document.getElementById('obs-status-badge'),
    btnObsTest: document.getElementById('btn-obs-test'),
    inputObsOverlayUrl: document.getElementById('input-obs-overlay-url'),
    btnCopyObsOverlay: document.getElementById('btn-copy-obs-overlay'),
    inputObsDockUrl: document.getElementById('input-obs-dock-url'),
    btnCopyObsDock: document.getElementById('btn-copy-obs-dock'),

    panelUpdates: document.getElementById('panel-updates'),
    closeUpdates: document.getElementById('close-updates'),
    updateVersionLabel: document.getElementById('update-version-label'),
    updateStateBadge: document.getElementById('update-state-badge'),
    updateMessage: document.getElementById('update-message'),
    updateProgressWrap: document.getElementById('update-progress-wrap'),
    updateProgressBar: document.getElementById('update-progress-bar'),
    inputAutoUpdate: document.getElementById('input-auto-update'),
    btnUpdateAction: document.getElementById('btn-update-action'),
    btnOpenReleases: document.getElementById('btn-open-releases'),

    chatViewport: document.getElementById('chat-viewport'),
    chatList: document.getElementById('chat-list'),
    emptyState: document.getElementById('empty-state'),
    btnJumpBottom: document.getElementById('btn-jump-bottom'),
    replyFeedback: document.getElementById('reply-feedback'),

    replyTargetBtn: document.getElementById('reply-target-btn'),
    replyTargetDisplay: document.getElementById('reply-target-display'),
    replyTargetMenu: document.getElementById('reply-target-menu'),
    replyInput: document.getElementById('reply-input'),
    replySendBtn: document.getElementById('reply-send-btn'),

    audio: document.getElementById('notification-audio')
  };

  function hexToRgba(hex, alpha) {
    const clean = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : '#12141a';
    const r = parseInt(clean.slice(1, 3), 16);
    const g = parseInt(clean.slice(3, 5), 16);
    const b = parseInt(clean.slice(5, 7), 16);
    const a = Math.min(1, Math.max(0, Number(alpha)));
    return `rgba(${r}, ${g}, ${b}, ${Number(a.toFixed(2))})`;
  }

  function applyAppearance(appearance) {
    const rgba = hexToRgba(appearance.bgColor, appearance.bgAlpha);
    const borderWidth = appearance.borderEnabled ? `${appearance.borderWidth}px` : '0px';

    document.documentElement.style.setProperty('--bg-rgba', rgba);
    document.documentElement.style.setProperty('--border-color', appearance.borderColor);
    document.documentElement.style.setProperty('--border-width', borderWidth);
    document.documentElement.style.setProperty('--font-size', `${appearance.fontSize}px`);

    els.inputBgColor.value = appearance.bgColor;
    const alphaPct = Math.round(appearance.bgAlpha * 100);
    els.inputBgAlpha.value = String(alphaPct);
    els.labelBgAlpha.textContent = `${alphaPct}%`;

    els.inputBorderEnabled.checked = Boolean(appearance.borderEnabled);
    els.inputBorderColor.value = appearance.borderColor;
    els.inputBorderWidth.value = String(appearance.borderWidth);
    els.labelBorderWidth.textContent = `${appearance.borderWidth}px`;

    els.inputFontSize.value = String(appearance.fontSize);
    els.labelFontSize.textContent = `${appearance.fontSize}px`;
  }

  function applyPinUi(pinned) {
    els.btnPin.classList.toggle('active', Boolean(pinned));
    els.btnPin.setAttribute('aria-pressed', String(Boolean(pinned)));
    els.btnPin.title = pinned ? 'Unpin window' : 'Pin window on top';
  }

  function applyOverlayUi(overlay, runtimeState) {
    const enabled = Boolean(overlay && overlay.enabled);
    const delayMs = overlay && Number.isFinite(Number(overlay.hoverDelayMs)) ? Number(overlay.hoverDelayMs) : 3000;

    els.btnOverlayMode.classList.toggle('active', enabled);
    els.btnOverlayMode.setAttribute('aria-pressed', String(enabled));
    els.btnOverlayMode.title = enabled
      ? `Game overlay active (hover ${delayMs}ms to wake) — click to disable`
      : 'Enable game overlay click-through mode';

    els.inputOverlayEnabled.checked = enabled;
    els.inputHoverDelay.value = String(Math.min(10000, delayMs));
    els.inputHoverDelayMs.value = String(delayMs);

    const passthrough = Boolean(runtimeState && runtimeState.passthrough);
    els.appShell.classList.toggle('overlay-passthrough', passthrough);

    const progress = runtimeState && typeof runtimeState.hoverProgress === 'number' ? runtimeState.hoverProgress : 0;
    if (passthrough && progress > 0) {
      els.hoverWakeBar.style.width = `${Math.round(progress * 100)}%`;
      els.hoverWakeBar.classList.add('active');
    } else {
      els.hoverWakeBar.style.width = '0%';
      els.hoverWakeBar.classList.remove('active');
    }
  }

  function syncOverlayUiBusy() {
    const panelOpen =
      !els.panelAppearance.classList.contains('hidden') ||
      !els.panelConnections.classList.contains('hidden') ||
      !els.panelObs.classList.contains('hidden') ||
      !els.panelUpdates.classList.contains('hidden') ||
      !els.replyTargetMenu.classList.contains('hidden');
    const typingReply = document.activeElement === els.replyInput;
    window.sslApi.setOverlayUiBusy(panelOpen || typingReply);
  }

  function applyVersionTooltip(version) {
    const clean = typeof version === 'string' && version.trim() ? version.trim() : '';
    const label = clean ? `GlassChat v${clean}` : 'GlassChat';
    if (els.appTitle) {
      els.appTitle.title = label;
      els.appTitle.dataset.version = label;
    }
    if (els.titlebar) {
      els.titlebar.title = label;
    }
  }

  function applyUpdateUi(st) {
    if (!st) return;
    updateStatus = st;
    if (st.currentVersion) {
      applyVersionTooltip(st.currentVersion);
    }
    els.updateVersionLabel.textContent = `GlassChat v${st.currentVersion || '1.3.0'}`;
    els.updateMessage.textContent = st.message || '';
    els.inputAutoUpdate.checked = Boolean(st.autoUpdate);

    const hasNew = st.state === 'available' || st.state === 'downloading' || st.state === 'downloaded';
    els.updateDot.classList.toggle('hidden', !hasNew);
    els.btnUpdates.title = hasNew ? (st.message || 'Update available') : 'Check for updates';

    const badgeMap = {
      idle: 'Ready',
      checking: 'Checking...',
      available: `v${st.latestVersion} available`,
      downloading: `Downloading ${st.percent || 0}%`,
      downloaded: `v${st.latestVersion} ready`,
      'up-to-date': 'Up to date',
      error: 'Error'
    };
    els.updateStateBadge.textContent = badgeMap[st.state] || 'Ready';

    const showProgress = st.state === 'downloading' || st.state === 'downloaded';
    els.updateProgressWrap.classList.toggle('hidden', !showProgress);
    els.updateProgressBar.style.width = `${Math.min(100, Math.max(0, Number(st.percent) || 0))}%`;

    els.btnUpdateAction.disabled = st.state === 'checking' || st.state === 'downloading';
    if (st.state === 'downloaded') {
      els.btnUpdateAction.textContent = 'Restart & Install Update';
    } else if (st.state === 'available') {
      els.btnUpdateAction.textContent = st.canNativeInstall ? 'Download Update' : 'Download from GitHub';
    } else if (st.state === 'checking') {
      els.btnUpdateAction.textContent = 'Checking...';
    } else if (st.state === 'downloading') {
      els.btnUpdateAction.textContent = `Downloading ${st.percent || 0}%...`;
    } else {
      els.btnUpdateAction.textContent = 'Check for Updates';
    }
  }

  function applyObsInfo(info) {
    if (!info) return;
    els.inputObsOverlayUrl.value = info.overlayUrl || '';
    els.inputObsDockUrl.value = info.dockUrl || '';
    const count = Number(info.clientCount) || 0;
    if (!info.running) {
      els.obsStatusBadge.textContent = 'Local server stopped';
    } else if (count > 0) {
      els.obsStatusBadge.textContent = `OBS connected (${count} active) · port ${info.port}`;
    } else {
      els.obsStatusBadge.textContent = `Ready on 127.0.0.1:${info.port}`;
    }
  }

  function applySoundUi(soundEnabled) {
    els.btnSound.classList.toggle('active', Boolean(soundEnabled));
    els.btnSound.setAttribute('aria-pressed', String(Boolean(soundEnabled)));
    els.iconSoundOn.classList.toggle('hidden', !soundEnabled);
    els.iconSoundOff.classList.toggle('hidden', Boolean(soundEnabled));
    els.btnSound.title = soundEnabled ? 'Mute new message sound' : 'Unmute new message sound';
  }

  function renderReplyTarget(target) {
    const display = els.replyTargetDisplay;
    display.textContent = '';

    if (target === 'all' || !PLATFORM_MAP[target]) {
      const badge = document.createElement('span');
      badge.className = 'all-badge';
      badge.textContent = 'All';
      display.appendChild(badge);
      els.replyTargetBtn.dataset.target = 'all';
      els.replyTargetBtn.title = 'Reply to all connected platforms';
    } else {
      const p = PLATFORM_MAP[target];
      const img = document.createElement('img');
      img.src = p.icon;
      img.alt = p.label;
      display.appendChild(img);
      els.replyTargetBtn.dataset.target = p.id;
      els.replyTargetBtn.title = `Reply to ${p.label}`;
    }

    els.replyTargetMenu.querySelectorAll('.reply-option').forEach((btn) => {
      const isSelected = btn.dataset.target === (els.replyTargetBtn.dataset.target || 'all');
      btn.classList.toggle('selected', isSelected);
      btn.setAttribute('aria-selected', String(isSelected));
    });
  }

  function renderStatusDots() {
    els.statusDots.textContent = '';
    for (const p of PLATFORM_LIST) {
      const st = statuses[p.id] || { state: 'disconnected', detail: 'Disconnected' };
      const chip = document.createElement('span');
      chip.className = `status-chip ${st.state}`;
      chip.dataset.platform = p.id;
      chip.title = `${p.label}: ${st.detail || st.state}`;

      const img = document.createElement('img');
      img.src = p.icon;
      img.alt = p.label;
      chip.appendChild(img);
      els.statusDots.appendChild(chip);
    }
  }

  function renderConnectionsPanel() {
    els.connectionsList.textContent = '';
    for (const p of PLATFORM_LIST) {
      const cfg = (settings && settings.channels && settings.channels[p.id]) || { enabled: false, input: '' };
      const st = statuses[p.id] || { state: 'disconnected', detail: 'Disconnected' };
      const isActive = st.state === 'connected' || st.state === 'connecting' || st.state === 'offline';

      const card = document.createElement('div');
      card.className = 'connection-card';
      card.dataset.platform = p.id;

      const top = document.createElement('div');
      top.className = 'connection-top';

      const brand = document.createElement('div');
      brand.className = 'connection-brand';
      const icon = document.createElement('img');
      icon.src = p.icon;
      icon.alt = p.label;
      const name = document.createElement('span');
      name.textContent = p.label;
      brand.append(icon, name);

      const statusText = document.createElement('span');
      statusText.className = `connection-status ${st.state}`;
      statusText.dataset.statusFor = p.id;
      statusText.textContent = st.detail || st.state;

      top.append(brand, statusText);

      const controls = document.createElement('div');
      controls.className = 'connection-controls';

      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'connection-input';
      input.id = `channel-input-${p.id}`;
      input.placeholder = p.placeholder;
      input.value = cfg.input || '';

      // Auto-save channel handles as the user types so connections are never lost on restart
      const persistInput = () => {
        const val = input.value.trim();
        if (settings && settings.channels && settings.channels[p.id]) {
          settings.channels[p.id].input = val;
        }
        window.sslApi.updateSettings({
          channels: {
            [p.id]: { input: val }
          }
        }).catch(() => {});
      };
      input.addEventListener('input', () => {
        if (channelSaveTimers[p.id]) clearTimeout(channelSaveTimers[p.id]);
        channelSaveTimers[p.id] = setTimeout(persistInput, 250);
      });
      input.addEventListener('blur', () => {
        if (channelSaveTimers[p.id]) {
          clearTimeout(channelSaveTimers[p.id]);
          channelSaveTimers[p.id] = null;
        }
        persistInput();
      });

      const connectBtn = document.createElement('button');
      connectBtn.type = 'button';
      connectBtn.className = `small-btn ${isActive ? '' : 'primary'}`;
      connectBtn.id = `channel-toggle-${p.id}`;
      connectBtn.textContent = isActive ? 'Disconnect' : 'Connect';
      connectBtn.addEventListener('click', async () => {
        const liveSt = statuses[p.id] || { state: 'disconnected' };
        const liveActive = liveSt.state === 'connected' || liveSt.state === 'connecting' || liveSt.state === 'offline';
        if (liveActive) {
          await window.sslApi.disconnectPlatform(p.id);
          settings = await window.sslApi.getSettings();
        } else {
          const val = input.value.trim();
          if (!val) {
            input.focus();
            return;
          }
          await window.sslApi.connectPlatform(p.id, val);
          settings = await window.sslApi.getSettings();
        }
      });

      const loginBtn = document.createElement('button');
      loginBtn.type = 'button';
      loginBtn.className = 'small-btn';
      loginBtn.id = `channel-login-${p.id}`;

      if (p.id === 'youtube') {
        loginBtn.textContent = youtubeAuthStatus.signedIn ? 'Sign Out' : 'Google OAuth';
        loginBtn.title = youtubeAuthStatus.signedIn
          ? `Signed in as ${youtubeAuthStatus.channelTitle || 'YouTube account'} — click to sign out`
          : 'Sign in with Google OAuth in your system browser (required only to send YouTube replies)';
        loginBtn.addEventListener('click', async () => {
          if (youtubeAuthStatus.signedIn) {
            youtubeAuthStatus = await window.sslApi.signOutYouTube();
            ytOAuthError = '';
            renderConnectionsPanel();
            return;
          }
          const savedId = settings && settings.youtubeOAuth && settings.youtubeOAuth.clientId;
          if (!savedId) {
            showYouTubeOAuthConfig = !showYouTubeOAuthConfig;
            ytOAuthError = '';
            renderConnectionsPanel();
            return;
          }
          ytOAuthError = '';
          loginBtn.disabled = true;
          loginBtn.textContent = 'Browser...';
          const res = await window.sslApi.signInYouTube({});
          if (!res.ok) {
            ytOAuthError = res.error || 'Google sign-in failed';
            showYouTubeOAuthConfig = true;
          } else {
            youtubeAuthStatus = res.status || (await window.sslApi.getYouTubeAuthStatus());
            showYouTubeOAuthConfig = false;
          }
          renderConnectionsPanel();
        });
      } else {
        loginBtn.textContent = 'Sign In';
        loginBtn.title = `Sign in to ${p.label} so you can read and send chat`;
        loginBtn.addEventListener('click', () => {
          window.sslApi.openLogin(p.id);
        });
      }

      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          connectBtn.click();
        }
      });

      controls.append(input, connectBtn, loginBtn);
      card.append(top, controls);

      if (p.id === 'youtube') {
        if (youtubeAuthStatus.signedIn) {
          const authNote = document.createElement('div');
          authNote.className = 'yt-oauth-status';
          authNote.textContent = `OAuth connected: ${youtubeAuthStatus.channelTitle || 'YouTube account'}`;
          card.appendChild(authNote);
        } else if (showYouTubeOAuthConfig) {
          const oauthBox = document.createElement('div');
          oauthBox.className = 'yt-oauth-box';
          oauthBox.id = 'yt-oauth-setup-box';

          const hint = document.createElement('p');
          hint.className = 'control-hint';
          hint.textContent = 'Reading public YouTube live chat works without sign-in. To send replies via official Google OAuth (in your browser), paste a Google Desktop OAuth Client ID:';

          const clientIdInput = document.createElement('input');
          clientIdInput.type = 'text';
          clientIdInput.id = 'input-yt-client-id';
          clientIdInput.className = 'connection-input';
          clientIdInput.placeholder = 'Google OAuth Desktop Client ID (*.apps.googleusercontent.com)';
          clientIdInput.value = (settings && settings.youtubeOAuth && settings.youtubeOAuth.clientId) || '';

          const clientSecretInput = document.createElement('input');
          clientSecretInput.type = 'password';
          clientSecretInput.id = 'input-yt-client-secret';
          clientSecretInput.className = 'connection-input';
          clientSecretInput.placeholder = 'Client Secret (optional for Desktop OAuth)';
          clientSecretInput.value = (settings && settings.youtubeOAuth && settings.youtubeOAuth.clientSecret) || '';

          const rowBtns = document.createElement('div');
          rowBtns.className = 'connection-controls';

          const startOAuthBtn = document.createElement('button');
          startOAuthBtn.type = 'button';
          startOAuthBtn.id = 'btn-yt-start-oauth';
          startOAuthBtn.className = 'small-btn primary';
          startOAuthBtn.textContent = 'Sign In in Browser';
          startOAuthBtn.addEventListener('click', async () => {
            const cid = clientIdInput.value.trim();
            const csec = clientSecretInput.value.trim();
            if (!cid) {
              ytOAuthError = 'Please enter a Google OAuth Client ID first.';
              renderConnectionsPanel();
              return;
            }
            ytOAuthError = '';
            startOAuthBtn.disabled = true;
            startOAuthBtn.textContent = 'Waiting for browser...';
            const res = await window.sslApi.signInYouTube({ clientId: cid, clientSecret: csec });
            settings = await window.sslApi.getSettings();
            if (!res.ok) {
              ytOAuthError = res.error || 'Google OAuth failed';
            } else {
              youtubeAuthStatus = res.status || (await window.sslApi.getYouTubeAuthStatus());
              showYouTubeOAuthConfig = false;
            }
            renderConnectionsPanel();
          });

          const consoleBtn = document.createElement('button');
          consoleBtn.type = 'button';
          consoleBtn.className = 'small-btn';
          consoleBtn.textContent = 'Google Console';
          consoleBtn.addEventListener('click', () => {
            window.sslApi.openExternalUrl('https://console.cloud.google.com/apis/credentials');
          });

          rowBtns.append(startOAuthBtn, consoleBtn);
          oauthBox.append(hint, clientIdInput, clientSecretInput, rowBtns);

          if (ytOAuthError) {
            const errEl = document.createElement('div');
            errEl.className = 'yt-oauth-error';
            errEl.textContent = ytOAuthError;
            oauthBox.appendChild(errEl);
          }

          card.appendChild(oauthBox);
        }
      }

      els.connectionsList.appendChild(card);
    }
  }

  function updateConnectionStatusesInPlace() {
    renderStatusDots();
    if (!els.panelConnections.classList.contains('hidden')) {
      for (const p of PLATFORM_LIST) {
        const st = statuses[p.id] || { state: 'disconnected', detail: 'Disconnected' };
        const statusEl = els.connectionsList.querySelector(`[data-status-for="${p.id}"]`);
        if (statusEl) {
          statusEl.className = `connection-status ${st.state}`;
          statusEl.textContent = st.detail || st.state;
        }
        const toggleBtn = document.getElementById(`channel-toggle-${p.id}`);
        if (toggleBtn) {
          const isActive = st.state === 'connected' || st.state === 'connecting' || st.state === 'offline';
          toggleBtn.textContent = isActive ? 'Disconnect' : 'Connect';
          toggleBtn.className = `small-btn ${isActive ? '' : 'primary'}`;
        }
      }
    }
  }

  function playNotificationSound() {
    if (!settings || !settings.soundEnabled) return;
    window.__sslSoundPlayCount += 1;
    try {
      els.audio.currentTime = 0;
      const promise = els.audio.play();
      if (promise && typeof promise.catch === 'function') {
        promise.catch(() => {});
      }
    } catch {
      // Ignore autoplay errors in headless environments
    }
  }

  function scrollToBottom() {
    els.chatViewport.scrollTop = els.chatViewport.scrollHeight;
    autoScroll = true;
    els.btnJumpBottom.classList.add('hidden');
  }

  function appendMessage(msg) {
    const platform = PLATFORM_MAP[msg.platform];
    if (!platform) return;

    els.emptyState.classList.add('hidden');

    const row = document.createElement('div');
    row.className = 'chat-row';
    row.dataset.platform = msg.platform;
    row.dataset.messageId = msg.id || '';

    const icon = document.createElement('img');
    icon.className = 'chat-platform-icon';
    icon.src = platform.icon;
    icon.alt = platform.label;

    const userSpan = document.createElement('span');
    userSpan.className = `chat-username platform-${msg.platform}`;
    userSpan.textContent = `${msg.username}:`;

    const textSpan = document.createElement('span');
    textSpan.className = 'chat-text';
    textSpan.textContent = msg.text;

    row.append(icon, userSpan, textSpan);
    els.chatList.appendChild(row);

    while (els.chatList.children.length > MAX_RENDERED_MESSAGES) {
      els.chatList.removeChild(els.chatList.firstChild);
    }

    if (autoScroll) {
      scrollToBottom();
    } else {
      els.btnJumpBottom.classList.remove('hidden');
    }

    playNotificationSound();
  }

  function removeMessage(payload) {
    if (!payload) return;
    if (payload.clearPlatform && payload.platform) {
      els.chatList.querySelectorAll(`.chat-row[data-platform="${payload.platform}"]`).forEach((el) => el.remove());
    } else if (payload.id) {
      els.chatList.querySelectorAll('.chat-row').forEach((el) => {
        if (el.dataset.messageId === payload.id) {
          el.remove();
        }
      });
    }
    if (els.chatList.children.length === 0) {
      els.emptyState.classList.remove('hidden');
    }
  }

  function showReplyFeedback(message, isOk) {
    if (feedbackTimer) clearTimeout(feedbackTimer);
    els.replyFeedback.textContent = message;
    els.replyFeedback.classList.toggle('ok', Boolean(isOk));
    els.replyFeedback.classList.remove('hidden');
    feedbackTimer = setTimeout(() => {
      els.replyFeedback.classList.add('hidden');
    }, 3000);
  }

  function togglePanel(panelName) {
    const showApp = panelName === 'appearance' && els.panelAppearance.classList.contains('hidden');
    const showConn = panelName === 'connections' && els.panelConnections.classList.contains('hidden');
    const showObs = panelName === 'obs' && els.panelObs.classList.contains('hidden');
    const showUpd = panelName === 'updates' && els.panelUpdates.classList.contains('hidden');

    els.panelAppearance.classList.toggle('hidden', !showApp);
    els.panelConnections.classList.toggle('hidden', !showConn);
    els.panelObs.classList.toggle('hidden', !showObs);
    els.panelUpdates.classList.toggle('hidden', !showUpd);

    els.btnAppearance.classList.toggle('active', showApp);
    els.btnAppearance.setAttribute('aria-expanded', String(showApp));
    els.btnConnections.classList.toggle('active', showConn);
    els.btnConnections.setAttribute('aria-expanded', String(showConn));
    els.btnObs.classList.toggle('active', showObs);
    els.btnObs.setAttribute('aria-expanded', String(showObs));
    els.btnUpdates.classList.toggle('active', showUpd);
    els.btnUpdates.setAttribute('aria-expanded', String(showUpd));

    if (showConn) {
      renderConnectionsPanel();
    }
    if (showObs) {
      window.sslApi.getObsInfo().then(applyObsInfo).catch(() => {});
    }
    if (showUpd) {
      window.sslApi.getUpdateStatus().then(applyUpdateUi).catch(() => {});
    }
    syncOverlayUiBusy();
  }

  function wireEvents() {
    els.btnOverlayMode.addEventListener('click', async () => {
      const next = !(settings.overlay && settings.overlay.enabled);
      settings = await window.sslApi.updateSettings({ overlay: { enabled: next } });
      if (next) {
        togglePanel(null);
      }
      const state = await window.sslApi.getOverlayState();
      applyOverlayUi(settings.overlay, state);
    });

    els.btnPin.addEventListener('click', async () => {
      const next = !settings.pinned;
      const res = await window.sslApi.setPinned(next);
      settings.pinned = res.pinned;
      applyPinUi(settings.pinned);
    });

    els.btnSound.addEventListener('click', async () => {
      const next = !settings.soundEnabled;
      settings = await window.sslApi.updateSettings({ soundEnabled: next });
      applySoundUi(settings.soundEnabled);
    });

    els.btnAppearance.addEventListener('click', () => togglePanel('appearance'));
    els.closeAppearance.addEventListener('click', () => togglePanel(null));

    els.btnConnections.addEventListener('click', () => togglePanel('connections'));
    els.closeConnections.addEventListener('click', () => togglePanel(null));

    els.btnObs.addEventListener('click', () => togglePanel('obs'));
    els.closeObs.addEventListener('click', () => togglePanel(null));

    els.btnUpdates.addEventListener('click', () => togglePanel('updates'));
    els.closeUpdates.addEventListener('click', () => togglePanel(null));

    els.inputAutoUpdate.addEventListener('change', async () => {
      const next = await window.sslApi.setAutoUpdate(els.inputAutoUpdate.checked);
      settings = await window.sslApi.getSettings();
      applyUpdateUi(next);
    });

    els.btnUpdateAction.addEventListener('click', async () => {
      const st = updateStatus || (await window.sslApi.getUpdateStatus());
      if (st && st.state === 'downloaded') {
        await window.sslApi.installUpdateNow();
      } else if (st && st.state === 'available') {
        await window.sslApi.downloadUpdate();
      } else {
        const next = await window.sslApi.checkForUpdates();
        applyUpdateUi(next);
      }
    });

    els.btnOpenReleases.addEventListener('click', () => {
      const url = (updateStatus && updateStatus.releaseUrl) || 'https://github.com/mallenswe/social_stream_lite/releases/latest';
      window.sslApi.openExternalUrl(url);
    });

    const copyWithFeedback = async (inputEl, btnEl) => {
      const val = inputEl.value;
      if (!val) return;
      try {
        await navigator.clipboard.writeText(val);
      } catch {
        inputEl.select();
        document.execCommand('copy');
      }
      const prev = btnEl.textContent;
      btnEl.textContent = 'Copied!';
      setTimeout(() => { btnEl.textContent = prev; }, 1500);
    };

    els.btnCopyObsOverlay.addEventListener('click', () => copyWithFeedback(els.inputObsOverlayUrl, els.btnCopyObsOverlay));
    els.btnCopyObsDock.addEventListener('click', () => copyWithFeedback(els.inputObsDockUrl, els.btnCopyObsDock));
    els.btnObsTest.addEventListener('click', () => {
      window.sslApi.sendObsTestMessage();
    });

    els.btnMinimize.addEventListener('click', () => window.sslApi.minimizeWindow());
    els.btnClose.addEventListener('click', () => window.sslApi.closeWindow());

    // Allow dragging the window directly from the GlassChat title while keeping hover tooltips active
    if (els.appTitle) {
      let draggingTitle = false;
      const onTitleMove = () => {
        if (draggingTitle) {
          window.sslApi.updateTitleDrag();
        }
      };
      const onTitleUp = () => {
        if (!draggingTitle) return;
        draggingTitle = false;
        window.sslApi.endTitleDrag();
        window.removeEventListener('mousemove', onTitleMove);
        window.removeEventListener('mouseup', onTitleUp);
      };
      els.appTitle.addEventListener('mousedown', (e) => {
        if (e.button !== 0) return;
        draggingTitle = true;
        window.sslApi.beginTitleDrag();
        window.addEventListener('mousemove', onTitleMove);
        window.addEventListener('mouseup', onTitleUp);
      });
    }

    // Appearance controls
    const saveAppearance = async (patch) => {
      settings = await window.sslApi.updateSettings({ appearance: patch });
      applyAppearance(settings.appearance);
    };

    els.inputBgColor.addEventListener('input', () => {
      saveAppearance({ bgColor: els.inputBgColor.value });
    });

    els.inputBgAlpha.addEventListener('input', () => {
      const alpha = Number(els.inputBgAlpha.value) / 100;
      saveAppearance({ bgAlpha: alpha });
    });

    els.inputBorderEnabled.addEventListener('change', () => {
      saveAppearance({ borderEnabled: els.inputBorderEnabled.checked });
    });

    els.inputBorderColor.addEventListener('input', () => {
      saveAppearance({ borderColor: els.inputBorderColor.value });
    });

    els.inputBorderWidth.addEventListener('input', () => {
      saveAppearance({ borderWidth: Number(els.inputBorderWidth.value) });
    });

    els.inputFontSize.addEventListener('input', () => {
      saveAppearance({ fontSize: Number(els.inputFontSize.value) });
    });

    const saveOverlay = async (patch) => {
      settings = await window.sslApi.updateSettings({ overlay: patch });
      const state = await window.sslApi.getOverlayState();
      applyOverlayUi(settings.overlay, state);
    };

    els.inputOverlayEnabled.addEventListener('change', () => {
      saveOverlay({ enabled: els.inputOverlayEnabled.checked });
    });

    els.inputHoverDelay.addEventListener('input', () => {
      const ms = Number(els.inputHoverDelay.value);
      els.inputHoverDelayMs.value = String(ms);
      saveOverlay({ hoverDelayMs: ms });
    });

    els.inputHoverDelayMs.addEventListener('change', () => {
      const ms = Math.max(0, Math.min(15000, Math.round(Number(els.inputHoverDelayMs.value) || 0)));
      els.inputHoverDelayMs.value = String(ms);
      els.inputHoverDelay.value = String(Math.min(10000, ms));
      saveOverlay({ hoverDelayMs: ms });
    });

    // Chat scroll tracking
    els.chatViewport.addEventListener('scroll', () => {
      const distFromBottom =
        els.chatViewport.scrollHeight - els.chatViewport.scrollTop - els.chatViewport.clientHeight;
      autoScroll = distFromBottom < 24;
      if (autoScroll) {
        els.btnJumpBottom.classList.add('hidden');
      }
    });

    els.btnJumpBottom.addEventListener('click', scrollToBottom);

    // Reply target dropdown
    els.replyTargetBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = els.replyTargetMenu.classList.contains('hidden');
      els.replyTargetMenu.classList.toggle('hidden', !willOpen);
      els.replyTargetBtn.setAttribute('aria-expanded', String(willOpen));
      syncOverlayUiBusy();
    });

    els.replyTargetMenu.addEventListener('click', async (e) => {
      const btn = e.target.closest('.reply-option');
      if (!btn) return;
      const target = btn.dataset.target;
      els.replyTargetMenu.classList.add('hidden');
      els.replyTargetBtn.setAttribute('aria-expanded', 'false');
      syncOverlayUiBusy();
      renderReplyTarget(target);
      settings = await window.sslApi.updateSettings({ replyTarget: target });
    });

    document.addEventListener('click', (e) => {
      if (!els.replyTargetMenu.classList.contains('hidden')) {
        if (!e.target.closest('.reply-target-wrapper')) {
          els.replyTargetMenu.classList.add('hidden');
          els.replyTargetBtn.setAttribute('aria-expanded', 'false');
          syncOverlayUiBusy();
        }
      }
    });

    els.replyInput.addEventListener('focus', syncOverlayUiBusy);
    els.replyInput.addEventListener('blur', syncOverlayUiBusy);

    // Send reply
    const submitReply = async () => {
      const text = els.replyInput.value.trim();
      if (!text) return;
      const target = els.replyTargetBtn.dataset.target || 'all';
      els.replySendBtn.disabled = true;
      try {
        const res = await window.sslApi.sendReply(target, text);
        if (res.ok) {
          els.replyInput.value = '';
          showReplyFeedback(`Sent to ${target === 'all' ? 'all connected platforms' : PLATFORM_MAP[target]?.label || target}`, true);
        } else if (res.partial) {
          els.replyInput.value = '';
          showReplyFeedback(`Partially sent (${res.error})`, false);
        } else {
          showReplyFeedback(res.error || 'Could not send message', false);
        }
      } finally {
        els.replySendBtn.disabled = false;
        els.replyInput.focus();
      }
    };

    els.replySendBtn.addEventListener('click', submitReply);
    els.replyInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        submitReply();
      }
    });
  }

  async function init() {
    const appVersion = await window.sslApi.getAppVersion();
    applyVersionTooltip(appVersion);

    settings = await window.sslApi.getSettings();
    statuses = await window.sslApi.getStatuses();
    const overlayState = await window.sslApi.getOverlayState();
    const obsInfo = await window.sslApi.getObsInfo();
    youtubeAuthStatus = await window.sslApi.getYouTubeAuthStatus();
    const updInfo = await window.sslApi.getUpdateStatus();

    applyAppearance(settings.appearance);
    applyPinUi(settings.pinned);
    applyOverlayUi(settings.overlay, overlayState);
    applyObsInfo(obsInfo);
    applyUpdateUi(updInfo);
    applySoundUi(settings.soundEnabled);
    renderReplyTarget(settings.replyTarget);
    renderStatusDots();
    wireEvents();

    window.sslApi.onMessage((msg) => {
      appendMessage(msg);
    });

    window.sslApi.onDelete((payload) => {
      removeMessage(payload);
    });

    window.sslApi.onStatuses((nextStatuses) => {
      statuses = nextStatuses || {};
      updateConnectionStatusesInPlace();
    });

    window.sslApi.onObsStatus((nextObs) => {
      applyObsInfo(nextObs);
    });

    window.sslApi.onYouTubeAuthStatus((nextYtAuth) => {
      youtubeAuthStatus = nextYtAuth || { signedIn: false, channelTitle: '' };
      if (!els.panelConnections.classList.contains('hidden')) {
        renderConnectionsPanel();
      }
    });

    window.sslApi.onUpdateStatus((nextUpd) => {
      applyUpdateUi(nextUpd);
    });

    window.sslApi.onOverlayState((nextState) => {
      if (settings && settings.overlay) {
        settings.overlay.enabled = Boolean(nextState.enabled);
        settings.overlay.hoverDelayMs = nextState.hoverDelayMs;
      }
      applyOverlayUi(settings ? settings.overlay : nextState, nextState);
    });
  }

  init();
})();
