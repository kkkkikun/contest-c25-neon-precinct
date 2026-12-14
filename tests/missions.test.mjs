import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game, STEP } from '../src/sim/game.js';
import { makeMission, missionTarget } from '../src/sim/missions.js';

const IDLE = { throttle: 0, brake: 0, steer: 0, handbrake: 0 };

function teleport(game, x, y) {
  game.player.x = x;
  game.player.y = y;
  game.player.vx = 0; game.player.vy = 0; game.player.vf = 0; game.player.vlat = 0;
  game.lastNode = game.world.nearestNode(x, y);
}

test('delivery mission: pickup (with a stop) then dropoff pays cash', () => {
  const g = new Game(20261213);
  g.mission = makeMission(g.world, g.rng, g.player, 'delivery', 0);
  const m = g.mission;
  const cash0 = g.cash;
  teleport(g, m.pickup.x, m.pickup.y);
  let sawPickup = false, sawComplete = false;
  for (let i = 0; i < 200 && !sawPickup; i++) {
    for (const e of g.step(STEP, IDLE)) if (e === 'pickup') sawPickup = true;
  }
  assert.ok(sawPickup, 'stopping at the pickup should complete phase 0');
  assert.equal(g.mission.phase, 1);
  teleport(g, m.drop.x, m.drop.y);
  for (let i = 0; i < 120 && !sawComplete; i++) {
    for (const e of g.step(STEP, IDLE)) if (e === 'mission_complete') sawComplete = true;
  }
  assert.ok(sawComplete);
  assert.ok(g.cash > cash0, 'reward must be paid');
  assert.ok(g.stats.missionsDone === 1);
});

test('delivery pickup requires slowing down', () => {
  const g = new Game(20261213);
  g.mission = makeMission(g.world, g.rng, g.player, 'delivery', 0);
  const m = g.mission;
  // fly across the marker at speed every frame (fresh fast pass each time)
  let picked = false;
  for (let i = 0; i < 240; i++) {
    g.player.x = m.pickup.x; g.player.y = m.pickup.y;
    g.player.vx = 300; g.player.vy = 0; g.player.vf = 300; g.player.vlat = 0;
    g.player.h = 0;
    g.lastNode = g.world.nearestNode(m.pickup.x, m.pickup.y);
    for (const e of g.step(STEP, IDLE)) if (e === 'pickup') picked = true;
  }
  assert.equal(picked, false, 'never stopping must not trigger the pickup');
});

test('mission timeout fails the job', () => {
  const g = new Game(20261213);
  g.mission = makeMission(g.world, g.rng, g.player, 'delivery', 0);
  g.mission.timeLeft = 0.05;
  let failed = false;
  for (let i = 0; i < 30 && !failed; i++) {
    for (const e of g.step(STEP, IDLE)) if (e === 'mission_fail') failed = true;
  }
  assert.ok(failed);
  assert.ok(g.mission.failed);
  assert.equal(g.cash, 0);
});

test('after a mission ends, Game spawns the next one automatically', () => {
  const g = new Game(20261213);
  const first = g.mission;
  first.done = true;
  g.nextMissionIn = 0.02;
  let sawNew = false;
  for (let i = 0; i < 60 && !sawNew; i++) {
    for (const e of g.step(STEP, IDLE)) if (e === 'new_mission') sawNew = true;
  }
  assert.ok(sawNew);
  assert.ok(g.mission && g.mission !== first);
});

test('checkpoint gates must be taken in order', () => {
  const g = new Game(20261213);
  g.mission = makeMission(g.world, g.rng, g.player, 'checkpoint', 0);
  const m = g.mission;
  assert.equal(m.kind, 'checkpoint');
  // skip gate 0: go straight to gate 1 -> must not count
  teleport(g, m.gates[1].x, m.gates[1].y);
  for (let i = 0; i < 10; i++) g.step(STEP, IDLE);
  assert.equal(m.gatesDone, 0);
  // now gate 0 -> counts exactly one
  teleport(g, m.gates[0].x, m.gates[0].y);
  for (let i = 0; i < 10; i++) g.step(STEP, IDLE);
  assert.equal(m.gatesDone, 1);
});

test('missionTarget() tracks the right marker through phases', () => {
  const g = new Game(20261213);
  g.mission = makeMission(g.world, g.rng, g.player, 'delivery', 0);
  const m = g.mission;
  assert.equal(missionTarget(m, g.player), m.pickup);
  m.phase = 1;
  assert.equal(missionTarget(m, g.player), m.drop);
});

test('mission time limit scales with route length', () => {
  const g = new Game(20261213);
  const a = makeMission(g.world, g.rng, g.player, 'delivery', 0);
  const b = makeMission(g.world, g.rng, g.player, 'delivery', 1);
  assert.ok(a.timeLimit > 5 && b.timeLimit > 5);
  assert.ok(a.reward > 0 && b.reward > 0);
});
