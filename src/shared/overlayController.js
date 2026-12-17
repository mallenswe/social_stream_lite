'use strict';

/**
 * Pure state machine managing Game Overlay (click-through) mode and
 * hover-to-wake timing. Running cursor hit-testing in the main process
 * ensures hover detection works even when a fullscreen/borderless game
 * holds OS focus while the Electron window ignores mouse events.
 */
class OverlayController {
  constructor(options = {}) {
    this.enabled = Boolean(options.enabled);
    this.hoverDelayMs = Number.isFinite(Number(options.hoverDelayMs))
      ? Math.max(0, Math.min(15000, Math.round(Number(options.hoverDelayMs))))
      : 3000;
    this.leaveGraceMs = Number.isFinite(Number(options.leaveGraceMs))
      ? Math.max(0, Math.round(Number(options.leaveGraceMs)))
      : 800;

    // 'disabled' | 'passthrough' | 'interactive'
    this.mode = this.enabled ? 'passthrough' : 'disabled';
    this.hoverStartedAt = null;
    this.leftAt = null;
    this.uiBusy = false; // true when a panel, menu, or reply input is focused
  }

  configure({ enabled, hoverDelayMs } = {}) {
    if (typeof hoverDelayMs !== 'undefined') {
      const n = Number(hoverDelayMs);
      if (Number.isFinite(n)) {
        this.hoverDelayMs = Math.max(0, Math.min(15000, Math.round(n)));
      }
    }
    if (typeof enabled === 'boolean' && enabled !== this.enabled) {
      this.enabled = enabled;
      this.hoverStartedAt = null;
      this.leftAt = null;
      // When user just enabled overlay mode (via UI button while cursor is inside),
      // start in 'interactive' so it fades out cleanly once cursor leaves the window,
      // unless UI is not busy and caller explicitly activates passthrough.
      this.mode = enabled ? 'interactive' : 'disabled';
    }
    return this.getState(0);
  }

  setImmediatePassthrough() {
    if (!this.enabled) return this.getState(0);
    this.mode = 'passthrough';
    this.hoverStartedAt = null;
    this.leftAt = null;
    return this.getState(0);
  }

  setUiBusy(busy) {
    this.uiBusy = Boolean(busy);
    if (this.uiBusy && this.enabled && this.mode === 'interactive') {
      this.leftAt = null;
    }
  }

  static isPointInBounds(point, bounds) {
    if (!point || !bounds) return false;
    return (
      point.x >= bounds.x &&
      point.x <= bounds.x + bounds.width &&
      point.y >= bounds.y &&
      point.y <= bounds.y + bounds.height
    );
  }

  tick(isInside, now = Date.now()) {
    if (!this.enabled) {
      this.mode = 'disabled';
      this.hoverStartedAt = null;
      this.leftAt = null;
      return this.getState(0);
    }

    if (this.mode === 'passthrough') {
      if (isInside) {
        if (this.hoverStartedAt === null) {
          this.hoverStartedAt = now;
        }
        const elapsed = Math.max(0, now - this.hoverStartedAt);
        if (elapsed >= this.hoverDelayMs) {
          this.mode = 'interactive';
          this.hoverStartedAt = null;
          this.leftAt = null;
          return this.getState(1);
        }
        const progress = this.hoverDelayMs > 0 ? Math.min(1, elapsed / this.hoverDelayMs) : 1;
        return this.getState(progress);
      }

      // Cursor moved away before reaching hoverDelayMs — cancel wake
      this.hoverStartedAt = null;
      return this.getState(0);
    }

    // mode === 'interactive'
    if (isInside || this.uiBusy) {
      this.leftAt = null;
      return this.getState(0);
    }

    if (this.leftAt === null) {
      this.leftAt = now;
      return this.getState(0);
    }

    if (now - this.leftAt >= this.leaveGraceMs) {
      this.mode = 'passthrough';
      this.leftAt = null;
      this.hoverStartedAt = null;
      return this.getState(0);
    }

    return this.getState(0);
  }

  getState(hoverProgress = 0) {
    const passthrough = this.enabled && this.mode === 'passthrough';
    return {
      enabled: this.enabled,
      mode: this.mode,
      passthrough,
      ignoreMouseEvents: passthrough,
      hoverDelayMs: this.hoverDelayMs,
      hoverProgress: passthrough ? Number(Math.max(0, Math.min(1, hoverProgress)).toFixed(3)) : 0
    };
  }
}

module.exports = { OverlayController };
