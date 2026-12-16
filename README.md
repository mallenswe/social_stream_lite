# Social Stream Lite

A lightweight, standalone Electron floating chat window that consolidates live chat from **YouTube**, **Kick**, **X**, and **Twitch** into a single customizable window — with zero API setup and no bloat.

## Features

- **4 platforms only:** YouTube, Kick, X, and Twitch (zero API keys or OAuth developer apps — sign in directly through a saved local Chromium session).
- **Floating frameless window:** No menu bar, draggable onto any monitor, remembers size and position.
- **Pin / Unpin:** Toggle always-on-top so chat floats over games or fullscreen borderless apps.
- **Appearance controls:** Background color picker, **alpha transparency slider (0–100%)**, customizable chat border (toggle, color, width), and font size.
- **Bottom-anchored feed:** New messages appear at the bottom showing `[Platform Icon] [Username]: [Message]`.
- **Notification sound toggle:** Built-in toggleable new-message beep (`assets/audio/tone.mp3`).
- **Multi-platform reply bar:** Icon-only platform selector dropdown next to the reply box, plus an **All** option to broadcast to every connected platform.

## Getting Started

```bash
npm install
npm start
```

### Connecting Channels

1. Click the **Connections** (link) icon in the top bar.
2. Enter your channel handle or URL (for example `https://kick.com/unscodst` or `https://www.youtube.com/@UNSCODST`).
3. Click **Sign In** once per platform to log into your account (needed to send replies, and for X live chat). Login sessions are stored locally on your machine.
4. Click **Connect**.

## Testing

```bash
# Run all unit tests
npm run test:unit

# Run Playwright Electron E2E tests (captures screenshots & videos in test-results/)
npm run test:e2e

# Run everything
npm test
```

## Building for Windows (Local, Clean, No PowerShell Scripts)

```bash
# Unpacked Windows app in dist/win-unpacked/Social Stream Lite.exe
npm run build:dir

# Windows Setup installer + portable .zip in dist/
npm run build:win
```

Building locally on your own Windows machine produces a clean executable without internet Mark-of-the-Web warnings. (If distributing publicly to other users without Windows SmartScreen prompts, sign the built `.exe` with a trusted Windows Authenticode certificate.)

## License

GPL-3.0-only (see [LICENSE](LICENSE)). The original upstream `steveseguin/social_stream` fork is preserved on the `backup` branch.
