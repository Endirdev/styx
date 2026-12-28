import test from 'node:test';
import assert from 'node:assert/strict';
import {
  stickDirFromDelta, clampStickOffset, resolveDirection, resolveSteer,
} from '../src/input.js';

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
