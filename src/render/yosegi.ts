import { Rng, type Difficulty } from '../core/index.ts';

/**
 * Yosegi-zaiku: Hakone marquetry, where the colours are the natural colours of the woods.
 * The name picks one frame wood, four field woods and one traditional pattern.
 */
interface Wood { readonly name: string; readonly base: string; readonly dark: string; readonly light: string }

const LIGHT: readonly Wood[] = [
  { name: 'dogwood', base: '#e6d9b8', dark: '#c9b78c', light: '#f4ead0' },
  { name: 'spindle', base: '#e3cf98', dark: '#c4ab6b', light: '#f1e2b6' },
];
const MID: readonly Wood[] = [
  { name: 'magnolia', base: '#a3a67c', dark: '#7f8459', light: '#babc95' },
  { name: 'sumac', base: '#d3a640', dark: '#ab7f22', light: '#e6c067' },
  { name: 'cherry', base: '#bd7a4a', dark: '#955830', light: '#d39566' },
];
const RED: readonly Wood[] = [
  { name: 'padauk', base: '#93372a', dark: '#6c2219', light: '#b04f3d' },
  { name: 'camphor', base: '#a65a34', dark: '#7d3e20', light: '#c07550' },
];
const DARK: readonly Wood[] = [
  { name: 'walnut', base: '#553a2a', dark: '#38241a', light: '#6d4e3b' },
  { name: 'black persimmon', base: '#33292a', dark: '#1f1819', light: '#4b3e3d' },
];
const FRAME: readonly Wood[] = [
  { name: 'zelkova', base: '#b06d38', dark: '#7f4820', light: '#cc8b54' },
  { name: 'katsura', base: '#8c5a38', dark: '#623b21', light: '#a87450' },
  { name: 'walnut', base: '#694531', dark: '#432a1c', light: '#825c45' },
];

export const PATTERNS = ['hemp leaf', 'tortoiseshell', 'fish scale', 'checks', 'arrow feathers', 'nested boxes'] as const;

export interface Decor {
  readonly frame: Wood;
  /** Light, middle, red, dark. */
  readonly field: readonly [Wood, Wood, Wood, Wood];
  readonly pattern: (typeof PATTERNS)[number];
  readonly unit: number;
  readonly seed: string;
}

export function decorFor(seedName: string, level: Difficulty['id']): Decor {
  const seed = `boxlock/decor/1/${level}/${seedName}`;
  const rng = new Rng(seed);
  const frame = rng.pick(FRAME);
  const field = [rng.pick(LIGHT), rng.pick(MID), rng.pick(RED), rng.pick(DARK)] as const;
  return { frame, field, pattern: rng.pick(PATTERNS), unit: 60 + rng.int(3) * 11, seed };
}

type Point = readonly [number, number];
type Tiles = Map<Wood, HTMLCanvasElement>;

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

/** A tile of straight-ish grain running left to right. */
function grain(wood: Wood, seed: string, size = 512): HTMLCanvasElement {
  const rng = new Rng(`${seed}/grain/${wood.name}`);
  const [c, g] = canvas(size, size);
  g.fillStyle = wood.base;
  g.fillRect(0, 0, size, size);
  for (let i = 0; i < 260; i++) {
    const y = rng.int(size);
    const cycles = 1 + rng.int(2);
    const bend = 1 + rng.int(5);
    const phase = rng.int(628) / 100;
    g.strokeStyle = rng.int(3) === 0 ? wood.light : wood.dark;
    g.globalAlpha = 0.06 + rng.int(18) / 100;
    g.lineWidth = 0.5 + rng.int(22) / 10;
    for (const wrap of [-size, 0, size]) {
      g.beginPath();
      for (let x = 0; x <= size; x += 16) {
        g.lineTo(x, y + wrap + bend * Math.sin((x / size) * Math.PI * 2 * cycles + phase));
      }
      g.stroke();
    }
  }
  g.fillStyle = wood.dark;
  for (let i = 0; i < 500; i++) {
    g.globalAlpha = 0.08 + rng.int(20) / 100;
    g.fillRect(rng.int(size), rng.int(size), 4 + rng.int(18), 1);
  }
  return c;
}

/** Fills polygons with wood whose grain follows a given angle, as cut veneer would. */
class Inlay {
  private readonly g: CanvasRenderingContext2D;
  private readonly tiles: Tiles;
  private readonly rng: Rng;
  constructor(g: CanvasRenderingContext2D, tiles: Tiles, rng: Rng) {
    this.g = g;
    this.tiles = tiles;
    this.rng = rng;
  }

  piece(points: readonly Point[], wood: Wood, angle: number): void {
    const { g } = this;
    const fill = g.createPattern(this.tiles.get(wood)!, 'repeat')!;
    fill.setTransform(new DOMMatrix().translate(this.rng.int(512), this.rng.int(512)).rotate(angle).scale(0.7));
    g.beginPath();
    for (const [x, y] of points) g.lineTo(x, y);
    g.closePath();
    g.fillStyle = fill;
    g.fill();
    const shade = this.rng.int(9) - 4;
    g.fillStyle = shade < 0 ? `rgba(0,0,0,${-shade / 60})` : `rgba(255,240,210,${shade / 60})`;
    g.fill();
    g.strokeStyle = 'rgba(30,16,8,.45)';
    g.lineWidth = 1.1;
    g.stroke();
  }
}

function drawPattern(ink: Inlay, d: Decor, w: number, h: number): void {
  const [light, mid, red, dark] = d.field;
  const a = d.unit;
  if (d.pattern === 'checks' || d.pattern === 'nested boxes') {
    const cols = Math.ceil(w / a / 2) + 1;
    const rows = Math.ceil(h / a / 2) + 1;
    for (let j = -rows; j <= rows; j++) for (let i = -cols; i <= cols; i++) {
      const x = w / 2 + i * a;
      const y = h / 2 + j * a;
      const odd = ((i + j) & 1) !== 0;
      const rings = d.pattern === 'checks'
        ? (odd ? [light, red] : [dark, mid])
        : (odd ? [light, dark, mid, red] : [dark, light, red, mid]);
      rings.forEach((wood, k) => {
        const s = d.pattern === 'checks' ? (k === 0 ? a / 2 : a / 5) : (a / 2) * (1 - k / rings.length);
        const quad: Point[] = d.pattern === 'checks' && k === 1
          ? [[x, y - s * 1.3], [x + s * 1.3, y], [x, y + s * 1.3], [x - s * 1.3, y]]
          : [[x - s, y - s], [x + s, y - s], [x + s, y + s], [x - s, y + s]];
        ink.piece(quad, wood, odd ? 0 : 90);
      });
    }
    return;
  }
  if (d.pattern === 'arrow feathers') {
    const s = a * 0.62;
    const cols = Math.ceil(w / s) + 2;
    const rows = Math.ceil(h / (a * 0.62)) + 3;
    const order = [dark, light, red, light];
    for (let i = -1; i <= cols; i++) for (let j = -2; j <= rows; j++) {
      const x = i * s;
      const lean = (i & 1) === 0 ? s * 0.62 : -s * 0.62;
      const y = j * a * 0.62;
      const wood = order[(((j + ((i >> 1) & 1) * 2) % 4) + 4) % 4]!;
      ink.piece([[x, y], [x + s, y + lean], [x + s, y + lean + a * 0.62], [x, y + a * 0.62]], wood, lean > 0 ? 32 : -32);
    }
    return;
  }
  // The rest live on the triangular lattice.
  const height = (a * Math.sqrt(3)) / 2;
  const rows = Math.ceil(h / height / 2) + 1;
  const cols = Math.ceil(w / a / 2) + 2;
  const node = (i: number, j: number): Point => [w / 2 + (i + ((j & 1) === 0 ? 0 : 0.5)) * a, h / 2 + j * height];
  if (d.pattern === 'tortoiseshell') {
    const r = a / Math.sqrt(3) * 1.15;
    const stepX = r * Math.sqrt(3);
    for (let j = -rows; j <= rows; j++) for (let i = -cols; i <= cols; i++) {
      const cx = w / 2 + (i + ((j & 1) === 0 ? 0 : 0.5)) * stepX;
      const cy = h / 2 + j * r * 1.5;
      const corner = (k: number, s = 1): Point => {
        const t = Math.PI / 6 + (k * Math.PI) / 3;
        return [cx + r * s * Math.cos(t), cy + r * s * Math.sin(t)];
      };
      [light, red, dark].forEach((wood, k) => {
        ink.piece([[cx, cy], corner(2 * k), corner(2 * k + 1), corner(2 * k + 2)], wood, 60 * k + 30);
        const m = 0.42;
        if (k === 0) ink.piece([[cx, cy], corner(0, m), corner(1, m), corner(2, m)], mid, 30);
      });
    }
    return;
  }
  for (let j = -rows; j < rows; j++) for (let i = -cols; i <= cols; i++) {
    const shift = (j & 1) === 0 ? 0 : 1;
    const up: [Point, Point, Point] = [node(i, j), node(i + 1, j), node(i + shift, j + 1)];
    const down: [Point, Point, Point] = [node(i + shift, j + 1), node(i + shift + 1, j + 1), node(i + 1, j)];
    if (d.pattern === 'fish scale') {
      ink.piece(up, (j & 1) === 0 ? dark : red, 0);
      ink.piece(down, (i + j) % 3 === 0 ? mid : light, 60);
    } else {
      [up, down].forEach((t, flip) => {
        const c: Point = [(t[0][0] + t[1][0] + t[2][0]) / 3, (t[0][1] + t[1][1] + t[2][1]) / 3];
        const woods = flip ? [light, dark, mid] : [light, red, dark];
        for (let k = 0; k < 3; k++) ink.piece([t[k]!, t[(k + 1) % 3]!, c], woods[k]!, k * 60);
      });
    }
  }
}

export interface Veneers {
  /** One face per board: field pattern inside a mitred frame. */
  readonly faces: readonly HTMLCanvasElement[];
  /** Plain frame wood for edges and insides. */
  readonly plain: HTMLCanvasElement;
  readonly inner: HTMLCanvasElement;
  readonly tokenWoods: readonly string[];
}

export function drawVeneers(decor: Decor, aspect: number, label: string, lid: number, size = 1024): Veneers {
  const tiles: Tiles = new Map();
  for (const wood of [decor.frame, ...decor.field]) tiles.set(wood, grain(wood, decor.seed));
  const w = size;
  const h = Math.round(size / aspect);
  const [, , , dark] = decor.field;
  const [light] = decor.field;

  const faces = Array.from({ length: 6 }, (_, face) => {
    const [c, g] = canvas(w, h);
    const ink = new Inlay(g, tiles, new Rng(`${decor.seed}/face/${face}`));
    const m = size * 0.085;
    // Mitred frame.
    ink.piece([[0, 0], [w, 0], [w - m, m], [m, m]], decor.frame, 0);
    ink.piece([[0, h], [w, h], [w - m, h - m], [m, h - m]], decor.frame, 0);
    ink.piece([[0, 0], [m, m], [m, h - m], [0, h]], decor.frame, 90);
    ink.piece([[w, 0], [w - m, m], [w - m, h - m], [w, h]], decor.frame, 90);
    g.save();
    g.beginPath();
    g.rect(m, m, w - 2 * m, h - 2 * m);
    g.clip();
    drawPattern(ink, decor, w, h);
    g.restore();
    // Double stringing between frame and field.
    g.strokeStyle = dark.base;
    g.lineWidth = 9;
    g.strokeRect(m, m, w - 2 * m, h - 2 * m);
    g.strokeStyle = light.base;
    g.lineWidth = 3;
    g.strokeRect(m, m, w - 2 * m, h - 2 * m);
    if (face === lid) plaque(g, ink, label, w, h, light, dark);
    return c;
  });
  return { faces, plain: tiles.get(decor.frame)!, inner: tiles.get(light)!, tokenWoods: decor.field.map((f) => f.base) };
}

function plaque(g: CanvasRenderingContext2D, ink: Inlay, label: string, w: number, h: number, light: Wood, dark: Wood): void {
  const font = (px: number): string => `600 ${px}px 'Piazzolla Variable', Georgia, serif`;
  let px = 128;
  g.font = font(px);
  const widest = w * 0.66;
  const width = g.measureText(label).width;
  if (width > widest) px = Math.max(26, Math.floor((px * widest) / width));
  g.font = font(px);
  const half = Math.min(w * 0.38, Math.max(w * 0.17, g.measureText(label).width / 2 + 46));
  const tall = Math.max(58, px * 0.78);
  const cut = 26;
  const edge = (s: number): Point[] => [
    [w / 2 - half - s + cut, h / 2 - tall - s], [w / 2 + half + s - cut, h / 2 - tall - s],
    [w / 2 + half + s, h / 2 - tall - s + cut], [w / 2 + half + s, h / 2 + tall + s - cut],
    [w / 2 + half + s - cut, h / 2 + tall + s], [w / 2 - half - s + cut, h / 2 + tall + s],
    [w / 2 - half - s, h / 2 + tall + s - cut], [w / 2 - half - s, h / 2 - tall - s + cut],
  ];
  ink.piece(edge(12), dark, 0);
  ink.piece(edge(0), light, 0);
  g.fillStyle = dark.dark;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(label, w / 2, h / 2 + px * 0.04, w * 0.72);
}
