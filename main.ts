// Rubik's Cube solver — entry for make.fun rubiks-cube-solver-01-run-20261206.
//
// Strategy: Herbert Kociemba's two-phase search (cube.mjs / twophase.mjs,
// adapted from cubejs 1.3.2, MIT — see NOTICE), run in two stages per cube:
//
//   Stage A — safety net: the first solution within 22 moves. One always
//             exists for these scrambles, so no cube ever goes unanswered.
//   Stage B — deepening: the same search, kept going for shorter solutions
//             inside a FIXED node budget (10 million nodes per cube).
//             The shorter of the two stages wins.
//
// The budget is counted in search nodes, never in wall-clock time, so two
// executions on the same set write byte-identical answers. The program reads
// no clock, no environment variable as a source of variation, and no file
// outside /input and its own /bot directory.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Cube, nameOfMove } from './cube.mjs';
import { buildTables, solveCube } from './twophase.mjs';

/** Where the set's cubes live (/input on the grader) and where answers go. */
const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

/** No solution longer than this is ever written (the half-turn metric). */
const MAX_MOVES = 22;
/** Fixed search budget for the deepening stage, in nodes per cube. */
const DEEP_SEARCH_NODES = 10_000_000;

/** The cube an instance file names, or null when it names no cube. */
function readCube(id: string): Cube | null {
  const facelets = readFileSync(join(INPUT_DIR, id, 'cube.txt'), 'utf8').trim();
  return Cube.fromFaceletString(facelets);
}

/**
 * The shortest solution found for one cube: the safety-net solution first,
 * then a deeper search that may improve on it. Never returns null — the
 * safety net always answers, and the deeper search can only shorten it.
 */
function solveOneCube(cube: Cube): number[] {
  const safetyNet = solveCube(cube, { maxLength: MAX_MOVES, first: true });
  let best: number[] | null = safetyNet.moves;

  const deeper = solveCube(cube, { maxLength: MAX_MOVES, nodes: DEEP_SEARCH_NODES, first: false });
  if (deeper.moves !== null && (best === null || deeper.moves.length < best.length)) {
    best = deeper.moves;
  }
  return best ?? [];
}

/** Writes one cube's answer as "<move> <move> ..." plus a newline. */
function writeAnswer(id: string, moves: number[]): void {
  const dir = join(OUTPUT_DIR, id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'solution.txt'), moves.map(nameOfMove).join(' ') + '\n');
}

buildTables();
for (const id of readdirSync(INPUT_DIR).sort()) {
  const cube = readCube(id);
  if (cube === null) throw new Error(`cannot read a cube from ${id}/cube.txt`);
  writeAnswer(id, solveOneCube(cube));
}
