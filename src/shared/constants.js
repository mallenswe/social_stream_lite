'use strict';

const PLATFORMS = Object.freeze({
  youtube: {
    id: 'youtube',
    label: 'YouTube',
    icon: 'assets/icons/youtube.png',
    loginUrl: 'https://accounts.google.com/ServiceLogin?service=youtube&continue=https%3A%2F%2Fwww.youtube.com%2F',
    placeholder: 'e.g. @yourchannel or youtube.com/@yourchannel'
  },
  kick: {
    id: 'kick',
    label: 'Kick',
    icon: 'assets/icons/kick.png',
    loginUrl: 'https://kick.com/',
    placeholder: 'e.g. yourchannel or kick.com/yourchannel'
  },
  x: {
    id: 'x',
    label: 'X',
    icon: 'assets/icons/x.png',
    loginUrl: 'https://x.com/i/flow/login',
    placeholder: 'e.g. @yourhandle or x.com/yourhandle/live'
  },
  twitch: {
    id: 'twitch',
    label: 'Twitch',
    icon: 'assets/icons/twitch.png',
    loginUrl: 'https://www.twitch.tv/login',
    placeholder: 'e.g. yourchannel or twitch.tv/yourchannel'
  }
});

const PLATFORM_ORDER = Object.freeze(['youtube', 'kick', 'x', 'twitch']);

const DEFAULT_SETTINGS = Object.freeze({
  pinned: true,
  soundEnabled: true,
  replyTarget: 'all',
  appearance: Object.freeze({
    bgColor: '#12141a',
    bgAlpha: 0.85,
    borderEnabled: true,
    borderColor: '#3a4152',
    borderWidth: 1,
    fontSize: 14
  }),
  overlay: Object.freeze({
    enabled: false,
    hoverDelayMs: 3000
  }),
  obs: Object.freeze({
    port: 17890
  }),
  updates: Object.freeze({
    autoUpdate: true
  }),
  youtubeOAuth: Object.freeze({
    clientId: '',
    clientSecret: ''
  }),
  windowBounds: Object.freeze({
    x: null,
    y: null,
    width: 400,
    height: 620
  }),
  channels: Object.freeze({
    youtube: Object.freeze({ enabled: false, input: '' }),
    kick: Object.freeze({ enabled: false, input: '' }),
    x: Object.freeze({ enabled: false, input: '' }),
    twitch: Object.freeze({ enabled: false, input: '' })
  })
});

const MAX_MESSAGES = 300;

module.exports = {
  PLATFORMS,
  PLATFORM_ORDER,
  DEFAULT_SETTINGS,
  MAX_MESSAGES
};
