'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { OverlayController } = require('../../src/shared/overlayController');

test('OverlayController stays disabled and interactive when off', () => {
  const ctrl = new OverlayController({ enabled: false, hoverDelayMs: 3000 });
  const s = ctrl.tick(false, 1000);
  assert.equal(s.enabled, false);
  assert.equal(s.passthrough, false);
  assert.equal(s.ignoreMouseEvents, false);
  assert.equal(s.mode, 'disabled');
});

test('OverlayController fades into passthrough after cursor leaves and ignores short hovers', () => {
  const ctrl = new OverlayController({ enabled: false, hoverDelayMs: 3000, leaveGraceMs: 800 });

  // Turning enabled on starts in interactive until cursor leaves window
  let s = ctrl.configure({ enabled: true });
  assert.equal(s.mode, 'interactive');
  assert.equal(s.ignoreMouseEvents, false);

  // Cursor leaves at t=1000 -> still interactive during grace period
  s = ctrl.tick(false, 1000);
  assert.equal(s.mode, 'interactive');
  s = ctrl.tick(false, 1799);
  assert.equal(s.mode, 'interactive');

  // After leaveGraceMs -> enters passthrough (click-through)
  s = ctrl.tick(false, 1800);
  assert.equal(s.mode, 'passthrough');
  assert.equal(s.passthrough, true);
  assert.equal(s.ignoreMouseEvents, true);

  // Brief hover (1500ms < 3000ms) updates progress but stays passthrough
  s = ctrl.tick(true, 2000);
  assert.equal(s.passthrough, true);
  assert.equal(s.hoverProgress, 0);

  s = ctrl.tick(true, 3500);
  assert.equal(s.passthrough, true);
  assert.equal(s.hoverProgress, 0.5);

  // Moving cursor away cancels hover timer cleanly
  s = ctrl.tick(false, 3600);
  assert.equal(s.passthrough, true);
  assert.equal(s.hoverProgress, 0);
});

test('OverlayController wakes window after hovering for full hoverDelayMs and stays awake while UI busy', () => {
  const ctrl = new OverlayController({ enabled: true, hoverDelayMs: 3000, leaveGraceMs: 800 });
  assert.equal(ctrl.getState().passthrough, true);

  // Hover starts at t=10000
  let s = ctrl.tick(true, 10000);
  assert.equal(s.passthrough, true);

  // At t=12999 (2999ms) still passthrough
  s = ctrl.tick(true, 12999);
  assert.equal(s.passthrough, true);

  // At t=13000 (3000ms) wakes into interactive mode!
  s = ctrl.tick(true, 13000);
  assert.equal(s.mode, 'interactive');
  assert.equal(s.passthrough, false);
  assert.equal(s.ignoreMouseEvents, false);

  // While UI panel/reply box is busy, leaving cursor does not return to passthrough
  ctrl.setUiBusy(true);
  s = ctrl.tick(false, 14000);
  s = ctrl.tick(false, 20000);
  assert.equal(s.mode, 'interactive');

  // Once UI is no longer busy and cursor is outside for leaveGraceMs, returns to passthrough
  ctrl.setUiBusy(false);
  s = ctrl.tick(false, 21000);
  assert.equal(s.mode, 'interactive');
  s = ctrl.tick(false, 21800);
  assert.equal(s.mode, 'passthrough');
  assert.equal(s.ignoreMouseEvents, true);
});

test('OverlayController respects custom hoverDelayMs and hit-tests bounds accurately', () => {
  const ctrl = new OverlayController({ enabled: true, hoverDelayMs: 500 });
  ctrl.tick(true, 100);
  const s = ctrl.tick(true, 600);
  assert.equal(s.mode, 'interactive');

  const bounds = { x: 100, y: 200, width: 400, height: 600 };
  assert.equal(OverlayController.isPointInBounds({ x: 250, y: 400 }, bounds), true);
  assert.equal(OverlayController.isPointInBounds({ x: 99, y: 400 }, bounds), false);
  assert.equal(OverlayController.isPointInBounds({ x: 501, y: 400 }, bounds), false);
});
