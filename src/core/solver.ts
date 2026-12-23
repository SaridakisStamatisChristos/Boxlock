import { LID, PANELS, decode, stridesOf, type Design, type Move } from './model.ts';

/**
 * Exact breadth-first search. One move is one uninterrupted slide of one board, however far.
 *
 * Each board's legal notches are a bitmask: the AND of one table row per catch that touches it.
 * A slide reaches the run of set bits around the current notch, so a state expands without
 * testing notches against catches one at a time.
 */

export interface Solution {
  readonly opens: boolean;
  /** Fewest moves to release the lid, or −1 when the box cannot open. */
  readonly fewest: number;
  readonly path: readonly Move[];
  /** Number of distinct shortest move sequences. */
  readonly shortestPaths: bigint;
  /** Every reachable state in breadth-first order; open states are terminal. */
  readonly order: Int32Array;
  /** Move distance from closed, by state; −1 means unreachable. */
  readonly depth: Int16Array;
  /** Greatest distance of any reachable state from the closed box. */
  readonly deepest: number;
}

const NO_PARTNER = 7;

export class Solver {
  readonly notches: readonly number[];
  readonly strides: readonly number[];
  readonly size: number;
  private readonly depth: Int16Array;
  private readonly queue: Int32Array;
  private queued = 0;
  /** table[panel*4+slot] → partner board, and 5 masks per slot. */
  private readonly partner = new Uint8Array(PANELS * 4);
  private readonly masks = new Uint8Array(PANELS * 4 * 8);

  constructor(notches: readonly number[]) {
    this.notches = notches;
    this.strides = stridesOf(notches);
    this.size = notches.reduce((a, b) => a * b, 1);
    this.depth = new Int16Array(this.size).fill(-1);
    this.queue = new Int32Array(this.size);
  }

  private load(design: Design): void {
    this.partner.fill(NO_PARTNER);
    const used = [0, 0, 0, 0, 0, 0];
    for (const c of design.catches) {
      const g = c.groove * 4 + used[c.groove]!++;
      this.partner[g] = c.pin;
      for (let p = 0; p < c.rows.length; p++) this.masks[g * 8 + p] = c.rows[p]!;
      const f = c.pin * 4 + used[c.pin]!++;
      this.partner[f] = c.groove;
      for (let q = 0; q < this.notches[c.groove]!; q++) {
        let column = 0;
        for (let p = 0; p < c.rows.length; p++) column |= ((c.rows[p]! >> q) & 1) << p;
        this.masks[f * 8 + q] = column;
      }
    }
  }

  /**
   * Fills `depth` and `queue`; returns the fewest moves to open, or −1. With `stopAtOpen` the
   * search ends at the first open state, which is enough for the count but not for a proof.
   */
  search(design: Design, stopAtOpen: boolean): number {
    this.load(design);
    const { depth, queue, partner, masks, notches, strides } = this;
    for (let i = 0; i < this.queued; i++) depth[queue[i]!] = -1;
    const pos = new Uint8Array(8);
    const lidGoal = notches[LID]! - 1;
    let tail = 0;
    let fewest = -1;
    queue[tail++] = 0;
    depth[0] = 0;
    for (let head = 0; head < tail; head++) {
      const state = queue[head]!;
      let rest = state;
      for (let i = 0; i < PANELS; i++) {
        const n = notches[i]!;
        const q = (rest / n) | 0;
        pos[i] = rest - q * n;
        rest = q;
      }
      if (pos[LID] === lidGoal) continue;
      const next = depth[state]! + 1;
      for (let panel = 0; panel < PANELS; panel++) {
        let mask = (1 << notches[panel]!) - 1;
        for (let slot = panel * 4; slot < panel * 4 + 4; slot++) {
          const other = partner[slot]!;
          if (other === NO_PARTNER) break;
          mask &= masks[slot * 8 + pos[other]!]!;
        }
        const here = pos[panel]!;
        const stride = strides[panel]!;
        for (let to = here + 1, s = state + stride; (mask >> to) & 1; to++, s += stride) {
          if (depth[s] === -1) {
            depth[s] = next;
            queue[tail++] = s;
            if (panel === LID && to === lidGoal && fewest === -1) fewest = next;
          }
        }
        for (let to = here - 1, s = state - stride; to >= 0 && (mask >> to) & 1; to--, s -= stride) {
          if (depth[s] === -1) {
            depth[s] = next;
            queue[tail++] = s;
          }
        }
      }
      if (stopAtOpen && fewest !== -1) break;
    }
    this.queued = tail;
    return fewest;
  }

  /** States visited by the last search. */
  get visited(): number {
    return this.queued;
  }

  visitedState(index: number): number {
    return this.queue[index]!;
  }

  isOpen(state: number): boolean {
    return Math.floor(state / this.strides[LID]!) % this.notches[LID]! === this.notches[LID]! - 1;
  }

  /** States from closed to the first open state found, one slide apart; empty if none is reachable. */
  trace(): number[] {
    let state = -1;
    for (let i = 0; i < this.queued && state === -1; i++) if (this.isOpen(this.queue[i]!)) state = this.queue[i]!;
    if (state === -1) return [];
    const states = [state];
    while (state !== 0) {
      const d = this.depth[state]! - 1;
      state = this.slides(state).find((s) => this.depth[s] === d && !this.isOpen(s))!;
      states.push(state);
    }
    return states.reverse();
  }

  /** All states one slide away from `state`; open states have none, because the lid has come off. */
  neighbours(state: number): number[] {
    return this.isOpen(state) ? [] : this.slides(state);
  }

  /** One slide in either direction from any state; reads the design loaded by the last search. */
  private slides(state: number): number[] {
    const pos = decode(state, this.notches);
    const out: number[] = [];
    for (let panel = 0; panel < PANELS; panel++) {
      let mask = (1 << this.notches[panel]!) - 1;
      for (let slot = panel * 4; slot < panel * 4 + 4 && this.partner[slot] !== NO_PARTNER; slot++) {
        mask &= this.masks[slot * 8 + pos[this.partner[slot]!]!]!;
      }
      const stride = this.strides[panel]!;
      for (let to = pos[panel]! + 1; (mask >> to) & 1; to++) out.push(state + (to - pos[panel]!) * stride);
      for (let to = pos[panel]! - 1; to >= 0 && (mask >> to) & 1; to--) out.push(state + (to - pos[panel]!) * stride);
    }
    return out;
  }

  /** Exhausts the reachable states and extracts one shortest opening sequence. */
  solve(design: Design): Solution {
    const fewest = this.search(design, false);
    const order = this.queue.slice(0, this.queued);
    const depth = this.depth.slice();
    let deepest = 0;
    for (const s of order) deepest = Math.max(deepest, depth[s]!);
    if (fewest === -1) return { opens: false, fewest, path: [], shortestPaths: 0n, order, depth, deepest };

    const ways = new Map<number, bigint>([[0, 1n]]);
    let shortestPaths = 0n;
    for (const s of order) {
      const d = depth[s]!;
      if (d > fewest) break;
      if (d === fewest) {
        if (this.isOpen(s)) shortestPaths += ways.get(s)!;
        continue;
      }
      for (const t of this.neighbours(s)) {
        if (depth[t] === d + 1) ways.set(t, (ways.get(t) ?? 0n) + ways.get(s)!);
      }
    }
    const path = movesBetween(this.trace(), this.notches);
    return { opens: true, fewest, path, shortestPaths, order, depth, deepest };
  }
}

function movesBetween(states: readonly number[], notches: readonly number[]): Move[] {
  const moves: Move[] = [];
  for (let i = 1; i < states.length; i++) {
    const a = decode(states[i - 1]!, notches);
    const b = decode(states[i]!, notches);
    const panel = a.findIndex((p, k) => p !== b[k]);
    moves.push({ panel, from: a[panel]!, to: b[panel]! });
  }
  return moves;
}

export const solve = (design: Design): Solution => new Solver(design.notches).solve(design);

/**
 * Moves left to open from every reachable state. Slides are reversible, so distances to the
 * open states come from one breadth-first sweep that starts at all of them together.
 */
export function distancesToOpen(design: Design): Int16Array {
  const solver = new Solver(design.notches);
  solver.search(design, false);
  const left = new Int16Array(solver.size).fill(-1);
  const reached: number[] = [];
  const incoming = new Map<number, number[]>();
  for (let i = 0; i < solver.visited; i++) {
    const s = solver.visitedState(i);
    for (const t of solver.neighbours(s)) {
      const from = incoming.get(t);
      if (from) from.push(s);
      else incoming.set(t, [s]);
    }
    if (solver.isOpen(s)) {
      left[s] = 0;
      reached.push(s);
    }
  }
  for (let head = 0; head < reached.length; head++) {
    const t = reached[head]!;
    for (const s of incoming.get(t) ?? []) {
      if (left[s] === -1) {
        left[s] = left[t]! + 1;
        reached.push(s);
      }
    }
  }
  return left;
}
