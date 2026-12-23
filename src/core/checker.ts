/**
 * Independent certificate checker.
 *
 * It shares nothing with the solver or the bitmask model: it reads the certificate's text,
 * moves one notch at a time, and looks up one groove cell at a time. It never searches. The
 * only import is SHA-256, used to confirm the fingerprint. verify/boxlock_verify.py is a
 * second implementation of the same check in another language.
 */
import { sha256Hex } from './hash.ts';

export interface Verdict {
  readonly valid: boolean;
  readonly reason: string;
  readonly positionsChecked: number;
  readonly movesChecked: number;
}

class Rejected extends Error {}

function demand(condition: boolean, reason: string): asserts condition {
  if (!condition) throw new Rejected(reason);
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isIndex = (v: unknown, below: number): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) < below;

interface Groove { pin: number; groove: number; cells: string[] }

export function checkCertificate(input: unknown): Verdict {
  const count = { positions: 0, moves: 0 };
  try {
    check(input, count);
    return { valid: true, reason: 'ok', positionsChecked: count.positions, movesChecked: count.moves };
  } catch (error) {
    if (!(error instanceof Rejected)) throw error;
    return { valid: false, reason: error.message, positionsChecked: count.positions, movesChecked: count.moves };
  }
}

function check(cert: unknown, count: { positions: number; moves: number }): void {
  demand(isObject(cert), 'certificate is not an object');
  demand(cert['format'] === 'boxlock-certificate' && cert['version'] === 1, 'unknown certificate format');
  const { design, claim, solution, layers } = cert;
  demand(isObject(design) && isObject(claim), 'design or claim is missing');
  const { notches, grooves, canonical } = readDesign(design);
  demand(cert['designSha256'] === sha256Hex(canonical), 'fingerprint does not match the design');

  const lidEnd = notches[4]! - 1;
  const fits = (at: number[]): boolean => grooves.every((g) => g.cells[at[g.pin]!]![at[g.groove]!] === '.');
  const number = (at: number[]): number => {
    let total = 0;
    let weight = 1;
    for (let i = 0; i < 6; i++) {
      total += at[i]! * weight;
      weight *= notches[i]!;
    }
    return total;
  };
  const total = notches.reduce((a, b) => a * b, 1);

  // Upper bound: replay the solution notch by notch.
  demand(Array.isArray(solution), 'solution is not a list');
  const at = [0, 0, 0, 0, 0, 0];
  demand(fits(at), 'the closed box is jammed');
  solution.forEach((move: unknown, i) => {
    demand(at[4] !== lidEnd, `move ${i + 1} comes after the lid is already free`);
    demand(Array.isArray(move) && move.length === 2, `move ${i + 1} is malformed`);
    const [board, to] = move as unknown[];
    demand(isIndex(board, 6) && isIndex(to, notches[board]!), `move ${i + 1} is out of range`);
    demand(at[board] !== to, `move ${i + 1} does not move anything`);
    while (at[board] !== to) {
      at[board]! += to > at[board]! ? 1 : -1;
      demand(fits(at), `move ${i + 1} is blocked`);
    }
  });

  const { opens, fewestMoves } = claim;
  demand(typeof opens === 'boolean', 'claim.opens is not true or false');
  if (opens) {
    demand(at[4] === lidEnd, 'the solution does not free the lid');
    demand(fewestMoves === solution.length, 'fewestMoves differs from the length of the solution');
  } else {
    demand(solution.length === 0 && fewestMoves === null, 'a sealed box cannot come with a solution');
  }

  // Lower bound: read the labels, then test every move out of every listed position.
  demand(Array.isArray(layers), 'layers is not a list');
  const label = new Map<number, number>();
  layers.forEach((layer: unknown, k) => {
    demand(Array.isArray(layer), `layer ${k} is not a list`);
    for (const state of layer as unknown[]) {
      demand(isIndex(state, total), `layer ${k} lists a position that does not exist`);
      demand(!label.has(state), `position ${state} is listed twice`);
      label.set(state, k);
    }
  });
  demand(label.get(0) === 0, 'the closed box must have label 0');

  for (const [state, k] of label) {
    count.positions++;
    const here: number[] = [];
    let rest = state;
    for (const n of notches) {
      here.push(rest % n);
      rest = Math.floor(rest / n);
    }
    demand(fits(here), `position ${state} is jammed`);
    if (here[4] === lidEnd) {
      demand(opens, 'an open position is listed for a sealed box');
      demand(k >= (fewestMoves as number), `an open position is labelled ${k}, below the claimed minimum`);
      continue;
    }
    for (let board = 0; board < 6; board++) {
      for (const step of [1, -1]) {
        const next = [...here];
        for (;;) {
          next[board]! += step;
          if (next[board]! < 0 || next[board]! >= notches[board]! || !fits(next)) break;
          count.moves++;
          const reached = label.get(number(next));
          demand(reached !== undefined, `a move from position ${state} leaves the listed positions`);
          demand(reached <= k + 1, `a move from position ${state} skips a layer`);
        }
      }
    }
  }
}

function readDesign(design: Record<string, unknown>): { notches: number[]; grooves: Groove[]; canonical: string } {
  const { notches, signs, catches } = design;
  demand(Array.isArray(notches) && notches.length === 6, 'a box has six boards');
  for (const n of notches) demand(Number.isInteger(n) && n >= 2 && n <= 5, 'a board has two to five notches');
  demand(Array.isArray(signs) && signs.length === 6 && signs.every((s) => s === 1 || s === -1), 'bad slide directions');
  demand(Array.isArray(catches), 'catches is not a list');
  const pairs = new Set<string>();
  const grooves = catches.map((c: unknown): Groove => {
    demand(isObject(c), 'a catch is not an object');
    const { pin, groove, cells } = c;
    demand(isIndex(pin, 6) && isIndex(groove, 6), 'a catch names a board that does not exist');
    // X boards (0,1) carry grooves for Y pins (2,3); Y for Z pins (4,5); Z for X pins.
    demand(Math.floor(pin / 2) === (Math.floor(groove / 2) + 1) % 3, 'two boards that cannot meet share a catch');
    demand(!pairs.has(`${pin},${groove}`), 'two catches join the same pair of boards');
    pairs.add(`${pin},${groove}`);
    demand(Array.isArray(cells) && cells.length === notches[pin], 'a groove has the wrong size');
    for (const row of cells) {
      demand(typeof row === 'string' && row.length === notches[groove] && /^[.#]+$/.test(row), 'a groove row is malformed');
    }
    const last = notches[4] - 1;
    if (groove === 4) demand(cells.every((row: string) => row[last] === '.'), 'the lid cannot lift from its last notch');
    if (pin === 4) demand(!cells[last].includes('#'), 'the lid cannot lift from its last notch');
    return { pin, groove, cells };
  });
  const canonical = `boxlock-design-1|${notches.join(',')}|${signs.join(',')}|${grooves
    .map((g) => `${g.pin}>${g.groove}:${g.cells.join('/')}`).join('|')}`;
  return { notches, grooves, canonical };
}
