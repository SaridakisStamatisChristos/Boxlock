# The mechanism

## Six boards, twelve possible catches

The right and left boards slide front to back. The front and back boards slide up and down. The lid and base slide side to side.

With that arrangement, any two neighbouring boards move at right angles, and exactly one of them moves along the edge they share. That board can carry a tab that reaches under its neighbour, with a brass pin on the end. The pin rides in a groove cut into the neighbour's inner side.

Because the two boards move at right angles, the pin's place in the groove is the pair (notch of the pin board, notch of the groove board). So the carved shape is a map of the pairs of positions the two boards may take together, and nothing else about the catch matters. The solver works on that map and the renderer cuts the same map into the wood.

Each board overhangs along its own slide direction and stops short in the other, so the boards pinwheel around the cube and pass without touching. The eight corners are never crossed, which is where the fixed brass blocks sit.

## Opening

The lid is free at its last notch. There, the lid's own pins reach slots that run up to the top edge of the front and back boards, and the lid lifts off. Before that notch, those pins hold it down.

## What the tests check about the wood

`tests/geometry.test.ts` works from coordinates only:

- no two parts overlap in any reachable position, nor with all twelve catches at full travel in all 64 combinations of slide directions;
- a pin lies in carved wood exactly when the model calls the position legal;
- the lid can lift in exactly the positions the model calls open.

This covers movement along the slides. It does not cover making one: the drawing has no rails to stop a board falling outward, and no allowance for friction, tolerances or wood movement.

## From name to box

1. The name is tidied (case, spacing, Unicode form, final sigma) and hashed with SHA-256 to seed the random stream.
2. A target number of moves is drawn from the level's range.
3. **Climb.** Starting with every groove fully carved, cells are filled and carved at random. Changes that lower the fewest moves are mostly refused, until the target is hit exactly.
4. **Widen.** Further changes hold that number and add reachable positions and boards used, so there is somewhere to get lost.
5. **Strip.** Groove cells no reachable position uses are filled back in. Any catch whose removal leaves the fewest moves unchanged is taken out. This repeats until nothing more goes.

A box is rejected, and a new attempt made, unless all six boards move in the solution and the lid is held down by at least one of its own pins.

Search effort is counted in steps, not seconds, and uses only exact integer arithmetic, so a name gives the same box on every machine. `tests/generator.test.ts` pins eight boxes. A change that alters them must raise `GENERATOR_VERSION`, because it changes every box anyone has shared.
