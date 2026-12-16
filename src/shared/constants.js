'use strict';

const PLATFORMS = Object.freeze({
  youtube: {
    id: 'youtube',
    label: 'YouTube',
    icon: 'assets/icons/youtube.png',
    loginUrl: 'https://accounts.google.com/ServiceLogin?service=youtube&continue=https%3A%2F%2Fwww.youtube.com%2F',
    placeholder: 'e.g. @UNSCODST or youtube.com/@UNSCODST'
  },
  kick: {
    id: 'kick',
    label: 'Kick',
    icon: 'assets/icons/kick.png',
    loginUrl: 'https://kick.com/',
    placeholder: 'e.g. unscodst or kick.com/unscodst'
  },
  x: {
    id: 'x',
    label: 'X',
    icon: 'assets/icons/x.png',
    loginUrl: 'https://x.com/i/flow/login',
    placeholder: 'e.g. @handle or x.com/handle/live'
  },
  twitch: {
    id: 'twitch',
    label: 'Twitch',
    icon: 'assets/icons/twitch.png',
    loginUrl: 'https://www.twitch.tv/login',
    placeholder: 'e.g. channelname or twitch.tv/channelname'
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
