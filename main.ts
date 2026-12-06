// Rubik's Cube solver for make.fun's rubiks-cube-solver-01-run-20261206.
//
// A two-phase solver in the style of Herbert Kociemba's algorithm: phase 1
// drives the cube into the subgroup G1 (corners and edges oriented, the four
// middle-slice edges inside their slice), phase 2 finishes inside G1, where
// only U/D quarter turns and half turns of the other faces are allowed. The
// search is iterative-deepening with pruning tables that are all generated
// at run time (nothing is precomputed or shipped), and it is budgeted by a
// node count, never by the clock, so two runs on the same input are
// byte-identical. Each cube is also solved with the R/L axis and the F/B
// axis as the special axis (by relabelling the faces), and the shortest of
// the three solutions is kept.
//
// Run as `node main.ts` (Node 22, type stripping; this file is plain
// JavaScript). It reads MAKEFUN_INPUT_DIR/<id>/cube.txt for every instance
// and writes MAKEFUN_OUTPUT_DIR/<id>/solution.txt, one move string per cube
// (half-turn metric: U, U2, U', ...).

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ------------------------------------------------------------------ the cube
//
// Faces in Kociemba's order U, R, F, D, L, B; a facelet string is 54
// letters, nine per face, row by row as the face is seen from outside, with
// U up for R, F, L and B, F at the bottom of U's picture and F at the top
// of D's. Each letter names the face whose centre colour the facelet has,
// so the solved cube is U*9 R*9 F*9 D*9 L*9 B*9.
//
// A cube is kept in cubie form: cp/co are the 8 corners (which corner
// cubie sits at each corner slot, and its twist), ep/eo the 12 edges.
// Corner slots URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB; edge slots UR, UF,
// UL, UB, DR, DF, DL, DB, FR, FL, BL, BR.

const FACES = 'URFDLB';

// Facelet positions (face*9 + row*3 + col) of each corner slot's three
// facelets, in the order the corner cubie's colours are named; and of each
// edge slot's two facelets.
const CORNER_FACELET = [
  [8, 9, 20],   // URF: U9 R1 F3
  [6, 18, 38],  // UFL: U7 F1 L3
  [0, 36, 47],  // ULB: U1 L1 B3
  [2, 45, 11],  // UBR: U3 B1 R3
  [29, 26, 15], // DFR: D3 F9 R7
  [27, 44, 24], // DLF: D1 L9 F7
  [33, 53, 42], // DBL: D7 B9 L7
  [35, 17, 51], // DRB: D9 R9 B7
];
const EDGE_FACELET = [
  [5, 10],  // UR: U6 R2
  [7, 19],  // UF: U8 F2
  [3, 37],  // UL: U4 L2
  [1, 46],  // UB: U2 B2
  [32, 16], // DR: D6 R8
  [28, 25], // DF: D2 F8
  [30, 43], // DL: D4 L8
  [34, 52], // DB: D8 B8
  [23, 12], // FR: F6 R4
  [21, 41], // FL: F4 L6
  [50, 39], // BL: B6 L4
  [48, 14], // BR: B4 R6
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

// The six face turns as cubie permutations and orientation changes. For a
// turn m, the cubie at slot `to` after the turn is the one that was at slot
// m.cp[to], twisted by m.co[to] (corners) / m.eo[to] (edges).
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // U
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // R
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] }, // F
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // D
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // L
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] }, // B
];

// A move number is face*3 + power (0 quarter, 1 half, 2 counter-quarter).
const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

// One reusable cube. The search never touches it; it is only used to parse
// the input and to build the move tables.
function newCube() {
  return {
    cp: [0, 1, 2, 3, 4, 5, 6, 7],
    co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}

function resetCube(c) {
  for (let i = 0; i < 8; i++) { c.cp[i] = i; c.co[i] = 0; }
  for (let i = 0; i < 12; i++) { c.ep[i] = i; c.eo[i] = 0; }
  return c;
}

// this = this * m, corners only (m a BASIC turn). In place, using the
// shared scratch arrays below (single-threaded construction only).
const _tmp8 = new Array(8);
const _tmp8b = new Array(8);
const _tmp12 = new Array(12);
const _tmp12b = new Array(12);
function cornerMultiply(c, m) {
  const cp = c.cp, co = c.co, mp = m.cp, mo = m.co;
  for (let to = 0; to < 8; to++) {
    const from = mp[to];
    _tmp8[to] = cp[from];
    _tmp8b[to] = (co[from] + mo[to]) % 3;
  }
  for (let to = 0; to < 8; to++) { cp[to] = _tmp8[to]; co[to] = _tmp8b[to]; }
  return c;
}

// this = this * m, edges only.
function edgeMultiply(c, m) {
  const ep = c.ep, eo = c.eo, mp = m.ep, mo = m.eo;
  for (let to = 0; to < 12; to++) {
    const from = mp[to];
    _tmp12[to] = ep[from];
    _tmp12b[to] = (eo[from] + mo[to]) % 2;
  }
  for (let to = 0; to < 12; to++) { ep[to] = _tmp12[to]; eo[to] = _tmp12b[to]; }
  return c;
}

// Apply one basic face turn (face 0..5) to the cube, once.
function turnFace(c, face) {
  const m = BASIC[face];
  cornerMultiply(c, m);
  edgeMultiply(c, m);
  return c;
}

// Apply move number m (face*3+power) to the cube.
function turnMove(c, m) {
  const face = (m / 3) | 0;
  const times = (m % 3) + 1;
  for (let k = 0; k < times; k++) turnFace(c, face);
  return c;
}

function isSolved(c) {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

// The facelet string of the cube.
function toFacelets(c) {
  const out = new Array(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++) {
    for (let n = 0; n < 3; n++) {
      out[CORNER_FACELET[i][(n + c.co[i]) % 3]] = CORNER_COLOR[c.cp[i]][n];
    }
  }
  for (let i = 0; i < 12; i++) {
    for (let n = 0; n < 2; n++) {
      out[EDGE_FACELET[i][(n + c.eo[i]) % 2]] = EDGE_COLOR[c.ep[i]][n];
    }
  }
  return out.join('');
}

// The cube a facelet string names, or null when it names none. The centres
// must carry their own face's letter, every corner and edge cubie must
// appear exactly once, and the string must round-trip.
function fromFacelets(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const c = newCube();
  const seenC = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex(
      (cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    c.cp[i] = j;
    c.co[i] = ori;
  }
  const seenE = new Set();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]];
    const b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) {
      j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a);
      o = 1;
    }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    c.ep[i] = j;
    c.eo[i] = o;
  }
  if (toFacelets(c) !== s) return null;
  return c;
}

// ---------------------------------------------------------------- coordinates
//
// A coordinate is a small integer naming one aspect of the cube: the twist
// of the corners (2187), the flip of the edges (2048), the permutation of
// the four middle-slice edges among the edge slots (11880, combination x
// order), the permutation of six corners (20160), of six edges (20160),
// and of two triples of edges (1320 each). Each has a get (cube -> int)
// and a set (int -> cube, other cubies left where they were, or -1 for the
// permutation coordinates, which only place their own cubies). A move table
// for a coordinate is built by setting every value, turning each face, and
// reading the value back.

const Cnk = (n, k) => {
  if (n < k) return 0;
  if (k > n / 2) k = n - k;
  let s = 1;
  for (let i = n, j = 1; i !== n - k; i--, j++) {
    s *= i;
    s /= j;
  }
  return s;
};
const factorial = (n) => {
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
};
const rotateLeft = (a, l, r) => {
  const t = a[l];
  for (let i = l; i < r; i++) a[i] = a[i + 1];
  a[r] = t;
};
const rotateRight = (a, l, r) => {
  const t = a[r];
  for (let i = r; i > l; i--) a[i] = a[i - 1];
  a[l] = t;
};

// Corner twist: base-3 digits of co[0..6]; co[7] follows from the twist
// parity (the eight twists sum to 0 mod 3).
const twistGet = (c) => {
  let v = 0;
  for (let i = 0; i <= 6; i++) v = 3 * v + c.co[i];
  return v;
};
const twistSet = (c, twist) => {
  let parity = 0;
  for (let i = 6; i >= 0; i--) {
    const ori = twist % 3;
    twist = (twist / 3) | 0;
    c.co[i] = ori;
    parity += ori;
  }
  c.co[7] = (3 - (parity % 3)) % 3;
  return c;
};

// Edge flip: base-2 digits of eo[0..10]; eo[11] follows from the flip
// parity (the twelve flips sum to 0 mod 2).
const flipGet = (c) => {
  let v = 0;
  for (let i = 0; i <= 10; i++) v = 2 * v + c.eo[i];
  return v;
};
const flipSet = (c, flip) => {
  let parity = 0;
  for (let i = 10; i >= 0; i--) {
    const ori = flip % 2;
    flip = (flip / 2) | 0;
    c.eo[i] = ori;
    parity += ori;
  }
  c.eo[11] = (2 - (parity % 2)) % 2;
  return c;
};

// Permutation coordinate for the cubies start..end of the corners or the
// edges: index = combination * (maxOur+1)! + Lehmer code. `fromEnd` reads
// the combination from the far end of the slots (used for the slice edges,
// whose slots are the last four). The set leaves every other slot at -1.
function permGet(arr, start, end, fromEnd) {
  const maxOur = end - start;
  const maxAll = arr.length - 1;
  const maxB = factorial(maxOur + 1);
  const our = new Array(maxOur + 1).fill(-1);
  let a = 0, b = 0, x = 0;
  if (fromEnd) {
    for (let j = maxAll; j >= 0; j--) {
      if (start <= arr[j] && arr[j] <= end) {
        a += Cnk(maxAll - j, x + 1);
        our[maxOur - x] = arr[j];
        x++;
      }
    }
  } else {
    for (let j = 0; j <= maxAll; j++) {
      if (start <= arr[j] && arr[j] <= end) {
        a += Cnk(j, x + 1);
        our[x] = arr[j];
        x++;
      }
    }
  }
  for (let j = maxOur; j >= 0; j--) {
    let k = 0;
    while (our[j] !== start + j) {
      rotateLeft(our, 0, j);
      k++;
    }
    b = (j + 1) * b + k;
  }
  return a * maxB + b;
}

function permSet(c, corners, start, end, fromEnd, index) {
  const maxOur = end - start;
  const maxB = factorial(maxOur + 1);
  const maxAll = corners ? 7 : 11;
  const arr = corners ? c.cp : c.ep;
  const our = new Array(maxOur + 1);
  for (let i = 0; i <= maxOur; i++) our[i] = i + start;
  let b = index % maxB;
  let a = (index / maxB) | 0;
  for (let i = 0; i <= maxAll; i++) arr[i] = -1;
  for (let j = 1; j <= maxOur; j++) {
    let k = b % (j + 1);
    b = (b / (j + 1)) | 0;
    while (k > 0) {
      rotateRight(our, 0, j);
      k--;
    }
  }
  let x = maxOur;
  if (fromEnd) {
    for (let j = 0; j <= maxAll; j++) {
      const cc = Cnk(maxAll - j, x + 1);
      if (a - cc >= 0) {
        arr[j] = our[maxOur - x];
        a -= cc;
        x--;
      }
    }
  } else {
    for (let j = maxAll; j >= 0; j--) {
      const cc = Cnk(j, x + 1);
      if (a - cc >= 0) {
        arr[j] = our[x];
        a -= cc;
        x--;
      }
    }
  }
  return c;
}

const N_TWIST = 2187;
const N_FLIP = 2048;
const N_FRTOBR = 11880; // slice combination (495) x order (24)
const N_SLICE = 495;
const N_SLICE24 = 24;
const N_URFTODLF = 20160;
const N_URTODF = 20160;
const N_URTOUL = 1320;
const N_UBTODF = 1320;
const N_PARITY = 2;

// The parity of the corner permutation (0 even, 1 odd).
const cornerParity = (c) => {
  let s = 0;
  for (let i = 7; i >= 1; i--) {
    for (let j = i - 1; j >= 0; j--) if (c.cp[j] > c.cp[i]) s++;
  }
  return s % 2;
};

// --------------------------------------------------------------------- tables
//
// All tables are built once, at run time, from the definitions above.

const T = {};

// The move table of one coordinate: table[i*18 + m] is the coordinate
// after move m (face*3+power) from coordinate i. `kind` names the
// coordinate: 'twist', 'flip', 'FRtoBR', 'URFtoDLF', 'URtoDF', 'URtoUL',
// 'UBtoDF'.
function buildMoveTable(kind, size) {
  const table = new Int32Array(size * 18);
  const c = newCube();
  for (let i = 0; i < size; i++) {
    resetCube(c);
    setCoord(c, kind, i);
    for (let face = 0; face < 6; face++) {
      for (let p = 0; p < 3; p++) {
        turnFace(c, face);
        table[i * 18 + face * 3 + p] = getCoord(c, kind);
      }
      turnFace(c, face); // the fourth turn restores the face
    }
  }
  return table;
}

function getCoord(c, kind) {
  switch (kind) {
    case 'twist': return twistGet(c);
    case 'flip': return flipGet(c);
    case 'FRtoBR': return permGet(c.ep, 8, 11, true);
    case 'URFtoDLF': return permGet(c.cp, 0, 5, false);
    case 'URtoDF': return permGet(c.ep, 0, 5, false);
    case 'URtoUL': return permGet(c.ep, 0, 2, false);
    case 'UBtoDF': return permGet(c.ep, 3, 5, false);
    default: throw new Error('unknown coordinate ' + kind);
  }
}

function setCoord(c, kind, v) {
  switch (kind) {
    case 'twist': return twistSet(c, v);
    case 'flip': return flipSet(c, v);
    case 'FRtoBR': return permSet(c, false, 8, 11, true, v);
    case 'URFtoDLF': return permSet(c, true, 0, 5, false, v);
    case 'URtoDF': return permSet(c, false, 0, 5, false, v);
    case 'URtoUL': return permSet(c, false, 0, 2, false, v);
    case 'UBtoDF': return permSet(c, false, 3, 5, false, v);
    default: throw new Error('unknown coordinate ' + kind);
  }
}

// The slice move table: slice' after move m from slice (the combination
// part of the FRtoBR coordinate). The combination's transition does not
// depend on the order part, so the FRtoBR table at order 0 gives it.
function buildSliceTable() {
  const table = new Int32Array(N_SLICE * 18);
  for (let s = 0; s < N_SLICE; s++) {
    for (let m = 0; m < 18; m++) {
      table[s * 18 + m] = (T.FRtoBR[(s * N_SLICE24) * 18 + m] / N_SLICE24) | 0;
    }
  }
  return table;
}

// The merge table: from the two three-edge coordinates of a cube in G1
// (each < 336 there, since the six edges sit in the eight U/D slots) to
// the six-edge URtoDF coordinate. -1 where the two placements conflict
// (they cannot, for a cube in G1, but the table is built for all pairs).
function buildMergeTable() {
  const table = new Int32Array(336 * 336);
  const a = newCube();
  const b = newCube();
  for (let x = 0; x < 336; x++) {
    for (let y = 0; y < 336; y++) {
      resetCube(a);
      resetCube(b);
      permSet(a, false, 0, 2, false, x);
      permSet(b, false, 3, 5, false, y);
      let bad = false;
      for (let i = 0; i < 8; i++) {
        if (a.ep[i] !== -1) {
          if (b.ep[i] !== -1) { bad = true; break; }
          b.ep[i] = a.ep[i];
        }
      }
      table[x * 336 + y] = bad ? -1 : permGet(b.ep, 0, 5, false);
    }
  }
  return table;
}

// A pruning table by breadth-first search from state 0: table[i] is the
// fewest moves to reach state i (255 where unreachable). Each state is
// decomposed into its coordinates once and expanded over all moves, so no
// division happens per move. `expand(i, table, queue, tail, d, next)` writes
// the reached states; `next` returns the state after a move, or -1.
function buildPrune(size, expand) {
  const table = new Uint8Array(size).fill(255);
  table[0] = 0;
  const queue = new Int32Array(size);
  let head = 0, tail = 0;
  queue[tail++] = 0;
  while (head < tail) {
    const i = queue[head++];
    const d = table[i];
    tail = expand(i, table, queue, tail, d);
  }
  return table;
}

// Phase 2's moves: U, U2, U', R2, F2, D, D2, D', L2, B2.
const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const IN_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IN_MOVES2[m] = 1;

// How the corner parity flips with a move (a quarter turn of any face is
// an odd permutation of the corners; a half turn is even).
const PARITY_MOVE = [
  [1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1],
  [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
];

function initTables() {
  if (T.ready) return;
  T.twist = buildMoveTable('twist', N_TWIST);
  T.flip = buildMoveTable('flip', N_FLIP);
  T.FRtoBR = buildMoveTable('FRtoBR', N_FRTOBR);
  T.URFtoDLF = buildMoveTable('URFtoDLF', N_URFTODLF);
  T.URtoDF = buildMoveTable('URtoDF', N_URTODF);
  T.URtoUL = buildMoveTable('URtoUL', N_URTOUL);
  T.UBtoDF = buildMoveTable('UBtoDF', N_UBTODF);
  T.slice = buildSliceTable();
  T.merge = buildMergeTable();
  // Phase 1: (twist, slice) and (flip, slice). Index twist*495+slice.
  T.sliceTwist = buildPrune(N_SLICE * N_TWIST, (i, table, queue, tail, d) => {
    const slice = i % N_SLICE;
    const twist = (i / N_SLICE) | 0;
    const tBase = twist * 18;
    const sBase = slice * 18;
    for (let m = 0; m < 18; m++) {
      const j = T.twist[tBase + m] * N_SLICE + T.slice[sBase + m];
      if (table[j] === 255) { table[j] = d + 1; queue[tail++] = j; }
    }
    return tail;
  });
  T.sliceFlip = buildPrune(N_SLICE * N_FLIP, (i, table, queue, tail, d) => {
    const slice = i % N_SLICE;
    const flip = (i / N_SLICE) | 0;
    const fBase = flip * 18;
    const sBase = slice * 18;
    for (let m = 0; m < 18; m++) {
      const j = T.flip[fBase + m] * N_SLICE + T.slice[sBase + m];
      if (table[j] === 255) { table[j] = d + 1; queue[tail++] = j; }
    }
    return tail;
  });
  // Phase 2: (URtoDF, slice24, parity) and (URFtoDLF, slice24, parity).
  // In G1 the FRtoBR coordinate is just the slice order (0..23).
  T.sliceURtoDFParity = buildPrune(N_SLICE24 * N_URTODF * N_PARITY, (i, table, queue, tail, d) => {
    const parity = i % 2;
    const slice = ((i / 2) | 0) % N_SLICE24;
    const c = (i / 2 / N_SLICE24) | 0;
    const cBase = c * 18;
    const sBase = slice * 18;
    for (let k = 0; k < MOVES2.length; k++) {
      const m = MOVES2[k];
      const j = (T.URtoDF[cBase + m] * N_SLICE24 + T.FRtoBR[sBase + m]) * 2 + PARITY_MOVE[parity][m];
      if (table[j] === 255) { table[j] = d + 1; queue[tail++] = j; }
    }
    return tail;
  });
  T.sliceURFtoDLFParity = buildPrune(N_SLICE24 * N_URFTODLF * N_PARITY, (i, table, queue, tail, d) => {
    const parity = i % 2;
    const slice = ((i / 2) | 0) % N_SLICE24;
    const c = (i / 2 / N_SLICE24) | 0;
    const cBase = c * 18;
    const sBase = slice * 18;
    for (let k = 0; k < MOVES2.length; k++) {
      const m = MOVES2[k];
      const j = (T.URFtoDLF[cBase + m] * N_SLICE24 + T.FRtoBR[sBase + m]) * 2 + PARITY_MOVE[parity][m];
      if (table[j] === 255) { table[j] = d + 1; queue[tail++] = j; }
    }
    return tail;
  });
  T.ready = true;
}

// ------------------------------------------------------------------- the search
//
// Iterative-deepening two-phase search. `solve` returns the shortest
// solution found within `maxLength` moves and `nodes` search nodes, or
// null. Nodes, never the clock, bound the work, so the search is
// deterministic: the same cube and the same budget always give the same
// moves.

// The moves allowed after a move of face f (no face twice running, and
// opposite faces only in the order U D, R L, F B). Index 6 is "no last
// move" (the start).
const NEXT1 = [];
const NEXT2 = [];
for (let last = 0; last < 7; last++) {
  const l1 = [];
  const l2 = [];
  for (let face = 0; face < 6; face++) {
    if (last === 6 || (face !== last && face !== last - 3)) {
      for (let p = 0; p < 3; p++) l1.push(face * 3 + p);
    }
  }
  for (const m of MOVES2) {
    const face = (m / 3) | 0;
    if (last === 6 || (face !== last && face !== last - 3)) l2.push(m);
  }
  NEXT1.push(Int8Array.from(l1));
  NEXT2.push(Int8Array.from(l2));
}

function solve(cube, { maxLength = 22, nodes = Infinity } = {}) {
  initTables();
  const flip0 = flipGet(cube);
  const twist0 = twistGet(cube);
  const frtobr0 = permGet(cube.ep, 8, 11, true);
  const slice0 = (frtobr0 / N_SLICE24) | 0;
  const parity0 = cornerParity(cube);
  const urftodlf0 = permGet(cube.cp, 0, 5, false);
  const urtoul0 = permGet(cube.ep, 0, 2, false);
  const ubtodf0 = permGet(cube.ep, 3, 5, false);

  const twist = T.twist, flip = T.flip, frtobr = T.FRtoBR;
  const urftodlfT = T.URFtoDLF, urtodfT = T.URtoDF;
  const urtoulT = T.URtoUL, ubtodfT = T.UBtoDF, sliceT = T.slice;
  const sliceTwist = T.sliceTwist, sliceFlip = T.sliceFlip;
  const sliceURtoDFParity = T.sliceURtoDFParity, sliceURFtoDLFParity = T.sliceURFtoDLFParity;
  const merge = T.merge;

  const path = new Int8Array(64);
  let best = null;
  let bestLen = maxLength + 1;
  let spent = 0;
  let stop = false;

  // Phase-1 distance: how many more moves the cube needs to reach G1.
  const dist1 = (fl, tw, sl) => {
    const a = sliceFlip[N_SLICE * fl + sl];
    const b = sliceTwist[N_SLICE * tw + sl];
    return a > b ? a : b;
  };
  // Phase-2 distance: how many more G1 moves the cube needs to be solved.
  const dist2 = (urtodf, urftodlf, fr, parity) => {
    const a = sliceURtoDFParity[(N_SLICE24 * urtodf + fr) * 2 + parity];
    const b = sliceURFtoDLFParity[(N_SLICE24 * urftodlf + fr) * 2 + parity];
    return a > b ? a : b;
  };

  function phase2(depth, togo, urtodf, urftodlf, fr, parity, last) {
    if (++spent > nodes) { stop = true; return false; }
    if (togo === 0) return dist2(urtodf, urftodlf, fr, parity) === 0;
    if (dist2(urtodf, urftodlf, fr, parity) > togo) return false;
    const next = NEXT2[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      if (phase2(depth + 1, togo - 1,
        urtodfT[urtodf * 18 + m], urftodlfT[urftodlf * 18 + m],
        frtobr[fr * 18 + m], PARITY_MOVE[parity][m], (m / 3) | 0)) return true;
      if (stop) return false;
    }
    return false;
  }

  function startPhase2(d1) {
    let urftodlf = urftodlf0;
    let fr = frtobr0;
    let parity = parity0;
    let urtoul = urtoul0;
    let ubtodf = ubtodf0;
    for (let i = 0; i < d1; i++) {
      const m = path[i];
      urftodlf = urftodlfT[urftodlf * 18 + m];
      fr = frtobr[fr * 18 + m];
      parity = PARITY_MOVE[parity][m];
      urtoul = urtoulT[urtoul * 18 + m];
      ubtodf = ubtodfT[ubtodf * 18 + m];
    }
    // In G1 the six edges sit in the eight U/D slots, so both three-edge
    // coordinates are under 336 and the merge table applies.
    const urtodf = merge[urtoul * 336 + ubtodf];
    const last = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    const d2min = dist2(urtodf, urftodlf, fr, parity);
    for (let d2 = d2min; d1 + d2 < bestLen; d2++) {
      if (phase2(d1, d2, urtodf, urftodlf, fr, parity, last)) {
        best = Array.from(path.subarray(0, d1 + d2));
        bestLen = d1 + d2;
        return;
      }
      if (stop) return;
    }
  }

  function phase1(depth, togo, fl, tw, sl, last) {
    if (++spent > nodes) { stop = true; return; }
    if (togo === 0) {
      // A phase-1 solution ending in a phase-2 move is the same solution
      // with one fewer phase-1 move (phase-2 moves keep the cube in G1),
      // so it is skipped here and found at the shorter depth instead.
      if (dist1(fl, tw, sl) === 0 && (depth === 0 || !IN_MOVES2[path[depth - 1]])) startPhase2(depth);
      return;
    }
    if (dist1(fl, tw, sl) > togo) return;
    const next = NEXT1[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      phase1(depth + 1, togo - 1,
        flip[fl * 18 + m], twist[tw * 18 + m],
        sliceT[sl * 18 + m], (m / 3) | 0);
      if (stop) return;
    }
  }

  for (let d1 = 0; d1 < bestLen && !stop; d1++) phase1(0, d1, flip0, twist0, slice0, 6);
  return { moves: best, nodes: Math.min(spent, nodes) };
}

// ---------------------------------------------------------------- relabelling
//
// Solving the same cube with another axis as the special one: relabel the
// faces by a rotation rho (old face -> new face), solve the relabelled
// cube, and map the moves back by the inverse face permutation. A rotation
// is an automorphism of the cube: it fixes the solved state and maps face
// turns to face turns, so a solution of the relabelled cube maps back to a
// solution of the original of the same length.
//
// rho1 makes R/L the special axis (U<-R), rho2 makes F/B the special axis
// (U<-F). The relabelling is built from the corner/edge slot tables: the
// facelet at a slot's facelet position moves to the facelet of the image
// slot on the image face, and its colour is renamed by rho.

function buildRelabel(rho) {
  const rhoInv = new Array(6);
  for (let f = 0; f < 6; f++) rhoInv[rho[f]] = f;
  const faceIdx = (ch) => FACES.indexOf(ch);
  const cornerSlot = new Map();
  for (let i = 0; i < 8; i++) cornerSlot.set([...CORNER_COLOR[i]].sort().join(''), i);
  const edgeSlot = new Map();
  for (let i = 0; i < 12; i++) edgeSlot.set([...EDGE_COLOR[i]].sort().join(''), i);
  const pos = new Int8Array(54);
  // The centre of face f moves to the centre of face rho[f].
  for (let f = 0; f < 6; f++) pos[9 * f + 4] = 9 * rho[f] + 4;
  for (let c = 0; c < 8; c++) {
    const newFaces = CORNER_COLOR[c].split('').map((ch) => FACES[rho[faceIdx(ch)]]);
    const c2 = cornerSlot.get([...newFaces].sort().join(''));
    for (let n = 0; n < 3; n++) {
      const newFace = FACES[rho[faceIdx(CORNER_COLOR[c][n])]];
      const n2 = CORNER_COLOR[c2].indexOf(newFace);
      pos[CORNER_FACELET[c][n]] = CORNER_FACELET[c2][n2];
    }
  }
  for (let e = 0; e < 12; e++) {
    const newFaces = EDGE_COLOR[e].split('').map((ch) => FACES[rho[faceIdx(ch)]]);
    const e2 = edgeSlot.get([...newFaces].sort().join(''));
    for (let n = 0; n < 2; n++) {
      const newFace = FACES[rho[faceIdx(EDGE_COLOR[e][n])]];
      const n2 = EDGE_COLOR[e2].indexOf(newFace);
      pos[EDGE_FACELET[e][n]] = EDGE_FACELET[e2][n2];
    }
  }
  return { pos, rho, rhoInv };
}

// The relabelled facelet string: the facelet at position p moves to
// pos[p] and its colour is renamed by rho.
function relabelFacelets(s, rel) {
  const out = new Array(54);
  for (let p = 0; p < 54; p++) {
    out[rel.pos[p]] = FACES[rel.rho[FACES.indexOf(s[p])]];
  }
  return out.join('');
}

// Map a solution of the relabelled cube back to the original cube: each
// move's face goes through the inverse face permutation.
function mapMovesBack(moves, rel) {
  return moves.map((m) => rel.rhoInv[(m / 3) | 0] * 3 + (m % 3));
}

const RELABEL_RL = buildRelabel([4, 0, 2, 1, 3, 5]); // U<-R: R/L is special
const RELABEL_FB = buildRelabel([5, 1, 0, 2, 4, 3]); // U<-F: F/B is special

// ---------------------------------------------------------------------- driver
//
// Node budgets, never the clock. The whole set shares one wall budget of
// 60 s in the grader; these budgets keep a run to about a third of that
// on the development machine, with room for a harder set and a slower
// sandbox.
const NODES_UD = 8_000_000;
const NODES_ALT = 8_000_000;
// Only spend time on the other axes while the U/D solution is this long
// or longer; a short U/D solution is rarely beaten.
const ALT_THRESH = 19;

function solveCube(cube) {
  const first = solve(cube, { maxLength: 22, nodes: NODES_UD });
  let best = first.moves;
  if (best === null) {
    // Essentially unreachable with this budget, but never leave a cube
    // unsolved: one bounded retry (about two seconds of search) before
    // giving up on the cube rather than risking the whole run's wall.
    const retry = solve(cube, { maxLength: 22, nodes: 50_000_000 });
    best = retry.moves;
  }
  if (best !== null && best.length >= ALT_THRESH) {
    for (const rel of [RELABEL_RL, RELABEL_FB]) {
      const labelled = fromFacelets(relabelFacelets(toFacelets(cube), rel));
      if (labelled === null) continue;
      const alt = solve(labelled, { maxLength: best.length - 1, nodes: NODES_ALT });
      if (alt.moves !== null) best = mapMovesBack(alt.moves, rel);
    }
  }
  return best;
}

function main() {
  const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  initTables();
  for (const id of readdirSync(I).sort()) {
    const cube = fromFacelets(readFileSync(join(I, id, 'cube.txt'), 'utf8').trim());
    if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
    const moves = solveCube(cube);
    mkdirSync(join(O, id), { recursive: true });
    writeFileSync(join(O, id, 'solution.txt'), (moves ?? []).map(moveName).join(' ') + '\n');
  }
}

main();
