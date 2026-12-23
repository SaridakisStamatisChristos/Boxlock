import { sha256Hex } from './hash.ts';
import type { Design, Move } from './model.ts';
import type { Solution } from './solver.ts';

/**
 * A self-contained proof about one box, checkable without searching.
 *
 * `solution` shows the box opens in `fewestMoves`. `layers` shows nothing shorter exists: it
 * lists every reachable position with a label (its layer index) such that the closed box has
 * label 0, no single move raises the label by more than 1, no move leaves the listed positions,
 * and every open position has label ≥ `fewestMoves`. By induction a position labelled k needs
 * at least k moves. docs/PROOF.md spells this out.
 */
export interface Certificate {
  readonly format: 'boxlock-certificate';
  readonly version: 1;
  readonly name?: string;
  readonly design: {
    readonly notches: readonly number[];
    readonly signs: readonly number[];
    /** cells[p][q] is "." where the groove is carved and "#" where it is solid. */
    readonly catches: readonly { readonly pin: number; readonly groove: number; readonly cells: readonly string[] }[];
  };
  readonly designSha256: string;
  readonly claim: { readonly opens: boolean; readonly fewestMoves: number | null };
  /** [board, notch it slides to] */
  readonly solution: readonly (readonly [number, number])[];
  /** Position numbers: Σ notch[i] · Π notches[0..i−1]. */
  readonly layers: readonly (readonly number[])[];
}

export function cellsOf(rows: readonly number[], width: number): string[] {
  return rows.map((row) => Array.from({ length: width }, (_, q) => ((row >> q) & 1 ? '.' : '#')).join(''));
}

/** One line of text that names the mechanism; its hash identifies the box. */
export function canonicalDesign(design: Certificate['design']): string {
  const catches = design.catches.map((c) => `${c.pin}>${c.groove}:${c.cells.join('/')}`);
  return `boxlock-design-1|${design.notches.join(',')}|${design.signs.join(',')}|${catches.join('|')}`;
}

export function designJson(design: Design): Certificate['design'] {
  return {
    notches: [...design.notches],
    signs: [...design.signs],
    catches: design.catches.map((c) => ({
      pin: c.pin, groove: c.groove, cells: cellsOf(c.rows, design.notches[c.groove]!),
    })),
  };
}

export const fingerprint = (design: Design): string => sha256Hex(canonicalDesign(designJson(design)));

export function certify(design: Design, solution: Solution, name?: string): Certificate {
  const layers: number[][] = Array.from({ length: solution.deepest + 1 }, () => []);
  for (const state of solution.order) layers[solution.depth[state]!]!.push(state);
  for (const layer of layers) layer.sort((a, b) => a - b);
  return {
    format: 'boxlock-certificate',
    version: 1,
    ...(name === undefined ? {} : { name }),
    design: designJson(design),
    designSha256: fingerprint(design),
    claim: { opens: solution.opens, fewestMoves: solution.opens ? solution.fewest : null },
    solution: solution.path.map((m: Move) => [m.panel, m.to] as const),
    layers,
  };
}
