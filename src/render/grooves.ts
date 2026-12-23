import { normalSign, type Catch, type Design } from '../core/index.ts';
import { GROOVE_WIDTH, exitSlot, grooveCell } from '../core/geometry.ts';
import type { Rect } from './shapes.ts';

/**
 * The carved channel of one catch as rectangles in the board's face frame: u along the slide
 * axis, v along the third axis, mirrored on negative faces so that (u, v, outward) is right-handed.
 */
export function grooveRects(design: Design, c: Catch): Rect[] {
  const r = GROOVE_WIDTH / 2;
  const mirror = normalSign(c.groove);
  const carved = (p: number, q: number): boolean => ((c.rows[p] ?? 0) >> q & 1) === 1;
  const rects: Rect[] = [];
  const span = (p0: number, q0: number, p1: number, q1: number): void => {
    const a = grooveCell(design, c, p0, q0);
    const b = grooveCell(design, c, p1, q1);
    rects.push(rect(a.along, b.along, a.across * mirror, b.across * mirror, r));
  };
  for (let p = 0; p < c.rows.length; p++) for (let q = 0; q < design.notches[c.groove]!; q++) {
    if (!carved(p, q)) continue;
    const right = carved(p, q + 1);
    const up = carved(p + 1, q);
    if (right && up && carved(p + 1, q + 1)) span(p, q, p + 1, q + 1);
    else {
      span(p, q, p, q);
      if (right) span(p, q, p, q + 1);
      if (up) span(p, q, p + 1, q);
    }
  }
  const slot = exitSlot(design, c);
  if (slot) rects.push({ ...rect(slot.from, slot.to, slot.across * mirror, slot.across * mirror, r), x1: slot.to + 1 });
  return rects;
}

function rect(u0: number, u1: number, v0: number, v1: number, r: number): Rect {
  return { x0: Math.min(u0, u1) - r, x1: Math.max(u0, u1) + r, y0: Math.min(v0, v1) - r, y1: Math.max(v0, v1) + r };
}
