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
