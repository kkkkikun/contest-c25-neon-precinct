// missions.js — contract jobs: deliveries, fares, and checkpoint runs.
// Pure data + pure update(game, mission, dt); Game owns mission lifecycle.
// Markers sit on road intersections; pickups require a brief low-speed dwell.

import { dist } from '../core/math2.js';

const M = Object.freeze({
  MARKER_R: 46,
  STOP_SPEED: 60,
  DWELL: 0.5,
  PICKUP_BONUS_S: 4,
});

function pickNodeAtDistance(world, rng, x, y, dMin, dMax, avoid) {
  for (let tries = 0; tries < 60; tries++) {
    const id = rng.int(0, world.nodes.length - 1);
    const n = world.nodes[id];
    const d = dist(n.x, n.y, x, y);
    if (d < dMin || d > dMax) continue;
    if (avoid != null && dist(world.nodes[avoid].x, world.nodes[avoid].y, n.x, n.y) < dMin * 0.5) continue;
    return id;
  }
  return rng.int(0, world.nodes.length - 1);
}

/**
 * Generates a deterministic contract mission relative to the player's position.
 * @param {import('./world.js').World} world
 * @param {import('../core/rng.js').Rng} rng
 * @param {{x: number, y: number}} player
 * @param {'delivery'|'fare'|'checkpoint'|null} [kind=null]
 * @param {number} [index=0]
 */
export function makeMission(world, rng, player, kind = null, index = 0) {
  const types = ['delivery', 'fare', 'checkpoint'];
  const chosenKind = kind || types[rng.int(0, rng.next() < 0.45 ? 0 : types.length - 1)];
  const a = pickNodeAtDistance(world, rng, player.x, player.y, 900, 2200, null);
  const A = world.nodes[a];
  const b = pickNodeAtDistance(world, rng, A.x, A.y, 900, 2600, a);
  const B = world.nodes[b];

  const base = { kind: chosenKind, phase: 0, dwell: 0, index, done: false, failed: false, gatesDone: 0 };
  if (chosenKind === 'checkpoint') {
    const c = pickNodeAtDistance(world, rng, B.x, B.y, 700, 1600, a);
    const d = pickNodeAtDistance(world, rng, world.nodes[c].x, world.nodes[c].y, 700, 1600, b);
    base.gates = [a, b, c, d].map(id => ({ ...world.nodes[id] }));
    const total =
      dist(player.x, player.y, A.x, A.y) +
      dist(A.x, A.y, B.x, B.y) +
      dist(B.x, B.y, world.nodes[c].x, world.nodes[c].y) +
      dist(world.nodes[c].x, world.nodes[c].y, world.nodes[d].x, world.nodes[d].y);
    base.timeLimit = total / 205 + 6;
    base.reward = Math.round(120 + total * 0.06);
  } else {
    base.pickup = { ...A };
    base.drop = { ...B };
    const total = dist(player.x, player.y, A.x, A.y) + dist(A.x, A.y, B.x, B.y);
    base.timeLimit = total / 190 + 7;
    base.reward = Math.round(100 + total * 0.075);
  }
  base.timeLeft = base.timeLimit;
  return base;
}

/**
 * Returns the active waypoint target for a mission, or null if completed.
 * @param {object} m
 */
export function missionTarget(m) {
  if (m.kind === 'checkpoint') return m.gates[m.gatesDone] || null;
  return m.phase === 0 ? m.pickup : m.drop;
}

/**
 * Advances mission timers and completion conditions by dt seconds.
 * @param {import('./game.js').Game} game
 * @param {object} m
 * @param {number} dt
 * @returns {string[]}
 */
export function updateMission(game, m, dt) {
  const ev = [];
  const p = game.player;
  m.timeLeft -= dt;
  if (m.timeLeft <= 0) {
    m.failed = true;
    ev.push('mission_fail');
    return ev;
  }
  if (m.kind === 'checkpoint') {
    const g = m.gates[m.gatesDone];
    if (g && dist(p.x, p.y, g.x, g.y) < M.MARKER_R) {
      m.gatesDone++;
      ev.push('gate');
      if (m.gatesDone >= m.gates.length) {
        m.done = true;
        game.cash += m.reward;
        game.stats.missionsDone++;
        ev.push('mission_complete');
      }
    }
    return ev;
  }
  const target = m.phase === 0 ? m.pickup : m.drop;
  const d = dist(p.x, p.y, target.x, target.y);
  if (m.phase === 0) {
    if (d < M.MARKER_R && p.speed < M.STOP_SPEED) m.dwell += dt;
    else m.dwell = 0;
    if (m.dwell >= M.DWELL) {
      m.phase = 1;
      m.dwell = 0;
      m.timeLeft += M.PICKUP_BONUS_S;
      ev.push('pickup');
    }
  } else if (d < M.MARKER_R) {
    m.done = true;
    game.cash += m.reward;
    game.stats.missionsDone++;
    ev.push('mission_complete');
  }
  return ev;
}

export { M as MISSION_TUNING };
