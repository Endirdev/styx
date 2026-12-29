import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../src/engine.js';
import { drawGame } from '../src/render.js';
import { C, PALETTE } from '../src/constants.js';

function makeMockCtx() {
  const rects = [];
  const ctx = {
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    font: '',
    textAlign: 'left',
    fillRect(x, y, w, h) {
      rects.push({ color: this.fillStyle, x, y, w, h });
    },
    strokeRect() {},
    fillText() {},
  };
  return { ctx, rects };
}

function makeGameWithSpark() {
  const game = new Game();
  game.startGame();
  game.qix = [];
  game.sparks = [{
    x: 20,
    y: 10,
    dir: 0,
    hand: 1,
    spawning: false,
    trail: [
      { x: 18, y: 10, dash: true },
      { x: 19, y: 10, dash: false },
      { x: 20, y: 10, dash: true },
    ],
  }];
  return game;
}

test('drawGame renders high-visibility yellow/magenta/white spark by default', () => {
  const game = makeGameWithSpark();
  const { ctx, rects } = makeMockCtx();

  drawGame(ctx, game, [], 0);

  // Enhanced trail draws 6x6 yellow/magenta blocks at trail positions (y = 10*4 - 1 = 39).
  const yellowTrail = rects.filter((r) => r.color === PALETTE[C.YELLOW] && r.w === 6 && r.h === 6 && r.y === 39);
  const magentaTrail = rects.filter((r) => r.color === PALETTE[C.LIGHT_MAGENTA] && r.w === 6 && r.h === 6 && r.y === 39);
  assert.ok(yellowTrail.length >= 2, 'expected yellow high-vis trail dashes');
  assert.ok(magentaTrail.length >= 1, 'expected magenta alternating trail segments');

  // Enhanced head draws a larger outlined cross (14x6 and 6x14 dark outline + 12x4/4x12 bars).
  const headOutline = rects.filter((r) => r.color === '#000' && ((r.w === 6 && r.h === 14) || (r.w === 14 && r.h === 6)));
  const headCross = rects.filter((r) => r.color === PALETTE[C.YELLOW] && ((r.w === 4 && r.h === 12) || (r.w === 12 && r.h === 4)));
  const headCore = rects.filter((r) => r.color === PALETTE[C.WHITE] && r.w === 6 && r.h === 6 && r.x === 20 * 4 - 1 && r.y === 10 * 4 - 1);
  assert.equal(headOutline.length, 2);
  assert.equal(headCross.length, 2);
  assert.equal(headCore.length, 1);
});

test('drawGame renders original 4x4 gray/white spark when sparkStyle is original', () => {
  const game = makeGameWithSpark();
  const { ctx, rects } = makeMockCtx();

  drawGame(ctx, game, [], 0, { sparkStyle: 'original' });

  const grayTrail = rects.filter((r) => r.color === PALETTE[C.GRAY] && r.w === 4 && r.h === 4 && r.y === 40);
  const whiteHead = rects.filter((r) => r.color === PALETTE[C.WHITE] && r.w === 4 && r.h === 4 && r.x === 80 && r.y === 40);
  assert.equal(grayTrail.length, 2, 'only dashed trail cells drawn in original gray');
  assert.equal(whiteHead.length, 1, 'original 4x4 white head drawn');

  const highVis = rects.filter((r) => r.color === PALETTE[C.YELLOW] || r.color === PALETTE[C.LIGHT_MAGENTA]);
  assert.equal(highVis.length, 0, 'no enhanced yellow/magenta spark rects in original mode');
});
