#!/usr/bin/env python3
"""Check a Boxlock certificate without running, importing or trusting Boxlock.

Usage: python3 boxlock_verify.py certificate.json [more.json ...]   ("-" reads stdin)

Exit status 0 when every certificate is valid, 1 when any is rejected. Python 3.8+, no packages.
"""
import hashlib
import json
import sys

LID = 4


class Rejected(Exception):
    pass


def demand(condition, reason):
    if not condition:
        raise Rejected(reason)


def is_int(value):
    return isinstance(value, int) and not isinstance(value, bool)


def read_design(design):
    demand(isinstance(design, dict), "design is missing")
    notches, signs, catches = design.get("notches"), design.get("signs"), design.get("catches")
    demand(isinstance(notches, list) and len(notches) == 6, "a box has six boards")
    demand(all(is_int(n) and 2 <= n <= 5 for n in notches), "a board has two to five notches")
    demand(isinstance(signs, list) and len(signs) == 6 and all(is_int(s) and s in (1, -1) for s in signs),
           "bad slide directions")
    demand(isinstance(catches, list), "catches is not a list")
    last = notches[LID] - 1
    # allowed[(pin, groove)] is the set of (pin notch, groove notch) pairs with carved wood.
    allowed, text = {}, []
    for c in catches:
        demand(isinstance(c, dict), "a catch is not an object")
        pin, groove, cells = c.get("pin"), c.get("groove"), c.get("cells")
        demand(is_int(pin) and is_int(groove) and 0 <= pin < 6 and 0 <= groove < 6, "a catch names no such board")
        demand(pin // 2 == (groove // 2 + 1) % 3, "two boards that cannot meet share a catch")
        demand((pin, groove) not in allowed, "two catches join the same pair of boards")
        demand(isinstance(cells, list) and len(cells) == notches[pin], "a groove has the wrong size")
        for row in cells:
            demand(isinstance(row, str) and len(row) == notches[groove] and set(row) <= set(".#"),
                   "a groove row is malformed")
        carved = {(p, q) for p, row in enumerate(cells) for q, cell in enumerate(row) if cell == "."}
        if groove == LID:
            demand(all((p, last) in carved for p in range(notches[pin])), "the lid cannot lift from its last notch")
        if pin == LID:
            demand(all((last, q) in carved for q in range(notches[groove])), "the lid cannot lift from its last notch")
        allowed[(pin, groove)] = carved
        text.append("%d>%d:%s" % (pin, groove, "/".join(cells)))
    canonical = "|".join(["boxlock-design-1", ",".join(map(str, notches)), ",".join(map(str, signs)), "|".join(text)])
    return tuple(notches), allowed, hashlib.sha256(canonical.encode()).hexdigest()


def check(cert):
    demand(isinstance(cert, dict), "certificate is not an object")
    demand(cert.get("format") == "boxlock-certificate" and cert.get("version") == 1, "unknown certificate format")
    notches, allowed, digest = read_design(cert.get("design"))
    demand(cert.get("designSha256") == digest, "fingerprint does not match the design")
    claim, solution, layers = cert.get("claim"), cert.get("solution"), cert.get("layers")
    demand(isinstance(claim, dict) and isinstance(claim.get("opens"), bool), "claim is missing")
    demand(isinstance(solution, list) and isinstance(layers, list), "solution or layers is missing")
    end = notches[LID] - 1

    def fits(at):
        return all((at[pin], at[groove]) in carved for (pin, groove), carved in allowed.items())

    def step(at, board, by):
        return at[:board] + (at[board] + by,) + at[board + 1:]

    # Upper bound: the solution works.
    at = (0,) * 6
    demand(fits(at), "the closed box is jammed")
    for i, move in enumerate(solution, 1):
        demand(at[LID] != end, "move %d comes after the lid is already free" % i)
        demand(isinstance(move, list) and len(move) == 2 and all(map(is_int, move)), "move %d is malformed" % i)
        board, to = move
        demand(0 <= board < 6 and 0 <= to < notches[board] and to != at[board], "move %d is out of range" % i)
        while at[board] != to:
            at = step(at, board, 1 if to > at[board] else -1)
            demand(fits(at), "move %d is blocked" % i)
    fewest = claim.get("fewestMoves")
    if claim["opens"]:
        demand(at[LID] == end, "the solution does not free the lid")
        demand(is_int(fewest) and fewest == len(solution), "fewestMoves differs from the length of the solution")
    else:
        demand(not solution and fewest is None, "a sealed box cannot come with a solution")

    # Lower bound: labels start at 0, rise by at most 1 per move, and are at least `fewest` when open.
    label = {}
    size = 1
    for n in notches:
        size *= n
    for k, layer in enumerate(layers):
        demand(isinstance(layer, list), "layer %d is not a list" % k)
        for number in layer:
            demand(is_int(number) and 0 <= number < size, "layer %d lists a position that does not exist" % k)
            state = []
            for n in notches:
                number, notch = divmod(number, n)
                state.append(notch)
            state = tuple(state)
            demand(state not in label, "a position is listed twice")
            label[state] = k
    demand(label.get((0,) * 6) == 0, "the closed box must have label 0")
    for state, k in label.items():
        demand(fits(state), "a listed position is jammed")
        if state[LID] == end:
            demand(claim["opens"], "an open position is listed for a sealed box")
            demand(k >= fewest, "an open position is labelled below the claimed minimum")
            continue
        for board in range(6):
            for by in (1, -1):
                reached = step(state, board, by)
                while 0 <= reached[board] < notches[board] and fits(reached):
                    demand(reached in label, "a move leaves the listed positions")
                    demand(label[reached] <= k + 1, "a move skips a layer")
                    reached = step(reached, board, by)
    return fewest, len(label)


def main(paths):
    if not paths:
        print(__doc__.strip(), file=sys.stderr)
        return 2
    status = 0
    for path in paths:
        try:
            if path == "-":
                cert = json.load(sys.stdin)
            else:
                with open(path, encoding="utf-8") as handle:
                    cert = json.load(handle)
            fewest, positions = check(cert)
        except (Rejected, ValueError, OSError) as error:
            print("REJECTED %s: %s" % (path, error))
            status = 1
            continue
        if fewest is None:
            print("VALID %s: cannot be opened; all %d reachable positions checked" % (path, positions))
        else:
            print("VALID %s: opens in %d moves and no fewer; %d positions checked" % (path, fewest, positions))
    return status


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
