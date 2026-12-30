// learner.js — online in-browser police route learner.
// Pure, deterministic, zero external dependencies, Node-testable.
//
// Maintains two lazily-decayed online memories:
//  1. Visit-count spatial heat grid (160 px cells, 90 s half-life).
//  2. First-order Markov transition table over city intersections (from -> to).
//
// Decay is applied lazily when an entry is touched. Consumers only read
// relative quantities (row argmax, heat normalized by runningMaxCell),
// keeping per-update cost O(1) (~microseconds).

import { clamp } from '../core/math2.js';

export const LEARNER_CONFIG = Object.freeze({
  SCHEMA_VERSION: 1,
  CELL: 160,                 // heat grid cell size in px
  HALF_LIFE_STEPS: 60 * 90,  // 90 s of sim time at 60 Hz
  CONF_SATURATION: 60,       // transition count scale for confidence saturation
  HEAT_VISIBLE_MIN: 0.05,
});

const CELL = LEARNER_CONFIG.CELL;
const HALF_LIFE_STEPS = LEARNER_CONFIG.HALF_LIFE_STEPS;
const LN2 = Math.log(2);

/**
 * Online route habit model (spatial heat grid + Markov intersection transitions).
 */
export class RouteLearner {
  /**
   * @param {import('./world.js').World} world
   */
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

  _assertNode(id, label) {
    if (!Number.isInteger(id) || id < 0 || id >= this.nNodes) {
      throw new RangeError(`RouteLearner: invalid ${label} node id ${id} (valid 0..${this.nNodes - 1})`);
    }
  }

  /**
   * Records a player position sample into the spatial heat grid.
   * @param {number} x
   * @param {number} y
   * @param {number} step - Current simulation step counter.
   */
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

  /**
   * Records a directed intersection transition from -> to.
   * @param {number} from
   * @param {number} to
   * @param {number} step
   */
  observeTransition(from, to, step) {
    this._assertNode(from, 'from');
    this._assertNode(to, 'to');
    if (from === to) return;
    if (!this.trans[from]) {
      this.trans[from] = new Float32Array(this.nNodes);
      this.transStep[from] = new Float64Array(this.nNodes).fill(-1);
    }
    const row = this.trans[from];
    const rowStep = this.transStep[from];
    const f = rowStep[to] < 0 ? 1 : this._decayFactor(step - rowStep[to]);
    row[to] = row[to] * f + 1;
    rowStep[to] = step;
    this.totalTransitions++;
  }

  /**
   * Returns sorted next-node probabilities from intersection `from`.
   * @param {number} from
   * @returns {Array<{node: number, p: number}>}
   */
  predictNext(from) {
    this._assertNode(from, 'from');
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

  /**
   * Greedily chains up to k predicted intersections ahead without immediate backtracking.
   * @param {number} from
   * @param {number} k
   * @returns {Array<{node: number, p: number}>}
   */
  predictPath(from, k) {
    this._assertNode(from, 'from');
    const path = [{ node: from, p: 1 }];
    let cur = from;
    let prev = -1;
    for (let i = 0; i < k; i++) {
      const cand = this.predictNext(cur).filter(c => c.node !== prev);
      if (!cand.length) break;
      const best = cand[0];
      path.push({ node: best.node, p: best.p * path[path.length - 1].p });
      prev = cur;
      cur = best.node;
    }
    return path;
  }

  /**
   * Overall model confidence in [0, 1], combining observation volume with
   * weighted transition-row sharpness.
   * @returns {number}
   */
  confidence() {
    const n = this.totalTransitions;
    const see = 1 - Math.exp(-n / LEARNER_CONFIG.CONF_SATURATION);
    let wsum = 0;
    let sharpSum = 0;
    for (let a = 0; a < this.nNodes; a++) {
      const row = this.trans[a];
      if (!row) continue;
      const adj = this.world.nodes[a].adj;
      const deg = adj.length;
      let sum = 0;
      let max = 0;
      for (const b of adj) {
        const v = row[b];
        sum += v;
        if (v > max) max = v;
      }
      if (sum <= 0) continue;
      const maxP = max / sum;
      const sharp = deg > 1 ? (maxP - 1 / deg) / (1 - 1 / deg) : 0;
      sharpSum += sharp * sum;
      wsum += sum;
    }
    const sharp = wsum > 0 ? sharpSum / wsum : 0;
    return clamp(see * (0.3 + 0.7 * sharp), 0, 1);
  }

  /**
   * Normalized heat intensity in [0, 1] at world coordinates (x, y).
   * @param {number} x
   * @param {number} y
   * @returns {number}
   */
  heatAt(x, y) {
    if (this.runningMaxCell <= 0) return 0;
    const cx = clamp(Math.floor(x / CELL), 0, this.cw - 1);
    const cy = clamp(Math.floor(y / CELL), 0, this.ch - 1);
    return this.cell[cy * this.cw + cx] / this.runningMaxCell;
  }

  /**
   * Returns the top-n hottest grid cells sorted descending by normalized heat.
   * @param {number} [n=24]
   * @returns {Array<{cx: number, cy: number, v: number}>}
   */
  topCells(n = 24) {
    const out = [];
    for (let cy = 0; cy < this.ch; cy++) {
      for (let cx = 0; cx < this.cw; cx++) {
        const v = this.cell[cy * this.cw + cx];
        if (v > LEARNER_CONFIG.HEAT_VISIBLE_MIN) {
          out.push({ cx, cy, v: v / (this.runningMaxCell || 1) });
        }
      }
    }
    out.sort((a, b) => b.v - a.v);
    return out.slice(0, n);
  }

  /**
   * Returns compact summary telemetry for HUD and benchmarks.
   */
  stats() {
    return {
      transitions: this.totalTransitions,
      cellObservations: this.totalCellObs,
      activeRows: this.trans.reduce((s, r) => s + (r ? 1 : 0), 0),
      confidence: this.confidence(),
    };
  }

  /**
   * Serializes the learner's sparse memory into a versioned JSON-safe object.
   * Preserves exact Float32Array weights and step timestamps for bit-identical restore.
   */
  toJSON() {
    const cells = [];
    for (let k = 0; k < this.cell.length; k++) {
      if (this.cell[k] > 0 || this.cellStep[k] >= 0) {
        cells.push([k, this.cell[k], this.cellStep[k]]);
      }
    }
    const transitions = [];
    for (let from = 0; from < this.nNodes; from++) {
      const row = this.trans[from];
      if (!row) continue;
      const rowStep = this.transStep[from];
      const entries = [];
      for (let to = 0; to < this.nNodes; to++) {
        if (row[to] > 0 || rowStep[to] >= 0) {
          entries.push([to, row[to], rowStep[to]]);
        }
      }
      if (entries.length) transitions.push([from, entries]);
    }
    return {
      version: LEARNER_CONFIG.SCHEMA_VERSION,
      seed: this.world.seed,
      cw: this.cw,
      ch: this.ch,
      nNodes: this.nNodes,
      totalTransitions: this.totalTransitions,
      totalCellObs: this.totalCellObs,
      runningMaxCell: this.runningMaxCell,
      cells,
      transitions,
    };
  }

  /**
   * Reconstructs a RouteLearner from a serialized payload with strict validation.
   * @param {import('./world.js').World} world
   * @param {object} data
   * @returns {RouteLearner}
   */
  static fromJSON(world, data) {
    if (!data || typeof data !== 'object') {
      throw new TypeError('RouteLearner.fromJSON requires a non-null object');
    }
    if (data.version !== LEARNER_CONFIG.SCHEMA_VERSION) {
      throw new RangeError(`Unsupported RouteLearner schema version: ${data.version}`);
    }
    const learner = new RouteLearner(world);
    if (data.cw !== learner.cw || data.ch !== learner.ch || data.nNodes !== learner.nNodes) {
      throw new RangeError(
        `RouteLearner geometry mismatch: expected (${learner.cw}x${learner.ch}, ${learner.nNodes} nodes), ` +
        `got (${data.cw}x${data.ch}, ${data.nNodes} nodes)`,
      );
    }
    if (!Array.isArray(data.cells) || !Array.isArray(data.transitions)) {
      throw new TypeError('RouteLearner.fromJSON: cells and transitions must be arrays');
    }
    learner.totalTransitions = Number(data.totalTransitions) || 0;
    learner.totalCellObs = Number(data.totalCellObs) || 0;
    learner.runningMaxCell = Number(data.runningMaxCell) || 0;

    for (const entry of data.cells) {
      if (!Array.isArray(entry) || entry.length !== 3) {
        throw new TypeError('RouteLearner.fromJSON: malformed cell entry');
      }
      const [k, val, step] = entry;
      if (!Number.isInteger(k) || k < 0 || k >= learner.cell.length || !Number.isFinite(val) || val < 0) {
        throw new RangeError(`RouteLearner.fromJSON: invalid cell entry [${k}, ${val}]`);
      }
      learner.cell[k] = val;
      learner.cellStep[k] = step;
    }

    for (const rowSpec of data.transitions) {
      if (!Array.isArray(rowSpec) || rowSpec.length !== 2 || !Array.isArray(rowSpec[1])) {
        throw new TypeError('RouteLearner.fromJSON: malformed transition row');
      }
      const [from, entries] = rowSpec;
      learner._assertNode(from, 'from');
      const row = new Float32Array(learner.nNodes);
      const rowStep = new Float64Array(learner.nNodes).fill(-1);
      for (const e of entries) {
        if (!Array.isArray(e) || e.length !== 3) {
          throw new TypeError('RouteLearner.fromJSON: malformed transition entry');
        }
        const [to, val, step] = e;
        learner._assertNode(to, 'to');
        if (!Number.isFinite(val) || val < 0) {
          throw new RangeError(`RouteLearner.fromJSON: invalid transition weight ${val}`);
        }
        row[to] = val;
        rowStep[to] = step;
      }
      learner.trans[from] = row;
      learner.transStep[from] = rowStep;
    }
    return learner;
  }
}

export { CELL as LEARNER_CELL };
