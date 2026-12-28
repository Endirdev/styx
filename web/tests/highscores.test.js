import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../src/engine.js';
import { HIGH_SCORE_KEY, HIGH_SCORE_COUNT } from '../src/constants.js';
import {
  HighScoreFlow, loadScores, formatInitials, qualifiesScore,
} from '../src/highscores.js';

function makeStorage(initial = null) {
  const data = new Map();
  if (initial !== null) data.set(HIGH_SCORE_KEY, JSON.stringify(initial));
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => { data.set(k, String(v)); },
  };
}

function key(code, k = '', repeat = false) {
  return { code, key: k, repeat };
}

test('submitting a qualifying score on an empty table inserts once and does not loop', () => {
  const storage = makeStorage();
  const flow = new HighScoreFlow({ storage });
  const game = new Game();
  game.startGame();
  game.score = 1234;
  game.state = 'gameOver';

  assert.equal(flow.onStateChange(game, 'dying'), true);
  assert.equal(game.state, 'initials');
  assert.equal(game.initialsEntry, '___');

  assert.equal(flow.handleKey(game, key('KeyA', 'a')), false);
  assert.equal(flow.handleKey(game, key('KeyB', 'b')), false);
  assert.equal(flow.handleKey(game, key('KeyC', 'c')), false);
  assert.equal(game.initialsEntry, 'ABC');

  assert.equal(flow.handleKey(game, key('Enter', 'Enter')), true);
  assert.equal(game.state, 'gameOver');
  assert.equal(game.scoreSubmitted, true);
  assert.deepEqual(flow.scores, [{ name: 'ABC', score: 1234 }]);
  assert.deepEqual(loadScores(storage), [{ name: 'ABC', score: 1234 }]);

  // Neither transitioning from initials nor from dying should re-enter initials.
  assert.equal(flow.onStateChange(game, 'initials'), false);
  assert.equal(game.state, 'gameOver');
  assert.equal(flow.onStateChange(game, 'dying'), false);
  assert.equal(game.state, 'gameOver');
  assert.equal(flow.scores.length, 1);
});

test('submitting on a full table with lower bottom scores does not saturate or loop', () => {
  const seed = Array.from({ length: HIGH_SCORE_COUNT }, (_, i) => ({
    name: `P${String(i).padStart(2, '0')}`,
    score: (HIGH_SCORE_COUNT - i) * 100, // 1000 down to 100
  }));
  const storage = makeStorage(seed);
  const flow = new HighScoreFlow({ storage });
  const game = new Game();
  game.startGame();
  game.score = 550;
  game.state = 'gameOver';

  assert.equal(flow.onStateChange(game, 'dying'), true);
  assert.equal(game.state, 'initials');

  flow.handleKey(game, key('KeyZ', 'z'));
  assert.equal(flow.handleKey(game, key('Enter', 'Enter')), true);
  assert.equal(game.state, 'gameOver');
  assert.equal(game.scoreSubmitted, true);

  // Repeating state transitions must not insert 550 again.
  assert.equal(flow.onStateChange(game, 'initials'), false);
  assert.equal(flow.onStateChange(game, 'dying'), false);
  assert.equal(game.state, 'gameOver');

  const matches = flow.scores.filter((e) => e.score === 550);
  assert.equal(matches.length, 1);
  assert.equal(matches[0].name, 'Z  ');
  assert.equal(flow.scores.length, HIGH_SCORE_COUNT);
  assert.equal(flow.scores[HIGH_SCORE_COUNT - 1].score, 200);
});

test('duplicate commit calls and repeated Enter / NumpadEnter / Space do not duplicate entries', () => {
  const storage = makeStorage();
  const flow = new HighScoreFlow({ storage });
  const game = new Game();
  game.startGame();
  game.score = 900;
  game.state = 'gameOver';

  flow.onStateChange(game, 'dying');
  flow.handleKey(game, key('KeyX', 'x'));
  flow.handleKey(game, key('KeyY', 'y'));
  flow.handleKey(game, key('KeyZ', 'z'));

  // Key repeat on Enter / NumpadEnter / Space must be ignored.
  assert.equal(flow.handleKey(game, key('Enter', 'Enter', true)), false);
  assert.equal(flow.handleKey(game, key('NumpadEnter', 'Enter', true)), false);
  assert.equal(flow.handleKey(game, key('Space', ' ', true)), false);
  assert.equal(game.state, 'initials');
  assert.equal(flow.scores.length, 0);

  // First non-repeat commit succeeds.
  assert.equal(flow.handleKey(game, key('Space', ' ')), true);
  assert.equal(game.state, 'gameOver');
  assert.equal(game.scoreSubmitted, true);
  assert.equal(flow.scores.length, 1);

  // Subsequent direct commit or key presses are ignored.
  assert.equal(flow.commit(game), false);
  assert.equal(flow.handleKey(game, key('Enter', 'Enter')), false);
  assert.equal(flow.handleKey(game, key('NumpadEnter', 'Enter')), false);
  assert.equal(flow.handleKey(game, key('Space', ' ')), false);
  assert.equal(flow.scores.length, 1);
});

test('startGame resets scoreSubmitted so a second qualifying run prompts once', () => {
  const storage = makeStorage();
  const flow = new HighScoreFlow({ storage });
  const game = new Game();

  game.startGame();
  assert.equal(game.scoreSubmitted, false);
  game.score = 500;
  game.state = 'gameOver';
  assert.equal(flow.onStateChange(game, 'dying'), true);
  flow.handleKey(game, key('KeyA', 'a'));
  assert.equal(flow.handleKey(game, key('Enter', 'Enter')), true);
  assert.equal(game.scoreSubmitted, true);
  assert.equal(flow.scores.length, 1);

  // Second run with the same legitimate score should still be allowed once.
  game.startGame();
  assert.equal(game.scoreSubmitted, false);
  game.score = 500;
  game.state = 'gameOver';
  assert.equal(flow.onStateChange(game, 'dying'), true);
  flow.handleKey(game, key('KeyB', 'b'));
  assert.equal(flow.handleKey(game, key('Enter', 'Enter')), true);
  assert.equal(game.scoreSubmitted, true);
  assert.deepEqual(flow.scores, [
    { name: 'A  ', score: 500 },
    { name: 'B  ', score: 500 },
  ]);
});

test('non-qualifying scores stay on gameOver without entering initials', () => {
  const full = Array.from({ length: HIGH_SCORE_COUNT }, (_, i) => ({
    name: `P${String(i).padStart(2, '0')}`,
    score: (HIGH_SCORE_COUNT - i) * 100, // lowest is 100
  }));
  const flow = new HighScoreFlow({ storage: makeStorage(full) });
  const game = new Game();

  game.startGame();
  game.score = 0;
  game.state = 'gameOver';
  assert.equal(flow.onStateChange(game, 'dying'), false);
  assert.equal(game.state, 'gameOver');

  game.score = 100; // ties lowest, does not beat it
  assert.equal(qualifiesScore(flow.scores, 100), false);
  assert.equal(flow.onStateChange(game, 'dying'), false);
  assert.equal(game.state, 'gameOver');
  assert.equal(flow.scores.length, HIGH_SCORE_COUNT);
});

test('initials editing handles Backspace, Space padding, NumpadEnter, and blank fallback', () => {
  const storage = makeStorage();
  const flow = new HighScoreFlow({ storage });
  const game = new Game();
  game.startGame();
  game.score = 300;
  game.state = 'gameOver';

  flow.onStateChange(game, 'dying');
  flow.handleKey(game, key('KeyQ', 'q'));
  assert.equal(game.initialsEntry, 'Q__');
  flow.handleKey(game, key('KeyW', 'w'));
  assert.equal(game.initialsEntry, 'QW_');
  // Repeat character ignored
  flow.handleKey(game, key('KeyE', 'e', true));
  assert.equal(game.initialsEntry, 'QW_');
  // Backspace moves back when current slot is '_'
  flow.handleKey(game, key('Backspace', 'Backspace'));
  assert.equal(game.initialsEntry, 'Q__');
  flow.handleKey(game, key('Backspace', 'Backspace'));
  assert.equal(game.initialsEntry, '___');

  // Space-only entry commits via NumpadEnter and formats as '...'
  flow.handleKey(game, key('Space', ' '));
  assert.equal(game.initialsEntry, ' __');
  assert.equal(flow.handleKey(game, key('NumpadEnter', 'Enter')), true);
  assert.equal(game.initialsEntry, ' __');
  assert.equal(formatInitials('   '), '...');
  assert.equal(formatInitials(' __'), '...');
  assert.deepEqual(flow.scores, [{ name: '...', score: 300 }]);
});

test('setEntry sanitizes, truncates, pads, and commits mobile input cleanly', () => {
  const storage = makeStorage();
  const flow = new HighScoreFlow({ storage });
  const game = new Game();
  game.startGame();
  game.score = 777;
  game.state = 'gameOver';

  // Ignored outside initials state.
  assert.equal(flow.setEntry(game, 'abc'), '');

  flow.onStateChange(game, 'dying');
  assert.equal(flow.setEntry(game, 'a!b@c#d'), 'ABC');
  assert.equal(game.initialsEntry, 'ABC');
  assert.equal(flow.initialsIndex, 2);

  assert.equal(flow.setEntry(game, 'z'), 'Z');
  assert.equal(game.initialsEntry, 'Z__');
  assert.equal(flow.initialsIndex, 1);

  assert.equal(flow.commit(game), true);
  assert.equal(game.state, 'gameOver');
  assert.equal(game.scoreSubmitted, true);
  assert.deepEqual(flow.scores, [{ name: 'Z  ', score: 777 }]);
});
