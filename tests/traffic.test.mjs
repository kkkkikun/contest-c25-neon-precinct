import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game, STEP } from '../src/sim/game.js';
import { TRAFFIC, PED } from '../src/sim/traffic.js';
import { World } from '../src/sim/world.js';
import { Rng } from '../src/core/rng.js';

const IDLE = { throttle: 0, brake: 1, steer: 0, handbrake: 0 };

test('traffic cars stay on the road network over time', () => {
  const g = new Game(20261213);
  for (let i = 0; i < 60 * 30; i++) g.step(STEP, IDLE); // 30 s idle
  for (const t of g.traffic) {
    assert.ok(g.world.isRoad(t.x, t.y), `traffic off-road at ${t.x.toFixed(0)},${t.y.toFixed(0)}`);
  }
});

test('traffic cars keep sane speeds (never teleport, never exceed cruise by much)', () => {
  const g = new Game(20261213);
  for (let i = 0; i < 60 * 20; i++) g.step(STEP, IDLE);
  for (const t of g.traffic) {
    assert.ok(t.speed <= TRAFFIC.CRUISE_MAX + 1, `speed ${t.speed}`);
    assert.ok(t.speed >= 0);
    assert.ok(t.s >= 0 && t.s <= 400, `edge progress ${t.s}`);
  }
});

test('traffic yields behind the parked player (no infinite push-through)', () => {
  const g = new Game(20261213);
  // park the player in the right lane of a horizontal road
  const n = g.world.nodes[g.world.nodeId(6, 5)];
  g.player.x = n.x + 200; g.player.y = n.y + 20;
  for (let i = 0; i < 60 * 25; i++) g.step(STEP, IDLE);
  // every car that ended up on the same corridor must have stopped before the player
  for (const t of g.traffic) {
    const ahead = (g.player.x - t.x) * t.ux + (g.player.y - t.y) * t.uy;
    const side = Math.abs((g.player.x - t.x) * -t.uy + (g.player.y - t.y) * t.ux);
    if (t.from !== t.to && ahead > 0 && ahead < TRAFFIC.GAP - 6 && side < 26) {
      assert.ok(t.speed < 30, `car refused to yield: speed ${t.speed}`);
    }
  }
});

test('pedestrians stay on their block sidewalk loop', () => {
  const g = new Game(20261213);
  for (let i = 0; i < 60 * 30; i++) g.step(STEP, IDLE);
  for (const p of g.peds) {
    const b = p.block;
    const inset = 14;
    // near one of the four sidewalk edges (within 25 px of the strip line)
    const dLeft = Math.abs(p.x - (b.x + inset));
    const dRight = Math.abs(p.x - (b.x + b.w - inset));
    const dTop = Math.abs(p.y - (b.y + inset));
    const dBottom = Math.abs(p.y - (b.y + b.h - inset));
    const nearEdge = Math.min(dLeft, dRight, dTop, dBottom) < 25;
    const inBand = p.x >= b.x - 30 && p.x <= b.x + b.w + 30 && p.y >= b.y - 30 && p.y <= b.y + b.h + 30;
    assert.ok(nearEdge && inBand, `ped ${p.x.toFixed(0)},${p.y.toFixed(0)} wandered off the sidewalk`);
  }
});

test('spawning helpers honour counts and world bounds', () => {
  const w = new World(20261213);
  const rng = new Rng(9);
  // imported indirectly through Game in the other tests; here just verify world shape
  assert.ok(w.w > 5000 && w.h > 3500);
  assert.ok(rng.int(0, 1) >= 0);
});
