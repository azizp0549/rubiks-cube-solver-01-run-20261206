// Two-phase solver for the Rubik's Cube: Herbert Kociemba's algorithm as cubejs
// 1.3.2 implements it (MIT, see NOTICE), ported to an ES module on typed arrays.
// Phase 1 searches by iterative deepening until the cube is inside the subgroup
// <U, D, R2, F2, L2, B2>; phase 2 finishes it from there. Unlike the stock
// cubejs driver, solveCube() keeps looking after its first solution, hunting
// for shorter ones until a fixed node budget is spent — the way Kociemba's own
// Cube Explorer behaves. Fully deterministic: the search counts nodes, and
// never reads the clock.
//
//   buildTables()                                  builds the tables once (about a second)
//   solveCube(cube, {maxLength, nodes, first})     {moves, nodes}: the shortest solution found
//                                                  within maxLength moves and `nodes` search
//                                                  nodes; with `first`, the first one only

import { FACE_TURNS, Cube } from './cube.mjs';

// ---------------------------------------------------------------- coordinates (cubejs's Include)

const binomial = (n, k) => {
  if (n < k) return 0;
  if (k > n / 2) k = n - k;
  let s = 1;
  for (let i = n, j = 1; i !== n - k; i--, j++) {
    s *= i;
    s /= j;
  }
  return s;
};
const fact = (n) => {
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
};
const shiftLeft = (a, l, r) => {
  const t = a[l];
  for (let i = l; i < r; i++) a[i] = a[i + 1];
  a[r] = t;
};
const shiftRight = (a, l, r) => {
  const t = a[r];
  for (let i = r; i > l; i--) a[i] = a[i - 1];
  a[l] = t;
};

/** cubejs's permutationCoordinate: {get(cube), set(cube, index)} for the cubies start..end of the corners or the edges. */
function permutationCoordinate(corners, start, end, fromEnd = false) {
  const maxOur = end - start;
  const maxB = fact(maxOur + 1);
  const maxAll = corners ? 7 : 11;
  const name = corners ? 'cp' : 'ep';
  const our = new Array(maxOur + 1).fill(0);
  return {
    set(cube, index) {
      for (let i = 0; i <= maxOur; i++) our[i] = i + start;
      let b = index % maxB;
      let a = (index / maxB) | 0;
      const perm = cube[name];
      for (let i = 0; i <= maxAll; i++) perm[i] = -1;
      for (let j = 1; j <= maxOur; j++) {
        let k = b % (j + 1);
        b = (b / (j + 1)) | 0;
        while (k > 0) {
          shiftRight(our, 0, j);
          k--;
        }
      }
      let x = maxOur;
      if (fromEnd) {
        for (let j = 0; j <= maxAll; j++) {
          const c = binomial(maxAll - j, x + 1);
          if (a - c >= 0) {
            perm[j] = our[maxOur - x];
            a -= c;
            x--;
          }
        }
      } else {
        for (let j = maxAll; j >= 0; j--) {
          const c = binomial(j, x + 1);
          if (a - c >= 0) {
            perm[j] = our[x];
            a -= c;
            x--;
          }
        }
      }
      return cube;
    },
    get(cube) {
      const perm = cube[name];
      for (let i = 0; i <= maxOur; i++) our[i] = -1;
      let a = 0;
      let b = 0;
      let x = 0;
      if (fromEnd) {
        for (let j = maxAll; j >= 0; j--) {
          if (start <= perm[j] && perm[j] <= end) {
            a += binomial(maxAll - j, x + 1);
            our[maxOur - x] = perm[j];
            x++;
          }
        }
      } else {
        for (let j = 0; j <= maxAll; j++) {
          if (start <= perm[j] && perm[j] <= end) {
            a += binomial(j, x + 1);
            our[x] = perm[j];
            x++;
          }
        }
      }
      for (let j = maxOur; j >= 0; j--) {
        let k = 0;
        while (our[j] !== start + j) {
          shiftLeft(our, 0, j);
          k++;
        }
        b = (j + 1) * b + k;
      }
      return a * maxB + b;
    },
  };
}

const COORDINATES = {
  twist: {
    set(cube, twist) {
      let parity = 0;
      for (let i = 6; i >= 0; i--) {
        const ori = twist % 3;
        twist = (twist / 3) | 0;
        cube.co[i] = ori;
        parity += ori;
      }
      cube.co[7] = (3 - (parity % 3)) % 3;
      return cube;
    },
    get(cube) {
      let v = 0;
      for (let i = 0; i <= 6; i++) v = 3 * v + cube.co[i];
      return v;
    },
  },
  flip: {
    set(cube, flip) {
      let parity = 0;
      for (let i = 10; i >= 0; i--) {
        const ori = flip % 2;
        flip = (flip / 2) | 0;
        cube.eo[i] = ori;
        parity += ori;
      }
      cube.eo[11] = (2 - (parity % 2)) % 2;
      return cube;
    },
    get(cube) {
      let v = 0;
      for (let i = 0; i <= 10; i++) v = 2 * v + cube.eo[i];
      return v;
    },
  },
  URFtoDLF: permutationCoordinate(true, 0, 5),
  URtoUL: permutationCoordinate(false, 0, 2),
  UBtoDF: permutationCoordinate(false, 3, 5),
  URtoDF: permutationCoordinate(false, 0, 5),
  FRtoBR: permutationCoordinate(false, 8, 11, true),
};

const cornerParitySign = (cube) => {
  let s = 0;
  for (let i = 7; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (cube.cp[j] > cube.cp[i]) s++;
  return s % 2;
};

// ---------------------------------------------------------------- tables (cubejs's moveTables and pruningTables)

const TWIST_COUNT = 2187;
const FLIP_COUNT = 2048;
const FRTOBR_COUNT = 11880;
const SLICE1_COUNT = 495;
const SLICE2_COUNT = 24;
const URFTODLF_COUNT = 20160;
const URTODF_COUNT = 20160;
const URTOUL_COUNT = 1320;
const UBTODF_COUNT = 1320;
const PARITY_COUNT = 2;

const PARITY_AFTER_MOVE = [
  [1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1],
  [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
];

/** Phase 2's moves: U, U2, U', R2, F2, D, D2, D', L2, B2. */
const PHASE2_MOVES = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const IS_PHASE2_MOVE = new Uint8Array(18);
for (const m of PHASE2_MOVES) IS_PHASE2_MOVE[m] = 1;

/** The moves allowed after a move of face f (no face twice running, opposite faces only in the order U D, R L, F B). */
const ALLOWED_AFTER1 = Array.from({ length: 7 }, (_, last) => {
  const out = [];
  for (let face = 0; face < 6; face++) if (last === 6 || (face !== last && face !== last - 3)) for (let p = 0; p < 3; p++) out.push(face * 3 + p);
  return Int8Array.from(out);
});
const ALLOWED_AFTER2 = Array.from({ length: 7 }, (_, last) => Int8Array.from(PHASE2_MOVES.filter((m) => last === 6 || (((m / 3) | 0) !== last && ((m / 3) | 0) !== last - 3))));

const TABLES = {};

function buildMoveTable(corners, coord, size) {
  const table = new Int32Array(size * 18);
  const cube = new Cube();
  const apply = corners ? 'multiplyCorners' : 'multiplyEdges';
  for (let i = 0; i < size; i++) {
    COORDINATES[coord].set(cube, i);
    for (let j = 0; j < 6; j++) {
      for (let k = 0; k < 3; k++) {
        cube[apply](FACE_TURNS[j]);
        table[i * 18 + j * 3 + k] = COORDINATES[coord].get(cube);
      }
      cube[apply](FACE_TURNS[j]);
    }
  }
  return table;
}

function buildPruningTable(size, moves, next) {
  const table = new Uint8Array(size).fill(255);
  table[0] = 0;
  let done = 1;
  for (let depth = 0; done < size; depth++) {
    for (let i = 0; i < size; i++) {
      if (table[i] !== depth) continue;
      for (const m of moves) {
        const j = next(i, m);
        if (table[j] === 255) {
          table[j] = depth + 1;
          done++;
        }
      }
    }
  }
  return table;
}

/** Builds every table once. */
export function buildTables() {
  if (TABLES.ready) return;
  TABLES.twist = buildMoveTable(true, 'twist', TWIST_COUNT);
  TABLES.flip = buildMoveTable(false, 'flip', FLIP_COUNT);
  TABLES.FRtoBR = buildMoveTable(false, 'FRtoBR', FRTOBR_COUNT);
  TABLES.URFtoDLF = buildMoveTable(true, 'URFtoDLF', URFTODLF_COUNT);
  TABLES.URtoDF = buildMoveTable(false, 'URtoDF', URTODF_COUNT);
  TABLES.URtoUL = buildMoveTable(false, 'URtoUL', URTOUL_COUNT);
  TABLES.UBtoDF = buildMoveTable(false, 'UBtoDF', UBTODF_COUNT);
  TABLES.merge = new Int32Array(336 * 336);
  const a = new Cube();
  const b = new Cube();
  for (let x = 0; x < 336; x++) {
    for (let y = 0; y < 336; y++) {
      COORDINATES.URtoUL.set(a, x);
      COORDINATES.UBtoDF.set(b, y);
      let v = 0;
      for (let i = 0; i < 8; i++) {
        if (a.ep[i] !== -1) {
          if (b.ep[i] !== -1) {
            v = -1;
            break;
          }
          b.ep[i] = a.ep[i];
        }
      }
      TABLES.merge[x * 336 + y] = v === -1 ? -1 : COORDINATES.URtoDF.get(b);
    }
  }
  const all = Array.from({ length: 18 }, (_, m) => m);
  TABLES.sliceTwist = buildPruningTable(SLICE1_COUNT * TWIST_COUNT, all, (i, m) => {
    const slice = i % SLICE1_COUNT;
    const twist = (i / SLICE1_COUNT) | 0;
    return TABLES.twist[twist * 18 + m] * SLICE1_COUNT + ((TABLES.FRtoBR[slice * 24 * 18 + m] / 24) | 0);
  });
  TABLES.sliceFlip = buildPruningTable(SLICE1_COUNT * FLIP_COUNT, all, (i, m) => {
    const slice = i % SLICE1_COUNT;
    const flip = (i / SLICE1_COUNT) | 0;
    return TABLES.flip[flip * 18 + m] * SLICE1_COUNT + ((TABLES.FRtoBR[slice * 24 * 18 + m] / 24) | 0);
  });
  TABLES.sliceURFtoDLFParity = buildPruningTable(SLICE2_COUNT * URFTODLF_COUNT * PARITY_COUNT, PHASE2_MOVES, (i, m) => {
    const parity = i % 2;
    const slice = ((i / 2) | 0) % SLICE2_COUNT;
    const c = ((i / 2 / SLICE2_COUNT) | 0);
    return (TABLES.URFtoDLF[c * 18 + m] * SLICE2_COUNT + TABLES.FRtoBR[slice * 18 + m]) * 2 + PARITY_AFTER_MOVE[parity][m];
  });
  TABLES.sliceURtoDFParity = buildPruningTable(SLICE2_COUNT * URTODF_COUNT * PARITY_COUNT, PHASE2_MOVES, (i, m) => {
    const parity = i % 2;
    const slice = ((i / 2) | 0) % SLICE2_COUNT;
    const c = ((i / 2 / SLICE2_COUNT) | 0);
    return (TABLES.URtoDF[c * 18 + m] * SLICE2_COUNT + TABLES.FRtoBR[slice * 18 + m]) * 2 + PARITY_AFTER_MOVE[parity][m];
  });
  TABLES.ready = true;
}

// ---------------------------------------------------------------- the search

/**
 * The shortest solution of `cube` this search finds: phase 1 walks down by
 * iterative deepening into the subgroup <U, D, R2, F2, L2, B2>, and for every
 * phase-1 prefix phase 2 fills in the rest within the moves left. With
 * `first` it stops at the first solution it meets; otherwise it keeps going
 * for shorter ones until the node budget is spent. Returns {moves, nodes};
 * moves is null when nothing fits inside maxLength.
 */
export function solveCube(cube, { maxLength = 22, nodes = Infinity, first = false } = {}) {
  buildTables();
  const flip0 = COORDINATES.flip.get(cube);
  const twist0 = COORDINATES.twist.get(cube);
  const frtobr0 = COORDINATES.FRtoBR.get(cube);
  const slice0 = (frtobr0 / 24) | 0;
  const parity0 = cornerParitySign(cube);
  const urftodlf0 = COORDINATES.URFtoDLF.get(cube);
  const urtoul0 = COORDINATES.URtoUL.get(cube);
  const ubtodf0 = COORDINATES.UBtoDF.get(cube);

  const movePath = new Int8Array(64);
  let best = null;
  let bestLen = maxLength + 1;
  let spent = 0;
  let stop = false;

  const phase1Distance = (flip, twist, slice) => Math.max(TABLES.sliceFlip[SLICE1_COUNT * flip + slice], TABLES.sliceTwist[SLICE1_COUNT * twist + slice]);
  const phase2Distance = (urtodf, urftodlf, frtobr, parity) =>
    Math.max(TABLES.sliceURtoDFParity[(SLICE2_COUNT * urtodf + frtobr) * 2 + parity], TABLES.sliceURFtoDLFParity[(SLICE2_COUNT * urftodlf + frtobr) * 2 + parity]);

  function searchPhase2(depth, togo, urtodf, urftodlf, frtobr, parity, last) {
    if (++spent > nodes) {
      stop = true;
      return false;
    }
    if (togo === 0) return phase2Distance(urtodf, urftodlf, frtobr, parity) === 0;
    if (phase2Distance(urtodf, urftodlf, frtobr, parity) > togo) return false;
    const next = ALLOWED_AFTER2[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      movePath[depth] = m;
      if (searchPhase2(depth + 1, togo - 1, TABLES.URtoDF[urtodf * 18 + m], TABLES.URFtoDLF[urftodlf * 18 + m], TABLES.FRtoBR[frtobr * 18 + m], PARITY_AFTER_MOVE[parity][m], (m / 3) | 0)) return true;
      if (stop) return false;
    }
    return false;
  }

  function tryPhase2(d1) {
    let urftodlf = urftodlf0;
    let frtobr = frtobr0;
    let parity = parity0;
    let urtoul = urtoul0;
    let ubtodf = ubtodf0;
    for (let i = 0; i < d1; i++) {
      const m = movePath[i];
      urftodlf = TABLES.URFtoDLF[urftodlf * 18 + m];
      frtobr = TABLES.FRtoBR[frtobr * 18 + m];
      parity = PARITY_AFTER_MOVE[parity][m];
      urtoul = TABLES.URtoUL[urtoul * 18 + m];
      ubtodf = TABLES.UBtoDF[ubtodf * 18 + m];
    }
    const urtodf = TABLES.merge[urtoul * 336 + ubtodf];
    const last = d1 === 0 ? 6 : (movePath[d1 - 1] / 3) | 0;
    const d2min = phase2Distance(urtodf, urftodlf, frtobr, parity);
    for (let d2 = d2min; d1 + d2 < bestLen; d2++) {
      if (searchPhase2(d1, d2, urtodf, urftodlf, frtobr, parity, last)) {
        best = Array.from(movePath.subarray(0, d1 + d2));
        bestLen = d1 + d2;
        if (first) stop = true;
        return;
      }
      if (stop) return;
    }
  }

  function searchPhase1(depth, togo, flip, twist, slice, last) {
    if (++spent > nodes) {
      stop = true;
      return;
    }
    if (togo === 0) {
      if (phase1Distance(flip, twist, slice) === 0 && (depth === 0 || !IS_PHASE2_MOVE[movePath[depth - 1]])) tryPhase2(depth);
      return;
    }
    if (phase1Distance(flip, twist, slice) > togo) return;
    const next = ALLOWED_AFTER1[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      movePath[depth] = m;
      searchPhase1(depth + 1, togo - 1, TABLES.flip[flip * 18 + m], TABLES.twist[twist * 18 + m], (TABLES.FRtoBR[slice * 24 * 18 + m] / 24) | 0, (m / 3) | 0);
      if (stop) return;
    }
  }

  for (let d1 = 0; d1 < bestLen && !stop; d1++) searchPhase1(0, d1, flip0, twist0, slice0, 6);
  return { moves: best, nodes: Math.min(spent, nodes) };
}
