import {
  CATCH_SITES, LID, PANELS, decode, validateDesign, type Catch, type Design,
} from './model.ts';
import { seedName } from './name.ts';
import { Rng } from './rng.ts';
import { Solver } from './solver.ts';

/** Bump when any change here would alter the box a name produces. */
export const GENERATOR_VERSION = 1;

export interface Difficulty {
  readonly id: string;
  readonly label: string;
  /** Fewest-moves range the box is built to land in. */
  readonly moves: readonly [number, number];
  readonly notches: readonly number[];
  /** Search budget, counted in solver calls so the result never depends on the clock. */
  readonly climb: number;
  readonly widen: number;
  /** Reachable positions beyond this earn nothing; it keeps boards from hanging loose. */
  readonly roomy: number;
}

export const DIFFICULTIES: readonly Difficulty[] = [
  { id: 'trinket', label: 'Trinket', moves: [8, 12], notches: [3, 3, 4], climb: 6000, widen: 1500, roomy: 120 },
  { id: 'keepsake', label: 'Keepsake', moves: [18, 26], notches: [3, 4, 4, 5], climb: 12000, widen: 2500, roomy: 400 },
  { id: 'heirloom', label: 'Heirloom', moves: [36, 50], notches: [4, 5, 5], climb: 24000, widen: 3000, roomy: 900 },
  { id: 'vault', label: 'Vault', moves: [72, 96], notches: [5], climb: 60000, widen: 3000, roomy: 1600 },
];

export function difficultyById(id: string): Difficulty {
  const found = DIFFICULTIES.find((d) => d.id === id);
  if (!found) throw new RangeError(`Unknown difficulty: ${id}`);
  return found;
}

export interface Box {
  readonly name: string;
  readonly difficulty: string;
  readonly design: Design;
  /** Attempts used, for diagnostics. */
  readonly attempts: number;
}

interface Draft {
  pin: number;
  groove: number;
  rows: number[];
}

const MAX_ATTEMPTS = 200;

export function generate(rawName: string, difficultyId = 'keepsake'): Box {
  const difficulty = difficultyById(difficultyId);
  const name = seedName(rawName);
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const rng = new Rng(`boxlock/${GENERATOR_VERSION}/${difficulty.id}/${attempt}/${name}`);
    const design = attemptDesign(rng, difficulty);
    if (design) {
      validateDesign(design);
      return { name, difficulty: difficulty.id, design, attempts: attempt };
    }
  }
  throw new Error(`No ${difficulty.label} box found for this name after ${MAX_ATTEMPTS} attempts`);
}

function attemptDesign(rng: Rng, difficulty: Difficulty): Design | null {
  const notches = Array.from({ length: PANELS }, () => rng.pick(difficulty.notches));
  const signs = notches.map(() => (rng.int(2) === 0 ? 1 : -1) as 1 | -1);
  const target = difficulty.moves[0] + rng.int(difficulty.moves[1] - difficulty.moves[0] + 1);
  const catches: Draft[] = CATCH_SITES.map((site) => ({
    ...site,
    rows: Array.from({ length: notches[site.pin]! }, () => (1 << notches[site.groove]!) - 1),
  }));
  const draft = { notches, signs, catches };
  const solver = new Solver(notches);

  if (!climb(rng, solver, draft, target, difficulty.climb)) return null;
  widen(rng, solver, draft, target, difficulty);
  const design = strip(solver, draft, target);
  // A lid pin in a back or front groove is what stops the lid lifting off early.
  const captive = design.catches.some((c) => c.pin === LID);
  return captive && boardsUsed(solver, design) === PANELS ? design : null;
}

/** Cells that must stay carved: the closed position, and the lid's release notch. */
function isFixed(c: Draft, p: number, q: number, notches: readonly number[]): boolean {
  if (p === 0 && q === 0) return true;
  if (c.groove === LID && q === notches[LID]! - 1) return true;
  return c.pin === LID && p === notches[LID]! - 1;
}

/** Carves or fills one to three random groove cells. Returns the undo. */
function mutate(rng: Rng, draft: { notches: number[]; catches: Draft[] }): () => void {
  const flips: [Draft, number, number][] = [];
  const count = 1 + rng.int(3);
  for (let i = 0; i < count; i++) {
    const c = rng.pick(draft.catches);
    const p = rng.int(draft.notches[c.pin]!);
    const q = rng.int(draft.notches[c.groove]!);
    if (isFixed(c, p, q, draft.notches)) continue;
    c.rows[p]! ^= 1 << q;
    flips.push([c, p, q]);
  }
  return () => {
    for (const [c, p, q] of flips) c.rows[p]! ^= 1 << q;
  };
}

/** Threshold-accepting climb until the shortest solution is exactly `target` moves long. */
function climb(
  rng: Rng, solver: Solver, draft: { notches: number[]; catches: Draft[]; signs: (1 | -1)[] },
  target: number, budget: number,
): boolean {
  let current = solver.search(draft, true);
  for (let i = 0; i < budget && current !== target; i++) {
    const undo = mutate(rng, draft);
    const slack = rng.int(3) === 0 ? rng.int(1 + Math.floor((3 * (budget - i)) / budget)) : 0;
    const fewest = solver.search(draft, true);
    if (fewest >= 1 && fewest <= target && fewest >= current - slack) current = fewest;
    else undo();
  }
  return current === target;
}

/** Holds the depth fixed while adding places to wander and bringing every board into the solution. */
function widen(
  rng: Rng, solver: Solver, draft: { notches: number[]; catches: Draft[]; signs: (1 | -1)[] },
  target: number, difficulty: Difficulty,
): void {
  const score = (): number => {
    if (solver.search(draft, false) !== target) return -1;
    return Math.min(solver.visited, difficulty.roomy) + boardsOnTrace(solver) * difficulty.roomy;
  };
  let current = score();
  for (let i = 0; i < difficulty.widen; i++) {
    const undo = mutate(rng, draft);
    const next = score();
    if (next >= current) current = next;
    else undo();
  }
}

/**
 * Leaves only what matters: fills groove cells no reachable position uses, and removes any
 * catch whose absence would not change the fewest moves. Filling a cell can make another catch
 * redundant, so the two steps alternate until nothing more comes out.
 */
function strip(solver: Solver, draft: Design, target: number): Design {
  let catches = fillUnused(solver, draft);
  for (let i = 0; i < catches.length; ) {
    const without = catches.filter((_, k) => k !== i);
    if (solver.search({ ...draft, catches: without }, true) === target) {
      catches = fillUnused(solver, { ...draft, catches: without });
      i = 0;
    } else i++;
  }
  return { notches: draft.notches, signs: draft.signs, catches };
}

function fillUnused(solver: Solver, design: Design): Catch[] {
  const { notches, catches } = design;
  solver.search(design, false);
  const used = catches.map((c) => c.rows.map(() => 0));
  for (let i = 0; i < solver.visited; i++) {
    const pos = decode(solver.visitedState(i), notches);
    catches.forEach((c, k) => {
      used[k]![pos[c.pin]!]! |= 1 << pos[c.groove]!;
    });
  }
  const last = notches[LID]! - 1;
  return catches.map((c, k) => ({
    pin: c.pin,
    groove: c.groove,
    rows: used[k]!.map((row, p) => {
      if (c.groove === LID) return row | (1 << last);
      return c.pin === LID && p === last ? (1 << notches[c.groove]!) - 1 : row;
    }),
  }));
}

function boardsOnTrace(solver: Solver): number {
  const trace = solver.trace();
  let moved = 0;
  for (let i = 1; i < trace.length; i++) {
    const step = Math.abs(trace[i]! - trace[i - 1]!);
    let panel = PANELS - 1;
    while (step < solver.strides[panel]!) panel--;
    moved |= 1 << panel;
  }
  let count = 0;
  for (; moved; moved &= moved - 1) count++;
  return count;
}

function boardsUsed(solver: Solver, design: Design): number {
  solver.search(design, false);
  return boardsOnTrace(solver);
}

/** For each catch, the fewest moves the box would need with that catch taken out. */
export function catchNecessity(design: Design): number[] {
  const solver = new Solver(design.notches);
  return design.catches.map((_, i) =>
    solver.search({ ...design, catches: design.catches.filter((__, k) => k !== i) }, true));
}
