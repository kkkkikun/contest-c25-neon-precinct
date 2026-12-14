// traffic.js — ambient traffic cars (drive the road graph, right-hand lane)
// and pedestrians (walk sidewalk loops around blocks, dodge reckless cars).
// Pure sim; randomness only through the seeded Rng handed in by Game.

import { dist } from '../core/math2.js';
import { CITY } from './world.js';

const TRAFFIC = {
  COUNT: 26,
  CRUISE_MIN: 95,
  CRUISE_MAX: 150,
  ACCEL: 90,
  BRAKE: 260,
  GAP: 62,          // keep this far from the car ahead
  PLAYER_BRAKE_D: 95,
  RADIUS: 12,
};

export class TrafficCar {
  constructor(world, rng, fromNode, toNode) {
    this.world = world;
    this.from = fromNode; this.to = toNode;
    this.s = rng.range(30, CITY.SPACING - 60); // distance along edge
    this.cruise = rng.range(TRAFFIC.CRUISE_MIN, TRAFFIC.CRUISE_MAX);
    this.speed = this.cruise * rng.range(0.7, 1);
    this.yieldT = 0;
    this.hue = rng.int(0, 359);
    this.x = 0; this.y = 0; this.ux = 1; this.uy = 0;
    this._place();
  }

  _place() {
    const p = this.world.lanePoint(this.from, this.to, this.s / CITY.SPACING);
    this.x = p.x; this.y = p.y; this.ux = p.ux; this.uy = p.uy;
    this.h = Math.atan2(this.uy, this.ux);
  }

  step(dt, game) {
    const w = this.world;
    const edgeLen = CITY.SPACING;
    // slow for the vehicle ahead on the same edge
    let limit = this.cruise;
    for (const o of game.traffic) {
      if (o === this || o.from !== this.from || o.to !== this.to) continue;
      if (o.s > this.s && o.s - this.s < TRAFFIC.GAP) limit = Math.min(limit, Math.max(0, o.speed - 8));
    }
    // slow / brake for the player when directly ahead
    const pdx = game.player.x - this.x, pdy = game.player.y - this.y;
    const ahead = pdx * this.ux + pdy * this.uy;
    const side = Math.abs(pdx * -this.uy + pdy * this.ux);
    if (ahead > 0 && ahead < TRAFFIC.PLAYER_BRAKE_D && side < 26) limit = 0;
    // yield a moment at some intersections
    if (this.yieldT > 0) { this.yieldT -= dt; limit = 0; }

    if (this.speed < limit) this.speed = Math.min(limit, this.speed + TRAFFIC.ACCEL * dt);
    else this.speed = Math.max(limit, this.speed - TRAFFIC.BRAKE * dt);

    this.s += this.speed * dt;
    if (this.s >= edgeLen) {
      const arr = this.to;
      const opts = w.nodes[arr].adj.filter(n => n !== this.from);
      const pool = opts.length ? opts : w.nodes[arr].adj;
      const nxt = pool[game.rng.int(0, pool.length - 1)];
      this.from = arr; this.to = nxt;
      this.s -= edgeLen;
      if (game.rng.chance(0.22)) this.yieldT = game.rng.range(0.3, 0.9);
    }
    this._place();

    // contact with player: shove + event (the player is the reckless one)
    const d = dist(this.x, this.y, game.player.x, game.player.y);
    if (d < TRAFFIC.RADIUS + 13) {
      const nx = (this.x - game.player.x) / (d || 1), ny = (this.y - game.player.y) / (d || 1);
      this.x += nx * 6; this.y += ny * 6;
      this.speed = Math.min(this.speed, 40);
      return 'traffic_hit';
    }
    return null;
  }
}

const PED = {
  SPEED: 24,
  RADIUS: 5,
  INSET: 14,   // sidewalk inset from block edge
};

export class Pedestrian {
  constructor(world, rng, block) {
    this.world = world; this.block = block;
    const inset = PED.INSET;
    this.path = [
      { x: block.x + inset, y: block.y + inset },
      { x: block.x + block.w - inset, y: block.y + inset },
      { x: block.x + block.w - inset, y: block.y + block.h - inset },
      { x: block.x + inset, y: block.y + block.h - inset },
    ];
    this.seg = rng.int(0, 3);
    this.t = rng.range(0.1, 0.9);
    this.dir = rng.chance(0.5) ? 1 : -1; // walk direction around the loop
    this.speed = PED.SPEED * rng.range(0.8, 1.25);
    this.tone = rng.range(0.3, 0.8);
    this.dodge = 0;
    this._place();
  }

  _perim() {
    const p = this.path;
    return 2 * ((p[1].x - p[0].x) + (p[2].y - p[1].y));
  }

  _place() {
    const p = this.path;
    const a = p[this.seg], b = p[(this.seg + 1) % 4];
    this.x = a.x + (b.x - a.x) * this.t;
    this.y = a.y + (b.y - a.y) * this.t;
    this.h = Math.atan2(b.y - a.y, b.x - a.x) * this.dir;
  }

  step(dt, game) {
    // dodge if a fast car is close
    const d = dist(this.x, this.y, game.player.x, game.player.y);
    if (d < 46 && game.player.speed > 150) this.dodge = 0.8;
    if (this.dodge > 0) this.dodge -= dt;

    const edgeLen = Math.hypot(this.path[(this.seg + 1) % 4].x - this.path[this.seg].x, this.path[(this.seg + 1) % 4].y - this.path[this.seg].y);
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

export function spawnPedestrians(world, rng, perBlockChance = 0.35) {
  const peds = [];
  for (const b of world.blocks) {
    if (rng.chance(perBlockChance)) peds.push(new Pedestrian(world, rng, b));
  }
  return peds;
}

export { TRAFFIC, PED };
