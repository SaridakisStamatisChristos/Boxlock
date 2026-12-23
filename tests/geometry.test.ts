import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CATCH_SITES, DIFFICULTIES, LID, Rng, decode, generate, isOpen, normalAxis, normalSign, slideAxis, solve,
  type Catch, type Design,
} from '../src/core/index.ts';
import {
  GROOVE_WIDTH, HALF, PIN_RADIUS, STEP, THICK, exitSlot, grooveCell, offsetOf, partsAt, pinCentre, type Part,
} from '../src/core/geometry.ts';
import { randomDesign } from './helpers.ts';

const overlap = (a: Part, b: Part): boolean => [0, 1, 2].every((k) => a.min[k]! < b.max[k]! && b.min[k]! < a.max[k]!);

/** Pairs that touch by construction: parts of one board, and a pin inside a board it has a groove in. */
function mayMeet(design: Design, a: Part, b: Part): boolean {
  if (a.panel === b.panel) return true;
  const [pin, board] = a.kind === 'pin' ? [a, b] : [b, a];
  return pin.kind === 'pin' && board.kind === 'board'
    && design.catches.some((c) => c.pin === pin.panel && c.groove === board.panel);
}

test('no two parts meet in any reachable position', () => {
  for (const { id } of DIFFICULTIES) {
    const { design } = generate('Collision', id);
    for (const s of solve(design).order) {
      const parts = partsAt(design, decode(s, design.notches));
      for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) {
        if (!mayMeet(design, parts[i]!, parts[j]!)) {
          assert.ok(!overlap(parts[i]!, parts[j]!), `${parts[i]!.kind} ${parts[i]!.panel} hits ${parts[j]!.kind} ${parts[j]!.panel}`);
        }
      }
    }
  }
});

test('worst case: all twelve catches at full travel in every direction still clear each other', () => {
  const rng = new Rng('extremes');
  for (let round = 0; round < 64; round++) {
    const signs = Array.from({ length: 6 }, (_, i) => ((round >> i) & 1 ? 1 : -1) as 1 | -1);
    const design: Design = {
      notches: [5, 5, 5, 5, 5, 5], signs,
      catches: CATCH_SITES.map((s) => ({ ...s, rows: [31, 31, 31, 31, 31] })),
    };
    for (let k = 0; k < 40; k++) {
      const at = Array.from({ length: 6 }, () => (k < 20 ? 4 * rng.int(2) : rng.int(5)));
      const parts = partsAt(design, at);
      for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) {
        if (!mayMeet(design, parts[i]!, parts[j]!)) assert.ok(!overlap(parts[i]!, parts[j]!));
      }
    }
  }
});

/** Is the pin, as drawn, inside the groove, as drawn? Uses coordinates only. */
function pinFits(design: Design, c: Catch, at: readonly number[], lift = 0): boolean {
  const centre = pinCentre(design, c, at[c.pin]!);
  centre[2] += lift;
  const along = centre[slideAxis(c.groove)]! - offsetOf(design, c.groove, at[c.groove]!);
  const across = centre[slideAxis(c.pin)]!;
  const slack = GROOVE_WIDTH / 2 - PIN_RADIUS + 1e-9;
  const near = (x: number, a: number, b: number): boolean => x >= Math.min(a, b) - slack && x <= Math.max(a, b) + slack;
  for (let p = 0; p < c.rows.length; p++) for (let q = 0; q < design.notches[c.groove]!; q++) {
    if (!((c.rows[p]! >> q) & 1)) continue;
    const cell = grooveCell(design, c, p, q);
    if (near(along, cell.along, cell.along) && near(across, cell.across, cell.across)) return true;
    // Neighbouring carved cells are joined into one channel.
    if ((c.rows[p]! >> (q + 1)) & 1) {
      const next = grooveCell(design, c, p, q + 1);
      if (near(along, cell.along, next.along) && near(across, cell.across, cell.across)) return true;
    }
  }
  const slot = exitSlot(design, c);
  return slot !== null && near(across, slot.across, slot.across) && near(along, slot.from, slot.to + 100);
}

test('pins sit in carved wood exactly when the model says a position is legal', () => {
  const rng = new Rng('pins');
  for (let i = 0; i < 60; i++) {
    const design = randomDesign(rng, 5);
    for (let k = 0; k < 200; k++) {
      const at = design.notches.map((n) => rng.int(n));
      for (const c of design.catches) {
        const legal = ((c.rows[at[c.pin]!]! >> at[c.groove]!) & 1) === 1;
        assert.equal(pinFits(design, c, at), legal);
      }
    }
  }
});

test('grooves stay on their boards and opposite grooves never run together', () => {
  for (const sign of [1, -1] as const) {
    const design: Design = { notches: [5, 5, 5, 5, 5, 5], signs: [sign, sign, sign, sign, sign, sign], catches: [] };
    for (let groove = 0; groove < 6; groove++) {
      const spans = CATCH_SITES.filter((s) => s.groove === groove).map((site) => {
        const xs = [0, 4].map((q) => grooveCell(design, { ...site, rows: [] }, 0, q).along);
        return [Math.min(...xs) - GROOVE_WIDTH / 2, Math.max(...xs) + GROOVE_WIDTH / 2] as const;
      }).sort((a, b) => a[0] - b[0]);
      assert.ok(spans[0]![1] < spans[1]![0]);
      assert.ok(spans[0]![0] > -(HALF + THICK) && spans[1]![1] < HALF + THICK);
    }
  }
  assert.ok(GROOVE_WIDTH < STEP);
});

test('the lid lifts straight off when open, and its pins hold it down until then', () => {
  for (const { id } of DIFFICULTIES) {
    const { design } = generate('Lift', id);
    const lidCatches = design.catches.filter((c) => c.pin === LID);
    for (const s of solve(design).order) {
      const at = decode(s, design.notches);
      const canLift = [...Array(121).keys()].every((mm) => lidCatches.every((c) => pinFits(design, c, at, mm / 2)));
      assert.equal(canLift, isOpen(design, at));
      if (!canLift) continue;
      const parts = partsAt(design, at);
      const lid = parts.filter((p) => p.panel === LID);
      const rest = parts.filter((p) => p.panel !== LID);
      for (const a of lid) for (const b of rest) {
        const lifted: Part = { ...a, max: [a.max[0], a.max[1], a.max[2] + 200] };
        if (!mayMeet(design, a, b)) assert.ok(!overlap(lifted, b), `lifting ${a.kind} hits ${b.kind} ${b.panel}`);
      }
    }
  }
});

test('boards that share an edge slide at right angles', () => {
  for (const { pin, groove } of CATCH_SITES) {
    assert.notEqual(slideAxis(pin), slideAxis(groove));
    assert.equal(slideAxis(groove), normalAxis(pin));
    assert.ok(Math.abs(normalSign(pin)) === 1);
  }
});
