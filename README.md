# Rubik's Cube Solver — Kociemba Two-Phase

[![make.fun](https://make.fun/badge/bounty/rubiks-cube-solver-01-run-20261206)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)

A single-file, dependency-free Kociemba two-phase solver in TypeScript (Node 22).
It reads each instance's 54-letter facelet string and writes a move string that
solves the cube, as short as the search finds it in the half-turn metric.

## Method

- **Cubie model.** Corners and edges as permutations plus orientations, with the
  six quarter turns (U, R, F, D, L, B) as cubie permutations. The 18 moves are
  face × power (quarter, half, counter-quarter).
- **Coordinates.** Twist (2187), flip (2048), slice (495), corner permutation
  (40320), U/D edge permutation (40320) and slice-edge permutation (24).
- **Pruning tables.** Exact BFS distances from solved, built at startup:
  single-coordinate tables plus the pair tables (flip, slice), (twist, slice),
  (corner, slice-perm) and (edge, slice-perm). Phase-1 tables use all 18 moves;
  phase-2 tables use only the ten G1 moves (U/D any power, R2/L2/F2/B2).
- **Search.** Phase 1 is an iterative-deepening DFS to the G1 subgroup
  (twist, flip and slice all zero), collecting many solutions per depth.
  Phase 2 is an iterative-deepening DFS inside G1, so the first completion
  found at a given depth is the shortest for that phase-1 state. The solver
  keeps the shortest total over all phase-1 depths and solutions.
- **Six angles.** The search is run on three axes (U/D, F/B, R/L) by relabelling
  the cube's faces, each on the cube and on its inverse, and the shortest of
  the six is kept.
- **Deterministic.** Every cutoff is a node count; the solver never reads the
  clock, so two runs write identical bytes.

## Practice-set results

Graded locally with the kit (`grade-local --driver process`), two executions,
byte-identical:

| instance | moves | points |
|----------|-------|--------|
| i001 | 19 | 767.313 |
| i002 | 20 | 592.000 |
| i003 | 21 | 608.163 |
| i004 | 20 | 592.000 |
| i005 | 19 | 767.313 |
| i006 | 20 | 592.000 |
| i007 | 20 | 712.000 |
| i008 | 19 | 698.615 |
| i009 | 20 | 650.000 |
| i010 | 16 | 903.125 |

- **Score 688,253** (10/10 answered), house baseline 585,405.
- Mean solution length 19.4 moves.
- Wall time about 12.5 s of the 60 s budget for the whole set.

## Usage

```sh
MAKEFUN_INPUT_DIR=/input MAKEFUN_OUTPUT_DIR=/output node main.ts
```

Reads `$MAKEFUN_INPUT_DIR/<id>/cube.txt` and writes
`$MAKEFUN_OUTPUT_DIR/<id>/solution.txt` (whitespace-separated moves, e.g.
`R2 U' F2`) for every instance directory found.

## License

MIT. See `LICENSE`.
