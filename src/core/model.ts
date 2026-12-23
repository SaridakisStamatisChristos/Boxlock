/**
 * The mechanism.
 *
 * Six boards close a cube. Each slides along one axis, and the axes are assigned
 * cyclically (X boards slide along y, Y boards along z, Z boards along x). For any two
 * neighbouring boards, exactly one then slides along their shared edge. That board carries
 * a tab with a pin; the pin rides in a groove cut into the other board. Because the two
 * boards move at right angles, the pin's place in the groove is the pair
 * (pin board notch, groove board notch): the carved shape IS the joint state space.
 */

export const PANELS = 6;
export const LID = 4;
export const MIN_NOTCHES = 2;
export const MAX_NOTCHES = 5;

/** Panel index: 0 +x, 1 −x, 2 +y, 3 −y, 4 +z (the lid), 5 −z. */
export const PANEL_NAMES = ['right', 'left', 'back', 'front', 'lid', 'base'] as const;

export const normalAxis = (panel: number): number => panel >> 1;
export const normalSign = (panel: number): 1 | -1 => ((panel & 1) === 0 ? 1 : -1);
export const slideAxis = (panel: number): number => (normalAxis(panel) + 1) % 3;

export interface Catch {
  /** Board that carries the pin. */
  readonly pin: number;
  /** Board that has the groove cut into it. */
  readonly groove: number;
  /** rows[p] has bit q set when the groove is carved at (pin board notch p, groove board notch q). */
  readonly rows: readonly number[];
}

export interface Design {
  /** Number of notches (stopping places) of each board; notch 0 is closed. */
  readonly notches: readonly number[];
  /** Direction each board slides along its axis. */
  readonly signs: readonly (1 | -1)[];
  readonly catches: readonly Catch[];
}

export interface Move {
  readonly panel: number;
  readonly from: number;
  readonly to: number;
}

/** The twelve (pin, groove) board pairs the geometry permits. */
export const CATCH_SITES: readonly { readonly pin: number; readonly groove: number }[] = (() => {
  const sites = [];
  for (let groove = 0; groove < PANELS; groove++) {
    const axis = (normalAxis(groove) + 1) % 3;
    for (const pin of [axis * 2, axis * 2 + 1]) sites.push({ pin, groove });
  }
  return sites;
})();

export class DesignError extends Error {
  override name = 'DesignError';
}

/** Rejects any design the geometry or the solver's assumptions do not cover. */
export function validateDesign(design: Design): void {
  const fail = (why: string): never => {
    throw new DesignError(why);
  };
  const { notches, signs, catches } = design;
  if (notches.length !== PANELS) fail(`expected ${PANELS} notch counts, got ${notches.length}`);
  if (signs.length !== PANELS) fail(`expected ${PANELS} signs, got ${signs.length}`);
  for (const n of notches) {
    if (!Number.isInteger(n) || n < MIN_NOTCHES || n > MAX_NOTCHES) fail(`notch count out of range: ${n}`);
  }
  for (const s of signs) if (s !== 1 && s !== -1) fail(`sign must be 1 or -1, got ${s}`);
  const seen = new Set<number>();
  for (const c of catches) {
    if (!CATCH_SITES.some((s) => s.pin === c.pin && s.groove === c.groove)) {
      fail(`boards ${c.pin} and ${c.groove} cannot share a catch`);
    }
    const key = c.pin * PANELS + c.groove;
    if (seen.has(key)) fail(`duplicate catch between ${c.pin} and ${c.groove}`);
    seen.add(key);
    const width = notches[c.groove]!;
    if (c.rows.length !== notches[c.pin]) fail(`catch ${c.pin}/${c.groove} has ${c.rows.length} rows`);
    for (const row of c.rows) {
      if (!Number.isInteger(row) || row < 0 || row >= 1 << width) fail(`catch ${c.pin}/${c.groove} row out of range`);
    }
    if ((c.rows[0]! & 1) === 0) fail(`catch ${c.pin}/${c.groove} blocks the closed position`);
    // The lid lifts off from its last notch, so its pins and grooves must be clear all along it.
    if (c.groove === LID && c.rows.some((row) => ((row >> (width - 1)) & 1) === 0)) {
      fail(`catch ${c.pin}/${c.groove} blocks the lid's release notch`);
    }
    if (c.pin === LID && c.rows[c.rows.length - 1] !== (1 << width) - 1) {
      fail(`catch ${c.pin}/${c.groove} blocks the lid's release notch`);
    }
  }
}

/** Mixed-radix weights: state = Σ position[i] · stride[i]. */
export function stridesOf(notches: readonly number[]): number[] {
  const strides: number[] = [];
  let weight = 1;
  for (const n of notches) {
    strides.push(weight);
    weight *= n;
  }
  return strides;
}

export function encode(positions: readonly number[], notches: readonly number[]): number {
  let state = 0;
  for (let i = PANELS - 1; i >= 0; i--) state = state * notches[i]! + positions[i]!;
  return state;
}

export function decode(state: number, notches: readonly number[]): number[] {
  const positions: number[] = [];
  for (const n of notches) {
    positions.push(state % n);
    state = Math.floor(state / n);
  }
  return positions;
}

/** Bit q is set when `panel` may rest at notch q, given where every other board stands. */
export function allowedNotches(design: Design, positions: readonly number[], panel: number): number {
  let mask = (1 << design.notches[panel]!) - 1;
  for (const c of design.catches) {
    if (c.groove === panel) mask &= c.rows[positions[c.pin]!]!;
    else if (c.pin === panel) {
      const bit = 1 << positions[c.groove]!;
      for (let p = 0; p < c.rows.length; p++) if ((c.rows[p]! & bit) === 0) mask &= ~(1 << p);
    }
  }
  return mask;
}

/** The furthest notches `panel` can reach in one slide, as an inclusive range. */
export function slideRange(design: Design, positions: readonly number[], panel: number): [number, number] {
  const mask = allowedNotches(design, positions, panel);
  let lo = positions[panel]!;
  let hi = lo;
  while (lo > 0 && (mask >> (lo - 1)) & 1) lo--;
  while ((mask >> (hi + 1)) & 1) hi++;
  return [lo, hi];
}

/** Which catches stop `panel` from taking one more step in `direction`. */
export function blockersOf(
  design: Design,
  positions: readonly number[],
  panel: number,
  direction: 1 | -1,
): number[] {
  const next = positions[panel]! + direction;
  if (next < 0 || next >= design.notches[panel]!) return [];
  const blocked: number[] = [];
  design.catches.forEach((c, index) => {
    if (c.pin !== panel && c.groove !== panel) return;
    const p = c.pin === panel ? next : positions[c.pin]!;
    const q = c.groove === panel ? next : positions[c.groove]!;
    if (((c.rows[p]! >> q) & 1) === 0) blocked.push(index);
  });
  return blocked;
}

export const isOpen = (design: Design, positions: readonly number[]): boolean =>
  positions[LID] === design.notches[LID]! - 1;
