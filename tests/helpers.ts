import { CATCH_SITES, LID, PANELS, Rng, type Catch, type Design } from '../src/core/index.ts';

/** Random legal designs, dense enough that some cannot be opened. */
export function randomDesign(rng: Rng, maxNotches = 4): Design {
  const notches = Array.from({ length: PANELS }, () => 2 + rng.int(maxNotches - 1));
  const signs = notches.map(() => (rng.int(2) ? 1 : -1) as 1 | -1);
  const last = notches[LID]! - 1;
  const density = 1 + rng.int(4);
  const catches: Catch[] = CATCH_SITES.filter(() => rng.int(4) > 0).map(({ pin, groove }) => ({
    pin,
    groove,
    rows: Array.from({ length: notches[pin]! }, (_, p) => {
      let row = 0;
      for (let q = 0; q < notches[groove]!; q++) {
        const fixed = (p === 0 && q === 0) || (groove === LID && q === last) || (pin === LID && p === last);
        if (fixed || rng.int(6) >= density) row |= 1 << q;
      }
      return row;
    }),
  }));
  return { notches, signs, catches };
}

const legal = (d: Design, at: readonly number[]): boolean =>
  d.catches.every((c) => (c.rows[at[c.pin]!]! & (1 << at[c.groove]!)) !== 0);

/** Deliberately plain reference search: string keys, notch-by-notch slides, no tables. */
export function referenceSearch(d: Design): { distance: Map<string, number>; fewest: number; ways: bigint } {
  const start = [0, 0, 0, 0, 0, 0];
  const distance = new Map([[start.join(), 0]]);
  let ways = new Map([[start.join(), 1n]]);
  let layer = [start];
  let fewest = -1;
  let total = 0n;
  for (let depth = 1; layer.length > 0; depth++) {
    const next: number[][] = [];
    const nextWays = new Map<string, bigint>();
    for (const at of layer) {
      if (at[LID] === d.notches[LID]! - 1) continue;
      for (let board = 0; board < PANELS; board++) for (const step of [-1, 1]) {
        const to = [...at];
        for (;;) {
          to[board]! += step;
          if (to[board]! < 0 || to[board]! >= d.notches[board]! || !legal(d, to)) break;
          const key = to.join();
          if (!distance.has(key)) {
            distance.set(key, depth);
            next.push([...to]);
          }
          if (distance.get(key) === depth) nextWays.set(key, (nextWays.get(key) ?? 0n) + ways.get(at.join())!);
        }
      }
    }
    if (fewest === -1) {
      const open = next.filter((at) => at[LID] === d.notches[LID]! - 1);
      if (open.length > 0) {
        fewest = depth;
        for (const at of open) total += nextWays.get(at.join())!;
      }
    }
    layer = next;
    ways = nextWays;
  }
  return { distance, fewest, ways: total };
}
