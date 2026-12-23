import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { MAX_NAME_LENGTH, Rng, displayName, seedName, sha256Hex } from '../src/core/index.ts';

test('SHA-256 matches Node for every padding boundary and for non-Latin text', () => {
  const texts = ['', 'abc', 'Σταμάτης', '木箱 🗝️'];
  for (let n = 50; n <= 135; n++) texts.push('x'.repeat(n));
  for (const text of texts) {
    assert.equal(sha256Hex(text), createHash('sha256').update(text, 'utf8').digest('hex'));
  }
});

test('the random stream is frozen', () => {
  const rng = new Rng('boxlock');
  assert.deepEqual([rng.u32(), rng.u32(), rng.u32(), rng.int(100)], FROZEN);
});
const FROZEN = [1621791018, 49522913, 3740138324, 53];

test('bounded integers stay in range and cover it', () => {
  const rng = new Rng('range');
  const seen = new Set<number>();
  for (let i = 0; i < 2000; i++) seen.add(rng.int(7));
  assert.deepEqual([...seen].sort(), [0, 1, 2, 3, 4, 5, 6]);
});

test('names that read the same make the same box', () => {
  assert.equal(seedName('  ADA \n Lovelace '), seedName('ada lovelace'));
  assert.equal(seedName('ΣΤΑΜΆΤΗΣ'), seedName('Σταμάτης'));
  assert.equal(seedName('Zoe\u0308'), seedName('Zoë'));
  assert.notEqual(seedName('Σταμάτης'), seedName('Σταματης'));
});

test('awkward names are handled', () => {
  for (const blank of ['', '   ', '\n\t', '\u0000']) assert.throws(() => displayName(blank), RangeError);
  assert.equal(displayName('\ud800'), '\ufffd');
  assert.equal(Array.from(displayName('😀'.repeat(200))).length, MAX_NAME_LENGTH);
});
