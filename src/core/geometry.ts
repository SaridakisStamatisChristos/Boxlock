import { LID, normalAxis, normalSign, slideAxis, type Catch, type Design } from './model.ts';

/**
 * Physical layout, in millimetres-as-drawn. Six identical boards pinwheel around a cube: each
 * overhangs along its own slide axis and stops short along its other axis, so every sliding
 * board passes its neighbours without touching. The eight corners are never crossed and hold
 * fixed brass blocks. tests/geometry.test.ts checks that no two parts meet in any reachable
 * position and that pins sit in carved wood exactly when the model says the position is legal.
 */
export const HALF = 50; // half the inner cube
export const THICK = 8; // board thickness
export const STEP = 7.5; // travel per notch
export const PIN_AT = 20; // pin distance from the board's centre line, across the edge
export const PIN_RADIUS = 2.4;
export const GROOVE_WIDTH = 6;
export const GROOVE_DEPTH = 4;
export const TAB_THICK = 4;
export const TAB_HALF = 3.6; // half the tab's width along its slide axis
export const CLEARANCE = 0.4;

export type Vec3 = [number, number, number];

export interface Part {
  readonly kind: 'board' | 'tab' | 'pin' | 'corner' | 'carcass';
  /** Board the part moves with, or −1 when fixed. */
  readonly panel: number;
  readonly min: Vec3;
  readonly max: Vec3;
}

export interface Cell2 {
  /** Groove board frame: `along` its slide axis, `across` the shared edge direction. */
  readonly along: number;
  readonly across: number;
}

export const offsetOf = (design: Design, panel: number, notch: number): number => design.signs[panel]! * notch * STEP;

/** Pin position along its own slide axis when its board stands at notch p, in box coordinates. */
export function pinTravel(design: Design, panel: number, notch: number): number {
  return design.signs[panel]! * STEP * (notch - (design.notches[panel]! - 1) / 2);
}

/** Centre of groove cell (p, q), in the groove board's own frame (its closed position). */
export function grooveCell(design: Design, c: Catch, p: number, q: number): Cell2 {
  return {
    along: normalSign(c.pin) * PIN_AT - design.signs[c.groove]! * q * STEP,
    across: pinTravel(design, c.pin, p),
  };
}

/** Pin centre in box coordinates; `depth` runs along the groove board's normal. */
export function pinCentre(design: Design, c: Catch, p: number): Vec3 {
  const v: Vec3 = [0, 0, 0];
  v[normalAxis(c.groove)] = normalSign(c.groove) * (HALF + GROOVE_DEPTH / 2);
  v[slideAxis(c.groove)] = normalSign(c.pin) * PIN_AT;
  v[slideAxis(c.pin)] = pinTravel(design, c.pin, p);
  return v;
}

/**
 * A lid pin in a back or front groove leaves through a slot that runs from the lid's release
 * row to the board's top edge. Returns its extent in the groove board's frame.
 */
export function exitSlot(design: Design, c: Catch): { across: number; from: number; to: number } | null {
  if (c.pin !== LID) return null;
  const last = design.notches[LID]! - 1;
  return { across: pinTravel(design, LID, last), from: PIN_AT, to: HALF + THICK };
}

function box(centre: Vec3, half: Vec3): { min: Vec3; max: Vec3 } {
  return {
    min: [centre[0] - half[0], centre[1] - half[1], centre[2] - half[2]],
    max: [centre[0] + half[0], centre[1] + half[1], centre[2] + half[2]],
  };
}

export function boardPart(panel: number): Part {
  const centre: Vec3 = [0, 0, 0];
  const half: Vec3 = [HALF - CLEARANCE, HALF - CLEARANCE, HALF - CLEARANCE];
  centre[normalAxis(panel)] = normalSign(panel) * (HALF + THICK / 2);
  half[normalAxis(panel)] = THICK / 2;
  half[slideAxis(panel)] = HALF + THICK;
  return { kind: 'board', panel, ...box(centre, half) };
}

/** The tab reaches in from the pin board, just under the groove board. Given at notch p. */
export function tabPart(design: Design, c: Catch, p: number): Part {
  const n = normalAxis(c.groove);
  const reach = slideAxis(c.groove); // also the pin board's normal axis
  const inner = PIN_AT - TAB_HALF;
  const centre: Vec3 = [0, 0, 0];
  const half: Vec3 = [0, 0, 0];
  centre[n] = normalSign(c.groove) * (HALF - CLEARANCE - TAB_THICK / 2);
  half[n] = TAB_THICK / 2;
  centre[reach] = normalSign(c.pin) * (inner + HALF) / 2;
  half[reach] = (HALF - inner) / 2;
  centre[slideAxis(c.pin)] = pinTravel(design, c.pin, p);
  half[slideAxis(c.pin)] = TAB_HALF;
  return { kind: 'tab', panel: c.pin, ...box(centre, half) };
}

export function pinPart(design: Design, c: Catch, p: number): Part {
  const half: Vec3 = [PIN_RADIUS, PIN_RADIUS, PIN_RADIUS];
  half[normalAxis(c.groove)] = GROOVE_DEPTH / 2 - CLEARANCE;
  return { kind: 'pin', panel: c.pin, ...box(pinCentre(design, c, p), half) };
}

export function fixedParts(): Part[] {
  const parts: Part[] = [];
  const inside = HALF - CLEARANCE * 2 - TAB_THICK - 1;
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) {
    const centre = [x, y, z].map((s) => s * (HALF + THICK / 2)) as Vec3;
    const half = THICK / 2 - CLEARANCE;
    parts.push({ kind: 'corner', panel: -1, ...box(centre, [half, half, half]) });
  }
  parts.push({ kind: 'carcass', panel: -1, min: [-inside, -inside, -inside], max: [inside, inside, inside] });
  return parts;
}

/** Every solid part with the boards standing at `positions`. */
export function partsAt(design: Design, positions: readonly number[]): Part[] {
  const parts = fixedParts();
  for (let panel = 0; panel < 6; panel++) {
    const b = boardPart(panel);
    const shift = offsetOf(design, panel, positions[panel]!);
    const min: Vec3 = [...b.min];
    const max: Vec3 = [...b.max];
    min[slideAxis(panel)]! += shift;
    max[slideAxis(panel)]! += shift;
    parts.push({ ...b, min, max });
  }
  for (const c of design.catches) {
    parts.push(tabPart(design, c, positions[c.pin]!), pinPart(design, c, positions[c.pin]!));
  }
  return parts;
}
