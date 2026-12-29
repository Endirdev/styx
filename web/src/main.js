// Browser shell: keyboard/touch input, fixed-timestep loop, high scores.
import { Game } from './engine.js';
import { drawGame } from './render.js';
import { Sound } from './audio.js';
import { TICKS_PER_SECOND, SUB_STEPS_PER_TICK } from './constants.js';
import { HighScoreFlow } from './highscores.js';
import {
  stickDirFromDelta, clampStickOffset, resolveDirection, resolveSteer,
  swipeDirFromDelta, SwipeController,
} from './input.js';

const CONTROL_MODE_KEY = 'styx-control-mode-v1';
const SPARK_STYLE_KEY = 'styx-spark-style-v1';
const SWIPE_THRESHOLD = 22;

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
ctx.imageSmoothingEnabled = false;

const stageEl = document.querySelector('.stage');
const stickEl = document.getElementById('stick');
const stickKnobEl = document.getElementById('stick-knob');
const stickPips = Array.from(document.querySelectorAll('.stick-pip[data-dir]'));
const steerBtn = document.getElementById('steer-btn');
const modeBtn = document.getElementById('mode-btn');
const fullscreenBtn = document.getElementById('fullscreen-btn');
const pauseBtn = document.getElementById('pause-btn');
const muteBtn = document.getElementById('mute-btn');
const helpBtn = document.getElementById('help-btn');
const helpPanel = document.getElementById('help-panel');
const helpClose = document.getElementById('help-close');
const sparkStyleBtn = document.getElementById('spark-style-btn');
const initialsBar = document.getElementById('initials-bar');
const initialsInput = document.getElementById('initials-input');
const initialsSubmit = document.getElementById('initials-submit');

const params = new URLSearchParams(location.search);
if (params.has('touch')) document.body.classList.add('touch-active');

function loadControlMode() {
  const qp = params.get('controls');
  if (qp === 'swipe' || qp === 'stick') return qp;
  try {
    const saved = localStorage.getItem(CONTROL_MODE_KEY);
    if (saved === 'swipe' || saved === 'stick') return saved;
  } catch { /* private mode */ }
  return 'stick';
}

let controlMode = loadControlMode();
document.body.classList.toggle('swipe-mode', controlMode === 'swipe');

function loadSparkStyle() {
  const qp = params.get('spark');
  if (qp === 'original' || qp === 'enhanced') return qp;
  try {
    const saved = localStorage.getItem(SPARK_STYLE_KEY);
    if (saved === 'original' || saved === 'enhanced') return saved;
  } catch { /* private mode */ }
  return 'enhanced';
}

let sparkStyle = loadSparkStyle();

const fullscreenSupported = Boolean(document.fullscreenEnabled || document.webkitFullscreenEnabled);
if (fullscreenBtn && !fullscreenSupported) fullscreenBtn.hidden = true;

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

const swipeController = new SwipeController();
let swipePointerId = null;
let swipeAnchor = null;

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
  const activeTouchDir = controlMode === 'swipe' ? swipeController.dir : touchDir;
  const activeTouchSteerCount = controlMode === 'swipe'
    ? (swipeController.steer ? 1 : 0)
    : steerPointers.size;
  game.setInput({
    steer: resolveSteer({ keySteer: keySteerHeld, touchSteerCount: activeTouchSteerCount }),
    dir: resolveDirection({ touchDir: activeTouchDir, diagHeld, held }),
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
  swipeController.clear();
  swipePointerId = null;
  swipeAnchor = null;
  syncInput();
}

function setControlMode(mode) {
  controlMode = mode === 'swipe' ? 'swipe' : 'stick';
  try { localStorage.setItem(CONTROL_MODE_KEY, controlMode); } catch { /* private mode */ }
  document.body.classList.toggle('swipe-mode', controlMode === 'swipe');
  clearHeldInputs();
  syncUi();
}

function setSparkStyle(style) {
  sparkStyle = style === 'original' ? 'original' : 'enhanced';
  try { localStorage.setItem(SPARK_STYLE_KEY, sparkStyle); } catch { /* private mode */ }
  syncUi();
}

function isFullscreen() {
  return Boolean(document.fullscreenElement || document.webkitFullscreenElement);
}

function toggleFullscreen() {
  if (!fullscreenSupported) return;
  if (isFullscreen()) {
    const exit = document.exitFullscreen || document.webkitExitFullscreen;
    if (exit) Promise.resolve(exit.call(document)).catch(() => {});
  } else {
    const root = document.documentElement;
    if (root.requestFullscreen) {
      root.requestFullscreen({ navigationUI: 'hide' }).catch(() => {
        root.requestFullscreen().catch(() => {});
      });
    } else if (root.webkitRequestFullscreen) {
      root.webkitRequestFullscreen();
    }
  }
}

function hasInitialsChar() {
  return Boolean(game.initialsEntry && game.initialsEntry.split('').some((c) => c !== '_'));
}

function syncUi() {
  if (modeBtn) {
    const swipe = controlMode === 'swipe';
    modeBtn.textContent = swipe ? 'SWIPE' : 'STICK';
    modeBtn.setAttribute('aria-pressed', String(swipe));
    modeBtn.classList.toggle('active', swipe);
  }
  if (fullscreenBtn && !fullscreenBtn.hidden) {
    const active = isFullscreen();
    fullscreenBtn.textContent = 'FULL';
    fullscreenBtn.setAttribute('aria-pressed', String(active));
    fullscreenBtn.classList.toggle('active', active);
  }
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
  if (sparkStyleBtn) {
    const original = sparkStyle === 'original';
    sparkStyleBtn.textContent = original ? 'WORM: ORIGINAL' : 'WORM: HIGH-VIS';
    sparkStyleBtn.setAttribute('aria-pressed', String(original));
    sparkStyleBtn.classList.toggle('active', !original);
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
  if (e.code === 'KeyV' && !e.repeat) {
    setSparkStyle(sparkStyle === 'original' ? 'enhanced' : 'original');
    return;
  }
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

function focusInitialsInput() {
  if (!initialsInput || game.state !== 'initials') return;
  try { initialsInput.focus({ preventScroll: true }); }
  catch { initialsInput.focus(); }
}

// Canvas tap: start, return to title, resume, or focus mobile initials input.
canvas.addEventListener('pointerdown', (e) => {
  if (controlMode === 'swipe') return;
  activateTouchIfPointer(e);
  sound.unlock();
  if (game.state === 'initials') {
    e.preventDefault();
    focusInitialsInput();
    return;
  }
  if (advanceOverlayState()) e.preventDefault();
});

// Swipe-mode gesture handling across the entire stage.
if (stageEl) {
  stageEl.addEventListener('click', (e) => {
    if (game.state !== 'initials') return;
    if (e.target.closest && e.target.closest('#initials-bar')) return;
    focusInitialsInput();
  });
  stageEl.addEventListener('pointerdown', (e) => {
    if (controlMode !== 'swipe') return;
    if (e.target.closest && e.target.closest('#initials-bar')) return;
    activateTouchIfPointer(e);
    sound.unlock();
    if (game.state === 'initials') {
      e.preventDefault();
      focusInitialsInput();
      return;
    }
    if (advanceOverlayState()) {
      e.preventDefault();
      return;
    }
    if (swipePointerId !== null) return;
    e.preventDefault();
    swipePointerId = e.pointerId;
    swipeAnchor = { x: e.clientX, y: e.clientY };
    tryCapture(stageEl, e.pointerId);
  });
  stageEl.addEventListener('pointermove', (e) => {
    if (controlMode !== 'swipe' || e.pointerId !== swipePointerId || !swipeAnchor) return;
    e.preventDefault();
    const dx = e.clientX - swipeAnchor.x;
    const dy = e.clientY - swipeAnchor.y;
    const dir = swipeDirFromDelta(dx, dy, SWIPE_THRESHOLD);
    if (dir !== null) {
      swipeController.applySwipe(dir, game.player);
      swipeAnchor = { x: e.clientX, y: e.clientY };
      syncInput();
    }
  });
  const endSwipe = (e) => {
    if (e.pointerId !== swipePointerId) return;
    swipePointerId = null;
    swipeAnchor = null;
  };
  stageEl.addEventListener('pointerup', endSwipe);
  stageEl.addEventListener('pointercancel', endSwipe);
  stageEl.addEventListener('lostpointercapture', endSwipe);
}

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
if (modeBtn) {
  modeBtn.addEventListener('click', () => {
    sound.unlock();
    setControlMode(controlMode === 'swipe' ? 'stick' : 'swipe');
  });
}

if (fullscreenBtn) {
  fullscreenBtn.addEventListener('click', () => {
    sound.unlock();
    toggleFullscreen();
  });
}

document.addEventListener('fullscreenchange', syncUi);
document.addEventListener('webkitfullscreenchange', syncUi);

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
if (sparkStyleBtn) {
  sparkStyleBtn.addEventListener('click', () => {
    setSparkStyle(sparkStyle === 'original' ? 'enhanced' : 'original');
  });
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
    if (controlMode === 'swipe' && game.state === 'playing') {
      swipeController.afterStep(game.player);
      syncInput();
    }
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
      if (game.state === 'dying') { sound.death(); swipeController.clear(); syncInput(); }
      if (game.state === 'levelComplete') { sound.levelComplete(); swipeController.clear(); syncInput(); }
      if (game.state === 'playing' && prevState === 'dying') sound.spawn();
      if (game.state === 'gameOver') {
        clearHeldInputs();
        highScoreFlow.onStateChange(game, prevState);
      }
      prevState = game.state;
      syncUi();
    }
  }
  drawGame(ctx, game, highScoreFlow.scores, now, { sparkStyle });
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
