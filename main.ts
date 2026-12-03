#!/usr/bin/env node
// Nonogram solver (make.fun entry, main.ts).
// Reads every instance under MAKEFUN_INPUT_DIR (/input/<id>/puzzle.txt),
// writes MAKEFUN_OUTPUT_DIR (/output/<id>/solution.txt); falls back to
// ./puzzle.txt -> ./solution.txt when no input dir is present.
// Deterministic: the search is bounded by a fixed work budget (counted
// line solves), never by the wall clock, so two runs produce identical
// output bytes.
//
// Method (standard, complete):
//   1. exact line solving by boolean DP over block placements, iterated
//      row/column to a fixed point (dirty-line queue);
//   2. probing: every undecided cell is tried both ways on a copy; a value
//      that contradicts is ruled out, and cells both trials agree on are
//      merged in -- repeated to a fixed point;
//   3. depth-first search over the most constrained line's first undecided
//      cell, with probing at every node.
// The scored puzzles are planted random grids whose clues may admit more
// than one solution; the checker accepts any grid that satisfies all clues.
import { readFileSync, writeFileSync, existsSync, readdirSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";

const UNKNOWN = 0, FILLED = 1, EMPTY = 2;
let WORK = 0;
let WORK_LIMIT = Infinity;

function parse(text) {
  const lines = text.split("\n");
  const [w, h] = lines[0].trim().split(/\s+/).map(Number);
  let idx = 1;
  const clue = (s) => {
    s = (s ?? "").trim();
    return s === "" || s === "0" ? [] : s.split(/\s+/).map(Number);
  };
  const rows = [];
  for (let y = 0; y < h; y++) rows.push(clue(lines[idx++]));
  const cols = [];
  for (let x = 0; x < w; x++) cols.push(clue(lines[idx++]));
  return { w, h, rows, cols };
}

// Exact line solve: writes into `out` the values every valid placement of
// the clue blocks agrees on; returns false on contradiction.
function solveLine(line, clue, out) {
  WORK++;
  const L = line.length;
  const k = clue.length;
  const emptyBefore = new Int32Array(L + 1);
  const filledBefore = new Int32Array(L + 1);
  for (let i = 0; i < L; i++) {
    emptyBefore[i + 1] = emptyBefore[i] + (line[i] === EMPTY ? 1 : 0);
    filledBefore[i + 1] = filledBefore[i] + (line[i] === FILLED ? 1 : 0);
  }
  const noEmpty = (a, b) => emptyBefore[b] - emptyBefore[a] === 0;
  const noFilled = (a, b) => filledBefore[b] - filledBefore[a] === 0;
  // fwd[j*(L+1)+i]: blocks 0..j-1 fit in [0, i)
  const W1 = L + 1;
  const fwd = new Uint8Array((k + 1) * W1);
  for (let i = 0; i <= L; i++) fwd[i] = noFilled(0, i) ? 1 : 0;
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1];
    for (let i = 1; i <= L; i++) {
      let ok = fwd[j * W1 + i - 1] === 1 && line[i - 1] !== FILLED;
      const s = i - len;
      if (!ok && s >= 0 && noEmpty(s, i)) {
        if (j === 1) ok = fwd[s] === 1;
        else ok = s >= 1 && line[s - 1] !== FILLED && fwd[(j - 1) * W1 + s - 1] === 1;
      }
      fwd[j * W1 + i] = ok ? 1 : 0;
    }
  }
  if (fwd[k * W1 + L] !== 1) return false;
  // bwd[j*(L+2)+i]: blocks j..k-1 fit in [i, L)
  const W2 = L + 2;
  const bwd = new Uint8Array((k + 1) * W2);
  for (let i = 0; i <= L; i++) bwd[k * W2 + i] = noFilled(i, L) ? 1 : 0;
  for (let j = k - 1; j >= 0; j--) {
    const len = clue[j];
    for (let i = L - 1; i >= 0; i--) {
      let ok = line[i] !== FILLED && bwd[j * W2 + i + 1] === 1;
      const e = i + len;
      if (!ok && e <= L && noEmpty(i, e)) {
        if (j === k - 1) ok = bwd[k * W2 + e] === 1;
        else ok = e < L && line[e] !== FILLED && bwd[(j + 1) * W2 + e + 1] === 1;
      }
      bwd[j * W2 + i] = ok ? 1 : 0;
    }
  }
  const canEmpty = new Uint8Array(L);
  const fillMark = new Int32Array(L + 1);
  for (let c = 0; c < L; c++) {
    if (line[c] === FILLED) continue;
    for (let j = 0; j <= k; j++) {
      if (fwd[j * W1 + c] === 1 && bwd[j * W2 + c + 1] === 1) { canEmpty[c] = 1; break; }
    }
  }
  for (let j = 0; j < k; j++) {
    const len = clue[j];
    for (let s = 0; s + len <= L; s++) {
      if (!noEmpty(s, s + len)) continue;
      const left = j === 0 ? fwd[s] === 1 : s >= 1 && line[s - 1] !== FILLED && fwd[j * W1 + s - 1] === 1;
      if (!left) continue;
      const e = s + len;
      const right = j === k - 1 ? bwd[k * W2 + e] === 1 : e < L && line[e] !== FILLED && bwd[(j + 1) * W2 + e + 1] === 1;
      if (!right) continue;
      fillMark[s]++;
      fillMark[e]--;
    }
  }
  let run = 0;
  for (let c = 0; c < L; c++) {
    run += fillMark[c];
    const f = run > 0;
    const e = canEmpty[c] === 1;
    if (!f && !e) return false;
    out[c] = f && e ? UNKNOWN : f ? FILLED : EMPTY;
  }
  return true;
}

function lineClueOf(cells) {
  const out = [];
  let run = 0;
  for (const c of cells) {
    if (c === FILLED) run++;
    else if (run > 0) { out.push(run); run = 0; }
  }
  if (run > 0) out.push(run);
  return out;
}

class Solver {
  constructor(p) {
    this.p = p;
    this.W = p.w;
    this.H = p.h;
    this.rowBuf = new Int8Array(Math.max(p.w, p.h));
    this.rowOut = new Int8Array(Math.max(p.w, p.h));
  }

  verify(grid) {
    const { w: W, h: H, rows, cols } = this.p;
    const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
    for (let y = 0; y < H; y++) {
      if (!same(lineClueOf(grid.subarray(y * W, (y + 1) * W)), rows[y])) return false;
    }
    for (let x = 0; x < W; x++) {
      const col = new Int8Array(H);
      for (let y = 0; y < H; y++) col[y] = grid[y * W + x];
      if (!same(lineClueOf(col), cols[x])) return false;
    }
    return true;
  }

  // Line solving to a fixed point. dirtyRows/dirtyCols: Uint8Array or null (= all).
  // Returns 'solved' | 'stuck' | 'contradiction'.
  lineSolve(grid, dirtyRows = null, dirtyCols = null) {
    const { w: W, h: H, rows, cols } = this.p;
    const rowDirty = dirtyRows ?? new Uint8Array(H).fill(1);
    const colDirty = dirtyCols ?? new Uint8Array(W).fill(1);
    const buf = this.rowBuf, out = this.rowOut;
    for (let more = true; more; ) {
      more = false;
      for (let y = 0; y < H; y++) {
        if (!rowDirty[y]) continue;
        rowDirty[y] = 0;
        let unknown = 0;
        for (let x = 0; x < W; x++) {
          buf[x] = grid[y * W + x];
          if (buf[x] === UNKNOWN) unknown++;
        }
        if (unknown === 0) continue;
        if (!solveLine(buf.subarray(0, W), rows[y], out.subarray(0, W))) return "contradiction";
        for (let x = 0; x < W; x++) {
          if (out[x] !== buf[x]) { grid[y * W + x] = out[x]; colDirty[x] = 1; more = true; }
        }
      }
      for (let x = 0; x < W; x++) {
        if (!colDirty[x]) continue;
        colDirty[x] = 0;
        let unknown = 0;
        for (let y = 0; y < H; y++) {
          buf[y] = grid[y * W + x];
          if (buf[y] === UNKNOWN) unknown++;
        }
        if (unknown === 0) continue;
        if (!solveLine(buf.subarray(0, H), cols[x], out.subarray(0, H))) return "contradiction";
        for (let y = 0; y < H; y++) {
          if (out[y] !== buf[y]) { grid[y * W + x] = out[y]; rowDirty[y] = 1; more = true; }
        }
      }
    }
    for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) return "stuck";
    return this.verify(grid) ? "solved" : "contradiction";
  }

  trial(grid, cell, value) {
    const g = grid.slice();
    g[cell] = value;
    const dr = new Uint8Array(this.H);
    const dc = new Uint8Array(this.W);
    dr[(cell / this.W) | 0] = 1;
    dc[cell % this.W] = 1;
    const status = this.lineSolve(g, dr, dc);
    return { grid: g, status };
  }

  // Probing to a fixed point; mutates grid. Returns status.
  probe(grid) {
    let status = this.lineSolve(grid);
    if (status !== "stuck") return status;
    for (let moved = true; moved; ) {
      moved = false;
      for (let cell = 0; cell < grid.length; cell++) {
        if (grid[cell] !== UNKNOWN) continue;
        if (WORK > WORK_LIMIT) return "stuck";
        const a = this.trial(grid, cell, FILLED);
        if (a.status === "solved") { grid.set(a.grid); return "solved"; }
        const b = this.trial(grid, cell, EMPTY);
        if (b.status === "solved" && a.status === "contradiction") { grid.set(b.grid); return "solved"; }
        if (a.status === "contradiction" && b.status === "contradiction") return "contradiction";
        let changed = false;
        if (a.status === "contradiction") { grid.set(b.grid); changed = true; }
        else if (b.status === "contradiction") { grid.set(a.grid); changed = true; }
        else {
          for (let i = 0; i < grid.length; i++) {
            if (grid[i] === UNKNOWN && a.grid[i] !== UNKNOWN && a.grid[i] === b.grid[i]) {
              grid[i] = a.grid[i];
              changed = true;
            }
          }
          if (changed) {
            status = this.lineSolve(grid);
            if (status !== "stuck") return status;
          }
        }
        if (changed) moved = true;
      }
    }
    return "stuck";
  }

  branchCell(grid) {
    const { w: W, h: H } = this.p;
    let best = -1, bestCount = Infinity;
    for (let y = 0; y < H; y++) {
      let n = 0, first = -1;
      for (let x = 0; x < W; x++) if (grid[y * W + x] === UNKNOWN) { n++; if (first < 0) first = y * W + x; }
      if (n > 0 && n < bestCount) { bestCount = n; best = first; }
    }
    for (let x = 0; x < W; x++) {
      let n = 0, first = -1;
      for (let y = 0; y < H; y++) if (grid[y * W + x] === UNKNOWN) { n++; if (first < 0) first = y * W + x; }
      if (n > 0 && n < bestCount) { bestCount = n; best = first; }
    }
    return best;
  }

  search(grid) {
    const status = this.probe(grid);
    if (status !== "stuck") return status === "solved" ? grid : null;
    WORK += 8;
    if (WORK > WORK_LIMIT) return null;
    const cell = this.branchCell(grid);
    if (cell < 0) return null;
    for (const v of [FILLED, EMPTY]) {
      const g = grid.slice();
      g[cell] = v;
      const res = this.search(g);
      if (res) return res;
      if (WORK > WORK_LIMIT) return null;
    }
    return null;
  }
}

function solveOne(text, workLimit) {
  WORK = 0;
  WORK_LIMIT = workLimit;
  const p = parse(text);
  const solver = new Solver(p);
  const grid = new Int8Array(p.w * p.h);
  const solved = solver.search(grid);
  const use = solved ?? grid;
  const lines = [];
  for (let y = 0; y < p.h; y++) {
    let row = "";
    for (let x = 0; x < p.w; x++) row += use[y * p.w + x] === FILLED ? "#" : ".";
    lines.push(row);
  }
  return lines.join("\n") + "\n";
}

function main() {
  const envIn = process.env.MAKEFUN_INPUT_DIR;
  const envOut = process.env.MAKEFUN_OUTPUT_DIR;
  const jobs = [];
  if (envIn || envOut || existsSync("/input/puzzle.txt")) {
    const inDir = envIn ?? "/input";
    const outDir = envOut ?? "/output";
    if (existsSync(join(inDir, "puzzle.txt"))) {
      jobs.push([join(inDir, "puzzle.txt"), join(outDir, "solution.txt")]);
    } else if (existsSync(inDir)) {
      for (const name of readdirSync(inDir)) {
        const sub = join(inDir, name);
        if (existsSync(join(sub, "puzzle.txt"))) {
          jobs.push([join(sub, "puzzle.txt"), join(outDir, name, "solution.txt")]);
        }
      }
    }
  }
  if (jobs.length === 0 && existsSync("puzzle.txt")) {
    jobs.push(["puzzle.txt", "solution.txt"]);
  }
  jobs.sort((a, b) => (a[0] < b[0] ? -1 : 1));
  for (const [pin, pout] of jobs) {
    const text = readFileSync(pin, "utf8");
    const head = text.split("\n", 1)[0].trim().split(/\s+/).map(Number);
    const cells = (head[0] || 0) * (head[1] || 0);
    const cap = cells <= 900 ? 40000 : cells <= 2600 ? 120000 : 40000;
    const out = solveOne(text, cap);
    mkdirSync(dirname(pout), { recursive: true });
    writeFileSync(pout, out);
  }
}

main();
