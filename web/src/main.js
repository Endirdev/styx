// Browser shell: keyboard/touch input, fixed-timestep loop, high scores.
import { Game } from './engine.js';
import { drawGame } from './render.js';
import { Sound } from './audio.js';
import { TICKS_PER_SECOND, SUB_STEPS_PER_TICK } from './constants.js';
import { HighScoreFlow } from './highscores.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
ctx.imageSmoothingEnabled = false;

const game = new Game();
const sound = new Sound();
if (new URLSearchParams(location.search).has('autostart')) game.startGame();
const highScoreFlow = new HighScoreFlow();
let prevState = game.state;
let prevCaptureCount = game.captureCount;

// ---------- input ----------

const held = new Set(); // cardinal directions: ArrowUp/Down/Left/Right
const diagHeld = new Set(); // dedicated numpad diagonal keys -> direction 0..7
let steerHeld = false;

const KEY_TO_HELD = {
  ArrowUp: 'ArrowUp', KeyW: 'ArrowUp', Numpad8: 'ArrowUp',
  ArrowDown: 'ArrowDown', KeyS: 'ArrowDown', Numpad2: 'ArrowDown',
  ArrowLeft: 'ArrowLeft', KeyA: 'ArrowLeft', Numpad4: 'ArrowLeft',
  ArrowRight: 'ArrowRight', KeyD: 'ArrowRight', Numpad6: 'ArrowRight',
};

const NUMPAD_DIAG = {
  Numpad9: 1, Numpad7: 3, Numpad1: 5, Numpad3: 7,
};

function computeDirection() {
  if (diagHeld.size > 0) {
    let last = null;
    for (const d of diagHeld) last = d;
    return last;
  }
  const dx = (held.has('ArrowRight') ? 1 : 0) - (held.has('ArrowLeft') ? 1 : 0);
  const dy = (held.has('ArrowDown') ? 1 : 0) - (held.has('ArrowUp') ? 1 : 0);
  if (dx === 0 && dy === 0) return null;
  const map = { '1,0': 0, '1,-1': 1, '0,-1': 2, '-1,-1': 3, '-1,0': 4, '-1,1': 5, '0,1': 6, '1,1': 7 };
  return map[`${dx},${dy}`];
}

function syncInput() {
  game.setInput({ steer: steerHeld, dir: computeDirection() });
}

function clearHeldInputs() {
  held.clear();
  diagHeld.clear();
  steerHeld = false;
  syncInput();
}

window.addEventListener('blur', clearHeldInputs);

window.addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'F1'].includes(e.code)) e.preventDefault();
  sound.unlock();

  if (game.state === 'initials') {
    if (highScoreFlow.handleKey(game, e)) prevState = game.state;
    return;
  }
  if (e.code === 'KeyM' && !e.repeat) { sound.enabled = !sound.enabled; return; }
  if (game.state === 'title') {
    if (!e.repeat) { clearHeldInputs(); game.startGame(); sound.click(); }
    return;
  }
  if (game.state === 'gameOver') {
    if (!e.repeat) { clearHeldInputs(); game.state = 'title'; }
    return;
  }
  if (game.state === 'paused') {
    if (!e.repeat) { clearHeldInputs(); game.pauseToggle(); }
    return;
  }
  if (game.state !== 'playing') return;

  if (e.code === 'KeyP' && !e.repeat) { game.pauseToggle(); return; }
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'F1') steerHeld = true;
  if (KEY_TO_HELD[e.code]) held.add(KEY_TO_HELD[e.code]);
  if (e.code in NUMPAD_DIAG) diagHeld.add(NUMPAD_DIAG[e.code]);
  syncInput();
});

window.addEventListener('keyup', (e) => {
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'F1') steerHeld = false;
  if (KEY_TO_HELD[e.code]) held.delete(KEY_TO_HELD[e.code]);
  if (e.code in NUMPAD_DIAG) diagHeld.delete(NUMPAD_DIAG[e.code]);
  syncInput();
});

// Touch controls
for (const btn of document.querySelectorAll('[data-key]')) {
  const code = btn.dataset.key;
  const down = (e) => {
    e.preventDefault();
    sound.unlock();
    if (game.state === 'title') { game.startGame(); return; }
    if (game.state === 'gameOver') { game.state = 'title'; return; }
    held.add(code);
    syncInput();
  };
  const up = (e) => { e.preventDefault(); held.delete(code); syncInput(); };
  btn.addEventListener('pointerdown', down);
  btn.addEventListener('pointerup', up);
  btn.addEventListener('pointercancel', up);
  btn.addEventListener('pointerleave', up);
}
const steerBtn = document.getElementById('steer-btn');
if (steerBtn) {
  steerBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); sound.unlock(); steerHeld = true; syncInput(); });
  const release = (e) => { e.preventDefault(); steerHeld = false; syncInput(); };
  steerBtn.addEventListener('pointerup', release);
  steerBtn.addEventListener('pointercancel', release);
  steerBtn.addEventListener('pointerleave', release);
}

// ---------- loop ----------

let last = performance.now();
let acc = 0;
const SUB_TICK_MS = 1000 / (TICKS_PER_SECOND * SUB_STEPS_PER_TICK);

function frame(now) {
  acc += Math.min(100, now - last);
  last = now;
  while (acc >= SUB_TICK_MS) {
    acc -= SUB_TICK_MS;
    game.subStep();
    if (game.captureCount !== prevCaptureCount) {
      prevCaptureCount = game.captureCount;
      sound.fill();
    }
    if (game.state === 'playing') {
      sound.proximity(game.qixDistance);
      if (game.player.mode === 'drawing' && game.player.straightTimer > 0) {
        sound.drawing(game.player.straightTimer);
      }
    }
    // State-transition sounds / high-score prompt
    if (game.state !== prevState) {
      if (game.state === 'dying') sound.death();
      if (game.state === 'levelComplete') sound.levelComplete();
      if (game.state === 'playing' && prevState === 'dying') sound.spawn();
      if (game.state === 'gameOver') {
        clearHeldInputs();
        highScoreFlow.onStateChange(game, prevState);
      }
      prevState = game.state;
    }
  }
  drawGame(ctx, game, highScoreFlow.scores, now);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
