// Pure directional and steering helpers for keyboard + touch input. No DOM.

const DIR_MAP = {
  '1,0': 0,
  '1,-1': 1,
  '0,-1': 2,
  '-1,-1': 3,
  '-1,0': 4,
  '-1,1': 5,
  '0,1': 6,
  '1,1': 7,
};

// Map a stick displacement vector (screen coords: +x right, +y down) to 0..7
// matching constants.js (0=E, 1=NE, 2=N, 3=NW, 4=W, 5=SW, 6=S, 7=SE).
export function stickDirFromDelta(dx, dy, deadzone = 12) {
  if (Math.hypot(dx, dy) < deadzone) return null;
  return ((Math.round(Math.atan2(-dy, dx) / (Math.PI / 4)) % 8) + 8) % 8;
}

// Clamp a stick knob offset to stay within maxRadius pixels of center.
export function clampStickOffset(dx, dy, maxRadius) {
  const r = Math.hypot(dx, dy);
  if (r <= maxRadius || r === 0) return { x: dx, y: dy };
  const scale = maxRadius / r;
  return { x: dx * scale, y: dy * scale };
}

// Precedence: active touch stick > dedicated numpad diagonal > cardinal keys.
export function resolveDirection({ touchDir = null, diagHeld = null, held = null } = {}) {
  if (touchDir !== null) return touchDir;
  if (diagHeld && diagHeld.size > 0) {
    let last = null;
    for (const d of diagHeld) last = d;
    return last;
  }
  if (!held) return null;
  const dx = (held.has('ArrowRight') ? 1 : 0) - (held.has('ArrowLeft') ? 1 : 0);
  const dy = (held.has('ArrowDown') ? 1 : 0) - (held.has('ArrowUp') ? 1 : 0);
  if (dx === 0 && dy === 0) return null;
  return DIR_MAP[`${dx},${dy}`];
}

export function resolveSteer({ keySteer = false, touchSteerCount = 0 } = {}) {
  return Boolean(keySteer || touchSteerCount > 0);
}

// Quantize a swipe displacement vector into 0..7 with wide cardinal sectors
// (+/- cardinalHalfDeg around 0/90/180/270) so casual swipes stay orthogonal
// while deliberate ~45-degree swipes still hit diagonals.
export function swipeDirFromDelta(dx, dy, threshold = 22, cardinalHalfDeg = 36) {
  if (Math.hypot(dx, dy) < threshold) return null;
  const deg = (((Math.atan2(-dy, dx) * 180) / Math.PI) % 360 + 360) % 360;
  const h = cardinalHalfDeg;
  if (deg >= 360 - h || deg <= h) return 0; // E
  if (deg < 90 - h) return 1;               // NE
  if (deg <= 90 + h) return 2;              // N
  if (deg < 180 - h) return 3;              // NW
  if (deg <= 180 + h) return 4;             // W
  if (deg < 270 - h) return 5;              // SW
  if (deg <= 270 + h) return 6;             // S
  return 7;                                 // SE
}

// Maintains persistent directional swipe state across sub-steps.
// While drawing, direction/steer stay latched until another swipe or cut seal.
// On a wall, the swipe either launches a cut, reverses wall direction, or expires.
export class SwipeController {
  constructor({ wallBufferSteps = 12 } = {}) {
    this.wallBufferSteps = wallBufferSteps;
    this.dir = null;
    this.steer = false;
    this.wallBuffer = 0;
    this._prevMode = null;
    this._prevHand = null;
  }

  clear() {
    this.dir = null;
    this.steer = false;
    this.wallBuffer = 0;
    this._prevMode = null;
    this._prevHand = null;
  }

  applySwipe(dir, player) {
    if (dir === null) return false;
    // Ignore 180-degree reversal while drawing to avoid accidental stall/fuse death.
    if (player && player.mode === 'drawing' && dir === (player.entryDir + 4) % 8) {
      return false;
    }
    this.dir = dir;
    this.steer = true;
    if (!player || player.mode === 'wall') {
      this.wallBuffer = this.wallBufferSteps;
      this._prevMode = player?.mode ?? 'wall';
      this._prevHand = player?.hand ?? null;
    } else {
      this.wallBuffer = 0;
      this._prevMode = 'drawing';
      this._prevHand = player.hand;
    }
    return true;
  }

  afterStep(player) {
    if (!player) {
      this.clear();
      return;
    }
    if (this._prevMode === 'drawing' && player.mode === 'wall') {
      // Cut sealed: stop latching so player safely cruises on the wall.
      this.dir = null;
      this.steer = false;
      this.wallBuffer = 0;
    } else if (player.mode === 'wall' && this.dir !== null) {
      if (this._prevHand !== null && player.hand !== this._prevHand) {
        // Reversed wall heading: clear buffered swipe so we don't re-reverse.
        this.dir = null;
        this.steer = false;
        this.wallBuffer = 0;
      } else if (this.wallBuffer > 0) {
        this.wallBuffer--;
        if (this.wallBuffer === 0) {
          this.dir = null;
          this.steer = false;
        }
      }
    } else if (player.mode === 'drawing') {
      this.wallBuffer = 0;
    }
    this._prevMode = player.mode;
    this._prevHand = player.hand;
  }
}
