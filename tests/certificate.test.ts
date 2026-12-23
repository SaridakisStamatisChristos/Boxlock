import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { DIFFICULTIES, certify, checkCertificate, generate, sha256Hex, solve } from '../src/core/index.ts';
import { canonicalDesign, type Certificate } from '../src/core/certificate.ts';

type Loose = { -readonly [K in keyof Certificate]: any } & Record<string, any>;

const make = (name: string, level: string): Loose => {
  const { design } = generate(name, level);
  return JSON.parse(JSON.stringify(certify(design, solve(design), name)));
};
const rehash = (c: Loose): void => {
  c.designSha256 = sha256Hex(canonicalDesign(c.design));
};

const PY = fileURLToPath(new URL('../verify/boxlock_verify.py', import.meta.url));
const python = (cert: unknown): { ok: boolean; out: string } => {
  const run = spawnSync('python3', [PY, '-'], { input: JSON.stringify(cert), encoding: 'utf8' });
  assert.equal(run.error, undefined, 'python3 is needed for this test');
  assert.equal(run.stderr, '');
  return { ok: run.status === 0, out: run.stdout };
};

/** Each entry changes a valid certificate so that it no longer proves its claim. */
const FORGERIES: Record<string, (c: Loose) => void> = {
  'claims one move fewer': (c) => { c.claim.fewestMoves--; },
  'claims one move more': (c) => { c.claim.fewestMoves++; },
  'drops the last move': (c) => { c.solution.pop(); c.claim.fewestMoves--; },
  'pads the solution to a longer minimum': (c) => {
    const [b] = c.solution[0];
    c.solution.unshift([b, c.solution[0][1]], [b, 0]);
    c.claim.fewestMoves += 2;
  },
  'jumps the lid straight to its end': (c) => { c.solution = [[4, c.design.notches[4] - 1]]; c.claim.fewestMoves = 1; },
  'hides a layer': (c) => { c.layers.splice(5, 1); },
  'hides one position': (c) => { c.layers[4].pop(); },
  'lists a position twice': (c) => { c.layers[3].push(c.layers[2][0]); },
  'lists a position that does not exist': (c) => { c.layers[3].push(10 ** 9); },
  'lifts every label by one': (c) => { c.layers.unshift([]); },
  'carves a wall away without rehashing': (c) => {
    const k = c.design.catches.findIndex((x: any) => x.cells.join('').includes('#'));
    c.design.catches[k].cells = c.design.catches[k].cells.map((r: string) => r.replaceAll('#', '.'));
  },
  'carves a wall away and rehashes': (c) => {
    c.design.catches = c.design.catches.map((x: any) => ({ ...x, cells: x.cells.map((r: string) => r.replaceAll('#', '.')) }));
    rehash(c);
  },
  'removes every catch and rehashes': (c) => { c.design.catches = []; rehash(c); },
  'says a box that opens is sealed': (c) => { c.claim = { opens: false, fewestMoves: null }; c.solution = []; },
  'uses fractions': (c) => { c.layers[1][0] += 0.5; },
  'uses strings for moves': (c) => { c.solution[0] = ['0', '1']; },
  'has no design': (c) => { delete c.design; },
  'has null layers': (c) => { c.layers = null; },
  'is another format': (c) => { c.format = 'x'; },
};

test('both checkers accept real certificates at every level', () => {
  for (const { id } of DIFFICULTIES) {
    const cert = make('Ada', id);
    assert.ok(checkCertificate(cert).valid);
    const py = python(cert);
    assert.ok(py.ok, py.out);
    assert.match(py.out, new RegExp(`opens in ${cert.claim.fewestMoves} moves and no fewer`));
  }
});

for (const [what, forge] of Object.entries(FORGERIES)) {
  test(`both checkers reject a certificate that ${what}`, () => {
    const cert = make('Forger', 'keepsake');
    forge(cert);
    const verdict = checkCertificate(cert);
    assert.equal(verdict.valid, false, 'the TypeScript checker accepted it');
    assert.notEqual(verdict.reason, '');
    assert.equal(python(cert).ok, false, 'the Python checker accepted it');
  });
}

test('junk input is rejected, not thrown on', () => {
  for (const junk of [null, undefined, 1, 'x', [], {}, { format: 'boxlock-certificate', version: 1 }]) {
    assert.equal(checkCertificate(junk).valid, false);
  }
});
