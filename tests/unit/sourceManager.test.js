'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { getCleanChromeUserAgent } = require('../../src/main/sourceManager');

test('getCleanChromeUserAgent strips Electron and app identifiers for Google/X compatibility', () => {
  const raw = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) social-stream-lite/1.0.0 Chrome/134.0.6998.88 Electron/35.2.0 Safari/537.36';
  const cleaned = getCleanChromeUserAgent(raw);
  assert.equal(cleaned.includes('Electron'), false);
  assert.equal(cleaned.includes('social-stream-lite'), false);
  assert.equal(cleaned.includes('Chrome/134.0.6998.88'), true);
});
