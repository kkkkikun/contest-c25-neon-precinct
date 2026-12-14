// learner.js — the in-game learning AI's memory. This is the honest core of
// the feature: a small ONLINE model that updates in the player's browser
// (no external API, no paid service) and is fully Node-testable.
//
// Two memories:
//  1. A visit-count heat grid over the city (where the player tends to drive).
//  2. A Markov transition table between intersections (which way the player
//     tends to turn). Entries decay with a half-life so recent habits weigh
//     more than old ones. Decay is applied lazily per touched entry.
//
// Values are therefore *approximate* (untouched entries are not decayed),
// which is fine: the model is only ever read through relative comparisons
// (argmax over a row, heat normalized by the running max).

import { clamp } from '../core/math2.js';

const CELL = 160;                 // heat grid cell size in px
const HALF_LIFE_STEPS = 60 * 90;  // 90 s of sim time (fixed 60 Hz steps)
const LN2 = Math.log(2);

export class RouteLearner {
  constructor(world) {
    this.world = world;
    this.cw = Math.ceil(world.w / CELL);
    this.ch = Math.ceil(world.h / CELL);
    this.cell = new Float32Array(this.cw * this.ch);
    this.cellStep = new Float64Array(this.cw * this.ch).fill(-1);
    this.nNodes = world.nodes.length;
    this.trans = new Array(this.nNodes).fill(null);     // rows allocated lazily
    this.transStep = new Array(this.nNodes).fill(null);
    this.totalTransitions = 0;
    this.totalCellObs = 0;
    this.runningMaxCell = 0;
  }

  _decayFactor(dSteps) {
    if (dSteps <= 0) return 1;
    return Math.exp((-LN2 * dSteps) / HALF_LIFE_STEPS);
  }

  observePos(x, y, step) {
    const cx = clamp(Math.floor(x / CELL), 0, this.cw - 1);
    const cy = clamp(Math.floor(y / CELL), 0, this.ch - 1);
    const k = cy * this.cw + cx;
    const f = this.cellStep[k] < 0 ? 1 : this._decayFactor(step - this.cellStep[k]);
    this.cell[k] = this.cell[k] * f + 1;
    this.cellStep[k] = step;
    this.totalCellObs++;
    if (this.cell[k] > this.runningMaxCell) this.runningMaxCell = this.cell[k];
  }

  observeTransition(from, to, step) {
    if (from === to) return;
    if (!this.trans[from]) {
      this.trans[from] = new Float32Array(this.nNodes);
      this.transStep[from] = new Float64Array(this.nNodes).fill(-1);
    }
    const row = this.trans[from], rowStep = this.transStep[from];
    const f = rowStep[to] < 0 ? 1 : this._decayFactor(step - rowStep[to]);
    row[to] = row[to] * f + 1;
    rowStep[to] = step;
    this.totalTransitions++;
  }

  // row of next-node probabilities given the player just arrived at `from`
  predictNext(from) {
    const adj = this.world.nodes[from].adj;
    const row = this.trans[from];
    const out = [];
    if (!row) {
      for (const n of adj) out.push({ node: n, p: 1 / adj.length });
      out.sort((a, b) => b.p - a.p);
      return out;
    }
    let sum = 0;
    for (const n of adj) sum += row[n];
    for (const n of adj) out.push({ node: n, p: sum > 0 ? row[n] / sum : 1 / adj.length });
    out.sort((a, b) => b.p - a.p);
    return out;
  }

  // chain of k predicted nodes ahead (greedy, no immediate back-tracking)
  predictPath(from, k) {
    const path = [{ node: from, p: 1 }];
    let cur = from, prev = -1;
    for (let i = 0; i < k; i++) {
      const cand = this.predictNext(cur).filter(c => c.node !== prev);
      if (!cand.length) break;
      const best = cand[0];
      path.push({ node: best.node, p: best.p * path[path.length - 1].p });
      prev = cur; cur = best.node;
    }
    return path;
  }

  // 0..1 how sure the model is about the player's habits overall.
  // Two factors: how much it has seen (saturating with transition count),
  // and how peaked the active rows are (weighted row sharpness).
  confidence() {
    const n = this.totalTransitions;
    const see = 1 - Math.exp(-n / 60);
    let wsum = 0, sharpSum = 0;
    for (let a = 0; a < this.nNodes; a++) {
      const row = this.trans[a];
      if (!row) continue;
      const adj = this.world.nodes[a].adj;
      const deg = adj.length;
      let sum = 0, max = 0;
      for (const b of adj) { const v = row[b]; sum += v; if (v > max) max = v; }
      if (sum <= 0) continue;
      const maxP = max / sum;
      const sharp = deg > 1 ? (maxP - 1 / deg) / (1 - 1 / deg) : 0;
      sharpSum += sharp * sum;
      wsum += sum;
    }
    const sharp = wsum > 0 ? sharpSum / wsum : 0;
    return clamp(see * (0.3 + 0.7 * sharp), 0, 1);
  }

  // normalized heat at world coords (for the HUD heatmap + minimap overlay)
  heatAt(x, y) {
    if (this.runningMaxCell <= 0) return 0;
    const cx = clamp(Math.floor(x / CELL), 0, this.cw - 1);
    const cy = clamp(Math.floor(y / CELL), 0, this.ch - 1);
    return this.cell[cy * this.cw + cx] / this.runningMaxCell;
  }

  // top-n hottest cells (cached externally by the UI; cheap enough at 936 cells)
  topCells(n = 24) {
    const out = [];
    for (let cy = 0; cy < this.ch; cy++) {
      for (let cx = 0; cx < this.cw; cx++) {
        const v = this.cell[cy * this.cw + cx];
        if (v > 0.05) out.push({ cx, cy, v: v / (this.runningMaxCell || 1) });
      }
    }
    out.sort((a, b) => b.v - a.v);
    return out.slice(0, n);
  }

  stats() {
    return {
      transitions: this.totalTransitions,
      cellObservations: this.totalCellObs,
      activeRows: this.trans.reduce((s, r) => s + (r ? 1 : 0), 0),
      confidence: this.confidence(),
    };
  }
}

export { CELL as LEARNER_CELL };
