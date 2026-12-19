<div align="center">
  <img src="assets/icons/app-icon.png" alt="GlassChat icon" width="96" />
  <h1>GlassChat</h1>
  <p><strong>Lightweight floating transparent multistream chat overlay &amp; OBS dock for YouTube, Kick, X, and Twitch — zero API setup, zero bloat.</strong></p>
  <p><a href="https://github.com/mallenswe/social_stream_lite/releases/latest"><strong>Download Latest Windows Release (v1.3.1)</strong></a></p>
</div>

---

## Setup Walkthrough Video

<p align="center">
  <img src="docs/media/setup-walkthrough.gif" alt="GlassChat setup walkthrough" width="360" />
</p>

<p align="center">
  <a href="docs/media/setup-walkthrough.webm">Watch / download full-quality 25fps setup video (WebM)</a>
</p>

---

## Screenshots & How to Set It Up

### 1. Download & Launch
1. Download **`GlassChat-1.3.1-Setup.exe`** (Windows installer) or **`GlassChat-1.3.1-x64.zip`** (portable) from the [Releases page](https://github.com/mallenswe/social_stream_lite/releases/latest).
2. Run the installer (or unzip and launch `GlassChat.exe`). Drag the floating window onto any monitor and resize it to fit your layout.

### 2. Connect Your Channels (Zero API Keys Required)
1. Click the **Connections** (link) icon in the top bar.
2. Enter **your own** channel handle or URL for any of the 4 supported platforms:
   - **YouTube:** `@yourchannel` or `https://www.youtube.com/@yourchannel`
   - **Kick:** `yourchannel` or `https://kick.com/yourchannel`
   - **X:** `@yourhandle` or `https://x.com/yourhandle/live`
   - **Twitch:** `yourchannel` or `https://www.twitch.tv/yourchannel`
3. For **Kick, X, and Twitch**, click **Sign In** once per platform to log in with your own account (saved locally). For **YouTube**, reading public live chat works without sign-in; to send replies to YouTube, click **Google OAuth** to sign in safely through your real system browser (RFC 8252 PKCE OAuth 2.0).
4. Click **Connect**. Your channel handles and connections save automatically across restarts.

### 3. Read Consolidated Chat, Customize Appearance & Reply

| Connect Accounts & Channels | Consolidated Floating Chat |
| :---: | :---: |
| <img src="docs/media/01-connections-setup.png" alt="Connecting YouTube, Kick, X, and Twitch channels" width="320" /> | <img src="docs/media/02-consolidated-chat.png" alt="Consolidated bottom-anchored multistream chat" width="320" /> |
| **Background Color, Opacity & Border** | **Reply to One Platform or All** |
| <img src="docs/media/03-appearance-controls.png" alt="Appearance controls with opacity slider and border settings" width="320" /> | <img src="docs/media/04-reply-dropdown.png" alt="Icon-only platform reply dropdown with All option" width="320" /> |

- **Game Overlay (Click-Through) Mode:** Click the ghost icon in the top bar (or enable **Game overlay (click-through)** under Appearance) to vanish the header and reply input completely and let clicks pass straight through to your game. Hover over the window for your configured **Hover wake delay** (default `3000 ms`, adjustable via slider or exact `ms` input) to make the window interactable again.
- **Pin / Unpin:** Click the pin icon in the top bar to keep chat always on top over games or fullscreen borderless windows.
- **Notification Sound:** Toggle the speaker icon in the top bar to enable/disable the new-message beep (`assets/audio/tone.mp3`).
- **Appearance:** Click the palette icon to change the background color, adjust the **Opacity (alpha) slider (0–100%)**, toggle/style the chat border, or resize text.
- **Sending Replies:** Click the platform selector next to the bottom input to choose a single platform icon (**YouTube**, **Kick**, **X**, or **Twitch**) or **All** to send your reply to every connected chat at once.

### 4. Add Chat to Your OBS Stream & OBS Studio Dock (100% Local)

Click the **OBS** (monitor) icon in the top bar to copy your local URLs — no cloud relays, session IDs, or external servers required:

| Game Overlay (Click-Through) Over Gameplay | Built-In OBS Overlay & Dock URLs |
| :---: | :---: |
| <img src="docs/media/05-game-overlay-mode.png" alt="Game Overlay click-through mode with hidden header and reply input" width="420" /> | <img src="docs/media/06-obs-panel.png" alt="GlassChat OBS Browser Source and Custom Browser Dock panel" width="290" /> |

- **Show chat on your stream (OBS Browser Source):** Copy `http://127.0.0.1:17890/obs` → in OBS go to **Sources → + → Browser**, paste the URL, and set dimensions (e.g. `400 × 600`). Click **Send Test** in GlassChat to verify it appears immediately.
- **Dock interactive chat inside OBS Studio:** Copy `http://127.0.0.1:17890/dock` → in OBS go to **Docks → Custom Browser Docks**, name it `GlassChat`, and paste the URL.

---

## Features

- **4 platforms only:** YouTube, Kick, X, and Twitch — no extra sources, alerts, TTS, AI/bots, interactive games, or monetization bloat.
- **Auto-Updates from GitHub:** Click the download icon in the top bar to check for updates, download and install new releases directly from GitHub (`electron-updater`), or toggle automatic background updates on/off.
- **Built-in local OBS Overlay & Dock:** Instant `127.0.0.1` Browser Source (`/obs`) and interactive OBS Dock (`/dock`) with zero cloud dependencies.
- **True Click-Through Game Overlay:** Vanishes header & reply bar and passes mouse clicks through to your game, waking smoothly after hovering for your configured delay.
- **Frameless transparent window:** No OS menu bar, draggable across monitors, remembers size, position, and settings locally.
- **Bottom-anchored chat:** New messages appear at the bottom showing `[Platform Icon] [Username]: [Message]`, with auto-scroll unless you scroll up.
- **Clean local login sessions:** No third-party OAuth servers or API keys needed.

---

## Development & Building from Source

```bash
npm install
npm start
```

### Tests

```bash
# Run all unit tests
npm run test:unit

# One-time setup for Playwright video recording
npm run setup:e2e

# Run Playwright Electron E2E tests (generates screenshots & videos in test-results/)
npm run test:e2e

# Run everything
npm test
```

### Building for Windows

```bash
# Unpacked Windows app in dist/win-unpacked/GlassChat.exe
npm run build:dir

# Windows Setup installer + portable .zip in dist/
npm run build:win
```

Building locally on your own Windows machine produces a clean executable with no internet Mark-of-the-Web warnings and zero PowerShell installer scripts. *(If distributing publicly to other users without Windows SmartScreen prompts, sign the built `.exe` with a trusted Windows Authenticode certificate.)*

## License

GPL-3.0-only (see [LICENSE](LICENSE)). The original upstream `steveseguin/social_stream` fork is preserved on the `backup` branch.
