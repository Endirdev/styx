// Constants recovered from the decompilation (see ../decomp/README.md).
// Grid: 160x100 two-colour cells, CGA text-mode palette 0.
// Interior: x 3..156, y 11..96  -> 154*86 = 13,244 cells (scoring constant).

export const GRID_W = 160;
export const GRID_H = 100;
export const INTERIOR = { x0: 3, x1: 156, y0: 11, y1: 96 };
export const INTERIOR_CELLS = (INTERIOR.x1 - INTERIOR.x0 + 1) * (INTERIOR.y1 - INTERIOR.y0 + 1); // 13244

// Cell colours (text-mode palette 0 nibble values).
export const C = {
  BLACK: 0,
  BLUE: 1,     // fill, multiplier x1
  GREEN: 2,    // fill, multiplier x10
  CYAN: 3,
  RED: 4,      // fill, multiplier x5
  MAGENTA: 5,
  BROWN: 6,
  LIGHT_GRAY: 7, // wall / border
  GRAY: 8,
  LIGHT_BLUE: 9,
  LIGHT_GREEN: 10,
  LIGHT_CYAN: 11,
  LIGHT_RED: 12, // player sprite
  LIGHT_MAGENTA: 13,
  YELLOW: 14,
  WHITE: 15,     // player trail
};

export const PALETTE = [
  '#000000', '#0000AA', '#00AA00', '#00AAAA',
  '#AA0000', '#AA00AA', '#AA5500', '#AAAAAA',
  '#555555', '#5555FF', '#55FF55', '#55FFFF',
  '#FF5555', '#FF55FF', '#FFFF55', '#FFFFFF',
];

export const FILL_COLORS = new Set([C.BLUE, C.GREEN, C.RED]);
export const QIX_SEGMENT_COLORS = [C.CYAN, C.MAGENTA, C.BROWN, C.LIGHT_BLUE, C.LIGHT_GREEN];
export const QIX_RING_SIZE = 8; // 8-line trailing ribbon per Styx (0x11227 / 0x11391)
export const QIX_INITIAL_COLOR = C.LIGHT_BLUE; // 9 (0x11227)
export const QIX_INITIAL_DIVISOR = 10; // initial bar size divisor (0x11227)
export const QIX_SHRINK_LIMIT = 50; // 0x32: max divisor before doubling stops (0x11391)

// Exact 10-degree sine lookup table from 0x10367..0x103d8 (scaled by 100).
export const SIN_TABLE = [0, 17, 34, 49, 64, 76, 86, 93, 98, 100];

// Directions 0..7 around the compass, y grows downwards (screen coords).
// 0=E, 1=NE, 2=N, 3=NW, 4=W, 5=SW, 6=S, 7=SE
export const DX = [1, 1, 0, -1, -1, -1, 0, 1];
export const DY = [0, -1, -1, -1, 0, 1, 1, 1];

export const MAX_LIVES = 3;
export const MAX_LEVEL = 9;
export const LEVEL_COMPLETE_TENTHS = 799; // > 79.9%  (pct stored in tenths)
export const BONUS_THRESHOLD_PCT = 80; // 0x50 in 0x13bd3: 1000 pts per whole % over 80%

// Multiplier cycle: state -> { mult, fill colour, ticks per iteration-rate }
// Original: x1 (18 ticks) -> x5 (12 ticks) -> x10 (8 ticks) -> repeat.
export const MULTIPLIERS = [
  { mult: 1, color: C.BLUE, ticks: 18 },
  { mult: 5, color: C.RED, ticks: 12 },
  { mult: 10, color: C.GREEN, ticks: 8 },
];

export const MAX_CUT_LENGTH = 1999;
export const STRAIGHT_DEATH_LIMIT = 100;
export const SPARK_TRAIL_LENGTH = 60;
export const SPARK_SPAWN_SAFE_DIST = 21; // 0x15 in 0x11e72

// Game iterations per second. The original had no fixed delay (CGA retrace waits
// paced ~7-8 main-loop iterations/sec on 4.77 MHz 8088 / DOSBox cycles=250).
// Each iteration executes 5 interleaved sub-steps (40 sub-steps/sec) preserving
// the exact 5 player / 3 Qix / 4 spark / 1 multiplier schedule from 0x1556a.
export const TICKS_PER_SECOND = 8;
export const SUB_STEPS_PER_TICK = 5;
export const PLAYER_STEPS_PER_TICK = 5;
export const QIX_UPDATES_PER_TICK = 3;
export const SPARK_UPDATES_PER_TICK = 4;

export const START_POS = { x: 80, y: 97, dir: 2 }; // bottom inner border wall, facing N
export const QIX_SPAWN = { x: 80, y: 30 };

// 5x5 rounded player sprite offsets from DS:0x5c64 (all 25 cells except the 4 corners).
export const PLAYER_SPRITE_OFFSETS = [];
for (let dy = -2; dy <= 2; dy++) {
  for (let dx = -2; dx <= 2; dx++) {
    if (Math.abs(dx) === 2 && Math.abs(dy) === 2) continue;
    PLAYER_SPRITE_OFFSETS.push([dx, dy]);
  }
}

export const HIGH_SCORE_KEY = 'styx-highscores-v1';
export const HIGH_SCORE_COUNT = 10;
