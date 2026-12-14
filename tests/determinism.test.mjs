import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game, STEP } from '../src/sim/game.js';
import { Rng } from '../src/core/rng.js';

// a fixed scripted driving "session": varied throttle/steer/handbrake,
// generated once by an out-of-band Rng so both runs get the same inputs
function scriptInputs(nSteps, seed) {
  const r = new Rng(seed);
  const inputs = [];
  for (let i = 0; i < nSteps; i++) {
    inputs.push({
      throttle: r.chance(0.75) ? 1 : 0,
      brake: r.chance(0.08) ? 1 : 0,
      steer: r.range(-1, 1),
      handbrake: r.chance(0.05) ? 1 : 0,
    });
  }
  return inputs;
}

function snapshot(g) {
  const q = (v) => Math.round(v * 1000) / 1000;
  return JSON.stringify({
    p: [q(g.player.x), q(g.player.y), q(g.player.vx), q(g.player.vy), q(g.player.h)],
    heat: q(g.heat), cash: g.cash, state: g.state,
    police: g.police.map(pc => [q(pc.x), q(pc.y), q(pc.h), pc.mode]),
    traffic: g.traffic.map(t => [q(t.x), q(t.y), q(t.speed)]),
    mission: [g.mission.kind, g.mission.phase, q(g.mission.timeLeft), g.mission.done],
    learner: g.learner.stats(),
    ambushHits: g.ambushes.filter(a => a.hit).length,
  });
}

const N = 1800; // 30 s of sim time

test('identical seed + identical inputs replay bit-identically', () => {
  const inputs = scriptInputs(N, 777);
  const a = new Game(20261213);
  const b = new Game(20261213);
  for (let i = 0; i < N; i++) {
    a.step(STEP, inputs[i]);
    b.step(STEP, inputs[i]);
  }
  assert.equal(snapshot(a), snapshot(b));
});

test('different seeds produce different outcomes', () => {
  const inputs = scriptInputs(N, 777);
  const a = new Game(20261213);
  const b = new Game(555777);
  for (let i = 0; i < N; i++) {
    a.step(STEP, inputs[i]);
    b.step(STEP, inputs[i]);
  }
  assert.notEqual(snapshot(a), snapshot(b));
});

test('different inputs produce different outcomes', () => {
  const inputs = scriptInputs(N, 777);
  const inputs2 = scriptInputs(N, 888);
  const a = new Game(20261213);
  const b = new Game(20261213);
  for (let i = 0; i < N; i++) {
    a.step(STEP, inputs[i]);
    b.step(STEP, inputs2[i]);
  }
  assert.notEqual(snapshot(a), snapshot(b));
});

test('learner memory carries over to a fresh episode (the AI remembers)', async () => {
  const { WaypointBot, habitLoop } = await import('../tools/botplayer.mjs');
  const first = new Game(20261213);
  const bot = new WaypointBot(first.world, habitLoop(first.world));
  for (let i = 0; i < 3600; i++) first.step(STEP, bot.controls(first)); // 60 s of laps
  const carried = first.learner.stats().transitions;
  assert.ok(carried > 20, `expected habit data, got ${carried}`);

  const second = new Game(20261213, { episode: 1, learner: first.learner });
  assert.equal(second.learner, first.learner);
  assert.equal(second.learner.stats().transitions, carried);
  // and the chief already knows the player: confidence carries too
  assert.ok(second.learner.confidence() > 0.1);
});
