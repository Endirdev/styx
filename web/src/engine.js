// Pure game logic for the Styx web port. No DOM. Addresses in comments refer
// to the decompilation (decomp/ghidra_final/functions/*.c).
import {
  GRID_W, GRID_H, INTERIOR, INTERIOR_CELLS, C, FILL_COLORS,
  QIX_SEGMENT_COLORS, QIX_RING_SIZE, QIX_INITIAL_COLOR, QIX_INITIAL_DIVISOR,
  QIX_SHRINK_LIMIT, SIN_TABLE, DX, DY, MAX_LIVES, MAX_LEVEL,
  LEVEL_COMPLETE_TENTHS, BONUS_THRESHOLD_PCT, MULTIPLIERS,
  MAX_CUT_LENGTH, STRAIGHT_DEATH_LIMIT, SPARK_TRAIL_LENGTH,
  SPARK_SPAWN_SAFE_DIST, SUB_STEPS_PER_TICK, START_POS, QIX_SPAWN,
  PLAYER_SPRITE_OFFSETS,
} from './constants.js';

export const DEATH_QIX_TRAIL = 1; // Qix bar touched your trail
export const DEATH_SPARK = 2;     // spark touched you
export const DEATH_PLAYER = 3;    // player-side fatal (stall/fuse, Qix contact while drawing, ...)

// Exact 10-degree sine/cosine lookup from 0x102c1 / 0x102e7 / 0x10367..0x103d8 (scaled by 100).
export function sin100(deg) {
  const a = ((Math.trunc(deg) % 360) + 360) % 360;
  const quad = Math.floor(a / 90);
  let sign = 1;
  let rel = a;
  if (quad === 1) { sign = 1; rel = 180 - a; }
  else if (quad === 2) { sign = -1; rel = a - 180; }
  else if (quad === 3) { sign = -1; rel = 360 - a; }
  const idx = Math.min(9, Math.floor(rel / 10));
  return (sign * SIN_TABLE[idx]) || 0;
}

export function cos100(deg) {
  return sin100(deg + 90);
}

// Exact Bresenham line rasterizer from 0x10b49.asm.
export function bresenhamLine(x0, y0, x1, y1) {
  let dx = x1 - x0;
  let dy = y1 - y0;
  let sx1 = 1, sy1 = 0, sx2 = 0, sy2 = 1;
  if (dx < 0) { sx1 = -1; dx = -dx; }
  if (dy < 0) { sy2 = -1; dy = -dy; }
  if (dx < dy) {
    const tmp = dx; dx = dy; dy = tmp;
    sx2 = sx1; sx1 = 0;
    sy1 = sy2; sy2 = 0;
  }
  let err = dx >> 1;
  let x = x0, y = y0;
  const cells = [[x, y]];
  for (let i = 1; i <= dx; i++) {
    x += sx1;
    y += sy1;
    err += dy;
    if (err > dx) {
      err -= dx;
      x += sx2;
      y += sy2;
    }
    cells.push([x, y]);
  }
  return cells;
}

// Exact micro-schedule for one main-loop iteration from 0x1556a.c (5P, 3Q, 4S, 1M).
const SUB_SCHEDULE = [
  { qix: true, spark: true, mult: false },
  { qix: true, spark: true, mult: false },
  { qix: false, spark: true, mult: false },
  { qix: true, spark: false, mult: false },
  { qix: false, spark: true, mult: true },
];

export class Game {
  constructor({ rng = Math.random } = {}) {
    this.rng = rng;
    this.state = 'title'; // title | playing | dying | levelComplete | gameOver | initials | paused
    this.prevState = 'title';
    this.score = 0;
    this.lives = MAX_LIVES;
    this.level = 1;
    this.percentTenths = 0; // 0..1000
    this.lastLevelBonus = 0;
    this.captureCount = 0;
    this.scoreSubmitted = false;
    this.deathCode = 0;
    this.deathPos = null;
    this.stateTimer = 0;
    this.stateTimerMax = 0;
    this._subIndex = 0;
    this._subTimerTick = 0;
    this.multiplierIndex = 0;
    this.multiplierTimer = MULTIPLIERS[0].ticks;
    this.grid = new Uint8Array(GRID_W * GRID_H);
    this.player = null;
    this.qix = [];
    this.sparks = [];
    this.input = { steer: false, dir: null }; // dir: 0..7 or null
    this._handFlip = false;
    this._resetBoard();
  }

  // Inclusive random integer 0..maxInclusive, matching FUN_1000_0227(maxInclusive).
  _randInt(maxInclusive) {
    return Math.min(maxInclusive, Math.floor(this.rng() * (maxInclusive + 1)));
  }

  // ---------- board setup ----------

  _resetBoard() {
    this.grid.fill(C.BLACK);
    // Two-cell frame: outer (1,9)-(158,98) and inner (2,10)-(157,97) in colour 7.
    this._rect(1, 9, 158, 98, C.LIGHT_GRAY);
    this._rect(2, 10, 157, 97, C.LIGHT_GRAY);
  }

  _rect(x0, y0, x1, y1, color) {
    for (let x = x0; x <= x1; x++) { this.grid[y0 * GRID_W + x] = color; this.grid[y1 * GRID_W + x] = color; }
    for (let y = y0; y <= y1; y++) { this.grid[y * GRID_W + x0] = color; this.grid[y * GRID_W + x1] = color; }
  }

  _cell(x, y) {
    if (x < 0 || y < 0 || x >= GRID_W || y >= GRID_H) return C.LIGHT_GRAY; // outside = wall
    return this.grid[y * GRID_W + x];
  }

  _isSolid(x, y) {
    const v = this._cell(x, y);
    return v === C.LIGHT_GRAY || FILL_COLORS.has(v);
  }

  // ---------- lifecycle ----------

  startGame() {
    this.score = 0;
    this.lives = MAX_LIVES;
    this.level = 1;
    this.lastLevelBonus = 0;
    this.captureCount = 0;
    this.scoreSubmitted = false;
    this._initLevel();
    this.state = 'playing';
  }

  _initLevel() {
    this._resetBoard();
    this.percentTenths = 0;
    this.lastLevelBonus = 0;
    this.deathCode = 0;
    this.deathPos = null;
    this._subIndex = 0;
    this._subTimerTick = 0;
    this.multiplierIndex = 0;
    this.multiplierTimer = MULTIPLIERS[0].ticks;
    this._handFlip = false;
    this.qix = [];
    const qixCount = this.level < 3 ? 1 : 2;
    for (let i = 0; i < qixCount; i++) this.qix.push(this._makeQix(qixCount));
    this.player = {
      x: START_POS.x, y: START_POS.y, dir: START_POS.dir,
      mode: 'wall', hand: 2, // handedness 1 or 2
      lastSafe: { x: START_POS.x, y: START_POS.y, dir: START_POS.dir },
      cut: [], straightTimer: 0, entryDir: START_POS.dir,
      wallSnap: false, handProbe: null,
    };
    this.sparks = [];
    const sparkCount = this.level < 2 ? 1 : 2;
    for (let i = 0; i < sparkCount; i++) this.sparks.push(this._makeSpark(i));
  }

  _nextLevel() {
    this.level = Math.min(MAX_LEVEL, this.level + 1);
    this._initLevel();
    this.state = 'playing';
  }

  _makeQix(totalCount = 1) {
    // 0x11227: spawn at (80, 30), barAngle=0, sizeDivisor=10, color=9 (LIGHT_BLUE), 8-slot ring.
    const ring = Array.from({ length: QIX_RING_SIZE }, () => ({
      x0: QIX_SPAWN.x, y0: QIX_SPAWN.y,
      x1: QIX_SPAWN.x, y1: QIX_SPAWN.y,
      color: QIX_INITIAL_COLOR,
      active: false,
    }));
    const q = {
      x: QIX_SPAWN.x, y: QIX_SPAWN.y,
      moveAngle: 0, barAngle: 0, angularVel: 0,
      vx: 0, vy: 0,
      sizeDivisor: QIX_INITIAL_DIVISOR,
      targetSizeDivisor: QIX_INITIAL_DIVISOR,
      color: QIX_INITIAL_COLOR,
      ring,
      ringIdx: 0,
    };
    this._reinitQix(q, totalCount);
    // Seed slot 0 so the Styx is immediately visible before the first tick.
    const halfDx = Math.trunc(Math.trunc(cos100(q.barAngle) / q.sizeDivisor) / 2);
    const halfDy = Math.trunc(Math.trunc(sin100(q.barAngle) / q.sizeDivisor) / 2);
    q.ring[0] = {
      x0: q.x - halfDx, y0: q.y - halfDy,
      x1: q.x + halfDx, y1: q.y + halfDy,
      color: q.color,
      active: true,
    };
    q.ringIdx = 1;
    return q;
  }

  // 0x117ae: choose new movement angle, target bar size divisor, velocity, and spin rate.
  _reinitQix(q, totalCount = this.qix.length || 1) {
    q.moveAngle = this._randInt(0x59) * 4; // 0..356 step 4
    q.targetSizeDivisor = this._randInt(3) + 3; // 3..6
    if (totalCount === 2) q.targetSizeDivisor += 5; // 8..11 when two Styx are active
    const lvl = Math.min(this.level, 5);
    const dxDiv = 25 - this._randInt(lvl + 12);
    const dyDiv = 25 - this._randInt(lvl + 10);
    q.vx = Math.trunc(cos100(q.moveAngle) / Math.max(1, dxDiv));
    q.vy = Math.trunc(sin100(q.moveAngle) / Math.max(1, dyDiv));
    let omega = this._randInt(15) + 5; // 5..20 deg per update
    if (this._randInt(1) !== 0) omega = -omega;
    q.angularVel = omega;
  }

  // 0x11def: scan left (spark 0) or right (spark 1) from Qix[0] onto a colour-7 wall.
  _makeSpark(index) {
    const cx = this.qix[0] ? Math.round(this.qix[0].x) : QIX_SPAWN.x;
    const cy = this.qix[0] ? Math.round(this.qix[0].y) : QIX_SPAWN.y;
    let x = cx;
    const step = index === 0 ? -1 : 1;
    while (x >= 0 && x < GRID_W && this._cell(x, cy) !== C.LIGHT_GRAY) {
      x += step;
    }
    if (x < 0 || x >= GRID_W) x = index === 0 ? 2 : 157;
    return {
      x, y: cy,
      dir: index === 0 ? 2 : 6,
      hand: index === 0 ? 1 : 2,
      trail: [],
      maxLen: 1,
      parity: 1,
      stuck: 0,
      spawning: true, // waits until player is >= 21 cells away (0x11e72)
    };
  }

  _respawnSpark(index) {
    this.sparks[index] = this._makeSpark(index);
  }

  // ---------- input ----------

  setInput({ steer = this.input.steer, dir = this.input.dir } = {}) {
    this.input.steer = steer;
    this.input.dir = dir;
  }

  pauseToggle() {
    if (this.state === 'playing') { this.prevState = this.state; this.state = 'paused'; }
    else if (this.state === 'paused') this.state = this.prevState;
  }

  // ---------- main iteration & smooth sub-stepping ----------

  // Advance by 1/5 of a main-loop iteration (exact interleaved schedule from 0x1556a).
  subStep() {
    if (this.state === 'dying' || this.state === 'levelComplete') {
      this._subTimerTick++;
      if (this._subTimerTick >= SUB_STEPS_PER_TICK) {
        this._subTimerTick = 0;
        if (--this.stateTimer <= 0) {
          if (this.state === 'dying') this._finishDeath();
          else this._nextLevel();
        }
      }
      return;
    }
    if (this.state !== 'playing') return;

    const slot = SUB_SCHEDULE[this._subIndex];
    this._subIndex = (this._subIndex + 1) % SUB_STEPS_PER_TICK;

    this._playerStep();
    if (this.state !== 'playing') return;

    if (slot.qix) {
      for (const q of [...this.qix]) {
        if (this.state !== 'playing') return;
        this._qixUpdate(q);
      }
    }
    if (this.state !== 'playing') return;

    if (slot.spark) {
      const sparkMult = this.level > 2 && this.qix.length === 1 ? 2 : 1;
      for (let m = 0; m < sparkMult && this.state === 'playing'; m++) {
        for (let s = 0; s < this.sparks.length && this.state === 'playing'; s++) {
          this._sparkUpdate(s);
        }
      }
    }
    if (this.state !== 'playing') return;

    if (slot.mult) this._multiplierTick();
  }

  // Advance one complete main-loop iteration (5 player, 3 Qix, 4 spark, 1 multiplier).
  step() {
    if (this.state === 'dying') {
      this._subTimerTick = 0;
      if (--this.stateTimer <= 0) this._finishDeath();
      return;
    }
    if (this.state === 'levelComplete') {
      this._subTimerTick = 0;
      if (--this.stateTimer <= 0) this._nextLevel();
      return;
    }
    if (this.state !== 'playing') return;

    for (let i = 0; i < SUB_STEPS_PER_TICK && this.state === 'playing'; i++) {
      this.subStep();
    }
  }

  _multiplierTick() {
    if (--this.multiplierTimer <= 0) {
      this.multiplierIndex = (this.multiplierIndex + 1) % MULTIPLIERS.length;
      this.multiplierTimer = MULTIPLIERS[this.multiplierIndex].ticks;
    }
  }

  get multiplier() { return MULTIPLIERS[this.multiplierIndex]; }

  _die(code) {
    if (this.state !== 'playing') return;
    this.deathCode = code;
    this.deathPos = this.player ? { x: this.player.x, y: this.player.y } : null;
    this.state = 'dying';
    this.stateTimer = 16;
    this.stateTimerMax = 16;
    this._subTimerTick = 0;
    // Clear the exposed trail; sparks respawn (original death handling, 0x1556a lines 89-93).
    for (const [x, y] of this.player.cut) this.grid[y * GRID_W + x] = C.BLACK;
    this.player.cut = [];
    for (let i = 0; i < this.sparks.length; i++) this._respawnSpark(i);
  }

  _finishDeath() {
    this.lives--;
    if (this.lives <= 0) {
      this.lives = 0;
      this.state = 'gameOver'; // main.js decides initials prompt
      return;
    }
    this.player = {
      x: this.player.lastSafe.x, y: this.player.lastSafe.y,
      dir: this.player.lastSafe.dir ?? this.player.dir,
      mode: 'wall', hand: this.player.hand,
      lastSafe: { ...this.player.lastSafe },
      cut: [], straightTimer: 0, entryDir: this.player.lastSafe.dir ?? this.player.dir,
      wallSnap: false, handProbe: null,
    };
    this.deathPos = null;
    this.state = 'playing';
  }

  // ---------- player ----------

  // Exact 2-phase boundary walker from 0x1235f (player) & 0x11bab (sparks).
  // Walks strictly ON colour-7 wall cells bordering the empty (C.BLACK) interior.
  _wallFollow(ent) {
    const sweep = ent.hand === 2 ? -1 : 1;
    let d = (ent.dir - sweep * 3 + 8) % 8;

    // Phase 1: sweep until an open (C.BLACK) neighbour is found.
    let foundOpen = false;
    for (let i = 0; i < 8; i++) {
      const nx = ent.x + DX[d], ny = ent.y + DY[d];
      if (this._cell(nx, ny) === C.BLACK) {
        foundOpen = true;
        break;
      }
      d = (d + sweep + 8) % 8;
    }
    if (!foundOpen) return null;

    // Phase 2: sweep past open neighbours to the first wall (C.LIGHT_GRAY) cell.
    for (let i = 0; i < 8; i++) {
      const nx = ent.x + DX[d], ny = ent.y + DY[d];
      if (this._cell(nx, ny) === C.LIGHT_GRAY) {
        return { x: nx, y: ny, dir: d };
      }
      d = (d + sweep + 8) % 8;
    }
    return null;
  }

  _playerStep() {
    const p = this.player;
    if (p.mode === 'wall') {
      const req = this.input.dir;
      if (req !== null) {
        // Reversing direction while on the wall toggles handedness even without Shift (0x121d0).
        if (req === (p.dir + 4) % 8) {
          p.hand = p.hand === 1 ? 2 : 1;
        }
        if (this.input.steer) {
          // Record hand-side probe point (0x121d0 lines 40-67) to orient handedness after sealing.
          const sideDir = p.hand === 2 ? (p.dir + 1) % 8 : (p.dir + 7) % 8;
          p.handProbe = {
            x: p.x + DX[sideDir] + DX[p.dir],
            y: p.y + DY[sideDir] + DY[p.dir],
          };
          const nx = p.x + DX[req], ny = p.y + DY[req];
          if (this._cell(nx, ny) === C.BLACK) {
            p.lastSafe = { x: p.x, y: p.y, dir: p.dir };
            p.mode = 'drawing';
            p.entryDir = req;
            p.dir = req;
            p.cut = [];
            p.straightTimer = 0;
            p.wallSnap = false;
            // Fall through directly into drawing step, matching 0x121d0 lines 89-94.
            this._playerDrawStep();
            return;
          }
        }
      }
      const next = this._wallFollow(p);
      if (next) {
        p.x = next.x; p.y = next.y; p.dir = next.dir;
        p.lastSafe = { x: next.x, y: next.y, dir: next.dir };
      }
      return;
    }

    this._playerDrawStep();
  }

  // Drawing mode (0x124be).
  _playerDrawStep() {
    const p = this.player;
    let req = (this.input.steer && this.input.dir !== null) ? this.input.dir : null;

    // Filter illegal turns relative to entryDir (0x124be lines 41-68):
    // 180-degree reversal is rejected; +-135-degree hairpins clamp to +-90 degrees.
    if (req !== null) {
      if (req === (p.entryDir + 4) % 8) {
        req = null;
      } else if (req === (p.entryDir + 3) % 8) {
        req = (p.entryDir + 2) % 8;
      } else if (req === (p.entryDir + 5) % 8) {
        req = (p.entryDir + 6) % 8;
      }
    }

    const moveDir = (!p.wallSnap && req !== null) ? req : p.dir;

    if (req === null && !p.wallSnap) {
      // Stalled in mid-air without steering: fuse timer ticks up (0x124be line 75 / 0x12868).
      p.straightTimer += 5;
    } else {
      const nx = p.x + DX[moveDir], ny = p.y + DY[moveDir];
      const v = this._cell(nx, ny);

      if (v === C.WHITE && !p.wallSnap) {
        // Blocked by own trail: revert and charge stall timer (0x124be lines 151-157).
        p.straightTimer += 5;
      } else if (v === C.LIGHT_GRAY || FILL_COLORS.has(v)) {
        // Touched wall/boundary: seal or glance off.
        p.dir = moveDir;
        p.wallSnap = false;
        if (p.cut.length < 2) {
          // Glance off the wall: stay on the wall cell we hit (0x124be lines 180-189).
          p.x = nx; p.y = ny;
          this._closeCut();
        } else {
          // Keep player on the last trail cell, which _closeCut turns into a wall (0x124be lines 191-197).
          this._closeCut();
        }
        return;
      } else if (v === C.BLACK) {
        p.x = nx; p.y = ny;
        p.dir = moveDir;
        p.entryDir = moveDir;
        this.grid[ny * GRID_W + nx] = C.WHITE;
        p.cut.push([nx, ny]);
        if (p.straightTimer > 0) p.straightTimer--;
        if (p.cut.length > MAX_CUT_LENGTH) { this._die(DEATH_PLAYER); return; }
        // Auto-snap onto an immediately adjacent wall ahead (1 cell in moveDir).
        const ax = nx + DX[moveDir], ay = ny + DY[moveDir];
        if (this._cell(ax, ay) === C.LIGHT_GRAY) {
          p.wallSnap = true;
        }
      }
    }

    if (p.straightTimer > STRAIGHT_DEATH_LIMIT) {
      this._die(DEATH_PLAYER);
      return;
    }
    // While drawing, contact between any active Styx segment and the player sprite is fatal (0x124be line 208).
    if (this._qixTouchesPlayer(p.x, p.y)) {
      this._die(DEATH_PLAYER);
    }
  }

  _closeCut() {
    const p = this.player;
    if (p.cut.length < 2) {
      // Glance off the wall: restore trail cells, alternate handedness every 2nd glance (0x124be lines 180-189).
      for (const [x, y] of p.cut) this.grid[y * GRID_W + x] = C.BLACK;
      this._handFlip = !this._handFlip;
      if (!this._handFlip) p.hand = p.hand === 1 ? 2 : 1;
      p.cut = [];
      p.mode = 'wall';
      p.straightTimer = 0;
      p.wallSnap = false;
      return;
    }
    this._handFlip = false;
    // Trail becomes solid wall (0x12efe lines 23-25).
    for (const [x, y] of p.cut) this.grid[y * GRID_W + x] = C.LIGHT_GRAY;
    p.cut = [];
    p.mode = 'wall';
    p.straightTimer = 0;
    p.wallSnap = false;
    p.lastSafe = { x: p.x, y: p.y, dir: p.dir };

    const marker = this.multiplier.color;
    // Mark every empty interior cell with the marker colour (0x10640)...
    for (let y = INTERIOR.y0; y <= INTERIOR.y1; y++) {
      for (let x = INTERIOR.x0; x <= INTERIOR.x1; x++) {
        if (this.grid[y * GRID_W + x] === C.BLACK) this.grid[y * GRID_W + x] = marker;
      }
    }
    // ...then flood-fill from the primary Styx centre back to black (0x13089).
    const start = this._findMarkerStart();
    if (start) this._floodToBlack(start.x, start.y, marker);

    // A second Styx trapped on a non-empty cell is removed (0x118bf).
    if (this.qix.length === 2 && this._cell(Math.round(this.qix[1].x), Math.round(this.qix[1].y)) !== C.BLACK) {
      this.qix.pop();
    }
    // Clear any stale Styx ribbon segments that now overlap newly filled/walled territory (0x118ec).
    this._pruneQixRings();

    // Re-orient handedness if the departure probe cell is still open (0x124be lines 198-201).
    if (p.handProbe) {
      const pv = this._cell(p.handProbe.x, p.handProbe.y);
      if (pv === C.BLACK) p.hand = p.hand === 1 ? 2 : 1;
      p.handProbe = null;
    }

    let captured = 0;
    for (let y = INTERIOR.y0; y <= INTERIOR.y1; y++) {
      for (let x = INTERIOR.x0; x <= INTERIOR.x1; x++) {
        if (FILL_COLORS.has(this.grid[y * GRID_W + x])) captured++;
      }
    }
    const newPct = Math.floor((captured / INTERIOR_CELLS) * 1000);
    const delta = newPct - this.percentTenths;
    if (delta > 0) {
      const next = this.score + delta * this.multiplier.mult;
      this.score = next > 0xFFFFFFFF ? 0 : next;
      this.captureCount++;
    }
    this.percentTenths = newPct;
    if (newPct > LEVEL_COMPLETE_TENTHS) {
      // Level bonus (0x13bd3): 1000 points per whole percent over 80% (0x50).
      const bonus = Math.max(0, Math.floor(this.percentTenths / 10) - BONUS_THRESHOLD_PCT) * 1000;
      this.lastLevelBonus = bonus;
      this.score += bonus;
      this.state = 'levelComplete';
      this.stateTimer = 24;
      this.stateTimerMax = 24;
      this._subTimerTick = 0;
    }
  }

  _findMarkerStart() {
    const q = this.qix[0];
    if (!q) return null;
    const cx = Math.round(q.x), cy = Math.round(q.y);
    const marker = this.multiplier.color;
    for (let r = 0; r <= 6; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const x = cx + dx, y = cy + dy;
          if (x < INTERIOR.x0 || x > INTERIOR.x1 || y < INTERIOR.y0 || y > INTERIOR.y1) continue;
          if (this.grid[y * GRID_W + x] === marker) return { x, y };
        }
      }
    }
    return null;
  }

  _floodToBlack(sx, sy, marker) {
    const stack = [[sx, sy]];
    const seen = new Uint8Array(GRID_W * GRID_H);
    seen[sy * GRID_W + sx] = 1;
    while (stack.length) {
      const [x, y] = stack.pop();
      if (this.grid[y * GRID_W + x] !== marker) continue;
      this.grid[y * GRID_W + x] = C.BLACK;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= GRID_W || ny >= GRID_H) continue;
        if (!seen[ny * GRID_W + nx] && this.grid[ny * GRID_W + nx] === marker) {
          seen[ny * GRID_W + nx] = 1;
          stack.push([nx, ny]);
        }
      }
    }
  }

  // ---------- Qix / Styx (0x11391) ----------

  _qixSegmentCells(seg) {
    return bresenhamLine(seg.x0, seg.y0, seg.x1, seg.y1);
  }

  // Returns active segments of a Styx ordered oldest -> newest for rendering.
  qixActiveSegments(q) {
    const out = [];
    for (let i = 0; i < QIX_RING_SIZE; i++) {
      const seg = q.ring[(q.ringIdx + i) % QIX_RING_SIZE];
      if (seg && seg.active) out.push(seg);
    }
    return out;
  }

  _pruneQixRings() {
    for (const q of this.qix) {
      for (const seg of q.ring) {
        if (!seg.active) continue;
        for (const [cx, cy] of bresenhamLine(seg.x0, seg.y0, seg.x1, seg.y1)) {
          if (this._cell(cx, cy) !== C.BLACK) {
            seg.active = false;
            break;
          }
        }
      }
    }
  }

  _cellHitsPlayerSprite(cx, cy, px, py) {
    const dx = Math.abs(cx - px), dy = Math.abs(cy - py);
    return dx <= 2 && dy <= 2 && !(dx === 2 && dy === 2);
  }

  _qixTouchesPlayer(px, py) {
    for (const q of this.qix) {
      for (const seg of q.ring) {
        if (!seg.active) continue;
        // Fast bounding-box reject before rasterizing.
        if (Math.max(seg.x0, seg.x1) < px - 2 || Math.min(seg.x0, seg.x1) > px + 2 ||
            Math.max(seg.y0, seg.y1) < py - 2 || Math.min(seg.y0, seg.y1) > py + 2) {
          continue;
        }
        for (const [cx, cy] of bresenhamLine(seg.x0, seg.y0, seg.x1, seg.y1)) {
          if (this._cellHitsPlayerSprite(cx, cy, px, py)) return true;
        }
      }
    }
    return false;
  }

  _isSparkCell(cx, cy) {
    for (const s of this.sparks) {
      if (s.spawning) continue;
      if (s.x === cx && s.y === cy) return true;
      for (const t of s.trail) {
        if (t.x === cx && t.y === cy) return true;
      }
    }
    return false;
  }

  _qixUpdate(q) {
    for (let attempt = 0; attempt < 3; attempt++) {
      // Randomly change direction/spin/size (0x11391 lines 31-35).
      if (this._randInt(this.level + 30) > 28) {
        this._reinitQix(q);
      }
      q.barAngle = ((q.barAngle + q.angularVel) % 360 + 360) % 360;

      const halfDx = Math.trunc(Math.trunc(cos100(q.barAngle) / q.sizeDivisor) / 2);
      const halfDy = Math.trunc(Math.trunc(sin100(q.barAngle) / q.sizeDivisor) / 2);

      const savedX = q.x, savedY = q.y;
      q.x += q.vx;
      q.y += q.vy;

      const x0 = q.x - halfDx, y0 = q.y - halfDy;
      const x1 = q.x + halfDx, y1 = q.y + halfDy;

      let invalid = q.x <= 2 || q.x >= 157 || q.y <= 10 || q.y >= 97;
      let hitTrail = false;
      let hitDrawingPlayer = false;

      if (!invalid) {
        const cells = bresenhamLine(x0, y0, x1, y1);
        for (const [cx, cy] of cells) {
          if (cx < INTERIOR.x0 || cx > INTERIOR.x1 || cy < INTERIOR.y0 || cy > INTERIOR.y1) {
            invalid = true; break;
          }
          const v = this._cell(cx, cy);
          if (v === C.WHITE) {
            hitTrail = true;
          } else if (v === C.LIGHT_GRAY || FILL_COLORS.has(v)) {
            invalid = true; break;
          } else if (this._isSparkCell(cx, cy)) {
            invalid = true; break;
          } else if (this.player && this._cellHitsPlayerSprite(cx, cy, this.player.x, this.player.y)) {
            if (this.player.mode === 'drawing') {
              hitDrawingPlayer = true;
            } else {
              // Player on the wall bounces the Styx away (bit 12 in 0x7996).
              invalid = true; break;
            }
          }
        }
      }

      if (invalid) {
        q.x = savedX;
        q.y = savedY;
        this._reinitQix(q);
        // Double divisor to halve bar length when colliding with walls (0x11391 lines 128-130).
        if (q.sizeDivisor < QIX_SHRINK_LIMIT) q.sizeDivisor *= 2;
        continue;
      }

      // Valid move: write into 8-slot ring buffer (replacing oldest segment) and advance index.
      q.ring[q.ringIdx] = { x0, y0, x1, y1, color: q.color, active: true };
      q.ringIdx = (q.ringIdx + 1) % QIX_RING_SIZE;
      if (q.ringIdx === 0) {
        q.color = QIX_SEGMENT_COLORS[this._randInt(QIX_SEGMENT_COLORS.length - 1)];
      }

      // Ease sizeDivisor back toward targetSizeDivisor (0x11391 lines 102-112).
      if (q.sizeDivisor > 10) q.sizeDivisor = 10;
      if (q.sizeDivisor > q.targetSizeDivisor) q.sizeDivisor--;
      if (q.sizeDivisor < q.targetSizeDivisor) q.sizeDivisor++;

      if (hitTrail) this._die(DEATH_QIX_TRAIL);
      else if (hitDrawingPlayer) this._die(DEATH_PLAYER);
      return;
    }
  }

  // ---------- sparks (0x11bab / 0x11e72 / 0x11f6f) ----------

  _sparkUpdate(index) {
    const s = this.sparks[index];
    const p = this.player;

    // Wait until player is safely away before materializing (0x11e72).
    if (s.spawning) {
      if (p && Math.abs(s.x - p.x) < SPARK_SPAWN_SAFE_DIST && Math.abs(s.y - p.y) < SPARK_SPAWN_SAFE_DIST) {
        return;
      }
      s.spawning = false;
      s.trail = [{ x: s.x, y: s.y, dash: false }];
      s.maxLen = 1;
      s.parity = 1;
      return;
    }

    const next = this._wallFollow(s);
    if (!next) {
      if (++s.stuck > 40) this._respawnSpark(index);
      return;
    }
    s.stuck = 0;
    s.x = next.x; s.y = next.y; s.dir = next.dir;

    // Stochastic spark length growth up to 60 cells (0x11bab lines 86-102).
    const r = this._randInt(this.level);
    let grow = true;
    if (r < 4) {
      grow = s.maxLen <= 7;
    } else {
      const r2 = this._randInt(Math.max(0, 12 - this.level));
      if (r2 !== 1 || s.maxLen > 57) grow = s.maxLen <= 7;
    }
    if (grow && s.maxLen < SPARK_TRAIL_LENGTH) s.maxLen++;

    s.trail.push({ x: s.x, y: s.y, dash: s.parity !== 0 });
    s.parity = s.parity ? 0 : 1;
    while (s.trail.length > s.maxLen) s.trail.shift();

    // Kill: within 3 cells of the player, or touching the player's white trail (0x11bab lines 107-110).
    if (p && Math.abs(s.x - p.x) < 3 && Math.abs(s.y - p.y) < 3) {
      this._die(DEATH_SPARK);
      return;
    }
    if (this._cell(s.x, s.y) === C.WHITE) {
      this._die(DEATH_SPARK);
    }
  }

  // ---------- helpers for rendering / audio ----------

  // Manhattan distance to primary Styx, matching 0x11391 lines 115-117.
  get qixDistance() {
    if (!this.player || !this.qix.length) return 1;
    const dist = Math.abs(this.qix[0].x - this.player.x) + Math.abs(this.qix[0].y - this.player.y);
    return Math.min(1, dist / 200);
  }
}

export { PLAYER_SPRITE_OFFSETS };
