// traffic.js — ambient traffic vehicles (right-hand lane graph followers)
// and pedestrians (sidewalk loop walkers who dodge fast cars).
// Pure sim: randomness flows strictly through the seeded Rng from Game.

import { dist } from '../core/math2.js';
import { CITY } from './world.js';
import { CAR_TUNING } from './car.js';

const TRAFFIC = Object.freeze({
  COUNT: 26,
  CRUISE_MIN: 95,
  CRUISE_MAX: 150,
  ACCEL: 90,
  BRAKE: 260,
  GAP: 62,
  PLAYER_BRAKE_D: 95,
  RADIUS: 12,
});

/**
 * Ambient civilian car following directed road edges in the right-hand lane.
 */
export class TrafficCar {
  /**
   * @param {import('./world.js').World} world
   * @param {import('../core/rng.js').Rng} rng
   * @param {number} fromNode
   * @param {number} toNode
   */
  constructor(world, rng, fromNode, toNode) {
    this.world = world;
    this.from = fromNode;
    this.to = toNode;
    this.s = rng.range(30, CITY.SPACING - 60);
    this.cruise = rng.range(TRAFFIC.CRUISE_MIN, TRAFFIC.CRUISE_MAX);
    this.speed = this.cruise * rng.range(0.7, 1);
    this.yieldT = 0;
    this.hue = rng.int(0, 359);
    this.x = 0;
    this.y = 0;
    this.ux = 1;
    this.uy = 0;
    this.h = 0;
    this._place();
  }

  _place() {
    const p = this.world.lanePoint(this.from, this.to, this.s / CITY.SPACING);
    this.x = p.x;
    this.y = p.y;
    this.ux = p.ux;
    this.uy = p.uy;
    this.h = Math.atan2(this.uy, this.ux);
  }

  /**
   * Advances traffic car by dt seconds; returns 'traffic_hit' on player contact.
   * @param {number} dt
   * @param {import('./game.js').Game} game
   * @returns {string|null}
   */
  step(dt, game) {
    const w = this.world;
    const edgeLen = CITY.SPACING;
    let limit = this.cruise;
    for (const o of game.traffic) {
      if (o === this || o.from !== this.from || o.to !== this.to) continue;
      if (o.s > this.s && o.s - this.s < TRAFFIC.GAP) {
        limit = Math.min(limit, Math.max(0, o.speed - 8));
      }
    }
    const pdx = game.player.x - this.x;
    const pdy = game.player.y - this.y;
    const ahead = pdx * this.ux + pdy * this.uy;
    const side = Math.abs(pdx * -this.uy + pdy * this.ux);
    if (ahead > 0 && ahead < TRAFFIC.PLAYER_BRAKE_D && side < 26) limit = 0;
    if (this.yieldT > 0) {
      this.yieldT -= dt;
      limit = 0;
    }

    if (this.speed < limit) this.speed = Math.min(limit, this.speed + TRAFFIC.ACCEL * dt);
    else this.speed = Math.max(limit, this.speed - TRAFFIC.BRAKE * dt);

    this.s += this.speed * dt;
    if (this.s >= edgeLen) {
      const arr = this.to;
      const opts = w.nodes[arr].adj.filter(n => n !== this.from);
      const pool = opts.length ? opts : w.nodes[arr].adj;
      const nxt = pool[game.rng.int(0, pool.length - 1)];
      this.from = arr;
      this.to = nxt;
      this.s -= edgeLen;
      if (game.rng.chance(0.22)) this.yieldT = game.rng.range(0.3, 0.9);
    }
    this._place();

    const d = dist(this.x, this.y, game.player.x, game.player.y);
    if (d < TRAFFIC.RADIUS + CAR_TUNING.RADIUS) {
      const nx = (this.x - game.player.x) / (d || 1);
      const ny = (this.y - game.player.y) / (d || 1);
      this.x += nx * 6;
      this.y += ny * 6;
      this.speed = Math.min(this.speed, 40);
      return 'traffic_hit';
    }
    return null;
  }
}

const PED = Object.freeze({
  SPEED: 24,
  RADIUS: 5,
  INSET: 14,
});

/**
 * Sidewalk pedestrian looping around a single city block perimeter.
 */
export class Pedestrian {
  /**
   * @param {import('./world.js').World} world
   * @param {import('../core/rng.js').Rng} rng
   * @param {object} block
   */
  constructor(world, rng, block) {
    this.world = world;
    this.block = block;
    const inset = PED.INSET;
    this.path = [
      { x: block.x + inset, y: block.y + inset },
      { x: block.x + block.w - inset, y: block.y + inset },
      { x: block.x + block.w - inset, y: block.y + block.h - inset },
      { x: block.x + inset, y: block.y + block.h - inset },
    ];
    this.seg = rng.int(0, 3);
    this.t = rng.range(0.1, 0.9);
    this.dir = rng.chance(0.5) ? 1 : -1;
    this.speed = PED.SPEED * rng.range(0.8, 1.25);
    this.tone = rng.range(0.3, 0.8);
    this.dodge = 0;
    this.x = 0;
    this.y = 0;
    this.h = 0;
    this._place();
  }

  _place() {
    const p = this.path;
    const a = p[this.seg];
    const b = p[(this.seg + 1) % 4];
    this.x = a.x + (b.x - a.x) * this.t;
    this.y = a.y + (b.y - a.y) * this.t;
    this.h = Math.atan2(b.y - a.y, b.x - a.x) * this.dir;
  }

  /**
   * Advances pedestrian by dt seconds; returns 'ped_hit' on high-speed impact.
   * @param {number} dt
   * @param {import('./game.js').Game} game
   * @returns {string|null}
   */
  step(dt, game) {
    const d = dist(this.x, this.y, game.player.x, game.player.y);
    if (d < 46 && game.player.speed > 150) this.dodge = 0.8;
    if (this.dodge > 0) this.dodge -= dt;

    const a = this.path[this.seg];
    const b = this.path[(this.seg + 1) % 4];
    const edgeLen = Math.hypot(b.x - a.x, b.y - a.y);
    this.t += (this.dir * (this.dodge > 0 ? this.speed * 2.4 : this.speed) * dt) / edgeLen;
    while (this.t > 1) { this.t -= 1; this.seg = (this.seg + this.dir + 4) % 4; }
    while (this.t < 0) { this.t += 1; this.seg = (this.seg + this.dir + 4) % 4; }
    this._place();

    if (d < PED.RADIUS + 12 && game.player.speed > 90) {
      this.dodge = 1.2;
      return 'ped_hit';
    }
    return null;
  }
}

/**
 * Spawns deterministic ambient traffic cars across the road graph.
 */
export function spawnTraffic(world, rng, count = TRAFFIC.COUNT) {
  const cars = [];
  for (let k = 0; k < count; k++) {
    const a = rng.int(0, world.nodes.length - 1);
    const adj = world.nodes[a].adj;
    const b = adj[rng.int(0, adj.length - 1)];
    cars.push(new TrafficCar(world, rng, a, b));
  }
  return cars;
}

/**
 * Spawns deterministic sidewalk pedestrians across city blocks.
 */
export function spawnPedestrians(world, rng, perBlockChance = 0.35) {
  const peds = [];
  for (const b of world.blocks) {
    if (rng.chance(perBlockChance)) peds.push(new Pedestrian(world, rng, b));
  }
  return peds;
}

export { TRAFFIC, PED };
