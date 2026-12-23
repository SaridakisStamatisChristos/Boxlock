# Boxlock

Type a name and get a wooden puzzle box: six sliding boards, up to twelve hidden catches, and a proof of the fewest moves that open it.

**[Play it here](https://saridakisstamatischristos.github.io/Boxlock/)**

![Grace Hopper's box, open, with its lid lifted off and a spinning top inside](docs/open.jpg)

The same name always makes the same box, on any machine. Each box comes in four levels:

| Level | Fewest moves |
| --- | --- |
| Trinket | 8–12 |
| Keepsake | 18–26 |
| Heirloom | 36–50 |
| Vault | 72–96 |

## Run it

Needs Node 22.18 or later.

```sh
npm ci
npm run dev      # play while developing
npm run build    # writes dist/index.html, one file that works offline
```

Drag a board to slide it, drag anywhere else to turn the box, pinch or scroll to zoom. The sliders do the same by keyboard. **See inside** makes the wood transparent:

![Ada's box seen through: brass pins on wooden tabs, riding in red grooves](docs/inside.jpg)

## Command line

```sh
node cli/boxlock.ts Ada --solution           # the box and its shortest opening
node cli/boxlock.ts Ada --level vault --grooves
node cli/boxlock.ts Ada --proof > ada.json   # the proof
node cli/boxlock.ts check ada.json           # check it here
python3 verify/boxlock_verify.py ada.json    # or without any of this project's code
```

## Why you can believe the number

The solver visits every position the boards can reach. It then writes a certificate: a solution, plus a label on every position showing that nothing shorter exists. Checking the certificate takes no search, and two separate checkers do it, one in TypeScript and one in plain Python. The page checks each proof before it shows the box.

- [docs/PROOF.md](docs/PROOF.md): the argument, the file format, what is trusted
- [docs/MECHANISM.md](docs/MECHANISM.md): how the catches work and how a name becomes a box

The drawing is a true model of how the boards slide and block each other. It is not a woodworking plan: nothing in it stops a board falling outward.

## Tests

```sh
npm run check    # types, unit tests, build, browser tests
```

Unit tests need `python3`. Browser tests need Chrome; set `CHROME` if it is somewhere unusual.

Every push to `main` runs the same checks and, if they pass, publishes the page.

## Layout

```
src/core     mechanism, generator, solver, certificate, checker (no dependencies)
src/render   marquetry, groove cutting, 3D scene (three.js)
src/app      the page
cli          command line
verify       standalone Python checker
```
