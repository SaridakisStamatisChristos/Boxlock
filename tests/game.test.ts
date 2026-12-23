import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Game } from '../src/app/game.ts';
import { Rng, generate, solve } from '../src/core/index.ts';

const { design } = generate('Player', 'keepsake');

test('following hints opens the box in the fewest moves', () => {
  const game = new Game(design);
  for (let m = game.best(); m; m = game.best()) assert.ok(game.slide(m.panel, m.to));
  assert.ok(game.open);
  assert.equal(game.moveCount, solve(design).fewest);
});

test('from any wander, hints still open it in exactly the promised number of moves', () => {
  const rng = new Rng('wander');
  for (let k = 0; k < 50; k++) {
    const game = new Game(design);
    for (let i = 0; i < 40 && !game.open; i++) {
      const panel = rng.int(6);
      const [lo, hi] = game.range(panel);
      game.slide(panel, lo + rng.int(hi - lo + 1));
    }
    const promised = game.movesLeft;
    let made = 0;
    for (let m = game.best(); m; m = game.best(), made++) game.slide(m.panel, m.to);
    assert.ok(game.open);
    assert.equal(made, promised);
  }
});

test('one board slid twice in a row is one move, and sliding it back is none', () => {
  const free = { notches: [4, 2, 2, 2, 3, 2], signs: [1, 1, 1, 1, 1, 1], catches: [] } as const;
  const game = new Game(free);
  game.slide(0, 1);
  game.slide(0, 3);
  assert.equal(game.moveCount, 1);
  game.slide(0, 0);
  assert.equal(game.moveCount, 0);
  assert.equal(game.undo(), null);
});

test('undo walks all the way back, and slides stop at obstacles', () => {
  const rng = new Rng('undo');
  const game = new Game(design);
  for (let i = 0; i < 100 && !game.open; i++) {
    const panel = rng.int(6);
    const [lo, hi] = game.range(panel);
    game.slide(panel, rng.int(2) ? 99 : -99);
    assert.ok([lo, hi].includes(game.positions[panel]!));
  }
  while (game.undo());
  assert.deepEqual(game.positions, [0, 0, 0, 0, 0, 0]);
  assert.equal(game.moveCount, 0);
});

test('an open box takes no more moves until it is reset', () => {
  const game = new Game(design);
  for (let m = game.best(); m; m = game.best()) game.slide(m.panel, m.to);
  for (let panel = 0; panel < 6; panel++) assert.equal(game.slide(panel, 0), null);
  game.reset();
  assert.equal(game.open, false);
});
