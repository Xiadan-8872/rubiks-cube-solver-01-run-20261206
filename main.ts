// Rubik's Cube solver — Kociemba two-phase search, written from scratch.
// Single file, no dependencies. Node 22 (erasable TypeScript only).
// Reads $MAKEFUN_INPUT_DIR/<id>/cube.txt (default /input) and writes
// $MAKEFUN_OUTPUT_DIR/<id>/solution.txt (default /output), one move string
// per instance, whitespace separated, e.g. "R2 U' F2".
// Deterministic: every cutoff is a node count; the solver never reads the clock.
import { readdirSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const FACES = 'URFDLB';
const MOVE_NAMES: string[] = [];
for (let f = 0; f < 6; f++) for (const p of ['', '2', "'"]) MOVE_NAMES.push(FACES[f] + p);

// Corner order: URF UFL ULB UBR DFR DLF DBL DRB.
// Edge order: UR UF UL UB DR DF DL DB FR FL BL BR.
// Facelet indices: 54 letters, faces U R F D L B, nine facelets each, row-major
// as the face is seen from outside (F at the bottom of U, F at the top of D).
const CORNER_FACELET = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const EDGE_FACELET = [
  [5, 10], [7, 19], [3, 37], [1, 46],
  [32, 16], [28, 25], [30, 43], [34, 52],
  [23, 12], [21, 41], [50, 39], [48, 14],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

// The six quarter turns (clockwise as seen looking at the face). cp/ep give,
// for the cubie now at position i, the position it came from; co/eo are the
// orientation added to that cubie.
type Cubie = { cp: number[]; co: number[]; ep: number[]; eo: number[] };
const BASIC: Cubie[] = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2],
    ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0],
    ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0],
    ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1],
    ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

function solvedCubie(): Cubie {
  return {
    cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}

// a * m: apply m after a. newCp[to] = a.cp[m.cp[to]].
function mul(a: Cubie, m: Cubie): Cubie {
  const cp = new Array(8);
  const co = new Array(8);
  const ep = new Array(12);
  const eo = new Array(12);
  for (let i = 0; i < 8; i++) {
    const f = m.cp[i];
    cp[i] = a.cp[f];
    co[i] = (a.co[f] + m.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    const f = m.ep[i];
    ep[i] = a.ep[f];
    eo[i] = (a.eo[f] + m.eo[i]) % 2;
  }
  return { cp, co, ep, eo };
}

// The 18 moves: index face*3 + power (0 quarter, 1 half, 2 counter-quarter).
const MOVES: Cubie[] = [];
for (let f = 0; f < 6; f++) {
  let cur = solvedCubie();
  for (let p = 0; p < 3; p++) {
    cur = mul(cur, BASIC[f]);
    MOVES.push(cur);
  }
}

function applySeq(c: Cubie, seq: number[]): Cubie {
  let cur = c;
  for (const m of seq) cur = mul(cur, MOVES[m]);
  return cur;
}

function invertCubie(c: Cubie): Cubie {
  const r = solvedCubie();
  for (let i = 0; i < 8; i++) {
    r.cp[c.cp[i]] = i;
    r.co[c.cp[i]] = (3 - c.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    r.ep[c.ep[i]] = i;
    r.eo[c.ep[i]] = c.eo[i];
  }
  return r;
}

// Parse a 54-letter facelet string into a cubie state (null when invalid).
function fromFacelets(s: string): Cubie | null {
  if (!/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const c = solvedCubie();
  const seenC = new Set<number>();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex(
      (cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2,
    );
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    c.cp[i] = j;
    c.co[i] = ori;
  }
  const seenE = new Set<number>();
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
  return c;
}

// ---- Coordinates ----

const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];

// Binomial coefficients C(n, k) for n <= 12, k <= 4.
const CNK: number[][] = [];
for (let n = 0; n <= 12; n++) {
  const row: number[] = [];
  for (let k = 0; k <= 4; k++) {
    if (k === 0) row.push(1);
    else if (k > n) row.push(0);
    else row.push(CNK[n - 1][k - 1] + CNK[n - 1][k]);
  }
  CNK.push(row);
}
const cnk = (n: number, k: number): number => (k < 0 || k > n || n < 0 ? 0 : CNK[n][k]);

// Slice coordinate: the set of positions holding the 4 slice edges (FR FL BL BR).
// Combinadic rank of the sorted positions is 0..494; the solved set {8,9,10,11}
// ranks 494, so the coordinate stores 494 - rank and is 0 when solved.
function sliceRank(pos: number[]): number {
  return cnk(pos[0], 1) + cnk(pos[1], 2) + cnk(pos[2], 3) + cnk(pos[3], 4);
}
function sliceUnrank(rank: number): number[] {
  const pos = [0, 0, 0, 0];
  let r = rank;
  for (let k = 3; k >= 0; k--) {
    let p = k;
    while (cnk(p + 1, k + 1) <= r) p++;
    pos[k] = p;
    r -= cnk(p, k + 1);
  }
  return pos;
}

// Lehmer code (factorial number system) of a permutation.
function permIndex(perm: number[]): number {
  let idx = 0;
  const n = perm.length;
  for (let i = 0; i < n; i++) {
    let c = 0;
    for (let j = i + 1; j < n; j++) if (perm[j] < perm[i]) c++;
    idx = idx * (n - i) + c;
  }
  return idx;
}
function permFromIndex(idx: number, n: number): number[] {
  const nums: number[] = [];
  for (let i = 0; i < n; i++) nums.push(i);
  const out: number[] = [];
  let r = idx;
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const c = (r / f) | 0;
    r %= f;
    out.push(nums.splice(c, 1)[0]);
  }
  return out;
}

function twistOf(co: number[]): number {
  let t = 0;
  for (let i = 6; i >= 0; i--) t = t * 3 + co[i];
  return t;
}
function flipOf(eo: number[]): number {
  let f = 0;
  for (let i = 10; i >= 0; i--) f = f * 2 + eo[i];
  return f;
}
function sliceOf(ep: number[]): number {
  const pos: number[] = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) pos.push(i);
  return 494 - sliceRank(pos);
}
function cornerOf(cp: number[]): number {
  return permIndex(cp);
}
function edgeOf(ep: number[]): number {
  return permIndex(ep.slice(0, 8));
}
function slicePermOf(ep: number[]): number {
  return permIndex([ep[8] - 8, ep[9] - 8, ep[10] - 8, ep[11] - 8]);
}

// Representative cubie states carrying one coordinate value (everything else solved).
function repTwist(t: number): Cubie {
  const c = solvedCubie();
  let x = t;
  let sum = 0;
  for (let i = 0; i < 7; i++) {
    c.co[i] = x % 3;
    sum += c.co[i];
    x = (x / 3) | 0;
  }
  c.co[7] = (3 - (sum % 3)) % 3;
  return c;
}
function repFlip(f: number): Cubie {
  const c = solvedCubie();
  let sum = 0;
  for (let i = 0; i < 11; i++) {
    c.eo[i] = (f >> i) & 1;
    sum += c.eo[i];
  }
  c.eo[11] = sum % 2;
  return c;
}
function repSlice(s: number): Cubie {
  const c = solvedCubie();
  const pos = sliceUnrank(494 - s);
  const inSlice = new Array(12).fill(false);
  for (const p of pos) inSlice[p] = true;
  let si = 0;
  let ri = 0;
  for (let i = 0; i < 12; i++) {
    if (inSlice[i]) c.ep[i] = 8 + si++;
    else c.ep[i] = ri++;
  }
  return c;
}
function repCorner(ci: number): Cubie {
  const c = solvedCubie();
  c.cp = permFromIndex(ci, 8);
  return c;
}
function repEdge(ei: number): Cubie {
  const c = solvedCubie();
  const p = permFromIndex(ei, 8);
  for (let i = 0; i < 8; i++) c.ep[i] = p[i];
  return c;
}
function repSlicePerm(sp: number): Cubie {
  const c = solvedCubie();
  const p = permFromIndex(sp, 4);
  for (let k = 0; k < 4; k++) c.ep[8 + k] = 8 + p[k];
  return c;
}

// Coordinate move table: tab[v * moves.length + i] = coordinate after move i.
// Int32: corner/edge coordinates run to 40319, past Int16's 32767.
function buildCoordMoveTable(
  size: number,
  moves: number[],
  rep: (v: number) => Cubie,
  extract: (c: Cubie) => number,
): Int32Array {
  const tab = new Int32Array(size * moves.length);
  for (let v = 0; v < size; v++) {
    const base = rep(v);
    for (let i = 0; i < moves.length; i++) {
      tab[v * moves.length + i] = extract(mul(base, MOVES[moves[i]]));
    }
  }
  return tab;
}

const ALL18: number[] = [];
for (let m = 0; m < 18; m++) ALL18.push(m);
// Phase-2 moves (inside G1): U U2 U' D D2 D' R2 L2 F2 B2.
const G1 = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];
const G1_FACE = [0, 0, 0, 3, 3, 3, 1, 4, 2, 5];

const twistMove = buildCoordMoveTable(2187, ALL18, repTwist, (c) => twistOf(c.co));
const flipMove = buildCoordMoveTable(2048, ALL18, repFlip, (c) => flipOf(c.eo));
const sliceMove = buildCoordMoveTable(495, ALL18, repSlice, (c) => sliceOf(c.ep));
const cornerMove = buildCoordMoveTable(40320, G1, repCorner, (c) => cornerOf(c.cp));
const edgeMove = buildCoordMoveTable(40320, G1, repEdge, (c) => edgeOf(c.ep));
const slicePermMove = buildCoordMoveTable(24, G1, repSlicePerm, (c) => slicePermOf(c.ep));

// ---- Pruning tables (BFS distances from solved) ----

function buildPrun(moveTab: Int32Array, size: number, nMoves: number): Int8Array {
  const dist = new Int8Array(size).fill(-1);
  dist[0] = 0;
  const q = new Int32Array(size);
  let head = 0;
  let tail = 0;
  q[tail++] = 0;
  while (head < tail) {
    const s = q[head++];
    const d = dist[s];
    const base = s * nMoves;
    for (let i = 0; i < nMoves; i++) {
      const ns = moveTab[base + i];
      if (dist[ns] < 0) {
        dist[ns] = d + 1;
        q[tail++] = ns;
      }
    }
  }
  return dist;
}

function buildPairPrun(
  moveA: Int32Array,
  sizeA: number,
  moveB: Int32Array,
  sizeB: number,
  nMoves: number,
): Int8Array {
  const n = sizeA * sizeB;
  const dist = new Int8Array(n).fill(-1);
  dist[0] = 0;
  const q = new Int32Array(n);
  let head = 0;
  let tail = 0;
  q[tail++] = 0;
  while (head < tail) {
    const s = q[head++];
    const d = dist[s];
    const a = (s / sizeB) | 0;
    const b = s % sizeB;
    const baseA = a * nMoves;
    const baseB = b * nMoves;
    for (let i = 0; i < nMoves; i++) {
      const ns = moveA[baseA + i] * sizeB + moveB[baseB + i];
      if (dist[ns] < 0) {
        dist[ns] = d + 1;
        q[tail++] = ns;
      }
    }
  }
  return dist;
}

const twistPrun = buildPrun(twistMove, 2187, 18);
const flipPrun = buildPrun(flipMove, 2048, 18);
const slicePrun = buildPrun(sliceMove, 495, 18);
const cornerPrun = buildPrun(cornerMove, 40320, 10);
const edgePrun = buildPrun(edgeMove, 40320, 10);
const slicePermPrun = buildPrun(slicePermMove, 24, 10);
// Pair tables: exact distance to fix two coordinates at once.
const flipSlicePrun = buildPairPrun(flipMove, 2048, sliceMove, 495, 18);
const twistSlicePrun = buildPairPrun(twistMove, 2187, sliceMove, 495, 18);
const cornerSlicePermPrun = buildPairPrun(cornerMove, 40320, slicePermMove, 24, 10);
const edgeSlicePermPrun = buildPairPrun(edgeMove, 40320, slicePermMove, 24, 10);

// ---- Search ----

// Node budgets (deterministic counts, never the clock). Most phase-2 calls
// are pruned at once by the heuristic (h0 > maxD2), not node-limited, so the
// lever is trying many more phase-1 states per depth; the phase-1 node
// budget is raised to feed them.
const P1_NODES_PER_ANGLE = 160000000;
const P1_SOLUTIONS_PER_DEPTH = 3200;
const P2_NODES_PER_SOLUTION = 3000000;

const ABORT = {};
type Budget = { n: number; exhausted: boolean };

function phase1Heuristic(tw: number, fl: number, sl: number): number {
  let h = twistPrun[tw];
  if (flipPrun[fl] > h) h = flipPrun[fl];
  if (slicePrun[sl] > h) h = slicePrun[sl];
  const fs = flipSlicePrun[fl * 495 + sl];
  if (fs > h) h = fs;
  const ts = twistSlicePrun[tw * 495 + sl];
  if (ts > h) h = ts;
  return h;
}

function phase2Heuristic(c: number, e: number, sp: number): number {
  let h = cornerPrun[c];
  if (edgePrun[e] > h) h = edgePrun[e];
  if (slicePermPrun[sp] > h) h = slicePermPrun[sp];
  const cs = cornerSlicePermPrun[c * 24 + sp];
  if (cs > h) h = cs;
  const es = edgeSlicePermPrun[e * 24 + sp];
  if (es > h) h = es;
  return h;
}

// Collects up to `limit` phase-1 solutions of exactly `depth` moves (sequences
// reaching G1: twist, flip and slice all zero), or fewer when the node budget
// runs out. Never repeats a face twice in a row.
function phase1AtDepth(
  tw0: number,
  fl0: number,
  sl0: number,
  depth: number,
  limit: number,
  budget: Budget,
): number[][] {
  const solutions: number[][] = [];
  const path = new Int32Array(depth);
  function dfs(tw: number, fl: number, sl: number, d: number, lastFace: number): void {
    if (solutions.length >= limit || budget.exhausted) return;
    if (--budget.n < 0) {
      budget.exhausted = true;
      throw ABORT;
    }
    const rem = depth - d;
    if (phase1Heuristic(tw, fl, sl) > rem) return;
    if (rem === 0) {
      solutions.push(Array.from(path));
      return;
    }
    for (let m = 0; m < 18; m++) {
      const f = (m / 3) | 0;
      if (f === lastFace) continue;
      path[d] = m;
      dfs(twistMove[tw * 18 + m], flipMove[fl * 18 + m], sliceMove[sl * 18 + m], d + 1, f);
      if (solutions.length >= limit || budget.exhausted) return;
    }
  }
  try {
    dfs(tw0, fl0, sl0, 0, -1);
  } catch (e) {
    if (e !== ABORT) throw e;
  }
  return solutions;
}

// Shortest phase-2 completion (inside G1) of at most maxDepth moves, or null
// when none fits in the depth or the node budget. Iterative deepening, so the
// first solution found is the shortest.
function phase2Search(
  c0: number,
  e0: number,
  sp0: number,
  maxDepth: number,
  budget: Budget,
): number[] | null {
  const h0 = phase2Heuristic(c0, e0, sp0);
  if (h0 > maxDepth) return null;
  const path = new Int32Array(maxDepth);
  let found: number[] | null = null;
  function dfs(c: number, e: number, sp: number, d: number, target: number, lastFace: number): boolean {
    if (found !== null || budget.exhausted) return found !== null;
    if (--budget.n < 0) {
      budget.exhausted = true;
      throw ABORT;
    }
    const rem = target - d;
    if (phase2Heuristic(c, e, sp) > rem) return false;
    if (rem === 0) {
      found = Array.from(path.subarray(0, target));
      return true;
    }
    for (let s = 0; s < 10; s++) {
      const f = G1_FACE[s];
      if (f === lastFace) continue;
      path[d] = G1[s];
      if (dfs(cornerMove[c * 10 + s], edgeMove[e * 10 + s], slicePermMove[sp * 10 + s], d + 1, target, f)) return true;
      if (found !== null || budget.exhausted) return found !== null;
    }
    return false;
  }
  for (let target = h0; target <= maxDepth; target++) {
    try {
      if (dfs(c0, e0, sp0, 0, target, -1)) return found;
    } catch (e) {
      if (e !== ABORT) throw e;
      return null;
    }
    if (found !== null) return found;
  }
  return null;
}

// Best solution for one (variant) cube, strictly shorter than bestLen when
// bestLen is finite. Tries phase-1 depths from the lower bound upward.
function solveVariant(cube: Cubie, bestLen: number): number[] | null {
  const tw0 = twistOf(cube.co);
  const fl0 = flipOf(cube.eo);
  const sl0 = sliceOf(cube.ep);
  let best: number[] | null = null;
  let bl = bestLen;
  const p1Budget: Budget = { n: P1_NODES_PER_ANGLE, exhausted: false };
  const h0 = phase1Heuristic(tw0, fl0, sl0);
  for (let d1 = h0; d1 < bl && d1 <= 13; d1++) {
    if (p1Budget.exhausted) break;
    const sols = phase1AtDepth(tw0, fl0, sl0, d1, P1_SOLUTIONS_PER_DEPTH, p1Budget);
    for (const s1 of sols) {
      const g1 = applySeq(cube, s1);
      const c0 = cornerOf(g1.cp);
      const e0 = edgeOf(g1.ep);
      const sp0 = slicePermOf(g1.ep);
      const maxD2 = bl === Infinity ? 18 : bl - d1 - 1;
      if (maxD2 < 0) continue;
      const p2Budget: Budget = { n: P2_NODES_PER_SOLUTION, exhausted: false };
      const s2 = phase2Search(c0, e0, sp0, maxD2, p2Budget);
      if (s2 !== null) {
        const total = s1.concat(s2);
        if (total.length < bl) {
          best = total;
          bl = total.length;
        }
      }
    }
  }
  return best;
}

// Invert a move sequence (reverse order, invert each move).
function invertSeq(seq: number[]): number[] {
  const out: number[] = [];
  for (let i = seq.length - 1; i >= 0; i--) {
    const m = seq[i];
    const face = (m / 3) | 0;
    const power = m % 3;
    out.push(face * 3 + (power === 1 ? 1 : 2 - power));
  }
  return out;
}

// Relabel one move's face through an inverse face map.
function mapMoveFace(m: number, inv: Record<string, string>): number {
  const face = (m / 3) | 0;
  const power = m % 3;
  const nf = FACES.indexOf(inv[FACES[face]]);
  return nf * 3 + power;
}

// Face relabelings giving the three phase-1 axes (sigma maps an original face
// colour to the relabelled colour; inv is its inverse, for mapping moves back).
// Axis 1: U/D. Axis 2: relabelled U is the original F (F/B axis). Axis 3:
// relabelled U is the original R (R/L axis).
const SIGMAS: Array<{ sigma: Record<string, string>; inv: Record<string, string> }> = [
  {
    sigma: { U: 'U', R: 'R', F: 'F', D: 'D', L: 'L', B: 'B' },
    inv: { U: 'U', R: 'R', F: 'F', D: 'D', L: 'L', B: 'B' },
  },
  {
    sigma: { U: 'B', R: 'R', F: 'U', D: 'F', L: 'L', B: 'D' },
    inv: { U: 'F', R: 'R', F: 'D', D: 'B', L: 'L', B: 'U' },
  },
  {
    sigma: { U: 'L', R: 'U', F: 'F', D: 'R', L: 'D', B: 'B' },
    inv: { U: 'R', R: 'D', F: 'F', D: 'L', L: 'U', B: 'B' },
  },
];

// Shortest solution over six angles: three axes, each tried on the cube and on
// its inverse. Keeps the strictly shortest; later angles only search for
// something shorter than the incumbent.
function solveCube(facelets: string): number[] {
  let best: number[] | null = null;
  let bestLen = Infinity;
  for (const { sigma, inv } of SIGMAS) {
    for (const useInverse of [false, true]) {
      const relabeled = facelets.split('').map((ch) => sigma[ch]).join('');
      let cube = fromFacelets(relabeled);
      if (cube === null) continue;
      if (useInverse) cube = invertCubie(cube);
      const sol = solveVariant(cube, bestLen);
      if (sol !== null) {
        let seq = sol;
        if (useInverse) seq = invertSeq(seq);
        seq = seq.map((m) => mapMoveFace(m, inv));
        if (seq.length < bestLen) {
          best = seq;
          bestLen = seq.length;
        }
      }
    }
  }
  return best ?? [];
}

function main(): void {
  const inputDir = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  const ids = readdirSync(inputDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
  for (const id of ids) {
    const facelets = readFileSync(join(inputDir, id, 'cube.txt'), 'utf8').trim();
    const sol = solveCube(facelets);
    const outDir = join(outputDir, id);
    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, 'solution.txt'), sol.map((m) => MOVE_NAMES[m]).join(' '));
  }
}

main();
