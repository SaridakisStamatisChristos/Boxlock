#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import {
  DIFFICULTIES, PANEL_NAMES, catchNecessity, certify, cellsOf, checkCertificate, difficultyById,
  displayName, fingerprint, generate, solve,
} from '../src/core/index.ts';

const HELP = `Usage: boxlock <name> [--level <level>] [--solution] [--grooves] [--proof]
       boxlock check <certificate.json>

  --level     ${DIFFICULTIES.map((d) => d.id).join(', ')} (default: keepsake)
  --solution  also print the shortest opening sequence
  --grooves   also print every hidden groove
  --proof     print the proof certificate as JSON and nothing else
`;

function main(): number {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      level: { type: 'string', short: 'l', default: 'keepsake' },
      solution: { type: 'boolean', short: 's' },
      grooves: { type: 'boolean', short: 'g' },
      proof: { type: 'boolean', short: 'p' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help || positionals.length === 0) {
    process.stdout.write(HELP);
    return values.help ? 0 : 2;
  }
  if (positionals[0] === 'check' && positionals.length === 2) {
    const verdict = checkCertificate(JSON.parse(readFileSync(positionals[1]!, 'utf8')));
    console.log(verdict.valid
      ? `Valid: ${verdict.positionsChecked} positions and ${verdict.movesChecked} moves checked.`
      : `Rejected: ${verdict.reason}`);
    return verdict.valid ? 0 : 1;
  }

  const name = displayName(positionals.join(' '));
  const box = generate(name, difficultyById(values.level).id);
  const solution = solve(box.design);
  const certificate = certify(box.design, solution, name);
  if (values.proof) {
    console.log(JSON.stringify(certificate));
    return 0;
  }
  const verdict = checkCertificate(certificate);
  if (!verdict.valid) throw new Error(`the solver and the checker disagree: ${verdict.reason}`);

  console.log(`${name} (${difficultyById(box.difficulty).label})  ${fingerprint(box.design).slice(0, 16)}`);
  console.log(`Opens in ${solution.fewest} moves; no shorter way exists.`);
  console.log(`${solution.order.length} positions, ${solution.shortestPaths} shortest ways, ${box.design.catches.length} catches.`);
  if (values.solution) {
    solution.path.forEach((m, i) =>
      console.log(`${String(i + 1).padStart(4)}  ${PANEL_NAMES[m.panel]!.padEnd(6)} ${m.from + 1} to ${m.to + 1}`));
  }
  if (values.grooves) {
    const without = catchNecessity(box.design);
    box.design.catches.forEach((c, i) => {
      console.log(`\n${PANEL_NAMES[c.pin]} pin in ${PANEL_NAMES[c.groove]} groove; ${without[i]} moves without it`);
      for (const row of cellsOf(c.rows, box.design.notches[c.groove]!)) console.log(`  ${row}`);
    });
  }
  return 0;
}

try {
  process.exitCode = main();
} catch (error) {
  console.error(`boxlock: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
