import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DIFFICULTIES, Rng, generate } from '../src/core/index.ts';
import { grooveRects } from '../src/render/grooves.ts';
import { signedArea, subtractRects, type Rect } from '../src/render/shapes.ts';

const board: Rect = { x0: 0, y0: 0, x1: 20, y1: 20 };
const area = (regions: ReturnType<typeof subtractRects>): number =>
  regions.reduce((sum, r) => sum + signedArea(r.outer) + r.holes.reduce((s, h) => s + signedArea(h), 0), 0);

test('cut outlines enclose exactly the uncut area, for random cuts', () => {
  const rng = new Rng('cuts');
  for (let round = 0; round < 400; round++) {
    const cuts = Array.from({ length: 1 + rng.int(9) }, (): Rect => {
      const x0 = rng.int(20) - 2;
      const y0 = rng.int(20) - 2;
      return { x0, y0, x1: x0 + 1 + rng.int(9), y1: y0 + 1 + rng.int(9) };
    });
    let solid = 0;
    for (let x = 0; x < 20; x++) for (let y = 0; y < 20; y++) {
      if (!cuts.some((c) => x >= c.x0 && x < c.x1 && y >= c.y0 && y < c.y1)) solid++;
    }
    assert.ok(Math.abs(area(subtractRects(board, cuts)) - solid) < 1e-6);
  }
});

test('an island inside a ring stays a separate piece', () => {
  const ring: Rect[] = [
    { x0: 5, y0: 5, x1: 15, y1: 6 }, { x0: 5, y0: 14, x1: 15, y1: 15 },
    { x0: 5, y0: 5, x1: 6, y1: 15 }, { x0: 14, y0: 5, x1: 15, y1: 15 },
  ];
  const regions = subtractRects(board, ring);
  assert.equal(regions.length, 2);
  assert.deepEqual(regions.map((r) => r.holes.length).sort(), [0, 1]);
});

test('every generated board can be cut', () => {
  for (const { id } of DIFFICULTIES) for (let i = 0; i < 8; i++) {
    const { design } = generate(`cut ${i}`, id);
    for (let panel = 0; panel < 6; panel++) {
      const rects = design.catches.filter((c) => c.groove === panel).flatMap((c) => grooveRects(design, c));
      const regions = subtractRects({ x0: -57.5, y0: -49, x1: 57.5, y1: 49 }, rects);
      assert.ok(regions.length >= 1);
      assert.ok(area(regions) > 0.5 * 115 * 98);
    }
  }
});
