# Social Stream Lite

A lightweight, standalone Electron floating chat window that consolidates live chat from **YouTube**, **Kick**, **X**, and **Twitch** into one customizable window — with zero API setup and no bloat.

**[Download Latest Windows Release (v1.1.0)](https://github.com/mallenswe/social_stream_lite/releases/latest)**

---

## Setup Walkthrough Video

<p align="center">
  <img src="docs/media/setup-walkthrough.gif" alt="Social Stream Lite setup walkthrough" width="360" />
</p>

<p align="center">
  <a href="docs/media/setup-walkthrough.webm">Watch / download full-quality 25fps setup video (WebM)</a>
</p>

---

## Screenshots & How to Set It Up

### 1. Download & Launch
1. Download **`SocialStreamLite-1.1.0-Setup.exe`** (Windows installer) or **`SocialStreamLite-1.1.0-x64.zip`** (portable) from the [Releases page](https://github.com/mallenswe/social_stream_lite/releases/latest).
2. Run the installer (or unzip and launch `Social Stream Lite.exe`). Drag the floating window onto any monitor and resize it to fit your layout.

### 2. Connect Your Channels (Zero API Keys Required)
1. Click the **Connections** (link) icon in the top bar.
2. Enter **your own** channel handle or URL for any of the 4 supported platforms:
   - **YouTube:** `@yourchannel` or `https://www.youtube.com/@yourchannel`
   - **Kick:** `yourchannel` or `https://kick.com/yourchannel`
   - **X:** `@yourhandle` or `https://x.com/yourhandle/live`
   - **Twitch:** `yourchannel` or `https://www.twitch.tv/yourchannel`
3. Click **Sign In** once per platform to log in with your own account (saved locally in the app's private session so you can send replies and capture X/YouTube chat).
4. Click **Connect**. Green status dots appear in the title bar as each chat connects.

### 3. Read Consolidated Chat, Customize Appearance & Reply

| Connect Accounts & Channels | Consolidated Floating Chat |
| :---: | :---: |
| <img src="docs/media/01-connections-setup.png" alt="Connecting YouTube, Kick, X, and Twitch channels" width="320" /> | <img src="docs/media/02-consolidated-chat.png" alt="Consolidated bottom-anchored multistream chat" width="320" /> |
| **Background Color, Opacity & Border** | **Reply to One Platform or All** |
| <img src="docs/media/03-appearance-controls.png" alt="Appearance controls with opacity slider and border settings" width="320" /> | <img src="docs/media/04-reply-dropdown.png" alt="Icon-only platform reply dropdown with All option" width="320" /> |

- **Game Overlay (Click-Through) Mode:** Click the ghost icon in the top bar (or enable **Game overlay (click-through)** under Appearance) to fade out the header and reply input completely and let clicks pass straight through to your game. Hover over the window for your configured **Hover wake delay** (default `3000 ms`, adjustable via slider or exact `ms` input) to make the window interactable again.
- **Pin / Unpin:** Click the pin icon in the top bar to keep chat always on top over games or fullscreen borderless windows.
- **Notification Sound:** Toggle the speaker icon in the top bar to enable/disable the new-message beep (`assets/audio/tone.mp3`).
- **Appearance:** Click the palette icon to change the background color, adjust the **Opacity (alpha) slider (0–100%)**, toggle/style the chat border, or resize text.
- **Sending Replies:** Click the platform selector next to the bottom input to choose a single platform icon (**YouTube**, **Kick**, **X**, or **Twitch**) or **All** to send your reply to every connected chat at once.

### 4. Game Overlay (Click-Through) Mode Over Gameplay

<p align="center">
  <img src="docs/media/05-game-overlay-mode.png" alt="Game Overlay click-through mode with hidden header and reply input alongside hover-to-wake controls" width="680" />
</p>

---

## Features

- **4 platforms only:** YouTube, Kick, X, and Twitch — no extra sources, alerts, TTS, AI/bots, interactive games, or monetization bloat.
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
# Unpacked Windows app in dist/win-unpacked/Social Stream Lite.exe
npm run build:dir

# Windows Setup installer + portable .zip in dist/
npm run build:win
```

Building locally on your own Windows machine produces a clean executable with no internet Mark-of-the-Web warnings and zero PowerShell installer scripts. *(If distributing publicly to other users without Windows SmartScreen prompts, sign the built `.exe` with a trusted Windows Authenticode certificate.)*

## License

GPL-3.0-only (see [LICENSE](LICENSE)). The original upstream `steveseguin/social_stream` fork is preserved on the `backup` branch.
