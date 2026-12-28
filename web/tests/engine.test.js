import test from 'node:test';
import assert from 'node:assert/strict';
import {
  Game, DEATH_QIX_TRAIL, DEATH_PLAYER, DEATH_SPARK,
  sin100, cos100, bresenhamLine,
} from '../src/engine.js';
import {
  GRID_W, C, INTERIOR_CELLS, MULTIPLIERS, QIX_RING_SIZE, QIX_SEGMENT_COLORS,
} from '../src/constants.js';

// Deterministic LCG so Styx behaviour is reproducible.
function makeRng(seed = 42) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

function newGame(seed = 42) {
  const g = new Game({ rng: makeRng(seed) });
  g.startGame();
  return g;
}

test('trig lookup and Bresenham line match original tables', () => {
  assert.equal(sin100(0), 0);
  assert.equal(sin100(90), 100);
  assert.equal(sin100(180), 0);
  assert.equal(sin100(270), -100);
  assert.equal(cos100(0), 100);
  assert.equal(cos100(90), 0);
  assert.equal(cos100(180), -100);
  const line = bresenhamLine(10, 10, 14, 10);
  assert.equal(line.length, 5);
  assert.deepEqual(line[0], [10, 10]);
  assert.deepEqual(line[4], [14, 10]);
});

test('startGame initialises board, player and enemies', () => {
  const g = newGame();
  assert.equal(g.state, 'playing');
  assert.equal(g.lives, 3);
  assert.equal(g.level, 1);
  assert.equal(g.score, 0);
  assert.equal(g.percentTenths, 0);
  assert.equal(g.grid[9 * GRID_W + 1], C.LIGHT_GRAY);   // outer frame
  assert.equal(g.grid[10 * GRID_W + 2], C.LIGHT_GRAY);  // inner frame
  assert.equal(g.grid[11 * GRID_W + 3], C.BLACK);       // interior
  assert.deepEqual([g.player.x, g.player.y], [80, 97]);
  assert.equal(g.player.mode, 'wall');
  assert.equal(g.qix.length, 1);    // level < 3
  assert.equal(g.sparks.length, 1); // level < 2
  assert.equal(g.qix[0].ring.length, QIX_RING_SIZE);
  assert.equal(g.qixActiveSegments(g.qix[0]).length, 1);
});

test('level 2 has 2 sparks, level 3 has 2 Styx', () => {
  const g = newGame();
  g.level = 2; g._initLevel();
  assert.equal(g.sparks.length, 2);
  assert.equal(g.qix.length, 1);
  g.level = 3; g._initLevel();
  assert.equal(g.qix.length, 2);
  assert.equal(g.sparks.length, 2);
});

test('wall-following rides colour-7 border walls and reverses without Shift', () => {
  const g = newGame();
  g.setInput({ steer: false, dir: null });
  const seen = new Set();
  for (let i = 0; i < 200; i++) {
    g._playerStep();
    assert.equal(g.grid[g.player.y * GRID_W + g.player.x], C.LIGHT_GRAY,
      `player left wall at ${g.player.x},${g.player.y}`);
    seen.add(`${g.player.x},${g.player.y}`);
  }
  assert.ok(seen.size > 150, `player should traverse the border, visited ${seen.size} cells`);

  // Reverse direction while on the wall without holding Shift (0x121d0).
  const dirBefore = g.player.dir;
  const handBefore = g.player.hand;
  g.setInput({ steer: false, dir: (dirBefore + 4) % 8 });
  g._playerStep();
  assert.notEqual(g.player.hand, handBefore, 'opposite key should flip handedness without Shift');
  assert.equal(g.player.mode, 'wall');
});

test('steering off the wall starts a cut; 1-cell glance restores trail', () => {
  const g = newGame();
  // Player starts on bottom inner wall (80, 97); steer North into interior (80, 96).
  g.player.x = 80; g.player.y = 97; g.player.dir = 0; g.player.mode = 'wall';
  g.setInput({ steer: true, dir: 2 });
  g._playerStep();
  assert.equal(g.player.mode, 'drawing');
  assert.deepEqual([g.player.x, g.player.y], [80, 96]);
  assert.equal(g.grid[96 * GRID_W + 80], C.WHITE);

  // Drive into the top frame with a 1-point cut -> glance off the wall.
  g.player.x = 80; g.player.y = 11; g.player.dir = 2; g.player.entryDir = 2;
  g.player.cut = [[80, 11]];
  g.grid[11 * GRID_W + 80] = C.WHITE;
  g.setInput({ steer: true, dir: 2 });
  g._playerStep(); // next cell (80,10) is frame -> glance off
  assert.equal(g.player.mode, 'wall');
  assert.deepEqual([g.player.x, g.player.y], [80, 10]);
  assert.equal(g.grid[11 * GRID_W + 80], C.BLACK, 'glance restores trail cells');
});

test('crossing own white trail while drawing blocks rather than closing cut', () => {
  const g = newGame();
  g.qix = [];
  g.sparks = [];
  g.player.mode = 'drawing';
  g.player.x = 50; g.player.y = 50; g.player.dir = 0; g.player.entryDir = 0;
  g.player.cut = [[49, 50], [50, 50]];
  g.grid[50 * GRID_W + 49] = C.WHITE;
  g.grid[50 * GRID_W + 50] = C.WHITE;
  g.grid[50 * GRID_W + 51] = C.WHITE; // own trail ahead
  g.setInput({ steer: true, dir: 0 });
  g._playerStep();
  assert.equal(g.player.mode, 'drawing', 'hitting own trail must not close the cut');
  assert.deepEqual([g.player.x, g.player.y], [50, 50], 'player stays put');
  assert.ok(g.player.straightTimer > 0, 'stall timer increases when blocked by own trail');
});

test('closing a rectangular cut captures the enclosed region and increments captureCount', () => {
  const g = newGame();
  const cut = [];
  for (let x = 50; x <= 60; x++) cut.push([x, 50]);
  for (let y = 51; y <= 60; y++) cut.push([60, y]);
  for (let x = 59; x >= 50; x--) cut.push([x, 60]);
  for (let y = 59; y >= 51; y--) cut.push([50, y]);
  for (const [x, y] of cut) g.grid[y * GRID_W + x] = C.WHITE;
  g.player.mode = 'drawing';
  g.player.x = 50; g.player.y = 51;
  g.player.cut = cut;
  g._closeCut();
  assert.equal(g.grid[55 * GRID_W + 55], C.BLUE, 'centre captured in multiplier colour');
  assert.equal(g.grid[50 * GRID_W + 50], C.LIGHT_GRAY, 'trail became wall');
  assert.equal(g.grid[30 * GRID_W + 80], C.BLACK, 'Styx side stays empty');
  assert.ok(g.percentTenths > 0);
  assert.ok(g.score > 0);
  assert.equal(g.captureCount, 1);
  let captured = 0;
  for (let y = 11; y <= 96; y++) for (let x = 3; x <= 156; x++) {
    const v = g.grid[y * GRID_W + x];
    if (v === 1 || v === 2 || v === 4) captured++;
  }
  assert.equal(g.percentTenths, Math.floor((captured / INTERIOR_CELLS) * 1000));
});

test('capturing over 80% completes the level and awards 1000 pts per whole % over 80%', () => {
  const g = newGame();
  const x0 = 3, x1 = 131, y0 = 11, y1 = 96;
  const cut = [];
  for (let x = x0; x <= x1; x++) cut.push([x, y0]);
  for (let y = y0 + 1; y <= y1; y++) cut.push([x1, y]);
  for (let x = x1 - 1; x >= x0; x--) cut.push([x, y1]);
  for (let y = y1 - 1; y > y0; y--) cut.push([x0, y]);
  for (const [x, y] of cut) g.grid[y * GRID_W + x] = C.WHITE;
  g.qix[0].x = 140; g.qix[0].y = 50; // Styx outside the cut
  g.player.mode = 'drawing';
  g.player.cut = cut;
  g._closeCut();
  assert.ok(g.percentTenths > 799, `percent ${g.percentTenths}`);
  assert.equal(g.state, 'levelComplete');
  const expectedBonus = Math.max(0, Math.floor(g.percentTenths / 10) - 80) * 1000;
  assert.equal(g.lastLevelBonus, expectedBonus, 'bonus uses 80% (0x50) threshold, not 50%');
  assert.equal(g.score, g.percentTenths * 1 + expectedBonus);
});

test('stalling without steering while drawing kills the player (fuse timer)', () => {
  const g = newGame();
  g.qix = [];
  g.sparks = [];
  g.player.mode = 'drawing';
  g.player.x = 80; g.player.y = 40; g.player.dir = 6; g.player.entryDir = 6;
  g.player.cut = [[80, 40]];
  g.setInput({ steer: false, dir: null });
  for (let i = 0; i < 30 && g.state === 'playing'; i++) g._playerStep();
  assert.equal(g.state, 'dying');
  assert.equal(g.deathCode, DEATH_PLAYER);
});

test('active spark within 3 cells kills the player, while spawning spark waits for safe distance', () => {
  const g = newGame();
  g.player.x = 80; g.player.y = 97; g.player.mode = 'wall';
  g.sparks[0] = {
    x: 82, y: 97, dir: 0, hand: 1, trail: [], maxLen: 1, parity: 1, stuck: 0, spawning: true,
  };
  g._sparkUpdate(0);
  assert.equal(g.state, 'playing', 'spawning spark waits when within 21 cells of player');
  assert.equal(g.sparks[0].spawning, true);

  g.sparks[0].spawning = false;
  g._sparkUpdate(0);
  assert.equal(g.state, 'dying');
  assert.equal(g.deathCode, DEATH_SPARK);
});

test('Styx builds a colourful 8-segment dynamic ribbon and moves across the arena', () => {
  const g = newGame(123);
  const q = g.qix[0];
  const startX = q.x, startY = q.y;
  const seenColors = new Set();
  const seenLengths = new Set();

  for (let i = 0; i < 40; i++) {
    g._qixUpdate(q);
    for (const seg of g.qixActiveSegments(q)) {
      seenColors.add(seg.color);
      const len = bresenhamLine(seg.x0, seg.y0, seg.x1, seg.y1).length;
      seenLengths.add(len);
      assert.ok(len <= 35, `Styx bar should fit dynamically (~10-33 cells), got ${len}`);
    }
  }

  assert.equal(g.qixActiveSegments(q).length, QIX_RING_SIZE, 'ring buffer fills to 8 active segments');
  assert.ok(seenColors.size >= 2, `Styx ribbon should shift across multiple CGA colours, saw ${seenColors.size}`);
  for (const c of seenColors) assert.ok(QIX_SEGMENT_COLORS.includes(c));
  assert.ok(seenLengths.size >= 2, 'Styx bar length should dynamically expand/contract');
  assert.ok(Math.hypot(q.x - startX, q.y - startY) > 5, 'Styx should sweep across the arena');
});

test('Styx touching white trail kills player with DEATH_QIX_TRAIL', () => {
  const g = newGame(99);
  const q = g.qix[0];
  // Place a horizontal white trail directly across the Styx spawn path.
  for (let x = 40; x <= 120; x++) g.grid[q.y * GRID_W + x] = C.WHITE;
  q.vx = 0; q.vy = 0; q.barAngle = 0; q.angularVel = 0; q.sizeDivisor = 5;
  g.player.mode = 'drawing';
  g.player.x = 40; g.player.y = q.y;
  g._qixUpdate(q);
  assert.equal(g.state, 'dying');
  assert.equal(g.deathCode, DEATH_QIX_TRAIL);
});

test('Styx contacting drawing player sprite kills player, but wall player is safe', () => {
  const g = newGame(11);
  const q = g.qix[0];
  q.ring[0] = { x0: 75, y0: 50, x1: 85, y1: 50, color: C.CYAN, active: true };
  assert.equal(g._qixTouchesPlayer(80, 50), true);
  assert.equal(g._qixTouchesPlayer(80, 70), false);

  // Drawing player overlapping active Styx segment dies.
  g.player.mode = 'drawing';
  g.player.x = 80; g.player.y = 50; g.player.dir = 0; g.player.entryDir = 0;
  g.setInput({ steer: true, dir: 0 });
  g._playerDrawStep();
  assert.equal(g.state, 'dying');
  assert.equal(g.deathCode, DEATH_PLAYER);
});

test('multiplier cycles x1 (18) -> x5 (12) -> x10 (8) -> x1', () => {
  const g = newGame();
  assert.equal(g.multiplierIndex, 0);
  for (let i = 0; i < 18; i++) g._multiplierTick();
  assert.equal(g.multiplierIndex, 1);
  assert.equal(g.multiplier.mult, MULTIPLIERS[1].mult);
  for (let i = 0; i < 12; i++) g._multiplierTick();
  assert.equal(g.multiplierIndex, 2);
  for (let i = 0; i < 8; i++) g._multiplierTick();
  assert.equal(g.multiplierIndex, 0);
});

test('death decrements lives and respawns on the wall', () => {
  const g = newGame();
  g.player.lastSafe = { x: 40, y: 97, dir: 0 };
  g._die(DEATH_PLAYER);
  assert.equal(g.state, 'dying');
  for (let i = 0; i < 25 && g.state !== 'playing'; i++) g.step();
  assert.equal(g.state, 'playing');
  assert.equal(g.lives, 2);
  assert.deepEqual([g.player.x, g.player.y], [40, 97]);
  assert.equal(g.player.mode, 'wall');
});

test('full simulation via step() and subStep() runs cleanly without crashing', () => {
  const g1 = newGame(7);
  for (let i = 0; i < 400; i++) {
    g1.setInput({ steer: i % 3 === 0, dir: (i * 3) % 8 });
    g1.step();
    assert.ok(['playing', 'dying', 'levelComplete', 'gameOver'].includes(g1.state));
  }

  const g2 = newGame(7);
  for (let i = 0; i < 2000; i++) {
    g2.setInput({ steer: i % 5 === 0, dir: (i * 3) % 8 });
    g2.subStep();
    assert.ok(['playing', 'dying', 'levelComplete', 'gameOver'].includes(g2.state));
  }
});
