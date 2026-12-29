import test from 'node:test';
import assert from 'node:assert/strict';
import {
  stickDirFromDelta, clampStickOffset, resolveDirection, resolveSteer,
  swipeDirFromDelta, SwipeController,
} from '../src/input.js';
import { Game } from '../src/engine.js';

test('stickDirFromDelta respects deadzone and maps all 8 directions', () => {
  assert.equal(stickDirFromDelta(0, 0, 12), null);
  assert.equal(stickDirFromDelta(8, 8, 12), null); // hypot ~11.31 < 12

  assert.equal(stickDirFromDelta(30, 0, 12), 0);    // E
  assert.equal(stickDirFromDelta(25, -25, 12), 1);  // NE
  assert.equal(stickDirFromDelta(0, -30, 12), 2);   // N
  assert.equal(stickDirFromDelta(-25, -25, 12), 3); // NW
  assert.equal(stickDirFromDelta(-30, 0, 12), 4);   // W
  assert.equal(stickDirFromDelta(-25, 25, 12), 5);  // SW
  assert.equal(stickDirFromDelta(0, 30, 12), 6);    // S
  assert.equal(stickDirFromDelta(25, 25, 12), 7);   // SE

  // Negative-angle wraparound slightly below E axis still maps to 0 (E).
  assert.equal(stickDirFromDelta(30, 2, 12), 0);
  // Slightly clockwise past SW/S/SE boundaries.
  assert.equal(stickDirFromDelta(-30, 2, 12), 4);
  assert.equal(stickDirFromDelta(-2, 30, 12), 6);
});

test('clampStickOffset leaves interior points unchanged and clamps outer points', () => {
  assert.deepEqual(clampStickOffset(10, -5, 40), { x: 10, y: -5 });
  assert.deepEqual(clampStickOffset(0, 0, 40), { x: 0, y: 0 });

  const clamped = clampStickOffset(60, 80, 50); // hypot = 100 -> scale 0.5
  assert.equal(clamped.x, 30);
  assert.equal(clamped.y, 40);
});

test('resolveDirection enforces touch > diag > cardinal precedence and cancelation', () => {
  const cardinals = new Set(['ArrowUp', 'ArrowRight']);
  const diag = new Set([5, 7]); // last = 7 (SE)

  assert.equal(resolveDirection({ touchDir: 3, diagHeld: diag, held: cardinals }), 3);
  assert.equal(resolveDirection({ touchDir: null, diagHeld: diag, held: cardinals }), 7);
  assert.equal(resolveDirection({ touchDir: null, diagHeld: new Set(), held: cardinals }), 1);

  // Opposing cardinal keys cancel out to null.
  assert.equal(resolveDirection({ held: new Set(['ArrowLeft', 'ArrowRight']) }), null);
  assert.equal(resolveDirection({ held: new Set(['ArrowUp', 'ArrowDown']) }), null);
  assert.equal(resolveDirection({}), null);
});

test('resolveSteer combines keyboard and active touch steer pointers', () => {
  assert.equal(resolveSteer({ keySteer: false, touchSteerCount: 0 }), false);
  assert.equal(resolveSteer({ keySteer: true, touchSteerCount: 0 }), true);
  assert.equal(resolveSteer({ keySteer: false, touchSteerCount: 1 }), true);
  assert.equal(resolveSteer({ keySteer: false, touchSteerCount: 2 }), true);
});

test('swipeDirFromDelta enforces threshold, strict cardinal bias, and all 8 directions', () => {
  assert.equal(swipeDirFromDelta(0, 0, 22), null);
  assert.equal(swipeDirFromDelta(15, 15, 22), null); // hypot ~21.21 < 22

  // Deliberate 8 directions at exact 0/45/90/... angles
  assert.equal(swipeDirFromDelta(40, 0), 0);    // E
  assert.equal(swipeDirFromDelta(30, -30), 1);  // NE
  assert.equal(swipeDirFromDelta(0, -40), 2);   // N
  assert.equal(swipeDirFromDelta(-30, -30), 3); // NW
  assert.equal(swipeDirFromDelta(-40, 0), 4);   // W
  assert.equal(swipeDirFromDelta(-30, 30), 5);  // SW
  assert.equal(swipeDirFromDelta(0, 40), 6);    // S
  assert.equal(swipeDirFromDelta(30, 30), 7);   // SE

  // 34 degrees off cardinal snaps cleanly to orthogonal (default cardinalHalfDeg = 36).
  const rad34 = (34 * Math.PI) / 180;
  assert.equal(swipeDirFromDelta(40 * Math.cos(rad34), -40 * Math.sin(rad34)), 0); // near E -> E
  assert.equal(swipeDirFromDelta(40 * Math.cos(rad34), 40 * Math.sin(rad34)), 0);  // near E below -> E
  assert.equal(swipeDirFromDelta(40 * Math.sin(rad34), -40 * Math.cos(rad34)), 2); // near N -> N
  assert.equal(swipeDirFromDelta(-40 * Math.cos(rad34), 40 * Math.sin(rad34)), 4); // near W -> W
  assert.equal(swipeDirFromDelta(40 * Math.sin(rad34), 40 * Math.cos(rad34)), 6);  // near S -> S

  // Deliberate 40 degrees (inside the +/-9 deg diagonal cone around 45/135/225/315) still hits diagonals.
  const rad40 = (40 * Math.PI) / 180;
  assert.equal(swipeDirFromDelta(40 * Math.cos(rad40), -40 * Math.sin(rad40)), 1); // NE
  assert.equal(swipeDirFromDelta(-40 * Math.cos(rad40), -40 * Math.sin(rad40)), 3); // NW
  assert.equal(swipeDirFromDelta(-40 * Math.cos(rad40), 40 * Math.sin(rad40)), 5);  // SW
  assert.equal(swipeDirFromDelta(40 * Math.cos(rad40), 40 * Math.sin(rad40)), 7);   // SE
});

test('SwipeController launches, turns, ignores 180 reversal while drawing, and clears on seal', () => {
  const g = new Game();
  g.startGame();
  g.qix = [];
  g.sparks = [];
  const sc = new SwipeController();

  const sync = () => g.setInput({ steer: sc.steer, dir: sc.dir });
  const step = () => { g.subStep(); sc.afterStep(g.player); sync(); };

  // Start on bottom wall (80, 97); swipe North to launch into drawing.
  assert.equal(sc.applySwipe(2, g.player), true);
  sync();
  for (let i = 0; i < 6; i++) step();
  assert.equal(g.player.mode, 'drawing');
  assert.equal(g.player.x, 80);
  assert.equal(g.player.y, 91);
  assert.equal(sc.dir, 2);
  assert.equal(sc.steer, true);

  // Swipe East while drawing: turns East and continues East with no extra swipes.
  assert.equal(sc.applySwipe(0, g.player), true);
  sync();
  for (let i = 0; i < 5; i++) step();
  assert.equal(g.player.mode, 'drawing');
  assert.equal(g.player.x, 85);
  assert.equal(g.player.y, 91);

  // Swiping West (180 opposite of East) while drawing is ignored.
  assert.equal(sc.applySwipe(4, g.player), false);
  assert.equal(sc.dir, 0);
  assert.equal(sc.steer, true);

  // Swipe South back to bottom wall: seals cut and clears latched swipe state.
  assert.equal(sc.applySwipe(6, g.player), true);
  sync();
  for (let i = 0; i < 10 && g.player.mode === 'drawing'; i++) step();
  assert.equal(g.player.mode, 'wall');
  assert.equal(sc.dir, null);
  assert.equal(sc.steer, false);
});

test('SwipeController clears on wall reversal and expires buffered wall swipe', () => {
  const g = new Game();
  g.startGame();
  g.qix = [];
  g.sparks = [];
  const sc = new SwipeController({ wallBufferSteps: 5 });

  // Place player on bottom wall heading East (dir 0) with hand 2.
  g.player.x = 80;
  g.player.y = 97;
  g.player.dir = 0;
  g.player.mode = 'wall';
  g.player.hand = 2;

  // Swipe opposite wall heading (West = 4): flips handedness and clears swipe.
  assert.equal(sc.applySwipe(4, g.player), true);
  g.setInput({ steer: sc.steer, dir: sc.dir });
  g.subStep();
  sc.afterStep(g.player);
  assert.equal(g.player.hand, 1);
  assert.equal(g.player.mode, 'wall');
  assert.equal(sc.dir, null);
  assert.equal(sc.steer, false);

  // Swipe South (into solid outer wall): expires after wallBufferSteps.
  assert.equal(sc.applySwipe(6, g.player), true);
  g.setInput({ steer: sc.steer, dir: sc.dir });
  for (let i = 0; i < 5; i++) {
    g.subStep();
    sc.afterStep(g.player);
    g.setInput({ steer: sc.steer, dir: sc.dir });
  }
  assert.equal(g.player.mode, 'wall');
  assert.equal(sc.dir, null);
  assert.equal(sc.steer, false);
});
