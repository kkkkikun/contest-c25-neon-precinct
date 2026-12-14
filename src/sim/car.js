// car.js — arcade vehicle physics: acceleration, steering, handbrake drift,
// collision against building rects and world bounds. Pure sim, no DOM.
//
// The velocity vector is decomposed into forward/lateral components each step;
// lateral grip is an exponential damping factor, so pulling the handbrake
// (drift) simply lowers grip and the car slides. Deterministic: no randomness.

import { clamp } from '../core/math2.js';
import { CITY } from './world.js';

export const CAR_TUNING = {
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
  REF_SPEED: 170,      // speed at which steering reaches full rate
  RESTITUTION: 0.3,
  SKID_SPEED: 120,     // lateral speed above which we leave marks
};

export class Car {
  constructor(x, y, heading = 0) {
    this.x = x; this.y = y;
    this.h = heading;          // heading, radians (0 = +x)
    this.vx = 0; this.vy = 0;  // world velocity
    this.vf = 0;               // forward speed (signed)
    this.vlat = 0;             // lateral speed (right positive)
    this.steerVis = 0;         // smoothed steering for rendering
    this.w = 22; this.l = 40;  // body size for rendering
    this.alive = true;
  }

  get speed() { return Math.hypot(this.vx, this.vy); }

  // controls: {throttle:0..1, brake:0..1, steer:-1..1, handbrake:0/1}
  step(dt, c, world) {
    const T = CAR_TUNING;
    const fx = Math.cos(this.h), fy = Math.sin(this.h);
    const rx = -fy, ry = fx;

    // engine / brakes act along heading
    let vf = this.vx * fx + this.vy * fy;
    let vlat = this.vx * rx + this.vy * ry;

    if (c.throttle > 0) {
      const cap = T.MAX_SPEED;
      const headroom = clamp(1 - vf / cap, 0, 1);
      vf += c.throttle * T.ACCEL * (0.35 + 0.65 * headroom) * dt;
    }
    if (c.brake > 0) {
      if (vf > 1) vf -= c.brake * T.BRAKE * dt;
      else vf -= c.brake * T.REVERSE_ACCEL * dt; // reverse
    }
    vf = Math.max(vf, -T.REVERSE_MAX);
    vf *= Math.exp(-T.ROLL * dt);

    const grip = c.handbrake ? T.DRIFT_GRIP : T.GRIP;
    vlat *= Math.exp(-grip * dt);

    // steering scaled by speed (sign flips in reverse like a real car)
    const sf = clamp(vf / T.REF_SPEED, -1, 1);
    this.h += c.steer * T.STEER_RATE * sf * dt * (c.handbrake ? 1.25 : 1);
    this.steerVis += (c.steer - this.steerVis) * Math.min(1, dt * 10);

    this.vx = fx * vf + rx * vlat;
    this.vy = fy * vf + ry * vlat;
    this.vf = vf; this.vlat = vlat;

    this.x += this.vx * dt;
    this.y += this.vy * dt;

    const events = this._collide(world);
    return events;
  }

  _collide(world) {
    const T = CAR_TUNING;
    const events = [];
    const r = T.RADIUS;
    // world bounds
    this.x = clamp(this.x, r, world.w - r);
    this.y = clamp(this.y, r, world.h - r);
    // building rects
    for (const b of world.colliders) {
      if (this.x + r < b.x || this.x - r > b.x + b.w || this.y + r < b.y || this.y - r > b.y + b.h) continue;
      // closest point on rect
      const cx = clamp(this.x, b.x, b.x + b.w);
      const cy = clamp(this.y, b.y, b.y + b.h);
      let dx = this.x - cx, dy = this.y - cy;
      let d = Math.hypot(dx, dy);
      if (d === 0) {
        // center inside rect: push out along smallest overlap axis
        const l = this.x - b.x, rr = b.x + b.w - this.x;
        const t = this.y - b.y, bb = b.y + b.h - this.y;
        const m = Math.min(l, rr, t, bb);
        if (m === l) { dx = -1; dy = 0; d = 0.0001; }
        else if (m === rr) { dx = 1; dy = 0; d = 0.0001; }
        else if (m === t) { dx = 0; dy = -1; d = 0.0001; }
        else { dx = 0; dy = 1; d = 0.0001; }
      }
      if (d < r) {
        const nx = dx / (d || 1), ny = dy / (d || 1);
        const push = r - d;
        this.x += nx * push;
        this.y += ny * push;
        const vn = this.vx * nx + this.vy * ny;
        if (vn < 0) {
          const impact = -vn;
          this.vx -= (1 + T.RESTITUTION) * vn * nx;
          this.vy -= (1 + T.RESTITUTION) * vn * ny;
          // scrub some tangential speed
          this.vx *= 0.82; this.vy *= 0.82;
          if (impact > 60) events.push({ type: 'crash', impact });
        }
      }
    }
    return events;
  }

  // hard slowdown used by roadblock hits
  impede(factor = 0.35) {
    this.vx *= factor;
    this.vy *= factor;
  }
}
