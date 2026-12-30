// world.js — procedural neon city, fully deterministic from a seed.
// Grid of blocks separated by two-way roads; intersections form an undirected
// graph used by traffic, police dispatch, and the online route learner.
// Pure simulation data: no DOM, no Math.random (only the injected Rng).

import { Rng } from '../core/rng.js';
import { clamp } from '../core/math2.js';

export const CITY = Object.freeze({
  ROAD: 80,        // full road width (two lanes, one each way)
  BLOCK: 320,      // block width/height
  GW: 14,          // blocks horizontally
  GH: 10,          // blocks vertically
  LANE: 20,        // right-hand lane offset from road centerline
  SPACING: 400,    // ROAD + BLOCK: distance between adjacent intersections
});

// District palettes (neon HSL hue per quadrant). Presentation maps these to colors.
export const DISTRICTS = Object.freeze([
  Object.freeze({ hue: 185, name: 'harbor' }),    // NW cyan
  Object.freeze({ hue: 320, name: 'midtown' }),   // NE magenta
  Object.freeze({ hue: 40, name: 'old town' }),   // SW amber
  Object.freeze({ hue: 135, name: 'east side' }), // SE green
]);

const WORLD_GEN = Object.freeze({
  BLOCK_RNG_XOR: 0x5f3759df,
  PARK_PROB: 0.14,
  PLAZA_CUM_PROB: 0.22,
  SIDEWALK_MARGIN: 18,
  SUBDIVIDE_PROB: 0.55,
  COURTYARD_GAP_PROB: 0.12,
});

/**
 * Deterministic procedural city geometry and road graph.
 */
export class World {
  /**
   * @param {number} seed - 32-bit unsigned world seed.
   */
  constructor(seed) {
    if (typeof seed !== 'number' || !Number.isFinite(seed)) {
      throw new TypeError(`World seed must be a finite number, got ${seed}`);
    }
    this.seed = seed >>> 0;
    this.road = CITY.ROAD;
    this.block = CITY.BLOCK;
    this.gw = CITY.GW;
    this.gh = CITY.GH;
    this.spacing = CITY.SPACING;
    this.w = CITY.GW * CITY.SPACING + CITY.ROAD;
    this.h = CITY.GH * CITY.SPACING + CITY.ROAD;
    this.half = CITY.ROAD / 2;

    this._buildGraph();
    this._buildBlocks();
    this.colliders = [];
    for (const b of this.blocks) {
      for (const r of b.buildings) this.colliders.push(r);
    }
  }

  _buildGraph() {
    const { gw, gh, spacing, half } = this;
    this.nodes = [];
    for (let j = 0; j <= gh; j++) {
      for (let i = 0; i <= gw; i++) {
        this.nodes.push({ x: half + i * spacing, y: half + j * spacing, adj: [] });
      }
    }
    const id = (i, j) => j * (gw + 1) + i;
    this.nodeId = id;
    for (let j = 0; j <= gh; j++) {
      for (let i = 0; i <= gw; i++) {
        const a = id(i, j);
        if (i < gw) {
          const b = id(i + 1, j);
          this.nodes[a].adj.push(b);
          this.nodes[b].adj.push(a);
        }
        if (j < gh) {
          const b = id(i, j + 1);
          this.nodes[a].adj.push(b);
          this.nodes[b].adj.push(a);
        }
      }
    }
  }

  _buildBlocks() {
    const rng = new Rng(this.seed ^ WORLD_GEN.BLOCK_RNG_XOR);
    const { half, spacing, gw, gh } = this;
    this.blocks = [];
    for (let j = 0; j < gh; j++) {
      for (let i = 0; i < gw; i++) {
        const bx = half + i * spacing + CITY.ROAD / 2;
        const by = half + j * spacing + CITY.ROAD / 2;
        const district = (i < gw / 2 ? 0 : 1) + (j < gh / 2 ? 0 : 2);
        const roll = rng.next();
        const type = roll < WORLD_GEN.PARK_PROB
          ? 'park'
          : roll < WORLD_GEN.PLAZA_CUM_PROB
            ? 'plaza'
            : 'buildings';
        const block = {
          x: bx, y: by, w: CITY.BLOCK, h: CITY.BLOCK,
          i, j, district, type,
          buildings: [], trees: [],
          styleSeed: rng.int(0, 0xffffff),
        };
        if (type === 'buildings') this._fillBuildings(rng, block);
        else if (type === 'park') this._fillPark(rng, block);
        this.blocks.push(block);
      }
    }
  }

  _fillBuildings(rng, block) {
    const M = WORLD_GEN.SIDEWALK_MARGIN;
    const inner = { x: block.x + M, y: block.y + M, w: block.w - 2 * M, h: block.h - 2 * M };
    const cols = rng.chance(WORLD_GEN.SUBDIVIDE_PROB) ? 2 : 1;
    const rows = rng.chance(WORLD_GEN.SUBDIVIDE_PROB) ? 2 : 1;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (cols * rows > 1 && rng.chance(WORLD_GEN.COURTYARD_GAP_PROB)) continue;
        const cw = inner.w / cols;
        const ch = inner.h / rows;
        const pad = rng.range(6, 16);
        block.buildings.push({
          x: inner.x + c * cw + pad / 2,
          y: inner.y + r * ch + pad / 2,
          w: cw - pad,
          h: ch - pad,
          tone: rng.range(0.16, 0.5),
          windows: rng.chance(0.7),
          seed: rng.int(0, 0xffff),
        });
      }
    }
  }

  _fillPark(rng, block) {
    const n = rng.int(6, 10);
    for (let k = 0; k < n; k++) {
      block.trees.push({
        x: rng.range(block.x + 26, block.x + block.w - 26),
        y: rng.range(block.y + 26, block.y + block.h - 26),
        r: rng.range(9, 16),
        tone: rng.range(0.2, 0.45),
      });
    }
    if (rng.chance(0.5)) {
      block.pond = { x: block.x + block.w / 2, y: block.y + block.h / 2, r: rng.range(28, 46) };
    }
  }

  /**
   * Returns true when (x, y) sits on drivable asphalt within a road corridor.
   * @param {number} x
   * @param {number} y
   * @returns {boolean}
   */
  isRoad(x, y) {
    const { half, spacing, gw, gh, w, h } = this;
    if (x < 0 || y < 0 || x > w || y > h) return false;
    return this._nearLine(x, gw, spacing, half) || this._nearLine(y, gh, spacing, half);
  }

  _nearLine(v, n, spacing, half) {
    const t = Math.round((v - half) / spacing);
    if (t < 0 || t > n) return false;
    return Math.abs(v - (half + t * spacing)) <= half;
  }

  /**
   * Returns the nearest intersection node index to (x, y).
   * @param {number} x
   * @param {number} y
   * @returns {number}
   */
  nearestNode(x, y) {
    const i = clamp(Math.round((x - this.half) / this.spacing), 0, this.gw);
    const j = clamp(Math.round((y - this.half) / this.spacing), 0, this.gh);
    return this.nodeId(i, j);
  }

  /**
   * Picks a random point along a road edge with right-hand lane offset.
   * @param {Rng} rng
   */
  randomLanePoint(rng) {
    const n1 = rng.int(0, this.nodes.length - 1);
    const adj = this.nodes[n1].adj;
    const n2 = adj[rng.int(0, adj.length - 1)];
    return this.lanePoint(n1, n2, rng.range(0.25, 0.75));
  }

  /**
   * Position along road edge a->b at parameter t in [0, 1], offset to the right-hand lane.
   * @param {number} a - Start node id.
   * @param {number} b - End node id.
   * @param {number} t - Interpolation factor along edge.
   */
  lanePoint(a, b, t) {
    const A = this.nodes[a];
    const B = this.nodes[b];
    const dx = B.x - A.x;
    const dy = B.y - A.y;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const rx = -uy;
    const ry = ux; // right-hand side in screen coordinates (+y down)
    const off = CITY.LANE;
    return {
      x: A.x + dx * t + rx * off,
      y: A.y + dy * t + ry * off,
      ux, uy,
      len,
      a, b,
    };
  }

  /**
   * Returns a structural geometry snapshot used by determinism tests.
   */
  serialize() {
    return {
      seed: this.seed,
      w: this.w,
      h: this.h,
      nodes: this.nodes.map(n => [n.x, n.y]),
      blocks: this.blocks.map(b => ({
        t: b.type,
        x: b.x,
        y: b.y,
        bd: b.buildings.map(r => [Math.round(r.x), Math.round(r.y), Math.round(r.w), Math.round(r.h)]),
      })),
    };
  }
}
