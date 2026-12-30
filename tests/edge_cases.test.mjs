import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Rng } from '../src/core/rng.js';
import { World, CITY, DISTRICTS } from '../src/sim/world.js';
import { Car, CAR_TUNING } from '../src/sim/car.js';
import { RouteLearner, LEARNER_CONFIG } from '../src/sim/learner.js';
import { DISPATCH_TUNING } from '../src/ai/dispatcher.js';
import { POLICE_TUNING } from '../src/sim/police.js';
import { Game, STEP, HEAT, TRAFFIC, PED } from '../src/sim/game.js';

test('tuning tables are frozen against accidental mutation', () => {
  for (const cfg of [CITY, DISTRICTS, CAR_TUNING, LEARNER_CONFIG, DISPATCH_TUNING, POLICE_TUNING, HEAT, TRAFFIC, PED]) {
    assert.ok(Object.isFrozen(cfg), 'config object must be frozen');
  }
});

test('defensive input validation rejects NaN/non-positive dt and out-of-range node ids', () => {
  assert.throws(() => new Rng(Number.NaN), TypeError);
  assert.throws(() => new Rng(1).pick([]), RangeError);
  assert.throws(() => new World(Number.POSITIVE_INFINITY), TypeError);
  assert.throws(() => new Game(Number.NaN), TypeError);

  const world = new World(7);
  const car = new Car(100, 100, 0);
  const zero = { throttle: 0, brake: 0, steer: 0, handbrake: 0 };
  assert.throws(() => car.step(0, zero, world), RangeError);
  assert.throws(() => car.step(-0.016, zero, world), RangeError);
  assert.throws(() => car.step(Number.NaN, zero, world), RangeError);

  const game = new Game(7);
  assert.throws(() => game.step(0, zero), RangeError);
  assert.throws(() => game.step(Number.NaN, zero), RangeError);

  const learner = new RouteLearner(world);
  assert.throws(() => learner.observeTransition(-1, 0, 1), RangeError);
  assert.throws(() => learner.observeTransition(0, world.nodes.length, 1), RangeError);
  assert.throws(() => learner.predictNext(-1), RangeError);
  assert.throws(() => learner.predictPath(world.nodes.length, 3), RangeError);
});

test('car stays strictly inside world bounds even under extreme corner thrust', () => {
  const world = new World(101);
  const car = new Car(CAR_TUNING.RADIUS, CAR_TUNING.RADIUS, Math.PI * 1.25);
  car.vx = -500;
  car.vy = -500;
  for (let i = 0; i < 60; i++) {
    car.step(STEP, { throttle: 1, brake: 0, steer: 0, handbrake: 0 }, world);
    assert.ok(car.x >= CAR_TUNING.RADIUS && car.x <= world.w - CAR_TUNING.RADIUS);
    assert.ok(car.y >= CAR_TUNING.RADIUS && car.y <= world.h - CAR_TUNING.RADIUS);
  }
});

test('car center-penetration ejection pushes car cleanly outside building rect', () => {
  const world = new World(2026);
  const b = world.colliders[0];
  assert.ok(b, 'world must contain at least one building collider');
  const car = new Car(b.x + b.w / 2, b.y + b.h / 2, 0);
  car.step(STEP, { throttle: 0, brake: 0, steer: 0, handbrake: 0 }, world);
  const inside =
    car.x > b.x && car.x < b.x + b.w &&
    car.y > b.y && car.y < b.y + b.h;
  assert.equal(inside, false, 'car must be ejected from building interior');
});

test('RouteLearner confidence is bounded in [0, 1] and increases with consistent habits', () => {
  const world = new World(99);
  const learner = new RouteLearner(world);
  assert.equal(learner.confidence(), 0);

  const a = world.nodeId(3, 3);
  const b = world.nodeId(4, 3);
  let prev = 0;
  for (let i = 1; i <= 40; i++) {
    learner.observeTransition(a, b, i * 60);
    const c = learner.confidence();
    assert.ok(c >= 0 && c <= 1, `confidence out of bounds: ${c}`);
    assert.ok(c >= prev, `confidence should be monotonic under repeated habit: ${c} < ${prev}`);
    prev = c;
  }
  assert.ok(prev > 0.45, `expected strong confidence after 40 consistent transitions, got ${prev}`);
});
