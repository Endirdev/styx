// Browser shell: keyboard/touch input, fixed-timestep loop, high scores.
import { Game } from './engine.js';
import { drawGame } from './render.js';
import { Sound } from './audio.js';
import { TICKS_PER_SECOND, SUB_STEPS_PER_TICK } from './constants.js';
import { HighScoreFlow } from './highscores.js';
import {
  stickDirFromDelta, clampStickOffset, resolveDirection, resolveSteer,
} from './input.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
ctx.imageSmoothingEnabled = false;

const stickEl = document.getElementById('stick');
const stickKnobEl = document.getElementById('stick-knob');
const stickPips = Array.from(document.querySelectorAll('.stick-pip[data-dir]'));
const steerBtn = document.getElementById('steer-btn');
const pauseBtn = document.getElementById('pause-btn');
const muteBtn = document.getElementById('mute-btn');
const helpBtn = document.getElementById('help-btn');
const helpPanel = document.getElementById('help-panel');
const helpClose = document.getElementById('help-close');
const initialsBar = document.getElementById('initials-bar');
const initialsInput = document.getElementById('initials-input');
const initialsSubmit = document.getElementById('initials-submit');

const params = new URLSearchParams(location.search);
if (params.has('touch')) document.body.classList.add('touch-active');

const game = new Game();
const sound = new Sound();
if (params.has('autostart')) game.startGame();
const highScoreFlow = new HighScoreFlow();
let prevState = game.state;
let prevCaptureCount = game.captureCount;

// ---------- input ----------

const held = new Set(); // cardinal directions: ArrowUp/Down/Left/Right
const diagHeld = new Set(); // dedicated numpad diagonal keys -> direction 0..7
let keySteerHeld = false;

let touchDir = null; // 0..7 from thumbstick, or null
let stickPointerId = null;
const steerPointers = new Set();

const KEY_TO_HELD = {
  ArrowUp: 'ArrowUp', KeyW: 'ArrowUp', Numpad8: 'ArrowUp',
  ArrowDown: 'ArrowDown', KeyS: 'ArrowDown', Numpad2: 'ArrowDown',
  ArrowLeft: 'ArrowLeft', KeyA: 'ArrowLeft', Numpad4: 'ArrowLeft',
  ArrowRight: 'ArrowRight', KeyD: 'ArrowRight', Numpad6: 'ArrowRight',
};

const NUMPAD_DIAG = {
  Numpad9: 1, Numpad7: 3, Numpad1: 5, Numpad3: 7,
};

function syncInput() {
  game.setInput({
    steer: resolveSteer({ keySteer: keySteerHeld, touchSteerCount: steerPointers.size }),
    dir: resolveDirection({ touchDir, diagHeld, held }),
  });
}

function updateStickVisual(x, y, dir) {
  if (stickKnobEl) stickKnobEl.style.transform = `translate(${x}px, ${y}px)`;
  if (stickEl) stickEl.classList.toggle('active', stickPointerId !== null);
  for (const pip of stickPips) {
    pip.classList.toggle('active', dir !== null && Number(pip.dataset.dir) === dir);
  }
}

function resetStick() {
  stickPointerId = null;
  touchDir = null;
  updateStickVisual(0, 0, null);
}

function clearHeldInputs() {
  held.clear();
  diagHeld.clear();
  keySteerHeld = false;
  steerPointers.clear();
  if (steerBtn) steerBtn.classList.remove('active');
  resetStick();
  syncInput();
}

function hasInitialsChar() {
  return Boolean(game.initialsEntry && game.initialsEntry.split('').some((c) => c !== '_'));
}

function syncUi() {
  if (pauseBtn) {
    const paused = game.state === 'paused';
    pauseBtn.textContent = paused ? 'RESUME' : 'PAUSE';
    pauseBtn.setAttribute('aria-pressed', String(paused));
    pauseBtn.classList.toggle('active', paused);
    pauseBtn.disabled = game.state !== 'playing' && game.state !== 'paused';
  }
  if (muteBtn) {
    muteBtn.textContent = sound.enabled ? 'SFX' : 'MUTE';
    muteBtn.setAttribute('aria-pressed', String(!sound.enabled));
    muteBtn.classList.toggle('active', !sound.enabled);
  }
  if (initialsBar) {
    const active = game.state === 'initials';
    if (active) {
      initialsBar.hidden = false;
      if (initialsSubmit) initialsSubmit.disabled = !hasInitialsChar();
    } else if (!initialsBar.hidden) {
      initialsBar.hidden = true;
      if (initialsInput) {
        initialsInput.value = '';
        initialsInput.blur();
      }
      if (initialsSubmit) initialsSubmit.disabled = true;
    }
  }
}

function advanceOverlayState() {
  if (game.state === 'title') {
    clearHeldInputs();
    game.startGame();
    sound.click();
    syncUi();
    return true;
  }
  if (game.state === 'gameOver') {
    clearHeldInputs();
    game.state = 'title';
    syncUi();
    return true;
  }
  if (game.state === 'paused') {
    clearHeldInputs();
    game.pauseToggle();
    syncUi();
    return true;
  }
  return false;
}

function activateTouchIfPointer(e) {
  if (e.pointerType === 'touch') document.body.classList.add('touch-active');
}

function tryCapture(el, pointerId) {
  try { el.setPointerCapture(pointerId); } catch { /* ignore unsupported synthetic pointers */ }
}

window.addEventListener('blur', clearHeldInputs);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') clearHeldInputs();
});
window.addEventListener('pointerdown', activateTouchIfPointer, { passive: true });

window.addEventListener('keydown', (e) => {
  if (initialsInput && document.activeElement === initialsInput) return;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'F1'].includes(e.code)) e.preventDefault();
  sound.unlock();

  if (game.state === 'initials') {
    if (highScoreFlow.handleKey(game, e)) prevState = game.state;
    syncUi();
    return;
  }
  if (e.code === 'KeyM' && !e.repeat) { sound.enabled = !sound.enabled; syncUi(); return; }
  if (game.state === 'title' || game.state === 'gameOver' || game.state === 'paused') {
    if (!e.repeat) advanceOverlayState();
    return;
  }
  if (game.state !== 'playing') return;

  if (e.code === 'KeyP' && !e.repeat) { game.pauseToggle(); syncUi(); return; }
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'F1') keySteerHeld = true;
  if (KEY_TO_HELD[e.code]) held.add(KEY_TO_HELD[e.code]);
  if (e.code in NUMPAD_DIAG) diagHeld.add(NUMPAD_DIAG[e.code]);
  syncInput();
});

window.addEventListener('keyup', (e) => {
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'F1') keySteerHeld = false;
  if (KEY_TO_HELD[e.code]) held.delete(KEY_TO_HELD[e.code]);
  if (e.code in NUMPAD_DIAG) diagHeld.delete(NUMPAD_DIAG[e.code]);
  syncInput();
});

// Canvas tap: start, return to title, resume, or focus mobile initials input.
canvas.addEventListener('pointerdown', (e) => {
  activateTouchIfPointer(e);
  sound.unlock();
  if (game.state === 'initials') {
    initialsInput?.focus();
    return;
  }
  if (advanceOverlayState()) e.preventDefault();
});

// 8-way thumbstick
function applyStickPointer(e) {
  if (!stickEl) return;
  const rect = stickEl.getBoundingClientRect();
  const dx = e.clientX - (rect.left + rect.width / 2);
  const dy = e.clientY - (rect.top + rect.height / 2);
  const deadzone = Math.max(10, rect.width * 0.14);
  const maxRadius = rect.width * 0.30;
  touchDir = stickDirFromDelta(dx, dy, deadzone);
  const offset = clampStickOffset(dx, dy, maxRadius);
  updateStickVisual(offset.x, offset.y, touchDir);
  syncInput();
}

if (stickEl) {
  stickEl.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    activateTouchIfPointer(e);
    sound.unlock();
    if (advanceOverlayState()) return;
    if (stickPointerId !== null) return;
    stickPointerId = e.pointerId;
    tryCapture(stickEl, e.pointerId);
    applyStickPointer(e);
  });
  stickEl.addEventListener('pointermove', (e) => {
    if (e.pointerId !== stickPointerId) return;
    e.preventDefault();
    applyStickPointer(e);
  });
  const endStick = (e) => {
    if (e.pointerId !== stickPointerId) return;
    resetStick();
    syncInput();
  };
  stickEl.addEventListener('pointerup', endStick);
  stickEl.addEventListener('pointercancel', endStick);
  stickEl.addEventListener('lostpointercapture', endStick);
}

// Hold-to-CUT button (no pointerleave so thumb wobble doesn't drop the cut)
if (steerBtn) {
  steerBtn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    activateTouchIfPointer(e);
    sound.unlock();
    if (advanceOverlayState()) return;
    steerPointers.add(e.pointerId);
    steerBtn.classList.add('active');
    tryCapture(steerBtn, e.pointerId);
    syncInput();
  });
  const endSteer = (e) => {
    if (!steerPointers.delete(e.pointerId)) return;
    steerBtn.classList.toggle('active', steerPointers.size > 0);
    syncInput();
  };
  steerBtn.addEventListener('pointerup', endSteer);
  steerBtn.addEventListener('pointercancel', endSteer);
  steerBtn.addEventListener('lostpointercapture', endSteer);
}

// Utility bar buttons
if (pauseBtn) {
  pauseBtn.addEventListener('click', () => {
    sound.unlock();
    if (game.state === 'playing' || game.state === 'paused') {
      clearHeldInputs();
      game.pauseToggle();
      syncUi();
    }
  });
}

if (muteBtn) {
  muteBtn.addEventListener('click', () => {
    sound.unlock();
    sound.enabled = !sound.enabled;
    syncUi();
  });
}

function setHelpOpen(open) {
  if (!helpPanel || !helpBtn) return;
  helpPanel.classList.toggle('open', open);
  helpBtn.setAttribute('aria-expanded', String(open));
  helpBtn.classList.toggle('active', open);
}

if (helpBtn && helpPanel) {
  helpBtn.addEventListener('click', () => setHelpOpen(!helpPanel.classList.contains('open')));
}
if (helpClose) {
  helpClose.addEventListener('click', () => setHelpOpen(false));
}

// Mobile initials entry bar
if (initialsInput) {
  initialsInput.addEventListener('input', () => {
    initialsInput.value = highScoreFlow.setEntry(game, initialsInput.value);
    if (initialsSubmit) initialsSubmit.disabled = !hasInitialsChar();
  });
}

if (initialsBar) {
  initialsBar.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!hasInitialsChar()) return;
    if (highScoreFlow.commit(game)) {
      prevState = game.state;
      syncUi();
    }
  });
}

syncUi();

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
      syncUi();
    }
  }
  drawGame(ctx, game, highScoreFlow.scores, now);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
