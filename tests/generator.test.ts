import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DIFFICULTIES, LID, PANELS, Solver, catchNecessity, certify, checkCertificate, decode, fingerprint, generate, solve,
  validateDesign,
} from '../src/core/index.ts';

const NAMES = ['Ada', 'Σταμάτης', '木村', 'O’Brien', 'x', 'Zoë 🗝️', 'a'.repeat(40), '0', '__proto__', 'مريم', 'Иван', 'Lee'];

for (const level of DIFFICULTIES) {
  test(`${level.label}: every box opens, uses all six boards, and has no idle parts`, () => {
    for (const name of NAMES) {
      const { design } = generate(name, level.id);
      validateDesign(design);
      const s = solve(design);
      assert.ok(s.fewest >= level.moves[0] && s.fewest <= level.moves[1], `${name}: ${s.fewest} moves`);
      assert.equal(new Set(s.path.map((m) => m.panel)).size, PANELS);
      assert.ok(design.catches.some((c) => c.pin === LID), 'the lid must be captive');
      for (const without of catchNecessity(design)) assert.ok(without >= 1 && without < s.fewest);
      assert.ok(checkCertificate(certify(design, s)).valid);

      // Every carved cell is used by some reachable position, apart from the lid's release cells.
      const used = new Set<string>();
      for (const state of s.order) {
        const at = decode(state, design.notches);
        design.catches.forEach((c, i) => used.add(`${i}/${at[c.pin]}/${at[c.groove]}`));
      }
      const last = design.notches[LID]! - 1;
      design.catches.forEach((c, i) => c.rows.forEach((row, p) => {
        for (let q = 0; q < design.notches[c.groove]!; q++) {
          if ((c.groove === LID && q === last) || (c.pin === LID && p === last)) continue;
          assert.equal(((row >> q) & 1) === 1, used.has(`${i}/${p}/${q}`));
        }
      }));
    }
  });
}

test('the same name always makes the same box (changing these needs a new GENERATOR_VERSION)', () => {
  const got = DIFFICULTIES.flatMap((d) => ['Ada', 'Σταμάτης'].map((n) => {
    const { design } = generate(n, d.id);
    return `${n} ${d.id} ${new Solver(design.notches).search(design, true)} ${fingerprint(design).slice(0, 16)}`;
  }));
  assert.deepEqual(got, GOLDEN);
});
const GOLDEN = [
  'Ada trinket 12 03f2c77d66c8a926',
  'Σταμάτης trinket 10 42ddc91d01124a81',
  'Ada keepsake 21 f3e8daef3fbb5f8b',
  'Σταμάτης keepsake 23 aa088350313eb24a',
  'Ada heirloom 45 2fb10b5266ca1dbd',
  'Σταμάτης heirloom 39 bbabdf7e9c577bfa',
  'Ada vault 76 59168b1ac8c773e0',
  'Σταμάτης vault 85 a444118ad97666ee',
];

test('different names and levels make different boxes', () => {
  const prints = new Set<string>();
  for (let i = 0; i < 60; i++) prints.add(fingerprint(generate(`guest ${i}`, 'trinket').design));
  for (const d of DIFFICULTIES) prints.add(fingerprint(generate('guest 0', d.id).design));
  assert.equal(prints.size, 63);
});

test('unknown levels are refused', () => assert.throws(() => generate('Ada', 'nope'), RangeError));
