import { test } from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../src/sim/world.js';
import { RouteLearner } from '../src/sim/learner.js';
import { Dispatcher } from '../src/ai/dispatcher.js';
import { Rng } from '../src/core/rng.js';

const world = new World(20261213);

// minimal game stub: only what Dispatcher.update touches
function stubGame(playerX, playerY, t) {
  const game = {
    world,
    time: t,
    heat: 2.0,
    state: 'drive',
    rng: new Rng(424242 + t),
    player: { x: playerX, y: playerY },
    police: [],
    policeCap: 6,
    ambushes: [],
    barriers: [],
    spawnPolice(x, y, h, mode, targetNode) {
      this.police.push({ x, y, mode, targetNode });
      return { x, y };
    },
  };
  return game;
}

test('learning dispatcher places ambushes on habituated route nodes', () => {
  const l = new RouteLearner(world);
  // habit: player always goes east along row 5
  const row = 5;
  const from = world.nodeId(2, row);
  const A = world.nodes[from];
  // pre-habituate: transitions east 50 times from every node on the row
  for (let lap = 0; lap < 50; lap++) {
    for (let i = 2; i <= 10; i++) l.observeTransition(world.nodeId(i, row), world.nodeId(i + 1, row), lap * 200);
  }
  const d = new Dispatcher(world, l, { learning: true });
  const g = stubGame(A.x, A.y, 10);
  d.update(g, 1);
  assert.ok(g.ambushes.length === 1, 'one ambush should be placed');
  // the ambush must sit on the predicted eastward chain, not elsewhere
  const ambushNode = g.ambushes[0].node;
  const [i] = [ambushNode % (world.gw + 1), Math.floor(ambushNode / (world.gw + 1))];
  assert.equal(i >= 3 && i <= 6, true, `ambush should be 1..4 nodes east, got i=${i}`);
  assert.equal(Math.floor(ambushNode / (world.gw + 1)), row, 'ambush stays on row 5');
});

function DISPATCH_AHEAD(fromNode, world, l) {
  const path = l.predictPath(fromNode, 3);
  return path.length - 1;
}

test('low-confidence learning chief falls back to neighbour guesses', () => {
  const l = new RouteLearner(world); // empty memory
  const from = world.nodeId(2, 5);
  const A = world.nodes[from];
  const d = new Dispatcher(world, l, { learning: true });
  let placed = 0;
  for (let t = 0; t < 30; t++) {
    const g = stubGame(A.x, A.y, t * 20);
    d.update(g, 1);
    if (g.ambushes.length) {
      placed++;
      const j = Math.floor(g.ambushes[0].node / (world.gw + 1));
      assert.ok(Math.abs(j - 5) <= 1, 'fallback guesses must be near the player');
    }
  }
  assert.ok(placed > 0, 'chief should still try');
});

test('static (non-learning) chief ignores habit data', () => {
  const l = new RouteLearner(world);
  const row = 5;
  for (let lap = 0; lap < 50; lap++) {
    for (let i = 2; i <= 10; i++) l.observeTransition(world.nodeId(i, row), world.nodeId(i + 1, row), lap * 200);
  }
  const d = new Dispatcher(world, l, { learning: false });
  const A = world.nodes[world.nodeId(2, row)];
  const picks = new Set();
  for (let t = 0; t < 60; t++) {
    const g = stubGame(A.x, A.y, t * 20);
    d.update(g, 1);
    for (const a of g.ambushes) picks.add(a.node);
  }
  // static chief scatters over the radius-4 disc, not the eastward chain
  assert.ok(picks.size > 8, `static chief should spread out, got ${picks.size} distinct nodes`);
});

test('dispatcher never places an ambush inside the no-setup radius', () => {
  const l = new RouteLearner(world);
  const d = new Dispatcher(world, l, { learning: true });
  const A = world.nodes[world.nodeId(7, 5)];
  let placed = 0;
  for (let t = 0; t < 40; t++) {
    const g = stubGame(A.x + 10, A.y + 10, t * 20);
    d.update(g, 1);
    for (const a of g.ambushes) {
      placed++;
      const dNode = Math.hypot(a.x - g.player.x, a.y - g.player.y);
      assert.ok(dNode >= 220, `ambush too close: ${dNode}`);
    }
  }
  // close-range player on row with no data => mostly skipped placements
  assert.ok(placed <= 40);
});
