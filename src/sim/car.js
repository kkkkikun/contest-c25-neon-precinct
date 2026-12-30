// car.js — arcade vehicle physics: acceleration, steering, handbrake drift,
// and collision against building rectangles and world bounds. Pure sim, no DOM.
//
// Velocity is decomposed into forward/lateral components each fixed step;
// lateral grip is an exponential damping factor, so pulling the handbrake
// lowers grip and initiates a controlled slide. Fully deterministic.

import { clamp } from '../core/math2.js';

export const CAR_TUNING = Object.freeze({
  RADIUS: 13,
  ACCEL: 300,
  BRAKE: 560,
  REVERSE_ACCEL: 160,
  REVERSE_MAX: 110,
  MAX_SPEED: 350,
  ROLL: 0.45,          // rolling resistance (exp coef/s)
  GRIP: 7.5,           // lateral damping (exp coef/s)
  DRIFT_GRIP: 1.5,     // lateral damping while handbraking
  STEER_RATE: 2.9,     // rad/s at reference speed
  DRIFT_STEER_MULT: 1.25,
  REF_SPEED: 170,      // speed at which steering reaches full rate
  RESTITUTION: 0.3,
  TANGENTIAL_SCRUB: 0.82,
  CRASH_IMPACT_MIN: 60,
  SKID_SPEED: 120,     // lateral speed above which tyres leave marks
  BODY_W: 22,
  BODY_L: 40,
});

/**
 * @typedef {Object} CarControls
 * @property {number} throttle  - [0, 1]
 * @property {number} brake     - [0, 1]
 * @property {number} steer     - [-1, 1]
 * @property {number} handbrake - 0 or 1
 */

/**
 * Arcade 2D vehicle with forward/lateral velocity decomposition.
 */
export class Car {
  /**
   * @param {number} x
   * @param {number} y
   * @param {number} [heading=0] - Radians (0 = +x).
   */
  constructor(x, y, heading = 0) {
    this.x = x;
    this.y = y;
    this.h = heading;
    this.vx = 0;
    this.vy = 0;
    this.vf = 0;        // signed forward speed
    this.vlat = 0;      // signed lateral speed (right positive)
    this.steerVis = 0;  // smoothed steering angle for presentation
    this.w = CAR_TUNING.BODY_W;
    this.l = CAR_TUNING.BODY_L;
    this.alive = true;
  }

  /** @returns {number} Euclidean speed in px/s. */
  get speed() {
    return Math.hypot(this.vx, this.vy);
  }

  /**
   * Advances vehicle physics by dt seconds under the given controls.
   * @param {number} dt - Positive finite timestep in seconds.
   * @param {CarControls} c
   * @param {import('./world.js').World} world
   * @returns {Array<{type: string, impact: number}>}
   */
  step(dt, c, world) {
    if (!(dt > 0) || !Number.isFinite(dt)) {
      throw new RangeError(`Car.step requires finite dt > 0, got ${dt}`);
    }
    const T = CAR_TUNING;
    const fx = Math.cos(this.h);
    const fy = Math.sin(this.h);
    const rx = -fy;
    const ry = fx;

    let vf = this.vx * fx + this.vy * fy;
    let vlat = this.vx * rx + this.vy * ry;

    if (c.throttle > 0) {
      const headroom = clamp(1 - vf / T.MAX_SPEED, 0, 1);
      vf += c.throttle * T.ACCEL * (0.35 + 0.65 * headroom) * dt;
    }
    if (c.brake > 0) {
      if (vf > 1) vf -= c.brake * T.BRAKE * dt;
      else vf -= c.brake * T.REVERSE_ACCEL * dt;
    }
    vf = Math.max(vf, -T.REVERSE_MAX);
    vf *= Math.exp(-T.ROLL * dt);

    const grip = c.handbrake ? T.DRIFT_GRIP : T.GRIP;
    vlat *= Math.exp(-grip * dt);

    // steering scaled by forward speed (flips sign in reverse)
    const sf = clamp(vf / T.REF_SPEED, -1, 1);
    this.h += c.steer * T.STEER_RATE * sf * dt * (c.handbrake ? T.DRIFT_STEER_MULT : 1);
    this.steerVis += (c.steer - this.steerVis) * Math.min(1, dt * 10);

    this.vx = fx * vf + rx * vlat;
    this.vy = fy * vf + ry * vlat;
    this.vf = vf;
    this.vlat = vlat;

    this.x += this.vx * dt;
    this.y += this.vy * dt;

    return this._collide(world);
  }

  _collide(world) {
    const T = CAR_TUNING;
    const events = [];
    const r = T.RADIUS;

    this.x = clamp(this.x, r, world.w - r);
    this.y = clamp(this.y, r, world.h - r);

    for (const b of world.colliders) {
      if (this.x + r < b.x || this.x - r > b.x + b.w || this.y + r < b.y || this.y - r > b.y + b.h) {
        continue;
      }
      const cx = clamp(this.x, b.x, b.x + b.w);
      const cy = clamp(this.y, b.y, b.y + b.h);
      let dx = this.x - cx;
      let dy = this.y - cy;
      let d = Math.hypot(dx, dy);
      if (d === 0) {
        // center penetrated rect: eject along minimum overlap axis
        const l = this.x - b.x;
        const rr = b.x + b.w - this.x;
        const t = this.y - b.y;
        const bb = b.y + b.h - this.y;
        const m = Math.min(l, rr, t, bb);
        if (m === l) { dx = -1; dy = 0; d = 0.0001; }
        else if (m === rr) { dx = 1; dy = 0; d = 0.0001; }
        else if (m === t) { dx = 0; dy = -1; d = 0.0001; }
        else { dx = 0; dy = 1; d = 0.0001; }
      }
      if (d < r) {
        const nx = dx / (d || 1);
        const ny = dy / (d || 1);
        const push = r - d;
        this.x += nx * push;
        this.y += ny * push;
        const vn = this.vx * nx + this.vy * ny;
        if (vn < 0) {
          const impact = -vn;
          this.vx -= (1 + T.RESTITUTION) * vn * nx;
          this.vy -= (1 + T.RESTITUTION) * vn * ny;
          this.vx *= T.TANGENTIAL_SCRUB;
          this.vy *= T.TANGENTIAL_SCRUB;
          if (impact > T.CRASH_IMPACT_MIN) events.push({ type: 'crash', impact });
        }
      }
    }
    return events;
  }

  /**
   * Hard velocity damping applied when striking a police roadblock.
   * @param {number} [factor=0.35]
   */
  impede(factor = 0.35) {
    this.vx *= factor;
    this.vy *= factor;
  }
}
