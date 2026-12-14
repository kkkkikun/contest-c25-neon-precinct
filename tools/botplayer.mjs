// botplayer.mjs — scripted "player with habits" used by the benchmark and
// tests. It drives the REAL Car physics through the public controls interface
// (no teleports, no cheats): steer-to-waypoint with lane-centre targets,
// corner braking and stuck recovery — a competent habitual driver.
// A bot's route is a fixed rectangular ring of intersections — a habit the
// police AI can learn across episodes.

import { clamp, angDiff, dist } from '../src/core/math2.js';
import { CITY } from '../src/sim/world.js';

export class WaypointBot {
  constructor(world, waypoints /* array of node ids */) {
    this.world = world;
    this.wps = waypoints;
    this.wpIndex = 0;
    // lane-adjusted waypoint positions: offset each ring corner into the
    // right-hand lane for the direction of travel (clean, repeatable laps)
    this.targets = waypoints.map((id, k) => {
      const prev = world.nodes[waypoints[(k - 1 + waypoints.length) % waypoints.length]];
      const cur = world.nodes[id];
      const dx = cur.x - prev.x, dy = cur.y - prev.y;
      const len = Math.hypot(dx, dy) || 1;
      const rx = -dy / len, ry = dx / len; // right-hand side (screen coords)
      return { x: cur.x + rx * CITY.LANE, y: cur.y + ry * CITY.LANE };
    });
    this.stuckT = 0;
    this.recoverT = 0;
  }

  get target() {
    return this.targets[this.wpIndex];
  }

  // returns the controls object for the current sim state
  controls(game) {
    const p = game.player;
    let wp = this.target;
    let d = dist(p.x, p.y, wp.x, wp.y);
    if (d < 120) {
      this.wpIndex = (this.wpIndex + 1) % this.targets.length;
      wp = this.target;
      d = dist(p.x, p.y, wp.x, wp.y);
    }
    const desired = Math.atan2(wp.y - p.y, wp.x - p.x);
    const dAng = angDiff(p.h, desired);
    const c = { throttle: 0, brake: 0, steer: 0, handbrake: 0 };
    const speed = p.speed;

    if (this.recoverT > 0) {
      // reverse straight out of a wall kiss, then resume
      this.recoverT -= 1 / 60;
      c.brake = 1; c.steer = 0;
      return c;
    }
    if (speed < 25) this.stuckT += 1 / 60; else this.stuckT = 0;
    if (this.stuckT > 1.5) { this.recoverT = 0.9; this.stuckT = 0; }

    c.steer = clamp(dAng * 2.2, -1, 1);
    if (Math.abs(dAng) < 0.8) c.throttle = 1;
    else if (Math.abs(dAng) < 1.9) c.throttle = 0.5;
    else c.throttle = 0.15;
    if (d < 260 && speed > 210) { c.brake = 0.55; c.throttle = 0; } // brake into corners
    if (Math.abs(dAng) > 1.8 && speed > 130) { c.brake = 0.7; c.throttle = 0; }
    if (Math.abs(dAng) > 0.8 && speed > 215) c.handbrake = 1;
    return c;
  }
}

// a rectangular ring of intersections (default 3x2 blocks) — the bot's habit.
// Order starts at the corner just east of the standard spawn, so every leg
// follows a road line (no diagonal block-cutting from the spawn point).
export function habitLoop(world, i0 = 3, j0 = 3, i1 = 6, j1 = 5) {
  const corners = [
    [i0, j1], [i0, j0], [i1, j0], [i1, j1],
  ];
  return corners.map(([i, j]) => world.nodeId(i, j));
}
