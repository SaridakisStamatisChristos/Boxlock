import {
  catchNecessity, certify, checkCertificate, distancesToOpen, generate, solve,
  type Certificate, type Design,
} from '../core/index.ts';

export interface Prepared {
  readonly seed: string;
  readonly design: Design;
  readonly left: Int16Array;
  readonly certificate: Certificate;
  readonly fewest: number;
  readonly positions: number;
  readonly slidesChecked: number;
  readonly shortestWays: string;
  readonly deepest: number;
  readonly withoutCatch: readonly number[];
}

/** Everything the page needs about one box. The proof is checked before the box is shown. */
export function prepare(name: string, level: string): Prepared {
  const { design, name: seed } = generate(name, level);
  const solution = solve(design);
  const certificate = certify(design, solution, name);
  const verdict = checkCertificate(certificate);
  if (!verdict.valid) throw new Error(`Proof rejected: ${verdict.reason}`);
  return {
    seed,
    design,
    left: distancesToOpen(design),
    certificate,
    fewest: solution.fewest,
    positions: verdict.positionsChecked,
    slidesChecked: verdict.movesChecked,
    shortestWays: solution.shortestPaths.toLocaleString('en'),
    deepest: solution.deepest,
    withoutCatch: catchNecessity(design),
  };
}
