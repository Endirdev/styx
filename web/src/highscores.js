// Pure high-score persistence and initials entry flow. No DOM required.
import { HIGH_SCORE_KEY, HIGH_SCORE_COUNT } from './constants.js';

export function loadScores(storage = globalThis.localStorage) {
  try {
    const raw = JSON.parse(storage.getItem(HIGH_SCORE_KEY) || '[]');
    return Array.isArray(raw)
      ? raw.filter((e) => e && typeof e.name === 'string' && Number.isFinite(e.score))
      : [];
  } catch {
    return [];
  }
}

export function saveScores(scores, storage = globalThis.localStorage) {
  try {
    storage.setItem(HIGH_SCORE_KEY, JSON.stringify(scores.slice(0, HIGH_SCORE_COUNT)));
  } catch {
    /* private mode or unavailable storage */
  }
}

export function qualifiesScore(scores, score) {
  return score > 0 && (scores.length < HIGH_SCORE_COUNT || score > scores[scores.length - 1].score);
}

export function formatInitials(rawEntry) {
  const entry = (rawEntry || '___')
    .split('')
    .map((c) => (c === '_' ? ' ' : c))
    .join('')
    .trim() || '...';
  return entry.slice(0, 3).padEnd(3, ' ');
}

export function insertScore(scores, rawEntry, score) {
  const next = scores.slice();
  next.push({ name: formatInitials(rawEntry), score });
  next.sort((a, b) => b.score - a.score);
  return next.slice(0, HIGH_SCORE_COUNT);
}

export class HighScoreFlow {
  constructor({ storage = globalThis.localStorage } = {}) {
    this.storage = storage;
    this.scores = loadScores(storage);
    this.initialsIndex = 0;
  }

  onStateChange(game, prevState) {
    if (game.state !== 'gameOver' || prevState === 'initials' || game.scoreSubmitted) {
      return false;
    }
    if (!qualifiesScore(this.scores, game.score)) {
      return false;
    }
    game.state = 'initials';
    game.initialsEntry = '___';
    this.initialsIndex = 0;
    return true;
  }

  commit(game) {
    if (game.state !== 'initials' || game.scoreSubmitted) {
      return false;
    }
    this.scores = insertScore(this.scores, game.initialsEntry, game.score);
    saveScores(this.scores, this.storage);
    game.scoreSubmitted = true;
    game.state = 'gameOver';
    return true;
  }

  handleKey(game, e) {
    if (game.state !== 'initials') {
      return false;
    }
    const entry = (game.initialsEntry || '___').split('');
    if (e.code === 'Backspace') {
      if (entry[this.initialsIndex] !== '_') {
        entry[this.initialsIndex] = '_';
      } else if (this.initialsIndex > 0) {
        this.initialsIndex--;
        entry[this.initialsIndex] = '_';
      }
    } else if (e.code === 'Enter' || e.code === 'NumpadEnter') {
      if (!e.repeat && entry.some((c) => c !== '_')) {
        return this.commit(game);
      }
    } else if (e.code === 'Space') {
      if (e.repeat) return false;
      if (entry.every((c) => c !== '_')) {
        return this.commit(game);
      }
      entry[this.initialsIndex] = ' ';
      if (this.initialsIndex < 2) this.initialsIndex++;
    } else if (e.key && /^[a-zA-Z0-9.]$/.test(e.key)) {
      if (e.repeat) return false;
      entry[this.initialsIndex] = e.key.toUpperCase();
      if (this.initialsIndex < 2) this.initialsIndex++;
    }
    game.initialsEntry = entry.join('');
    return false;
  }

  setEntry(game, rawText) {
    if (game.state !== 'initials') return '';
    const sanitized = String(rawText || '')
      .toUpperCase()
      .replace(/[^A-Z0-9. ]/g, '')
      .slice(0, 3);
    game.initialsEntry = sanitized.padEnd(3, '_');
    this.initialsIndex = Math.min(2, sanitized.length);
    return sanitized;
  }
}
