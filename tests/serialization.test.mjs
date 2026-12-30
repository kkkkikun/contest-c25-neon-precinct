import { test } from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../src/sim/world.js';
import { RouteLearner, LEARNER_CONFIG } from '../src/sim/learner.js';
import { Game, STEP } from '../src/sim/game.js';

test('RouteLearner toJSON / fromJSON round-trip preserves exact state and predictions', () => {
  const world = new World(20261213);
  const a = new RouteLearner(world);
  const ring = [
    world.nodeId(2, 2),
    world.nodeId(3, 2),
    world.nodeId(3, 3),
    world.nodeId(2, 3),
  ];
  for (let lap = 0; lap < 8; lap++) {
    for (let i = 0; i < ring.length; i++) {
      const from = ring[i];
      const to = ring[(i + 1) % ring.length];
      const step = (lap * ring.length + i) * 30;
      a.observePos(world.nodes[from].x, world.nodes[from].y, step);
      a.observeTransition(from, to, step);
    }
  }

  const raw = JSON.stringify(a.toJSON());
  const parsed = JSON.parse(raw);
  assert.equal(parsed.version, LEARNER_CONFIG.SCHEMA_VERSION);

  const b = RouteLearner.fromJSON(world, parsed);
  assert.deepEqual(b.stats(), a.stats());
  assert.equal(b.confidence(), a.confidence());
  for (const id of ring) {
    assert.deepEqual(b.predictNext(id), a.predictNext(id));
    assert.deepEqual(b.predictPath(id, 3), a.predictPath(id, 3));
    assert.equal(b.heatAt(world.nodes[id].x, world.nodes[id].y), a.heatAt(world.nodes[id].x, world.nodes[id].y));
  }
  assert.deepEqual(b.topCells(10), a.topCells(10));
});

test('RouteLearner.fromJSON rejects invalid schema, geometry mismatch, and corrupted weights', () => {
  const world = new World(42);
  const valid = new RouteLearner(world).toJSON();

  assert.throws(() => RouteLearner.fromJSON(world, null), TypeError);
  assert.throws(() => RouteLearner.fromJSON(world, { ...valid, version: 99 }), RangeError);
  assert.throws(() => RouteLearner.fromJSON(world, { ...valid, nNodes: valid.nNodes + 1 }), RangeError);
  assert.throws(() => RouteLearner.fromJSON(world, { ...valid, cells: [[-1, 1, 0]] }), RangeError);
  assert.throws(() => RouteLearner.fromJSON(world, { ...valid, cells: [[0, -5, 0]] }), RangeError);
  assert.throws(() => RouteLearner.fromJSON(world, { ...valid, transitions: [[9999, [[0, 1, 0]]]] }), RangeError);
  assert.throws(() => RouteLearner.fromJSON(world, { ...valid, transitions: [[0, [[1, -2, 0]]]] }), RangeError);
});

test('Game.snapshot() is JSON-serializable and deterministic across identical runs', () => {
  const g1 = new Game(1337, { episode: 2 });
  const g2 = new Game(1337, { episode: 2 });
  const ctrl = { throttle: 1, brake: 0, steer: 0.25, handbrake: 0 };
  for (let i = 0; i < 300; i++) {
    g1.step(STEP, ctrl);
    g2.step(STEP, ctrl);
  }
  const s1 = JSON.stringify(g1.snapshot());
  const s2 = JSON.stringify(g2.snapshot());
  assert.equal(s1, s2);
  const obj = JSON.parse(s1);
  assert.equal(obj.steps, 300);
  assert.equal(obj.seed, 1337);
  assert.equal(obj.episode, 2);
  assert.ok(obj.rngCalls > 0);
});
