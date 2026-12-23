import '@fontsource-variable/piazzolla/wght.css';
import '@fontsource-variable/commissioner/wght.css';
import './style.css';
import {
  DIFFICULTIES, PANELS, PANEL_NAMES, blockersOf, difficultyById, displayName, type Move,
} from '../core/index.ts';
import type { Prepared } from './prepare.ts';
import { decorFor } from '../render/yosegi.ts';
import { BoxScene, type Grab } from '../render/scene.ts';
import { Game } from './game.ts';
import { catchMap } from './catches.ts';
import { Sound } from './sound.ts';
import { Workshop } from './workshop.ts';

const $ = <T extends Element = HTMLElement>(selector: string): T => {
  const found = document.querySelector<T>(selector);
  if (!found) throw new Error(`missing ${selector}`);
  return found;
};

const DEFAULT_NAME = 'Hakone';
const form = $<HTMLFormElement>('#maker');
const nameInput = $<HTMLInputElement>('#name');
const stage = $('#stage');
const canvas = $<HTMLCanvasElement>('#box');
const status = $('#status');
const tally = $('#tally');
const boards = $('#boards');
const autoButton = $<HTMLButtonElement>('#auto');
const undoButton = $<HTMLButtonElement>('#undo');
const resetButton = $<HTMLButtonElement>('#reset');
const hintButton = $<HTMLButtonElement>('#hint');
const insideButton = $<HTMLButtonElement>('#inside');
const soundButton = $<HTMLButtonElement>('#sound');

const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const workshop = new Workshop();
const sound = new Sound();
let scene: BoxScene | null = null;
try {
  scene = new BoxScene(canvas, calm);
} catch {
  stage.classList.add('flat');
}

let game: Game | null = null;
let box: Prepared | null = null;
let shownName = '';
let shownLevel = 'keepsake';
let auto = 0;

// ---- making a box

for (const level of DIFFICULTIES) {
  const label = document.createElement('label');
  label.innerHTML = `<input type="radio" name="level" value="${level.id}"><span>${level.label}<small>${level.moves[0]}–${level.moves[1]} moves</small></span>`;
  $('#levels').append(label);
}

async function make(rawName: string, level: string, pushLink = true): Promise<void> {
  let name: string;
  try {
    name = displayName(rawName);
  } catch {
    say('Type a name, and a box is made for it.');
    nameInput.focus();
    return;
  }
  stopAuto();
  stage.setAttribute('aria-busy', 'true');
  say(`Making a box for ${name}.`);
  try {
    const [made] = await Promise.all([workshop.make(name, level), document.fonts.load("600 40px 'Piazzolla Variable'", name)]);
    if (!made) return;
    box = made;
    game = new Game(made.design, made.left);
    shownName = name;
    shownLevel = level;
    nameInput.value = name;
    levelInput(level).checked = true;
    document.title = `${name} | Boxlock`;
    if (pushLink) history.replaceState(null, '', linkHash());
    scene?.build(made.design, decorFor(made.seed, level), name);
    scene?.setPositions(game.positions, true);
    scene?.setOpen(false);
    drawBoards();
    drawProof();
    refresh();
    say(`${name}’s box opens in ${made.fewest} moves. Slide a board to begin.`);
  } catch (error) {
    say(`That box could not be made. ${error instanceof Error ? error.message : ''}`);
  } finally {
    stage.removeAttribute('aria-busy');
  }
}

const levelInput = (id: string): HTMLInputElement => $<HTMLInputElement>(`input[name="level"][value="${id}"]`);
const chosenLevel = (): string => new FormData(form).get('level')?.toString() ?? shownLevel;
const linkHash = (): string => `#${new URLSearchParams({ name: shownName, level: shownLevel })}`;

form.addEventListener('submit', (event) => {
  event.preventDefault();
  nameInput.blur();
  void make(nameInput.value, chosenLevel());
});
form.addEventListener('change', (event) => {
  if ((event.target as HTMLInputElement).name === 'level') void make(nameInput.value || shownName, chosenLevel());
});

function fromLink(): [string, string] {
  const query = new URLSearchParams(location.hash.slice(1));
  const level = query.get('level') ?? 'keepsake';
  return [query.get('name')?.trim() || DEFAULT_NAME, DIFFICULTIES.some((d) => d.id === level) ? level : 'keepsake'];
}
addEventListener('hashchange', () => {
  if (location.hash !== linkHash()) void make(...fromLink(), false);
});

// ---- playing

const boardName = (panel: number): string => (panel === 4 ? 'lid' : panel === 5 ? 'base' : `${PANEL_NAMES[panel]} board`);

function say(text: string): void {
  status.textContent = text;
}

/** Tries to slide a board, by hand or by slider. */
function push(panel: number, to: number): void {
  if (!game || game.open) return refresh();
  const wanted = Math.sign(to - game.positions[panel]!) as 1 | -1 | 0;
  if (wanted === 0) return refresh();
  const move = game.slide(panel, to);
  if (move) done(move);
  if (game.open) return;
  if (game.positions[panel] !== to) blocked(panel, wanted as 1 | -1);
  else if (move) say('');
}

function done(move: Move): void {
  sound.slide(Math.abs(move.to - move.from));
  refresh();
  if (!game!.open) return;
  stopAuto();
  sound.open();
  scene?.setInside(false);
  insideButton.setAttribute('aria-pressed', 'false');
  scene?.setOpen(true);
  const { moveCount, helped } = game!;
  const best = box!.fewest;
  if (helped) say(`Open, with some help, in ${moveCount} moves. The fewest possible is ${best}.`);
  else if (moveCount === best) say(`Open in ${moveCount} moves. Nobody can do it in fewer.`);
  else say(`Open in ${moveCount} moves. The fewest possible is ${best}.`);
}

function blocked(panel: number, direction: 1 | -1): void {
  const pins = blockersOf(game!.design, game!.positions, panel, direction);
  if (pins.length === 0) return;
  scene?.rattle(panel, direction, pins);
  sound.knock();
  say(`A catch holds the ${boardName(panel)} there.`);
}

function refresh(): void {
  if (!game || !box) return;
  const { positions } = game;
  scene?.setPositions(positions);
  tally.innerHTML = `<b>${game.moveCount}</b> made, <b>${box.fewest}</b> is the fewest`;
  boards.querySelectorAll('input').forEach((input, i) => {
    input.value = String(positions[i]);
    input.setAttribute('aria-valuetext', `notch ${positions[i]! + 1} of ${game!.design.notches[i]}`);
  });
  document.querySelectorAll<SVGCircleElement>('#catches circle').forEach((pin, i) => {
    const c = game!.design.catches[i]!;
    pin.style.transform = `translate(${positions[c.groove]! * 10}px, ${positions[c.pin]! * 10}px)`;
  });
  undoButton.disabled = resetButton.disabled = game.moveCount === 0;
  hintButton.disabled = autoButton.disabled = game.open;
}

undoButton.addEventListener('click', () => {
  stopAuto();
  const move = game?.undo();
  if (!move) return;
  scene?.setOpen(false);
  sound.slide(Math.abs(move.to - move.from));
  say('');
  refresh();
});

resetButton.addEventListener('click', () => {
  stopAuto();
  game?.reset();
  scene?.setOpen(false);
  say('Closed again.');
  refresh();
});

hintButton.addEventListener('click', () => {
  stopAuto();
  const move = game?.best();
  if (!game || !move) return;
  game.helped = true;
  scene?.face(move.panel);
  scene?.highlight(move.panel);
  const left = game.movesLeft;
  say(`Slide the ${boardName(move.panel)} to notch ${move.to + 1} of ${game.design.notches[move.panel]}. ${left} ${left === 1 ? 'move' : 'moves'} to go.`);
});

autoButton.addEventListener('click', () => {
  if (auto) {
    stopAuto();
    say('');
    return;
  }
  if (!game) return;
  game.helped = true;
  autoButton.textContent = 'Stop';
  say('Opening by the shortest way from here.');
  const step = (): void => {
    const move = game?.best();
    if (!game || !move) return stopAuto();
    game.slide(move.panel, move.to);
    done(move);
  };
  auto = window.setInterval(step, 430);
  step();
});

function stopAuto(): void {
  clearInterval(auto);
  auto = 0;
  autoButton.textContent = 'Open it for me';
}

insideButton.addEventListener('click', () => {
  const on = insideButton.getAttribute('aria-pressed') !== 'true';
  insideButton.setAttribute('aria-pressed', String(on));
  scene?.setInside(on);
});

soundButton.addEventListener('click', () => {
  sound.on = !sound.on;
  soundButton.textContent = sound.on ? 'Sound on' : 'Sound off';
  soundButton.setAttribute('aria-pressed', String(sound.on));
});

// ---- side column

function drawBoards(): void {
  boards.replaceChildren(...Array.from({ length: PANELS }, (_, panel) => {
    const row = document.createElement('label');
    const notches = game!.design.notches[panel]!;
    row.style.setProperty('--gaps', String(notches - 1));
    const text = document.createElement('span');
    text.textContent = PANEL_NAMES[panel]!.replace(/^./, (c) => c.toUpperCase());
    const input = document.createElement('input');
    Object.assign(input, { type: 'range', min: '0', max: String(notches - 1), step: '1', value: '0' });
    input.addEventListener('input', () => {
      stopAuto();
      push(panel, Number(input.value));
    });
    row.append(text, input);
    return row;
  }));
}

function drawProof(): void {
  const b = box!;
  const n = (x: number): string => x.toLocaleString('en');
  $('#proof-text').textContent =
    `${b.fewest} moves open it, and nothing shorter does. The boards can stand in ${n(b.positions)} ways. `
    + `All ${n(b.slidesChecked)} slides between them were checked, and none reaches the lid sooner.`;
  $('#facts').innerHTML = [
    ['Shortest ways', b.shortestWays],
    ['Farthest you can wander', `${n(b.deepest)} moves`],
    ['Mechanism', `<code>${b.certificate.designSha256.slice(0, 12)}</code>`],
  ].map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
  $('#catches').replaceChildren(...b.design.catches.map((c, i) => catchMap(b.design, c, b.withoutCatch[i]!)));
}

// Inside another site's frame, downloads and link hashes usually do not work: copy the proof instead.
const framed = window.self !== window.top;
if (framed) {
  $('#download').textContent = 'Copy proof';
  $('#share').hidden = true;
}

$('#download').addEventListener('click', async () => {
  if (!box) return;
  const proof = JSON.stringify(box.certificate);
  if (framed) {
    try {
      await navigator.clipboard.writeText(proof);
      say('Proof copied as JSON.');
    } catch {
      say('This page is not allowed to copy. Open Boxlock on its own to save the proof.');
    }
    return;
  }
  const url = URL.createObjectURL(new Blob([proof], { type: 'application/json' }));
  const link = Object.assign(document.createElement('a'), {
    href: url,
    download: `boxlock-${shownLevel}-${box.certificate.designSha256.slice(0, 8)}.json`,
  });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

$('#share').addEventListener('click', async () => {
  const url = new URL(linkHash(), location.href).href;
  try {
    await navigator.clipboard.writeText(url);
    say(`Link copied. It makes this same ${difficultyById(shownLevel).label.toLowerCase()} for anyone.`);
  } catch {
    say(`Copy the link from the address bar: ${url}`);
  }
});

// ---- touching the box

type Drag =
  | { kind: 'undecided'; grab: Grab; x: number; y: number }
  | { kind: 'slide'; grab: Grab; x: number; y: number; step: { x: number; y: number }; from: number; range: [number, number]; knocked: boolean }
  | { kind: 'orbit'; x: number; y: number };

const fingers = new Map<number, { x: number; y: number }>();
let drag: Drag | null = null;
let pinch = 0;

const spread = (): number => {
  const [a, b] = [...fingers.values()];
  return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
};

canvas.addEventListener('pointerdown', (e) => {
  if (!scene || e.button > 0) return;
  try {
    canvas.setPointerCapture(e.pointerId);
  } catch { /* synthetic pointers cannot be captured */ }
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (fingers.size === 2) {
    letGo();
    drag = null;
    pinch = spread();
    return;
  }
  const grab = game && !game.open && !auto ? scene.pick(e.clientX, e.clientY) : null;
  drag = grab ? { kind: 'undecided', grab, x: e.clientX, y: e.clientY } : { kind: 'orbit', x: e.clientX, y: e.clientY };
});

canvas.addEventListener('pointermove', (e) => {
  if (!scene) return;
  if (fingers.size === 0) {
    if (e.pointerType === 'mouse') canvas.classList.toggle('over', !!game && !game.open && scene.pick(e.clientX, e.clientY) !== null);
    return;
  }
  if (!fingers.has(e.pointerId)) return;
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (fingers.size === 2) {
    const now = spread();
    if (pinch > 0) scene.zoomBy(now / pinch);
    pinch = now;
    return;
  }
  if (!drag) return;
  const dx = e.clientX - drag.x;
  const dy = e.clientY - drag.y;
  if (drag.kind === 'undecided') {
    const moved = Math.hypot(dx, dy);
    if (moved < 7) return;
    const { grab, x, y } = drag;
    const step = scene.notchOnScreen(grab);
    const length = Math.hypot(step.x, step.y);
    // Along the board's own direction it slides; across it, the whole box turns.
    const along = Math.abs(dx * step.x + dy * step.y) / (moved * (length || 1));
    drag = along > 0.72 && length > 2
      ? { kind: 'slide', grab, x, y, step, from: game!.positions[grab.panel]!, range: game!.range(grab.panel), knocked: false }
      : { kind: 'orbit', x: e.clientX, y: e.clientY };
  }
  if (drag.kind === 'orbit') {
    scene.orbit(e.clientX - drag.x, e.clientY - drag.y);
    drag.x = e.clientX;
    drag.y = e.clientY;
    return;
  }
  const { step, from, range: [lo, hi], grab: { panel } } = drag;
  const notch = from + (dx * step.x + dy * step.y) / (step.x ** 2 + step.y ** 2);
  const give = 0.1;
  const end = game!.design.notches[panel]! - 1;
  scene.dragTo(panel, Math.max(Math.max(0, lo - give), Math.min(Math.min(end, hi + give), notch)));
  const over = notch > hi + 0.55 && hi < end ? 1 : notch < lo - 0.55 && lo > 0 ? -1 : 0;
  if (over === 0) drag.knocked = false;
  else if (!drag.knocked) {
    drag.knocked = true;
    const at = game!.positions.with(panel, over === 1 ? hi : lo);
    scene.rattle(panel, over, blockersOf(game!.design, at, panel, over));
    sound.knock();
    say(`A catch holds the ${boardName(panel)} there.`);
  }
});

/** Settles a board into the nearest notch. */
function letGo(e?: PointerEvent): void {
  if (drag?.kind !== 'slide' || !game) return;
  const { step, from, range: [lo, hi], grab: { panel }, x, y, knocked } = drag;
  const dx = (e?.clientX ?? x) - x;
  const dy = (e?.clientY ?? y) - y;
  const notch = Math.round(from + (dx * step.x + dy * step.y) / (step.x ** 2 + step.y ** 2));
  const move = game.slide(panel, Math.max(lo, Math.min(hi, notch)));
  if (move) {
    if (!knocked) say('');
    done(move);
  } else refresh();
}

const release = (e: PointerEvent): void => {
  if (!fingers.delete(e.pointerId)) return;
  if (e.type === 'pointerup') letGo(e);
  else if (drag?.kind === 'slide') refresh();
  drag = null;
  pinch = 0;
};
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);
canvas.addEventListener('dblclick', () => scene?.resetView());
canvas.addEventListener('wheel', (e) => {
  if (!e.ctrlKey && !document.fullscreenElement && matchMedia('(max-width: 899px)').matches) return;
  e.preventDefault();
  scene?.zoomBy(Math.exp(-e.deltaY * 0.0012));
}, { passive: false });
new ResizeObserver(() => scene?.resize()).observe(canvas);

void make(...fromLink(), false);
