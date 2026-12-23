/** Cuts rectangles out of a rectangle and returns the remaining outline(s). Used for real grooves. */

export interface Rect { x0: number; y0: number; x1: number; y1: number }
export type Loop = [number, number][];
export interface Region { outer: Loop; holes: Loop[] }

export function subtractRects(board: Rect, cuts: readonly Rect[]): Region[] {
  const breaks = (lo: number, hi: number, values: number[]): number[] => {
    const sorted = [lo, hi, ...values.filter((v) => v > lo && v < hi)].sort((a, b) => a - b);
    return sorted.filter((v, i) => i === 0 || v - sorted[i - 1]! > 1e-6);
  };
  const xs = breaks(board.x0, board.x1, cuts.flatMap((c) => [c.x0, c.x1]));
  const ys = breaks(board.y0, board.y1, cuts.flatMap((c) => [c.y0, c.y1]));
  const w = xs.length - 1;
  const h = ys.length - 1;
  const solid = (i: number, j: number): boolean => {
    if (i < 0 || j < 0 || i >= w || j >= h) return false;
    const x = (xs[i]! + xs[i + 1]!) / 2;
    const y = (ys[j]! + ys[j + 1]!) / 2;
    return !cuts.some((c) => x > c.x0 && x < c.x1 && y > c.y0 && y < c.y1);
  };

  // Directed boundary edges with solid wood on the left, keyed by their start vertex.
  const edges = new Map<number, number[]>();
  const id = (i: number, j: number): number => j * (w + 1) + i;
  const add = (a: number, b: number): void => {
    const list = edges.get(a);
    if (list) list.push(b);
    else edges.set(a, [b]);
  };
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    if (!solid(i, j)) continue;
    if (!solid(i, j - 1)) add(id(i, j), id(i + 1, j));
    if (!solid(i + 1, j)) add(id(i + 1, j), id(i + 1, j + 1));
    if (!solid(i, j + 1)) add(id(i + 1, j + 1), id(i, j + 1));
    if (!solid(i - 1, j)) add(id(i, j + 1), id(i, j));
  }

  const at = (v: number): [number, number] => [v % (w + 1), Math.floor(v / (w + 1))];
  const loops: Loop[] = [];
  for (const start of edges.keys()) {
    while (edges.get(start)?.length) {
      const vertices = [start];
      let previous = start;
      let current = edges.get(start)!.pop()!;
      while (current !== start) {
        vertices.push(current);
        const options = edges.get(current)!;
        // Where two regions touch at a corner, turn left to stay with the same piece of wood.
        const [px, py] = at(previous);
        const [cx, cy] = at(current);
        const turn = (v: number): number => {
          const [nx, ny] = at(v);
          return (cx - px) * (ny - cy) - (cy - py) * (nx - cx);
        };
        let pick = 0;
        for (let k = 1; k < options.length; k++) if (turn(options[k]!) > turn(options[pick]!)) pick = k;
        previous = current;
        current = options.splice(pick, 1)[0]!;
      }
      loops.push(simplify(vertices.map((v) => {
        const [i, j] = at(v);
        return [xs[i]!, ys[j]!];
      })));
    }
  }

  const regions = loops.filter((l) => signedArea(l) > 0).map((outer): Region => ({ outer, holes: [] }));
  for (const hole of loops.filter((l) => signedArea(l) < 0)) {
    const owners = regions.filter((r) => contains(r.outer, hole));
    owners.sort((a, b) => signedArea(a.outer) - signedArea(b.outer));
    owners[0]?.holes.push(hole);
  }
  return regions;
}

export function signedArea(loop: Loop): number {
  let sum = 0;
  loop.forEach(([x, y], i) => {
    const [nx, ny] = loop[(i + 1) % loop.length]!;
    sum += x * ny - nx * y;
  });
  return sum / 2;
}

function simplify(loop: Loop): Loop {
  return loop.filter(([x, y], i) => {
    const [ax, ay] = loop[(i + loop.length - 1) % loop.length]!;
    const [bx, by] = loop[(i + 1) % loop.length]!;
    return Math.abs((x - ax) * (by - y) - (y - ay) * (bx - x)) > 1e-9;
  });
}

/** Tests a point just inside the hole's own carved side, so shared corners cannot confuse it. */
function contains(outer: Loop, hole: Loop): boolean {
  const [ax, ay] = hole[0]!;
  const [bx, by] = hole[1]!;
  const length = Math.hypot(bx - ax, by - ay);
  const x = (ax + bx) / 2 + ((by - ay) / length) * 1e-4;
  const y = (ay + by) / 2 - ((bx - ax) / length) * 1e-4;
  let inside = false;
  for (let i = 0, j = outer.length - 1; i < outer.length; j = i++) {
    const [xi, yi] = outer[i]!;
    const [xj, yj] = outer[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
