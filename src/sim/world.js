// world.js — procedural neon city, fully deterministic from a seed.
// Grid of blocks separated by two-way roads; intersections are graph nodes
// used by traffic, police dispatch and the route learner.
// Pure data + pure functions: no DOM, no Math.random (only the injected Rng).

import { Rng } from '../core/rng.js';
import { clamp } from '../core/math2.js'; // used by nearestNode

export const CITY = {
  ROAD: 80,        // full road width (two lanes, one each way)
  BLOCK: 320,      // block size
  GW: 14,          // blocks horizontally
  GH: 10,          // blocks vertically
  LANE: 20,        // right-hand lane offset from road centerline
  get SPACING() { return this.ROAD + this.BLOCK; }, // distance between intersections
};

// District palettes (neon hue per quadrant). Values are HSL hues; render maps them.
export const DISTRICTS = [
  { hue: 185, name: 'harbor' },  // NW  cyan
  { hue: 320, name: 'midtown' }, // NE  magenta
  { hue: 40,  name: 'old town' },// SW  amber
  { hue: 135, name: 'east side' },// SE green
];

export class World {
  constructor(seed) {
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
        if (i < gw) { const b = id(i + 1, j); this.nodes[a].adj.push(b); this.nodes[b].adj.push(a); }
        if (j < gh) { const b = id(i, j + 1); this.nodes[a].adj.push(b); this.nodes[b].adj.push(a); }
      }
    }
  }

  _buildBlocks() {
    const rng = new Rng(this.seed ^ 0x5f3759df);
    const { half, spacing, gw, gh } = this;
    this.blocks = [];
    for (let j = 0; j < gh; j++) {
      for (let i = 0; i < gw; i++) {
        const bx = half + i * spacing + CITY.ROAD / 2;
        const by = half + j * spacing + CITY.ROAD / 2;
        const district = (i < gw / 2 ? 0 : 1) + (j < gh / 2 ? 0 : 2);
        const roll = rng.next();
        const type = roll < 0.14 ? 'park' : roll < 0.22 ? 'plaza' : 'buildings';
        const block = { x: bx, y: by, w: CITY.BLOCK, h: CITY.BLOCK, i, j, district, type, buildings: [], trees: [], styleSeed: rng.int(0, 0xffffff) };
        if (type === 'buildings') this._fillBuildings(rng, block);
        else if (type === 'park') this._fillPark(rng, block);
        this.blocks.push(block);
      }
    }
  }

  _fillBuildings(rng, block) {
    const M = 18;             // sidewalk margin inside the block
    const inner = { x: block.x + M, y: block.y + M, w: block.w - 2 * M, h: block.h - 2 * M };
    const cols = rng.chance(0.55) ? 2 : 1;
    const rows = rng.chance(0.55) ? 2 : 1;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (cols * rows > 1 && rng.chance(0.12)) continue; // occasional courtyard gap
        const cw = inner.w / cols, ch = inner.h / rows;
        const pad = rng.range(6, 16);
        const b = {
          x: inner.x + c * cw + pad / 2,
          y: inner.y + r * ch + pad / 2,
          w: cw - pad,
          h: ch - pad,
          tone: rng.range(0.16, 0.5),       // roof lightness
          windows: rng.chance(0.7),
          seed: rng.int(0, 0xffff),
        };
        block.buildings.push(b);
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

  // true when (x,y) sits on drivable asphalt (within a road corridor)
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

  // nearest intersection node id
  nearestNode(x, y) {
    const i = clamp(Math.round((x - this.half) / this.spacing), 0, this.gw);
    const j = clamp(Math.round((y - this.half) / this.spacing), 0, this.gh);
    return this.nodeId(i, j);
  }

  // point on a random road edge with right-lane offset — spawn spots
  randomLanePoint(rng) {
    const n1 = rng.int(0, this.nodes.length - 1);
    const adj = this.nodes[n1].adj;
    const n2 = adj[rng.int(0, adj.length - 1)];
    return this.lanePoint(n1, n2, rng.range(0.25, 0.75));
  }

  // position along edge a->b at parameter t, offset to the right-hand lane
  lanePoint(a, b, t) {
    const A = this.nodes[a], B = this.nodes[b];
    const dx = B.x - A.x, dy = B.y - A.y;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len, uy = dy / len;
    const rx = -uy, ry = ux; // right-hand side in screen coords (y down)
    const off = CITY.LANE;
    return {
      x: A.x + dx * t + rx * off,
      y: A.y + dy * t + ry * off,
      ux, uy,
      len,
      a, b,
    };
  }

  serialize() {
    // structural snapshot used by determinism tests (geometry only)
    return {
      seed: this.seed,
      w: this.w, h: this.h,
      nodes: this.nodes.map(n => [n.x, n.y]),
      blocks: this.blocks.map(b => ({
        t: b.type, x: b.x, y: b.y,
        bd: b.buildings.map(r => [Math.round(r.x), Math.round(r.y), Math.round(r.w), Math.round(r.h)]),
      })),
    };
  }
}
