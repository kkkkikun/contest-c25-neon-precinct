import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RouteLearner } from '../src/sim/learner.js';
import { World } from '../src/sim/world.js';

const world = new World(20261213);

test('observePos accumulates cell counts', () => {
  const l = new RouteLearner(world);
  for (let i = 0; i < 10; i++) l.observePos(1000, 1000, i);
  assert.ok(l.heatAt(1000, 1000) > 0.99);
  assert.equal(l.totalCellObs, 10);
});

test('heatAt is normalized against the running max', () => {
  const l = new RouteLearner(world);
  for (let i = 0; i < 5; i++) l.observePos(500, 500, i);
  for (let i = 0; i < 20; i++) l.observePos(1000, 1000, i);
  assert.ok(l.heatAt(1000, 1000) > l.heatAt(500, 500));
  assert.ok(l.heatAt(1000, 1000) <= 1);
});

test('empty learner reports zero confidence and zero heat', () => {
  const l = new RouteLearner(world);
  assert.equal(l.confidence(), 0);
  assert.equal(l.heatAt(0, 0), 0);
});

test('predictNext() with no data falls back to uniform over neighbours', () => {
  const l = new RouteLearner(world);
  const n0 = world.nodes[0];
  const preds = l.predictNext(0);
  assert.equal(preds.length, n0.adj.length);
  for (const p of preds) assert.ok(Math.abs(p.p - 1 / n0.adj.length) < 1e-9);
});

test('transitions concentrate: argmax prediction matches the habit', () => {
  const l = new RouteLearner(world);
  // habit: from node A always turn to node B (first neighbour)
  const A = world.nodeId(3, 3);
  const B = world.nodes[A].adj[0];
  for (let lap = 0; lap < 30; lap++) l.observeTransition(A, B, lap * 100);
  const preds = l.predictNext(A);
  assert.equal(preds[0].node, B);
  assert.ok(preds[0].p > 0.9);
});

test('recent habit wins after decay (half-life behaviour)', () => {
  const l = new RouteLearner(world);
  const A = world.nodeId(3, 3);
  const B = world.nodes[A].adj[0], C = world.nodes[A].adj[1];
  // old habit: mostly C long ago; new habit: B recently
  for (let k = 0; k < 60; k++) l.observeTransition(A, C, k * 60);
  for (let k = 0; k < 60; k++) l.observeTransition(A, B, 30000 + k * 60);
  const preds = l.predictNext(A);
  assert.equal(preds[0].node, B, 'recent habit should dominate after decay');
});

test('confidence grows with observations and saturates below 1', () => {
  const l = new RouteLearner(world);
  const A = world.nodeId(3, 3);
  const B = world.nodes[A].adj[0];
  const c0 = l.confidence();
  for (let k = 0; k < 30; k++) l.observeTransition(A, B, k);
  const c1 = l.confidence();
  for (let k = 0; k < 400; k++) l.observeTransition(A, B, 100 + k);
  const c2 = l.confidence();
  assert.ok(c1 > c0, 'confidence should rise');
  assert.ok(c2 > c1, 'confidence should keep rising');
  assert.ok(c2 <= 1 && c1 <= 1);
});

test('predictPath() chains forward and includes the origin', () => {
  const l = new RouteLearner(world);
  const A = world.nodeId(5, 5);
  const path = l.predictPath(A, 3);
  assert.equal(path[0].node, A);
  assert.ok(path.length >= 2 && path.length <= 4);
  for (let i = 1; i < path.length; i++) {
    assert.ok(world.nodes[path[i - 1].node].adj.includes(path[i].node), 'path must follow road edges');
  }
});

test('topCells() returns hottest cells first', () => {
  const l = new RouteLearner(world);
  for (let i = 0; i < 8; i++) l.observePos(200, 200, i);
  for (let i = 0; i < 50; i++) l.observePos(3000, 2000, i);
  for (let i = 0; i < 20; i++) l.observePos(4400, 1200, i);
  const top = l.topCells(3);
  assert.equal(top.length, 3);
  assert.ok(top[0].v >= top[1].v && top[1].v >= top[2].v);
  const hottest = l.cell[Math.floor(2000 / 160) * l.cw + Math.floor(3000 / 160)];
  assert.equal(top[0].v, hottest / l.runningMaxCell);
});

test('stats() reports the numbers the HUD shows', () => {
  const l = new RouteLearner(world);
  l.observePos(100, 100, 1);
  l.observeTransition(0, world.nodes[0].adj[0], 2);
  const s = l.stats();
  assert.equal(s.transitions, 1);
  assert.equal(s.cellObservations, 1);
  assert.equal(s.activeRows, 1);
  assert.ok(s.confidence >= 0 && s.confidence <= 1);
});
