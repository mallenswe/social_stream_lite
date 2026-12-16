'use strict';

function cleanInput(raw) {
  return typeof raw === 'string' ? raw.trim() : '';
}

function tryParseUrl(value) {
  try {
    return new URL(value);
  } catch {
    try {
      if (/^[a-z0-9.-]+\.[a-z]{2,}(\/|$)/i.test(value)) {
        return new URL(`https://${value}`);
      }
    } catch {
      return null;
    }
    return null;
  }
}

function resolveYouTubeUrl(raw) {
  const input = cleanInput(raw);
  if (!input) return null;

  const parsed = tryParseUrl(input);
  if (parsed) {
    const host = parsed.hostname.toLowerCase();
    // Allow local test server URLs (http://127.0.0.1 or localhost)
    if (host === '127.0.0.1' || host === 'localhost') {
      return parsed.toString();
    }
    if (host === 'youtu.be') {
      const videoId = parsed.pathname.replace(/^\/+/, '').split('/')[0];
      if (videoId) {
        return `https://www.youtube.com/live_chat?is_popout=1&v=${encodeURIComponent(videoId)}`;
      }
    }
    if (host.includes('youtube.com')) {
      const path = parsed.pathname.replace(/\/+$/, '');
      if (path === '/live_chat' && parsed.searchParams.get('v')) {
        return `https://www.youtube.com/live_chat?is_popout=1&v=${encodeURIComponent(parsed.searchParams.get('v'))}`;
      }
      if (path === '/watch' && parsed.searchParams.get('v')) {
        return `https://www.youtube.com/live_chat?is_popout=1&v=${encodeURIComponent(parsed.searchParams.get('v'))}`;
      }
      const liveMatch = path.match(/^\/live\/([^/]+)$/);
      if (liveMatch) {
        return `https://www.youtube.com/live_chat?is_popout=1&v=${encodeURIComponent(liveMatch[1])}`;
      }
      const handleMatch = path.match(/^\/(@[^/]+)(\/live)?$/i);
      if (handleMatch) {
        return `https://www.youtube.com/${handleMatch[1]}/live`;
      }
      const channelMatch = path.match(/^\/channel\/([^/]+)(\/live)?$/i);
      if (channelMatch) {
        return `https://www.youtube.com/channel/${channelMatch[1]}/live`;
      }
      return parsed.toString();
    }
    return null;
  }

  // Bare 11-char video ID vs @handle or channel name
  if (/^@[A-Za-z0-9._-]+$/.test(input)) {
    return `https://www.youtube.com/${input}/live`;
  }
  if (/^UC[A-Za-z0-9_-]{20,}$/.test(input)) {
    return `https://www.youtube.com/channel/${input}/live`;
  }
  if (/^[A-Za-z0-9_-]{11}$/.test(input) && !/^[A-Za-z]+$/.test(input)) {
    return `https://www.youtube.com/live_chat?is_popout=1&v=${encodeURIComponent(input)}`;
  }
  const handle = input.replace(/^@+/, '');
  if (/^[A-Za-z0-9._-]+$/.test(handle)) {
    return `https://www.youtube.com/@${handle}/live`;
  }
  return null;
}

function resolveKickUrl(raw) {
  const input = cleanInput(raw);
  if (!input) return null;

  const parsed = tryParseUrl(input);
  if (parsed) {
    const host = parsed.hostname.toLowerCase();
    if (host === '127.0.0.1' || host === 'localhost') {
      return parsed.toString();
    }
    if (host.includes('kick.com')) {
      const parts = parsed.pathname.split('/').filter(Boolean);
      if (parts[0] === 'popout' && parts[1]) {
        return `https://kick.com/popout/${encodeURIComponent(parts[1].toLowerCase())}/chat`;
      }
      if (parts[0]) {
        return `https://kick.com/popout/${encodeURIComponent(parts[0].toLowerCase())}/chat`;
      }
    }
    return null;
  }

  const slug = input.replace(/^@+/, '').toLowerCase();
  if (/^[a-z0-9_-]+$/.test(slug)) {
    return `https://kick.com/popout/${encodeURIComponent(slug)}/chat`;
  }
  return null;
}

function resolveTwitchUrl(raw) {
  const input = cleanInput(raw);
  if (!input) return null;

  const parsed = tryParseUrl(input);
  if (parsed) {
    const host = parsed.hostname.toLowerCase();
    if (host === '127.0.0.1' || host === 'localhost') {
      return parsed.toString();
    }
    if (host.includes('twitch.tv')) {
      const parts = parsed.pathname.split('/').filter(Boolean);
      if (parts[0] === 'popout' && parts[1]) {
        return `https://www.twitch.tv/popout/${encodeURIComponent(parts[1].toLowerCase())}/chat?popout=`;
      }
      if (parts[0] === 'embed' && parts[1]) {
        return `https://www.twitch.tv/popout/${encodeURIComponent(parts[1].toLowerCase())}/chat?popout=`;
      }
      if (parts[0]) {
        return `https://www.twitch.tv/popout/${encodeURIComponent(parts[0].toLowerCase())}/chat?popout=`;
      }
    }
    return null;
  }

  const channel = input.replace(/^@+/, '').toLowerCase();
  if (/^[a-z0-9_]+$/.test(channel)) {
    return `https://www.twitch.tv/popout/${encodeURIComponent(channel)}/chat?popout=`;
  }
  return null;
}

function resolveXUrl(raw) {
  const input = cleanInput(raw);
  if (!input) return null;

  const parsed = tryParseUrl(input);
  if (parsed) {
    const host = parsed.hostname.toLowerCase();
    if (host === '127.0.0.1' || host === 'localhost') {
      return parsed.toString();
    }
    if (host === 'x.com' || host.endsWith('.x.com') || host === 'twitter.com' || host.endsWith('.twitter.com')) {
      const path = parsed.pathname.replace(/\/+$/, '');
      if (path.startsWith('/i/broadcasts/')) {
        return `https://x.com${path}`;
      }
      const parts = path.split('/').filter(Boolean);
      if (parts[0] && !['i', 'home', 'explore', 'messages', 'notifications', 'settings'].includes(parts[0].toLowerCase())) {
        const sub = parts[1] && ['live', 'chat', 'livechat'].includes(parts[1].toLowerCase())
          ? parts[1].toLowerCase()
          : 'live';
        return `https://x.com/${encodeURIComponent(parts[0])}/${sub}`;
      }
    }
    return null;
  }

  const handle = input.replace(/^@+/, '');
  if (/^[A-Za-z0-9_]{1,30}$/.test(handle)) {
    return `https://x.com/${encodeURIComponent(handle)}/live`;
  }
  return null;
}

function resolvePlatformUrl(platform, raw) {
  switch (platform) {
    case 'youtube':
      return resolveYouTubeUrl(raw);
    case 'kick':
      return resolveKickUrl(raw);
    case 'twitch':
      return resolveTwitchUrl(raw);
    case 'x':
      return resolveXUrl(raw);
    default:
      return null;
  }
}

module.exports = {
  resolvePlatformUrl,
  resolveYouTubeUrl,
  resolveKickUrl,
  resolveTwitchUrl,
  resolveXUrl
};
