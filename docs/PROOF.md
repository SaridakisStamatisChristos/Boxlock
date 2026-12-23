# The proof

"23 moves, and no fewer" is two claims.

**It can be done in 23.** The certificate lists 23 slides. The checker replays them one notch at a time and tests every groove at every notch.

**It cannot be done in 22.** The certificate also puts a number, a *label*, on every reachable position. A checker confirms:

1. The closed box has label 0.
2. Take any listed position that is not open, and any single slide out of it. The slide ends on a listed position whose label is at most one higher.
3. Every open position has label 23 or more.

By (1) and (2), a position labelled *k* cannot be reached in fewer than *k* moves: each move raises the label by one at most, and no move leaves the list. By (3), no open position can be reached in fewer than 23.

The checker does not need to trust how the labels were found, and it never searches. For a box that cannot open, the same list with no open position on it proves that too.

## What is trusted

- `src/core/checker.ts` shares no code with the solver except SHA-256. It reads the grooves as text, where the solver uses bitmasks.
- `verify/boxlock_verify.py` is a second checker in standard-library Python. It imports nothing from this project.
- `tests/certificate.test.ts` forges 19 false certificates. Both checkers must reject every one.

The page runs the TypeScript checker on every box before showing it.

## What counts as a move

One slide of one board in one direction, however far. In play, a pause mid-slide is free: sliding the same board again extends the same move.

Slides are reversible, so you can never get permanently stuck.

## File format

```json
{
  "format": "boxlock-certificate",
  "version": 1,
  "name": "Ada",
  "design": {
    "notches": [4, 3, 3, 5, 3, 4],
    "signs": [1, 1, -1, -1, 1, -1],
    "catches": [{ "pin": 2, "groove": 0, "cells": ["..##", "#.##", "#..."] }]
  },
  "designSha256": "…",
  "claim": { "opens": true, "fewestMoves": 21 },
  "solution": [[5, 1], [0, 1]],
  "layers": [[0], [1, 180]]
}
```

The values above are shortened to show the shape. Boards are numbered 0 right, 1 left, 2 back, 3 front, 4 lid, 5 base. In `cells`, the row is the pin board's notch, the column is the groove board's notch, and `.` is carved. A position is numbered Σ notch[i] · Π notches[0..i−1]. `layers[k]` holds the positions labelled *k*.
