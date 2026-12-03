// Single-file Node solver for black-and-white nonograms.
const fs = require('node:fs');
const path = require('node:path');

function parsePuzzle(input) {
  const lines = input.trim().split(/\r?\n/);
  const [width, height] = lines.shift().trim().split(/\s+/).map(Number);
  if (!Number.isInteger(width) || !Number.isInteger(height) ||
      width < 1 || height < 1 || width > 70 || height > 70 || lines.length !== width + height) {
    throw new Error('Expected W H (1–70 each), H row clues, and W column clues');
  }
  const clues = lines.map(line => {
    const words = line.trim();
    return words === '0' || words === '' ? [] : words.split(/\s+/).map(Number);
  });
  return { width, height, clues };
}

function describeLine(clue, length, offset, stride) {
  const start = [];
  let next = 0;
  for (const run of clue) {
    if (!Number.isInteger(run) || run < 1) throw new Error('Invalid clue');
    start.push(next);
    next += run + 1;
  }
  const slack = length - (next === 0 ? 0 : next - 1);
  if (slack < 0) throw new Error('Clue exceeds line length');
  return { clue, start, slack, span: next, length, offset, stride };
}

function matches(grid, lines) {
  for (const { clue, length, offset, stride } of lines) {
    let run = 0;
    let k = 0;
    for (let j = 0, cell = offset; j < length; j++, cell += stride) {
      if (grid[cell]) run++;
      else if (run) {
        if (run !== clue[k++]) return false;
        run = 0;
      }
    }
    if (run && run !== clue[k++]) return false;
    if (k !== clue.length) return false;
  }
  return true;
}

function xorshift(seed) {
  let state = seed | 0;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
}

function solve({ width, height, clues }, options = {}) {
  const size = width * height;
  const maxLength = Math.max(width, height);
  const rows = clues.slice(0, height).map((clue, r) => describeLine(clue, width, r * width, 1));
  const cols = clues.slice(height).map((clue, c) => describeLine(clue, height, c, width));
  const lines = rows.concat(cols);
  const random = xorshift(options.seed ?? 0x29b68365);
  const prefix = new Float64Array(maxLength + 1);
  const score = new Float64Array(maxLength + 1);
  const trace = new Uint16Array((maxLength + 1) ** 2);
  const forward = new Float64Array(trace.length);
  const backward = new Float64Array(trace.length);
  const blackArc = new Float64Array(trace.length);
  const oddsPrefix = new Float64Array(maxLength + 1);
  const blocked = new Uint16Array(maxLength + 1);
  const white = new Uint8Array(maxLength + 1);
  const blackMass = new Float64Array(maxLength + 1);
  const whiteMass = new Float64Array(maxLength + 1);
  const known = new Int8Array(size).fill(-1);
  const rowMessage = new Float64Array(size);
  const colMessage = new Float64Array(size);
  const belief = new Float64Array(size);

  // A fictitious white cell at the end lets every block consume a separator.
  // State (k,s) has consumed k blocks and s extra white cells.
  function lineMass(line, incoming) {
    const { clue, start, slack, span, length, offset, stride } = line;
    const band = slack + 1;
    const end = clue.length * band;
    oddsPrefix[0] = 1;
    for (let j = 0, cell = offset; j < length; j++, cell += stride) {
      const fixed = known[cell];
      white[j] = +(fixed !== 1);
      blocked[j + 1] = blocked[j] + (fixed === 0);
      oddsPrefix[j + 1] = oddsPrefix[j] * (incoming ? Math.exp(incoming[cell]) : 1);
    }
    white[length] = 1;
    for (let k = 0; k < clue.length; k++) {
      const lo = start[k];
      const hi = lo + clue[k];
      for (let s = 0; s < band; s++) {
        const j = lo + s;
        const stop = hi + s;
        blackArc[k * band + s] = white[stop] && blocked[j] === blocked[stop]
          ? oddsPrefix[stop] / oddsPrefix[j] : 0;
      }
    }
    for (let k = 0; k <= clue.length; k++) {
      const base = k * band;
      const lo = k === clue.length ? span : start[k];
      for (let s = 0; s < band; s++) {
        const i = base + s;
        let mass = k ? forward[i - band] * blackArc[i - band] : +(s === 0);
        if (s && white[lo + s - 1]) mass += forward[i - 1];
        forward[i] = mass;
      }
    }
    if (forward[end + slack] === 0) return false;
    blackMass.fill(0, 0, length);
    whiteMass.fill(0, 0, length + 1);
    for (let k = clue.length; k >= 0; k--) {
      const base = k * band;
      const lo = k === clue.length ? span : start[k];
      for (let s = slack; s >= 0; s--) {
        const i = base + s;
        const j = lo + s;
        let mass = +(i === end + slack);
        if (s < slack && white[j]) {
          mass = backward[i + 1];
          whiteMass[j] += forward[i] * mass;
        }
        if (k < clue.length && blackArc[i]) {
          const suffix = backward[i + band] * blackArc[i];
          mass += suffix;
          const flow = forward[i] * suffix;
          const stop = j + clue[k];
          whiteMass[stop] += flow;
          for (let h = j; h < stop; h++) blackMass[h] += flow;
        }
        backward[i] = mass;
      }
    }
    return true;
  }

  function bpSweeps(count, damping) {
    for (let sweep = 0; sweep < count; sweep++) {
      for (let l = 0; l < lines.length; l++) {
        const line = lines[l];
        const incoming = l < height ? colMessage : rowMessage;
        const outgoing = l < height ? rowMessage : colMessage;
        if (!lineMass(line, incoming)) return false;
        const { length, offset, stride } = line;
        for (let j = 0, cell = offset; j < length; j++, cell += stride) {
          if (known[cell] >= 0) continue;
          const cavity = Math.log(blackMass[j] / whiteMass[j]) - incoming[cell];
          const next = Math.max(-6, Math.min(6, cavity));
          outgoing[cell] += damping * (next - outgoing[cell]);
        }
      }
    }
    for (let cell = 0; cell < size; cell++) {
      belief[cell] = rowMessage[cell] + colMessage[cell];
    }
    return true;
  }

  function project(linesToProject, input, output) {
    for (let line = 0; line < linesToProject.length; line++) {
      const { clue, start, slack, length, offset, stride } = linesToProject[line];
      for (let j = 0, cell = offset; j < length; j++, cell += stride) {
        prefix[j + 1] = prefix[j] + input[cell];
        output[cell] = 0;
      }
      const band = slack + 1;
      // score[s] is the best placement so far with cumulative slack at most s.
      score.fill(0, 0, band);
      for (let k = 0; k < clue.length; k++) {
        const lo = start[k];
        const hi = lo + clue[k];
        let best = -Infinity;
        let bestSlack = 0;
        for (let s = 0; s < band; s++) {
          const candidate = score[s] + (prefix[hi + s] - prefix[lo + s]);
          if (candidate > best) {
            best = candidate;
            bestSlack = s;
          }
          score[s] = best;
          trace[k * band + s] = bestSlack;
        }
      }
      let s = slack;
      for (let k = clue.length - 1; k >= 0; k--) {
        s = trace[k * band + s];
        const first = offset + (start[k] + s) * stride;
        const end = first + clue[k] * stride;
        for (let cell = first; cell < end; cell += stride) output[cell] = 1;
      }
    }
  }

  const rowGrid = new Uint8Array(size);
  const colGrid = new Uint8Array(size);
  const rowInput = new Float64Array(size);
  const colInput = new Float64Array(size);
  const trail = [];
  const pending = [];
  const queued = new Uint8Array(lines.length);
  const uncertainty = new Uint8Array(size);
  let remainingLineCalls = options.lineCalls ?? (maxLength <= 32 ? 12000 : 105000);

  function queue(line) {
    if (!queued[line]) {
      queued[line] = 1;
      pending.push(line);
    }
  }

  function assign(cell, value) {
    known[cell] = value;
    trail.push(cell);
    queue(Math.floor(cell / width));
    queue(height + cell % width);
  }

  function undo(length) {
    while (trail.length > length) known[trail.pop()] = -1;
  }

  function propagate(stopAt) {
    for (let head = 0; head < pending.length; head++) {
      if (remainingLineCalls <= stopAt) return false;
      remainingLineCalls--;
      const l = pending[head];
      queued[l] = 0;
      const line = lines[l];
      if (!lineMass(line, null)) return false;
      const { length, offset, stride } = line;
      for (let j = 0, cell = offset; j < length; j++, cell += stride) {
        if (known[cell] < 0 && (blackMass[j] === 0 || whiteMass[j] === 0)) {
          known[cell] = +(blackMass[j] > 0);
          trail.push(cell);
          queue(l < height ? height + j : j);
        }
      }
    }
    pending.length = 0;
    return true;
  }

  function exactSearch(hints, radius, lineBudget, refreshBeliefs = false) {
    const stopAt = Math.max(0, remainingLineCalls - lineBudget);
    if (stopAt === remainingLineCalls) return null;
    const original = trail.length;
    if (radius !== null) {
      uncertainty.fill(0);
      for (let cell = 0; cell < size; cell++) {
        if (rowGrid[cell] === colGrid[cell]) continue;
        const y = Math.floor(cell / width);
        const x = cell % width;
        const left = Math.max(0, x - radius);
        const right = Math.min(width, x + radius + 1);
        for (let r = Math.max(0, y - radius); r <= Math.min(height - 1, y + radius); r++) {
          uncertainty.fill(1, r * width + left, r * width + right);
        }
      }
      for (let cell = 0; cell < size; cell++) {
        if (!uncertainty[cell] && known[cell] < 0) assign(cell, rowGrid[cell]);
      }
    }
    for (let l = 0; l < lines.length; l++) queue(l);
    const stack = [];
    let grid = null;
    let updateAfter = 0;
    let updates = 0;
    let decisions = 0;
    while (remainingLineCalls > stopAt) {
      if (propagate(stopAt)) {
        if (refreshBeliefs && decisions >= updateAfter && updates < 30 && trail.length < size) {
          bpSweeps(updates === 0 ? 18 : 5, 0.55);
          updateAfter = decisions + 8;
          updates++;
        }
        let best = -1;
        let priority = -1;
        for (let cell = 0; cell < size; cell++) {
          const strength = Math.abs(hints[cell]);
          if (known[cell] < 0 && strength > priority) {
            best = cell;
            priority = strength;
          }
        }
        if (best < 0) {
          grid = Uint8Array.from(known);
          break;
        }
        const value = +(hints[best] >= 0);
        stack.push({ cell: best, marker: trail.length, value, triedBoth: false });
        assign(best, value);
        decisions++;
      } else {
        if (remainingLineCalls <= stopAt) break;
        queued.fill(0);
        pending.length = 0;
        while (stack.length && stack.at(-1).triedBoth) stack.pop();
        if (!stack.length) break;
        const decision = stack.at(-1);
        undo(decision.marker);
        decision.triedBoth = true;
        assign(decision.cell, 1 - decision.value);
      }
    }
    queued.fill(0);
    pending.length = 0;
    undo(original);
    return grid;
  }

  const repairHints = new Float64Array(size);
  const profiles = [
    { beta: 0.8, count: 2500, strength: 0.20 },
    { beta: 0.6, count: 3500, strength: 0.32 },
    { beta: 1.0, count: 4000, strength: 0.13 },
    { beta: 0.9, count: 5000, strength: 0.22 },
  ];
  let steps = 0;
  let bestGap = size + 1;
  bpSweeps(options.sweeps ?? 100, options.damping ?? 0.45);
  function result(grid) {
    if (grid && !matches(grid, lines)) throw new Error('Internal solver error');
    return { grid, steps, bestGap: grid ? 0 : bestGap };
  }
  const first = exactSearch(belief, null, options.initialSearch ?? (maxLength <= 32 ? 6500 : 11000));
  if (first) return result(first);
  if (options.adaptive !== false && maxLength > 32) {
    const initialBelief = belief.slice();
    const second = exactSearch(belief, null, 22000, true);
    if (second) return result(second);
    belief.set(initialBelief);
  }
  const limit = options.steps ?? (maxLength <= 32 ? 2500 : maxLength <= 50 ? 7000 : 15000);
  let nextRepair = 0;
  for (let trial = 0; steps < limit; trial++) {
    const profile = profiles[trial % profiles.length];
    const beta = options.beta ?? profile.beta;
    const count = Math.min(limit - steps, options.restart ?? profile.count);
    const replica = options.replica ?? (trial % 4 === 3);
    const strength = options.strength ?? profile.strength;
    for (let i = 0; i < size; i++) {
      const bias = strength * Math.tanh(belief[i] * 0.35);
      rowInput[i] = bias + 0.4 * (random() - 0.5);
      colInput[i] = replica ? bias + 0.4 * (random() - 0.5) : 0;
    }
    for (let iter = 0; iter < count; iter++) {
      steps++;
      project(rows, rowInput, rowGrid);
      if (!replica) {
        // Reflect about the nearest row-valid grid, then project onto column validity.
        for (let i = 0; i < size; i++) colInput[i] = 2 * rowGrid[i] - 1 - rowInput[i];
      }
      project(cols, colInput, colGrid);
      let gap = 0;
      for (let i = 0; i < size; i++) gap += rowGrid[i] ^ colGrid[i];
      const improved = gap < bestGap;
      bestGap = Math.min(gap, bestGap);
      if (!gap) return result(rowGrid);
      if (gap <= 30 && (improved || steps >= nextRepair)) {
        nextRepair = steps + 350;
        for (let i = 0; i < size; i++) {
          repairHints[i] = 0.20 * belief[i] + 1.5 * (rowGrid[i] + colGrid[i] - 1);
        }
        for (const radius of [2, 5, 10, null]) {
          const repaired = exactSearch(repairHints, radius, radius === null ? 5000 : 2000);
          if (repaired) return result(repaired);
        }
      }
      if (replica) {
        for (let i = 0; i < size; i++) {
          const mean = (rowInput[i] + colInput[i]) * 0.5;
          rowInput[i] += beta * (colGrid[i] - 0.5 - mean);
          colInput[i] += beta * (rowGrid[i] - 0.5 - mean);
        }
      } else {
        for (let i = 0; i < size; i++) rowInput[i] += beta * (colGrid[i] - rowGrid[i]);
      }
    }
  }
  return result(null);
}

function formatGrid(grid, width, height) {
  const lines = [];
  for (let r = 0; r < height; r++) {
    let line = '';
    for (let c = 0; c < width; c++) line += grid[r * width + c] ? '#' : '.';
    lines.push(line);
  }
  return lines.join('\n') + '\n';
}

function main(args) {
  if (!args.length && (process.env.MAKEFUN_INPUT_DIR || fs.existsSync('/input'))) {
    const inputDir = process.env.MAKEFUN_INPUT_DIR ?? '/input';
    const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
    for (const id of fs.readdirSync(inputDir, { withFileTypes: true }).filter(item => item.isDirectory()).map(item => item.name).sort()) {
      const puzzle = parsePuzzle(fs.readFileSync(path.join(inputDir, id, 'puzzle.txt'), 'utf8'));
      const { grid, bestGap } = solve(puzzle);
      if (!grid) process.stderr.write(`${id}: no solution within work budget (best disagreement ${bestGap})\n`);
      const output = grid ?? new Uint8Array(puzzle.width * puzzle.height);
      const dir = path.join(outputDir, id);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'solution.txt'), formatGrid(output, puzzle.width, puzzle.height));
    }
    return;
  }
  const file = args[0] ?? '-';
  const input = fs.readFileSync(file === '-' ? 0 : path.resolve(file), 'utf8');
  const puzzle = parsePuzzle(input);
  const result = solve(puzzle);
  if (!result.grid) {
    process.stderr.write(`Work budget exhausted after ${result.steps} iterations (best disagreement ${result.bestGap})\n`);
    process.exitCode = 1;
    return;
  }
  process.stdout.write(formatGrid(result.grid, puzzle.width, puzzle.height));
}

if (require.main === module) main(process.argv.slice(2));
module.exports = { parsePuzzle, solve, formatGrid };
