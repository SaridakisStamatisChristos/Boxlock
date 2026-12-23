import {
  ACESFilmicToneMapping, BoxGeometry, BufferGeometry, CanvasTexture, Color, CylinderGeometry, DirectionalLight,
  DoubleSide, EdgesGeometry, ExtrudeGeometry, Group, HemisphereLight, LatheGeometry, LineBasicMaterial, LineSegments, Material,
  Mesh, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, PCFShadowMap, PMREMGenerator, Path, PerspectiveCamera,
  PlaneGeometry, Raycaster, RepeatWrapping, SRGBColorSpace, Scene, ShadowMaterial, Shape, Texture, Vector2, Vector3,
  WebGLRenderer, Matrix4,
} from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { LID, MAX_NOTCHES, PANELS, normalAxis, normalSign, slideAxis, type Design } from '../core/index.ts';
import {
  CLEARANCE, GROOVE_DEPTH, HALF, PIN_RADIUS, STEP, THICK, fixedParts, pinPart, tabPart, type Part,
} from '../core/geometry.ts';
import { grooveRects } from './grooves.ts';
import { subtractRects, type Loop } from './shapes.ts';
import { drawVeneers, type Decor } from './yosegi.ts';

const LENGTH = 2 * (HALF + THICK);
const WIDTH = 2 * (HALF - CLEARANCE);
const BRASS = 0xb98a3c;
const HIT = 0xc8321f;

interface BoardView {
  readonly group: Group;
  readonly outer: Mesh;
  readonly solids: Mesh[];
  readonly pins: Map<number, Mesh>;
  /** Notch position as drawn, which may be fractional mid-slide. */
  shown: number;
  goal: number;
}

export interface Grab {
  readonly panel: number;
  readonly point: Vector3;
}

const damp = (from: number, to: number, rate: number, dt: number): number => to + (from - to) * Math.exp(-rate * dt);

/** Draws one box and answers "what is under this finger". Knows nothing about the rules. */
export class BoxScene {
  readonly canvas: HTMLCanvasElement;
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(22, 1, 20, 6000);
  private readonly ray = new Raycaster();
  private readonly root = new Group();
  private boards: BoardView[] = [];
  private design: Design | null = null;
  private token: Group | null = null;
  private textures: Texture[] = [];
  private view = { yaw: -0.62, pitch: 0.52, zoom: 1 };
  private seen = { yaw: -0.62, pitch: 0.52, zoom: 1 };
  private inside = 0;
  private insideGoal = 0;
  private opened = 0;
  private openedGoal = 0;
  private knock: { panel: number; direction: number; age: number; pins: number[] } | null = null;
  private glow: { panel: number; age: number } | null = null;
  private last = 0;
  private frame = 0;
  private readonly calm: boolean;

  constructor(canvas: HTMLCanvasElement, calm: boolean) {
    this.canvas = canvas;
    this.calm = calm;
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    const pmrem = new PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.42;
    pmrem.dispose();
    this.camera.up.set(0, 0, 1);

    const sun = new DirectionalLight(0xfff0d8, 2.5);
    sun.position.set(-190, -230, 330);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.radius = 5;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.5;
    Object.assign(sun.shadow.camera, { left: -150, right: 150, top: 190, bottom: -150, near: 100, far: 800 });
    this.scene.add(sun, new HemisphereLight(0xeaf3f0, 0x5d5348, 0.55), this.root);

    const floor = new Mesh(new PlaneGeometry(1600, 1600), new ShadowMaterial({ opacity: 0.16, color: 0x10211f }));
    floor.position.z = -(HALF + THICK) - (MAX_NOTCHES - 1) * STEP - 2; // clear of boards that slide down
    floor.receiveShadow = true;
    this.scene.add(floor, contactShadow(floor.position.z + 0.2));
  }

  build(design: Design, decor: Decor, label: string): void {
    this.clear();
    this.design = design;
    const veneers = drawVeneers(decor, LENGTH / WIDTH, label, LID);
    const texture = (source: HTMLCanvasElement, tiled = false): Texture => {
      const t = new CanvasTexture(source);
      t.colorSpace = SRGBColorSpace;
      t.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
      if (tiled) {
        t.wrapS = t.wrapT = RepeatWrapping;
        t.repeat.set(1 / 70, 1 / 70);
      }
      this.textures.push(t);
      return t;
    };
    const wood = (map: Texture): MeshPhysicalMaterial =>
      new MeshPhysicalMaterial({ map, roughness: 0.52, clearcoat: 0.35, clearcoatRoughness: 0.38 });
    const plain = texture(veneers.plain);
    const inner = texture(veneers.inner, true);
    const lined = texture(veneers.plain, true);
    const brass = (): MeshStandardMaterial =>
      new MeshStandardMaterial({ color: BRASS, metalness: 0.92, roughness: 0.34, envMapIntensity: 2.4 });

    for (let panel = 0; panel < PANELS; panel++) {
      const group = new Group();
      const skin = wood(texture(veneers.faces[panel]!));
      const edge = wood(plain);
      const outer = new Mesh(
        new RoundedBoxGeometry(LENGTH, WIDTH, THICK - GROOVE_DEPTH, 2, 0.9),
        [edge, edge, edge, edge, skin, edge],
      );
      outer.position.z = HALF + GROOVE_DEPTH + (THICK - GROOVE_DEPTH) / 2;
      const rects = design.catches.filter((c) => c.groove === panel).flatMap((c) => grooveRects(design, c));
      const half = { x0: -LENGTH / 2 + 0.5, x1: LENGTH / 2 - 0.5, y0: -WIDTH / 2 + 0.5, y1: WIDTH / 2 - 0.5 };
      const shapes = subtractRects(half, rects).map(({ outer: ring, holes }) => {
        const shape = new Shape(points(ring));
        shape.holes.push(...holes.map((h) => new Path(points(h))));
        return shape;
      });
      const lining = wood(lined);
      lining.color.setHex(0xc9ab8d);
      const carved = new Mesh(new ExtrudeGeometry(shapes, { depth: GROOVE_DEPTH, bevelEnabled: false }), lining);
      carved.position.z = HALF;
      const lines = new LineSegments(
        new EdgesGeometry(carved.geometry, 30),
        new LineBasicMaterial({ color: 0x1b2a2b, transparent: true, opacity: 0 }),
      );
      lines.position.copy(carved.position);
      lines.name = 'lines';
      // Outer and inner layers live in the face frame (u along the slide, w outward).
      const face = new Group();
      face.matrixAutoUpdate = false;
      face.matrix.copy(faceBasis(panel));
      face.add(outer, carved, lines);
      // Groove floors, shown only when looking inside. Depth writes stop overlaps from doubling up.
      for (const r of rects) {
        const x1 = Math.min(r.x1, half.x1);
        const floor = new Mesh(
          new PlaneGeometry(x1 - r.x0, r.y1 - r.y0),
          new MeshBasicMaterial({ color: 0x7d2c1f, transparent: true, opacity: 0, side: DoubleSide }),
        );
        floor.position.set((x1 + r.x0) / 2, (r.y0 + r.y1) / 2, HALF + GROOVE_DEPTH - 0.4);
        floor.name = 'groove';
        floor.visible = false;
        floor.renderOrder = 1;
        face.add(floor);
      }
      group.add(face);

      const solids: Mesh[] = [outer, carved];
      const pins = new Map<number, Mesh>();
      design.catches.forEach((c, index) => {
        if (c.pin !== panel) return;
        const tab = block(tabPart(design, c, 0), wood(inner), 0.5);
        const at = pinPart(design, c, 0);
        const pin = new Mesh(new CylinderGeometry(PIN_RADIUS, PIN_RADIUS, GROOVE_DEPTH, 24), brass());
        pin.position.set(...centre(at));
        const n = normalAxis(c.groove);
        if (n === 0) pin.rotation.z = Math.PI / 2;
        if (n === 2) pin.rotation.x = Math.PI / 2;
        group.add(tab, pin);
        solids.push(tab, pin);
        pins.set(index, pin);
      });
      for (const mesh of solids) mesh.castShadow = mesh.receiveShadow = true;
      this.root.add(group);
      this.boards.push({ group, outer, solids, pins, shown: 0, goal: 0 });
    }

    const metal = brass();
    for (const part of fixedParts()) {
      if (part.kind === 'corner') {
        const mesh = block(part, metal, 1.1);
        mesh.castShadow = mesh.receiveShadow = true;
        this.root.add(mesh);
      }
    }
    this.addCarcass(plain, metal);
    this.token = spinningTop(veneers.tokenWoods);
    this.token.position.z = -24;
    this.root.add(this.token);
    this.inside = this.opened = this.openedGoal = 0;
    this.applyInside();
    this.wake();
  }

  /** An open-topped inner tray plus the posts that join it to the corner blocks. */
  private addCarcass(plain: Texture, metal: Material): void {
    const tray = fixedParts().find((p) => p.kind === 'carcass')!;
    const r = tray.max[0];
    const t = 2.4;
    const material = new MeshStandardMaterial({ map: plain, color: 0x8d7a68, roughness: 0.85 });
    const walls: [number, number, number, number, number, number][] = [
      [0, 0, -r + t / 2, 2 * r, 2 * r, t],
      [r - t / 2, 0, 0, t, 2 * r, 2 * r], [-r + t / 2, 0, 0, t, 2 * r, 2 * r],
      [0, r - t / 2, 0, 2 * r, t, 2 * r], [0, -r + t / 2, 0, 2 * r, t, 2 * r],
    ];
    for (const [x, y, z, sx, sy, sz] of walls) {
      const mesh = new Mesh(new BoxGeometry(sx, sy, sz), material);
      mesh.position.set(x, y, z);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.name = 'carcass';
      this.root.add(mesh);
    }
    for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) {
      const post = new Mesh(new CylinderGeometry(1.3, 1.3, 14, 12), metal);
      const mid = HALF - 1;
      post.position.set(x * mid, y * mid, z * mid);
      post.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), new Vector3(x, y, z).normalize());
      this.root.add(post);
    }
  }

  private clear(): void {
    this.root.traverse((o) => {
      if (!(o instanceof Mesh || o instanceof LineSegments)) return;
      (o.geometry as BufferGeometry).dispose();
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) (m as Material).dispose();
    });
    this.root.clear();
    for (const t of this.textures) t.dispose();
    this.textures = [];
    this.boards = [];
    this.token = null;
    this.knock = this.glow = null;
  }

  // ---- state in

  setPositions(positions: readonly number[], instantly = false): void {
    this.boards.forEach((b, i) => {
      b.goal = positions[i]!;
      if (instantly) b.shown = b.goal;
    });
    this.wake();
  }

  /** Follows a finger; `notch` may be fractional. */
  dragTo(panel: number, notch: number): void {
    const b = this.boards[panel];
    if (!b) return;
    b.goal = b.shown = notch;
    this.wake();
  }

  setInside(on: boolean): void {
    this.insideGoal = on ? 1 : 0;
    this.wake();
  }

  setOpen(on: boolean): void {
    this.openedGoal = on ? 1 : 0;
    this.wake();
  }

  /** A short rattle against whatever is in the way. */
  rattle(panel: number, direction: number, pins: number[]): void {
    this.knock = { panel, direction, age: 0, pins };
    this.wake();
  }

  highlight(panel: number): void {
    this.glow = { panel, age: 0 };
    this.wake();
  }

  resize(): void {
    this.wake();
  }

  orbit(dx: number, dy: number): void {
    this.view.yaw -= dx * 0.008;
    this.view.pitch = Math.max(-1.45, Math.min(1.45, this.view.pitch + dy * 0.008));
    this.wake();
  }

  zoomBy(factor: number): void {
    this.view.zoom = Math.max(0.55, Math.min(2.2, this.view.zoom * factor));
    this.wake();
  }

  resetView(): void {
    this.view = { yaw: -0.62, pitch: 0.52, zoom: 1 };
    this.wake();
  }

  /** Turns the camera so that a board's outer face is in view. */
  face(panel: number): void {
    const n = new Vector3().setComponent(normalAxis(panel), normalSign(panel));
    if (this.camera.position.clone().normalize().dot(n) > 0.3) return;
    if (panel === LID) this.view.pitch = 0.62;
    else if (normalAxis(panel) === 2) this.view.pitch = -0.6;
    else {
      // yaw 0 looks at the front (−y); keep the face three-quarters on.
      const facing = Math.atan2(n.x, -n.y);
      const turn = Math.atan2(Math.sin(facing - 0.55 - this.view.yaw), Math.cos(facing - 0.55 - this.view.yaw));
      this.view.yaw += turn;
      this.view.pitch = 0.42;
    }
    this.wake();
  }

  // ---- picking

  private toNdc(x: number, y: number): Vector2 {
    const r = this.canvas.getBoundingClientRect();
    return new Vector2(((x - r.left) / r.width) * 2 - 1, 1 - ((y - r.top) / r.height) * 2);
  }

  pick(x: number, y: number): Grab | null {
    this.ray.setFromCamera(this.toNdc(x, y), this.camera);
    const hits = this.ray.intersectObjects(this.boards.map((b) => b.outer), false);
    const hit = hits[0];
    if (!hit) return null;
    return { panel: this.boards.findIndex((b) => b.outer === hit.object), point: hit.point.clone() };
  }

  /** Screen vector, in CSS pixels, of one notch of travel at the grabbed point. */
  notchOnScreen(grab: Grab): Vector2 {
    const r = this.canvas.getBoundingClientRect();
    const project = (p: Vector3): Vector2 => {
      const v = p.clone().project(this.camera);
      return new Vector2((v.x * r.width) / 2, (-v.y * r.height) / 2);
    };
    const step = grab.point.clone();
    const axis = slideAxis(grab.panel);
    step.setComponent(axis, step.getComponent(axis) + this.design!.signs[grab.panel]! * STEP);
    return project(step).sub(project(grab.point));
  }

  // ---- drawing

  private wake(): void {
    if (this.frame === 0) {
      this.last = performance.now();
      this.frame = requestAnimationFrame(this.tick);
    }
  }

  private readonly tick = (now: number): void => {
    this.frame = 0;
    const dt = Math.min(0.05, Math.max(0.001, (now - this.last) / 1000));
    this.last = now;
    if (this.advance(this.calm ? 10 : dt)) this.frame = requestAnimationFrame(this.tick);
    this.draw();
  };

  /** Steps every animation; returns whether anything is still moving. */
  private advance(dt: number): boolean {
    let busy = false;
    const ease = (from: number, to: number, rate: number): number => {
      const next = damp(from, to, rate, dt);
      if (Math.abs(next - to) < 0.0008) return to;
      busy = true;
      return next;
    };
    for (const b of this.boards) b.shown = ease(b.shown, b.goal, 20);
    this.seen.yaw = ease(this.seen.yaw, this.view.yaw, 14);
    this.seen.pitch = ease(this.seen.pitch, this.view.pitch, 14);
    this.seen.zoom = ease(this.seen.zoom, this.view.zoom, 14);
    if (this.inside !== this.insideGoal) {
      this.inside = ease(this.inside, this.insideGoal, 9);
      this.applyInside();
    }
    const lidHome = Math.abs((this.boards[LID]?.shown ?? 0) - (this.boards[LID]?.goal ?? 0)) < 0.05;
    if (this.openedGoal === 0 || lidHome) this.opened = ease(this.opened, this.openedGoal, 3.4);
    if (this.knock) {
      this.knock.age += dt;
      busy = true;
      if (this.knock.age > 0.7) this.knock = null;
    }
    if (this.glow) {
      this.glow.age += dt;
      busy = true;
      if (this.glow.age > 1.5) this.glow = null;
    }

    this.boards.forEach((b, i) => {
      let notch = b.shown;
      if (this.knock?.panel === i && this.knock.age < 0.22) {
        notch += this.knock.direction * 0.13 * Math.sin((this.knock.age / 0.22) * Math.PI * 2) * (1 - this.knock.age / 0.22);
      }
      b.group.position.set(0, 0, 0).setComponent(slideAxis(i), this.design!.signs[i]! * notch * STEP);
      const warm = this.glow?.panel === i ? Math.sin((this.glow.age / 1.5) * Math.PI * 3) ** 2 * 0.42 : 0;
      for (const m of b.outer.material as MeshPhysicalMaterial[]) m.emissive = new Color(0xffc65a).multiplyScalar(warm);
      for (const [index, pin] of b.pins) {
        const hit = this.knock?.pins.includes(index) ?? false;
        const metal = pin.material as MeshStandardMaterial;
        metal.color.setHex(hit ? HIT : BRASS);
        metal.emissive.setHex(hit ? HIT : 0).multiplyScalar(hit ? 0.7 : 1);
      }
    });
    const lid = this.boards[LID];
    if (lid) {
      const lift = this.opened;
      lid.group.position.z = lift * 58;
      lid.group.position.x += lift * lift * 34 * this.design!.signs[LID]!;
      lid.group.rotation.set(0, lift * lift * 0.5 * this.design!.signs[LID]!, 0);
    }
    if (this.token) {
      this.token.position.z = -24 + this.opened * 40;
      this.token.rotation.z = this.opened * 9;
      this.token.visible = this.opened > 0.01 || this.inside > 0.01;
    }
    return busy;
  }

  private applyInside(): void {
    const x = this.inside;
    const fade = (m: Material, opacity: number): void => {
      m.transparent = opacity < 0.999;
      m.opacity = opacity;
      m.depthWrite = opacity > 0.6;
      m.needsUpdate = true;
    };
    for (const b of this.boards) {
      for (const m of b.outer.material as Material[]) fade(m, 1 - 0.97 * x);
      fade(b.solids[1]!.material as Material, 1 - 0.9 * x);
      b.outer.castShadow = b.solids[1]!.castShadow = x < 0.5;
      b.group.traverse((o) => {
        if (o.name === 'lines') ((o as LineSegments).material as LineBasicMaterial).opacity = 0.55 * x;
        if (o.name === 'groove') {
          o.visible = x > 0.01;
          ((o as Mesh).material as Material).opacity = 0.5 * x;
        }
      });
    }
    this.root.traverse((o) => {
      if (o.name === 'carcass') {
        fade((o as Mesh).material as Material, 1 - 0.96 * x);
        o.castShadow = x < 0.5;
      }
    });
  }

  private draw(): void {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    if (w === 0 || h === 0) return;
    const size = this.renderer.getSize(new Vector2());
    if (size.x !== w || size.y !== h) this.renderer.setSize(w, h, false);
    // Fit a sphere around the box, slid boards included, into the shorter side.
    const room = Math.min(w, h * 1.05);
    const distance = (236 * h) / (room * 2 * Math.tan((this.camera.fov * Math.PI) / 360)) / this.seen.zoom * (1 + this.opened * 0.34);
    const { yaw, pitch } = this.seen;
    this.camera.position.set(
      Math.sin(yaw) * Math.cos(pitch) * distance, -Math.cos(yaw) * Math.cos(pitch) * distance, Math.sin(pitch) * distance,
    );
    this.camera.aspect = w / h;
    this.camera.lookAt(0, 0, this.opened * 26);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
    this.renderer.render(this.scene, this.camera);
  }
}

/** Soft darkening right under the box, which a single shadow-casting light leaves out. */
function contactShadow(z: number): Mesh {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  const fade = g.createRadialGradient(128, 128, 40, 128, 128, 128);
  fade.addColorStop(0, 'rgba(16,33,31,.42)');
  fade.addColorStop(0.5, 'rgba(16,33,31,.14)');
  fade.addColorStop(1, 'rgba(16,33,31,0)');
  g.fillStyle = fade;
  g.fillRect(0, 0, 256, 256);
  const mesh = new Mesh(
    new PlaneGeometry(235, 235),
    new MeshBasicMaterial({ map: new CanvasTexture(c), transparent: true, depthWrite: false }),
  );
  mesh.position.z = z;
  return mesh;
}

const points = (loop: Loop): Vector2[] => loop.map(([x, y]) => new Vector2(x, y));

const centre = (p: Part): [number, number, number] =>
  [0, 1, 2].map((k) => (p.min[k]! + p.max[k]!) / 2) as [number, number, number];

function block(part: Part, material: Material, radius: number): Mesh {
  const size = [0, 1, 2].map((k) => part.max[k]! - part.min[k]!) as [number, number, number];
  const mesh = new Mesh(new RoundedBoxGeometry(...size, 2, radius), material);
  mesh.position.set(...centre(part));
  return mesh;
}

/** Columns: slide axis, third axis (mirrored on negative faces), outward normal. Right-handed. */
function faceBasis(panel: number): Matrix4 {
  const unit = (axis: number, sign: number): Vector3 => new Vector3().setComponent(axis, sign);
  const n = normalAxis(panel);
  const s = normalSign(panel);
  return new Matrix4().makeBasis(unit(slideAxis(panel), 1), unit((n + 2) % 3, s), unit(n, s));
}

/** The keepsake inside: a turned spinning top, another Hakone craft, in the box's own woods. */
function spinningTop(woods: readonly string[]): Group {
  const profile: [number, number, number][] = [
    [0, -17, 0], [1.2, -14, 3], [9, -7, 3], [17, -1, 0], [18.5, 2, 2], [17.5, 5, 1], [11, 7.5, 0], [4, 9, 2], [2.2, 11, 3], [2.4, 21, 3], [0, 22, 3],
  ];
  const top = new Group();
  for (let i = 1; i < profile.length; i++) {
    const [r0, z0] = profile[i - 1]!;
    const [r1, z1, tone] = profile[i]!;
    const ring = new Mesh(
      new LatheGeometry([new Vector2(r0, z0), new Vector2(r1, z1)], 48),
      new MeshPhysicalMaterial({ color: woods[tone]!, roughness: 0.35, clearcoat: 0.8, side: DoubleSide }),
    );
    ring.rotation.x = Math.PI / 2;
    ring.castShadow = true;
    top.add(ring);
  }
  return top;
}
