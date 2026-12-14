import { test } from 'node:test';
import assert from 'node:assert/strict';
import { World, CITY } from '../src/sim/world.js';

test('world generation is deterministic per seed', () => {
  const a = new World(20261213).serialize();
  const b = new World(20261213).serialize();
  assert.deepEqual(a, b);
});

test('different seeds give different cities', () => {
  const a = new World(1).serialize();
  const b = new World(2).serialize();
  assert.notDeepEqual(a, b);
});

test('road graph is connected (BFS from node 0 reaches all nodes)', () => {
  const w = new World(20261213);
  const seen = new Set([0]);
  const q = [0];
  while (q.length) {
    const n = q.pop();
    for (const m of w.nodes[n].adj) if (!seen.has(m)) { seen.add(m); q.push(m); }
  }
  assert.equal(seen.size, w.nodes.length);
});

test('node adjacency is symmetric and 2..4 neighbours', () => {
  const w = new World(20261213);
  for (let n = 0; n < w.nodes.length; n++) {
    assert.ok(w.nodes[n].adj.length >= 2 && w.nodes[n].adj.length <= 4);
    for (const m of w.nodes[n].adj) assert.ok(w.nodes[m].adj.includes(n));
  }
});

test('buildings stay inside their block with a sidewalk margin', () => {
  const w = new World(20261213);
  for (const b of w.blocks) {
    for (const r of b.buildings) {
      assert.ok(r.x >= b.x && r.y >= b.y, 'building crosses block edge');
      assert.ok(r.x + r.w <= b.x + b.w + 0.001 && r.y + r.h <= b.y + b.h + 0.001);
    }
  }
});

test('parks have no buildings; building blocks have some', () => {
  const w = new World(20261213);
  const parks = w.blocks.filter(b => b.type === 'park');
  const builds = w.blocks.filter(b => b.type === 'buildings');
  assert.ok(parks.length > 3 && builds.length > 30);
  for (const p of parks) assert.equal(p.buildings.length, 0);
  for (const b of builds) assert.ok(b.buildings.length >= 1);
});

test('isRoad(): true at intersection centers, false inside building blocks', () => {
  const w = new World(20261213);
  const n = w.nodes[0];
  assert.equal(w.isRoad(n.x, n.y), true);
  const mid = w.nodes[w.nodeId(2, 2)];
  assert.equal(w.isRoad(mid.x, mid.y), true);
  // center of a 'buildings' block: road centers are at half + i*spacing;
  // block centers at half + i*spacing + ROAD/2 + BLOCK/2 -> inside a block
  const bc = w.blocks.find(b => b.type === 'buildings');
  const cx = bc.x + bc.w / 2, cy = bc.y + bc.h / 2;
  assert.equal(w.isRoad(cx, cy), false);
});

test('lanePoint() offsets to the right-hand side of travel direction', () => {
  const w = new World(20261213);
  const a = w.nodeId(0, 0), b = w.nodeId(1, 0);
  const p = w.lanePoint(a, b, 0.5);
  // heading east (+x), right-hand side is +y in screen coords
  assert.ok(Math.abs(p.y - w.nodes[a].y - CITY.LANE) < 0.001);
  assert.equal(w.nodes[a].adj.includes(b), true);
});

test('nearestNode() maps points back to the closest intersection', () => {
  const w = new World(20261213);
  const n = w.nodes[w.nodeId(3, 4)];
  assert.equal(w.nearestNode(n.x + 90, n.y + 95), w.nodeId(3, 4));
  assert.equal(w.nearestNode(n.x + 260, n.y), w.nodeId(4, 4));
});
