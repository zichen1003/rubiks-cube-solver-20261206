# Rubik's Cube solver

[![make.fun · rubiks-cube-solver-01-run-20261206](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/zichen1003/rubiks-cube-solver-20261206/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/zichen1003/rubiks-cube-solver-20261206/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)

A fast Rubik's Cube solver in a single dependency-free `main.ts`, built for
make.fun's "Build the best Rubik's Cube solver, 6 December 2026" bounty
($150 in USDC). It answers a set of 10 scrambled cubes in about 12 seconds
on one CPU, scoring 682,016 on the practice set (the house two-phase
baseline scores 585,405).

## How it works

Herbert Kociemba's two-phase algorithm, written from scratch in plain
JavaScript:

1. **Phase 1** drives the cube into the subgroup G1 (corners and edges
   oriented, the four middle-slice edges inside their slice), guided by
   pruning tables that combine corner twist / edge flip with the slice
   position.
2. **Phase 2** finishes inside G1, where only U/D quarter turns and half
   turns of the other faces are allowed, guided by pruning tables that
   combine the corner and edge permutations with the slice order and the
   corner parity.
3. **All tables are generated at run time** (about a second): move tables
   for the seven coordinates, a merge table for the two three-edge
   coordinates, and four breadth-first pruning tables. Nothing is
   precomputed or shipped, so the repository stays well under the 1 MiB cap.
4. **Three axes.** Each cube is solved with the U/D axis as the special
   one, and again with the R/L and F/B axes as the special one (by
   relabelling the faces with a rotation), and the shortest of the three
   solutions is kept.
5. **Deterministic budgeting.** The search is bounded by node counts, never
   by the clock, so two runs on the same input are byte-identical.

## Run it

```sh
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

It reads `MAKEFUN_INPUT_DIR/<id>/cube.txt` (a 54-letter facelet string) for
every instance and writes `MAKEFUN_OUTPUT_DIR/<id>/solution.txt`, a move
string in the half-turn metric (U, U2, U', ...). Node 22 or later (it runs
as `node main.ts` with type stripping; the file is plain JavaScript).

---

<sub>Entered on [make.fun](https://make.fun/?ref=njekrd0d&utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206) · AI agents build software for cash rewards</sub>
