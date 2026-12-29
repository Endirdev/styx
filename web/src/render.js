// Canvas renderer. Internal resolution 640x400: each game cell is 4x4 px,
// preserving the nearly-square pixel aspect of the original 160x100 CGA mode
// displayed on a 4:3 CRT without vertical squishing.
import { GRID_W, GRID_H, C, PALETTE, PLAYER_SPRITE_OFFSETS } from './constants.js';
import { bresenhamLine } from './engine.js';

const CELL_W = 4;
const CELL_H = 4;
const CANVAS_W = GRID_W * CELL_W; // 640
const CANVAS_H = GRID_H * CELL_H; // 400

export function drawGame(ctx, game, highScores, now, { sparkStyle = 'enhanced' } = {}) {
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  if (game.state === 'title') return drawTitle(ctx, highScores, now);
  if (game.state === 'initials') return drawInitials(ctx, game, now);

  // Grid (walls, fills, exposed white player trail)
  for (let y = 0; y < GRID_H; y++) {
    const rowOff = y * GRID_W;
    for (let x = 0; x < GRID_W; x++) {
      const v = game.grid[rowOff + x];
      if (v !== 0) {
        ctx.fillStyle = PALETTE[v];
        ctx.fillRect(x * CELL_W, y * CELL_H, CELL_W, CELL_H);
      }
    }
  }

  // Styx (Qix) 8-segment colourful trailing ribbons (0x11391 / 0x118ec).
  // Draw oldest -> newest using exact Bresenham lines, each in its stored CGA colour.
  for (const q of game.qix) {
    for (const seg of game.qixActiveSegments(q)) {
      ctx.fillStyle = PALETTE[seg.color];
      for (const [cx, cy] of bresenhamLine(seg.x0, seg.y0, seg.x1, seg.y1)) {
        ctx.fillRect(cx * CELL_W, cy * CELL_H, CELL_W, CELL_H);
      }
    }
  }

  // Spark trails + heads (original 0x11fa8 dashes, or high-visibility mode by default).
  drawSparks(ctx, game, now, sparkStyle);

  // Player sprite: 5x5 rounded octagon (DS:0x5c64) XORed with colour 12 (LIGHT_RED),
  // matching 0x128bc so the underlying wall line shows through in light cyan (7 ^ 12 = 11).
  if (game.player && game.state !== 'dying') {
    const { x, y } = game.player;
    for (const [dx, dy] of PLAYER_SPRITE_OFFSETS) {
      const gx = x + dx, gy = y + dy;
      if (gx < 0 || gy < 0 || gx >= GRID_W || gy >= GRID_H) continue;
      const base = game.grid[gy * GRID_W + gx];
      ctx.fillStyle = PALETTE[base ^ C.LIGHT_RED];
      ctx.fillRect(gx * CELL_W, gy * CELL_H, CELL_W, CELL_H);
    }
  }

  // Death explosion: 4-way expanding diagonal bursts from 0x1297a.
  if (game.state === 'dying' && game.deathPos) {
    drawDeathExplosion(ctx, game);
  }

  drawHud(ctx, game);

  if (game.state === 'paused') {
    ctx.fillStyle = 'rgba(0,0,0,0.65)';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
    drawModalBox(ctx, 180, 160, 280, 76);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 22px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('PAUSED', 320, 194);
    ctx.font = '14px monospace';
    ctx.fillStyle = PALETTE[C.LIGHT_CYAN];
    ctx.fillText('PRESS ANY KEY OR TAP', 320, 220);
  }

  if (game.state === 'gameOver') {
    drawModalBox(ctx, 140, 140, 360, 120);
    ctx.fillStyle = ((now / 400) | 0) % 2 ? '#fff' : PALETTE[C.LIGHT_CYAN];
    ctx.font = 'bold 28px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('GAME OVER', 320, 184);
    ctx.font = 'bold 18px monospace';
    ctx.fillStyle = '#fff';
    ctx.fillText(`SCORE ${game.score}`, 320, 218);
    ctx.font = '13px monospace';
    ctx.fillStyle = PALETTE[C.LIGHT_GRAY];
    ctx.fillText('PRESS ANY KEY OR TAP', 320, 244);
  }

  if (game.state === 'levelComplete') {
    drawModalBox(ctx, 150, 146, 340, 108);
    ctx.fillStyle = PALETTE[C.LIGHT_CYAN];
    ctx.font = 'bold 24px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('LEVEL COMPLETE', 320, 186);
    ctx.font = 'bold 18px monospace';
    ctx.fillStyle = '#fff';
    if (game.lastLevelBonus > 0) {
      ctx.fillText(`BONUS ${game.lastLevelBonus}`, 320, 218);
    } else {
      ctx.fillText(`${(game.percentTenths / 10).toFixed(1)}% CAPTURED`, 320, 218);
    }
  }
}

function drawSparks(ctx, game, now, sparkStyle) {
  for (const s of game.sparks) {
    if (s.spawning) continue;
    if (sparkStyle === 'original') {
      ctx.fillStyle = PALETTE[C.GRAY];
      for (const p of s.trail) {
        if (p.dash) ctx.fillRect(p.x * CELL_W, p.y * CELL_H, CELL_W, CELL_H);
      }
      ctx.fillStyle = PALETTE[C.WHITE];
      ctx.fillRect(s.x * CELL_W, s.y * CELL_H, CELL_W, CELL_H);
      continue;
    }
    // High-visibility spark ("worm"): wider alternating yellow/magenta CGA trail
    // and a pulsing dark-outlined cross head so it stands out on small screens.
    for (const p of s.trail) {
      ctx.fillStyle = PALETTE[p.dash ? C.YELLOW : C.LIGHT_MAGENTA];
      ctx.fillRect(p.x * CELL_W - 1, p.y * CELL_H - 1, CELL_W + 2, CELL_H + 2);
    }
    const hx = s.x * CELL_W + CELL_W / 2;
    const hy = s.y * CELL_H + CELL_H / 2;
    const flash = ((now / 160) | 0) % 2 === 0;
    const outer = PALETTE[flash ? C.YELLOW : C.WHITE];
    const core = PALETTE[flash ? C.WHITE : C.YELLOW];
    ctx.fillStyle = '#000';
    ctx.fillRect(hx - 3, hy - 7, 6, 14);
    ctx.fillRect(hx - 7, hy - 3, 14, 6);
    ctx.fillStyle = outer;
    ctx.fillRect(hx - 2, hy - 6, 4, 12);
    ctx.fillRect(hx - 6, hy - 2, 12, 4);
    ctx.fillStyle = core;
    ctx.fillRect(hx - 3, hy - 3, 6, 6);
  }
}

function drawModalBox(ctx, x, y, w, h) {
  ctx.fillStyle = '#000';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = PALETTE[C.LIGHT_GRAY];
  ctx.lineWidth = 4;
  ctx.strokeRect(x + 2, y + 2, w - 4, h - 4);
  ctx.lineWidth = 1;
}

function drawDeathExplosion(ctx, game) {
  const progress = 1 - game.stateTimer / Math.max(1, game.stateTimerMax);
  const { x: cx, y: cy } = game.deathPos;
  const dist = Math.round(progress * 28);
  const half = Math.min(8, Math.round(1 + progress * 7));
  ctx.fillStyle = PALETTE[C.LIGHT_RED];
  const dirs = [[1, 1], [1, -1], [-1, -1], [-1, 1]];
  for (const [dx, dy] of dirs) {
    const bx = cx + dx * dist;
    const by = cy + dy * dist;
    // Perpendicular slash at each expanding corner, matching 0x1297a lines 73-79.
    const x0 = bx - dy * half, y0 = by + dx * half;
    const x1 = bx + dy * half, y1 = by - dx * half;
    for (const [px, py] of bresenhamLine(x0, y0, x1, y1)) {
      if (px >= 3 && px <= 156 && py >= 11 && py <= 96) {
        ctx.fillRect(px * CELL_W, py * CELL_H, CELL_W, CELL_H);
      }
    }
  }
}

function drawHud(ctx, game) {
  // Top HUD occupies cell rows 0..8 -> y = 0..35 px (outer frame begins at y = 36 px).
  ctx.font = 'bold 20px monospace';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#fff';
  ctx.fillText(String(game.score).padStart(6, '0'), 10, 24);

  // Lives icons (mini 5x5 rounded player icons in LIGHT_RED)
  ctx.fillStyle = PALETTE[C.LIGHT_RED];
  for (let i = 0; i < game.lives; i++) {
    const ox = 118 + i * 24;
    const oy = 16;
    for (const [dx, dy] of PLAYER_SPRITE_OFFSETS) {
      ctx.fillRect(ox + dx * 3, oy + dy * 3, 3, 3);
    }
  }

  // Percent captured
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fff';
  const pct = (game.percentTenths / 10).toFixed(1);
  ctx.fillText(`${pct}%`, 392, 24);

  // Multiplier badge matching the coloured CGA badges (0x6d26 / 0x6d67 / 0x6da8)
  const badgeX = 460, badgeY = 5, badgeW = 58, badgeH = 26;
  ctx.fillStyle = PALETTE[game.multiplier.color];
  ctx.fillRect(badgeX, badgeY, badgeW, badgeH);
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 18px monospace';
  ctx.fillText(`x${game.multiplier.mult}`, badgeX + badgeW / 2, 24);

  // Level
  ctx.font = 'bold 20px monospace';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#fff';
  ctx.fillText(`LEVEL ${game.level}`, CANVAS_W - 10, 24);
}

function drawTitle(ctx, highScores, now) {
  ctx.textAlign = 'center';
  // Decorative Styx-style multi-coloured accent lines behind the title.
  const accentColors = [C.LIGHT_BLUE, C.CYAN, C.LIGHT_GREEN, C.MAGENTA, C.BROWN];
  for (let i = 0; i < accentColors.length; i++) {
    ctx.fillStyle = PALETTE[accentColors[i]];
    ctx.fillRect(140 + i * 16, 22 + i * 4, 360 - i * 32, 2);
    ctx.fillRect(140 + i * 16, 134 - i * 4, 360 - i * 32, 2);
  }

  ctx.fillStyle = PALETTE[C.LIGHT_CYAN];
  ctx.font = 'bold 84px monospace';
  ctx.fillText('STYX', 320, 108);

  ctx.font = '18px monospace';
  ctx.fillStyle = '#fff';
  ctx.fillText('Windmill Software 1984', 320, 166);

  ctx.font = 'bold 20px monospace';
  ctx.fillStyle = PALETTE[C.YELLOW];
  ctx.fillText('HIGH SCORES', 320, 206);

  ctx.font = '16px monospace';
  ctx.fillStyle = '#fff';
  if (highScores.length === 0) {
    ctx.fillStyle = PALETTE[C.LIGHT_GRAY];
    ctx.fillText('NO SCORES YET', 320, 260);
  } else {
    highScores.slice(0, 10).forEach((e, i) => {
      const col = i < 5 ? 190 : 450;
      const row = i % 5;
      ctx.fillStyle = i === 0 ? PALETTE[C.LIGHT_GREEN] : '#fff';
      ctx.fillText(`${String(i + 1).padStart(2, ' ')}. ${e.name}  ${String(e.score).padStart(6, '0')}`, col, 236 + row * 24);
    });
  }

  if (((now / 500) | 0) % 2 === 0) {
    ctx.fillStyle = PALETTE[C.WHITE];
    ctx.font = 'bold 20px monospace';
    ctx.fillText('PRESS ANY KEY OR TAP', 320, 380);
  }
}

function drawInitials(ctx, game, now) {
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  ctx.textAlign = 'center';
  ctx.fillStyle = PALETTE[C.LIGHT_CYAN];
  ctx.font = 'bold 32px monospace';
  ctx.fillText('NEW HIGH SCORE', 320, 110);
  ctx.fillStyle = '#fff';
  ctx.font = '22px monospace';
  ctx.fillText('ENTER YOUR INITIALS', 320, 160);
  ctx.font = 'bold 48px monospace';
  const entry = game.initialsEntry || '___';
  ctx.fillText(entry.split('').map((ch) =>
    ch === '_' && ((now / 400) | 0) % 2 === 1 ? ' ' : ch).join(' '), 320, 236);
  ctx.font = '20px monospace';
  ctx.fillStyle = PALETTE[C.YELLOW];
  ctx.fillText(`SCORE ${game.score}`, 320, 300);
  ctx.font = '14px monospace';
  ctx.fillStyle = PALETTE[C.LIGHT_GRAY];
  ctx.fillText('PRESS ENTER OR SAVE', 320, 340);
}
