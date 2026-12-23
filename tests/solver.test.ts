import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DesignError, LID, Rng, allowedNotches, blockersOf, certify, checkCertificate, decode, distancesToOpen, encode,
  generate, isOpen, slideRange, solve, validateDesign, type Design,
} from '../src/core/index.ts';
import { randomDesign, referenceSearch } from './helpers.ts';

test('the solver agrees with a plain reference search on random and generated boxes', () => {
  const rng = new Rng('oracle');
  let sealed = 0;
  let deepest = 0;
  const designs = Array.from({ length: 400 }, (_, i) => randomDesign(rng, i % 2 ? 3 : 4));
  for (const level of ['trinket', 'keepsake', 'heirloom', 'vault']) {
    for (let i = 0; i < 6; i++) designs.push(generate(`oracle ${i}`, level).design);
  }
  for (const design of designs) {
    validateDesign(design);
    const got = solve(design);
    const want = referenceSearch(design);
    assert.equal(got.fewest, want.fewest);
    assert.equal(got.path.length, Math.max(0, want.fewest));
    assert.equal(got.shortestPaths, want.ways);
    assert.equal(got.order.length, want.distance.size);
    for (const s of got.order) assert.equal(got.depth[s], want.distance.get(decode(s, design.notches).join()));
    assert.ok(checkCertificate(certify(design, got)).valid);
    if (!got.opens) sealed++;
    deepest = Math.max(deepest, got.fewest);
  }
  assert.ok(sealed > 20, `only ${sealed} sealed boxes were exercised`);
  assert.ok(deepest >= 72, `deepest was ${deepest}`);
});

test('distance to open falls by exactly one along a best move, from everywhere', () => {
  const rng = new Rng('hints');
  for (let i = 0; i < 60; i++) {
    const design = randomDesign(rng, 3);
    const solution = solve(design);
    const left = distancesToOpen(design);
    assert.equal(left[0], solution.fewest);
    for (const s of solution.order) {
      const at = decode(s, design.notches);
      if (!solution.opens) assert.equal(left[s], -1);
      else if (isOpen(design, at)) assert.equal(left[s], 0);
      else {
        const next: number[] = [];
        for (let panel = 0; panel < 6; panel++) {
          const [lo, hi] = slideRange(design, at, panel);
          for (let to = lo; to <= hi; to++) if (to !== at[panel]) {
            next.push(left[encode(at.with(panel, to), design.notches)]!);
          }
        }
        assert.equal(Math.min(...next), left[s]! - 1);
      }
    }
  }
});

test('blockers explain exactly the steps that are not allowed', () => {
  const rng = new Rng('blockers');
  for (let i = 0; i < 40; i++) {
    const design = randomDesign(rng, 4);
    for (const s of solve(design).order) {
      const at = decode(s, design.notches);
      for (let panel = 0; panel < 6; panel++) for (const dir of [1, -1] as const) {
        const to = at[panel]! + dir;
        if (to < 0 || to >= design.notches[panel]!) continue;
        const allowed = ((allowedNotches(design, at, panel) >> to) & 1) === 1;
        assert.equal(blockersOf(design, at, panel, dir).length === 0, allowed);
      }
    }
  }
});

test('a box with no catches opens in one move, a walled-in lid never does', () => {
  const base = { notches: [2, 2, 2, 2, 3, 2], signs: [1, 1, 1, 1, 1, 1] } as const;
  assert.equal(solve({ ...base, catches: [] }).fewest, 1);
  const walled: Design = { ...base, catches: [{ pin: LID, groove: 2, rows: [0b11, 0b00, 0b11] }] };
  validateDesign(walled);
  const s = solve(walled);
  assert.equal(s.opens, false);
  assert.ok(checkCertificate(certify(walled, s)).valid);
});

test('designs the geometry cannot build are refused', () => {
  const ok: Design = { notches: [2, 2, 2, 2, 2, 2], signs: [1, 1, 1, 1, 1, 1], catches: [] };
  const bad: Design[] = [
    { ...ok, notches: [2, 2, 2] },
    { ...ok, notches: [1, 2, 2, 2, 2, 2] },
    { ...ok, notches: [2, 2, 2, 2, 2, 6] },
    { ...ok, catches: [{ pin: 0, groove: 1, rows: [3, 3] }] },
    { ...ok, catches: [{ pin: 0, groove: 2, rows: [3, 3] }] },
    { ...ok, catches: [{ pin: 2, groove: 0, rows: [2, 3] }] },
    { ...ok, catches: [{ pin: 2, groove: 0, rows: [3] }] },
    { ...ok, catches: [{ pin: 2, groove: 0, rows: [3, 4] }] },
    { ...ok, catches: [{ pin: 2, groove: 0, rows: [3, 3] }, { pin: 2, groove: 0, rows: [3, 3] }] },
    { ...ok, catches: [{ pin: 0, groove: LID, rows: [1, 3] }] },
    { ...ok, catches: [{ pin: LID, groove: 2, rows: [3, 1] }] },
  ];
  validateDesign(ok);
  for (const d of bad) assert.throws(() => validateDesign(d), DesignError);
});
