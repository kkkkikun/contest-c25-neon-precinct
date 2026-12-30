// police.js — police vehicle steering/decision layer on top of Car physics.
// Modes:
//   chase  : pursue the player with velocity lead and powerslides on sharp turns.
//   ambush : drive to the dispatched interception node and wait dark (lights off)
//            until the player closes within trigger distance, then chase.
//   patrol : low-profile follow once heat cools down.
// Pure sim: no DOM, no randomness (stuck recovery is timer-based).

import { clamp, angDiff, dist } from '../core/math2.js';
import { Car } from './car.js';

export const POLICE_TUNING = Object.freeze({
  AMBUSH_TRIGGER_DIST: 300,
  AMBUSH_ARRIVE_DIST: 55,
  AMBUSH_HOLD_DIST: 70,
  CHASE_LEAD_S: 0.45,
  SIREN_RANGE: 700,
  STEER_GAIN: 2.4,
  STUCK_SPEED: 16,
  STUCK_TIME: 1.4,
  RECOVER_TIME: 1.0,
});

/**
 * Police cruiser controlled by deterministic tactical modes.
 */
export class PoliceCar extends Car {
  /**
   * @param {number} x
   * @param {number} y
   * @param {number} heading
   * @param {'chase'|'ambush'|'patrol'} [mode='chase']
   * @param {number|null} [targetNode=null]
   */
  constructor(x, y, heading, mode = 'chase', targetNode = null) {
    super(x, y, heading);
    this.mode = mode;
    this.targetNode = targetNode;
    this.stuckT = 0;
    this.recoverT = 0;
    this.lightsOn = mode === 'chase';
    this.siren = mode === 'chase';
    this.blink = 0;
  }

  /**
   * Steps police steering AI and underlying Car physics.
   * @param {number} dt
   * @param {import('./game.js').Game} game
   */
  step(dt, game) {
    const T = POLICE_TUNING;
    this.blink += dt;
    const p = game.player;
    let tx = p.x;
    let ty = p.y;

    if (this.mode === 'ambush' && this.targetNode != null) {
      const n = game.world.nodes[this.targetNode];
      const dNode = dist(this.x, this.y, n.x, n.y);
      const dPlayer = dist(this.x, this.y, p.x, p.y);
      if (dPlayer > T.AMBUSH_TRIGGER_DIST && dNode > T.AMBUSH_ARRIVE_DIST) {
        tx = n.x;
        ty = n.y;
        this.lightsOn = false;
        this.siren = false;
      } else {
        this.mode = 'chase';
      }
    }
    if (this.mode === 'chase') {
      tx = p.x + p.vx * T.CHASE_LEAD_S;
      ty = p.y + p.vy * T.CHASE_LEAD_S;
      const d = dist(this.x, this.y, p.x, p.y);
      this.lightsOn = true;
      this.siren = d < T.SIREN_RANGE;
    }
    if (this.mode === 'patrol') {
      tx = p.x;
      ty = p.y;
      this.lightsOn = false;
      this.siren = false;
    }

    const desired = Math.atan2(ty - this.y, tx - this.x);
    const dAng = angDiff(this.h, desired);

    const c = { throttle: 0, brake: 0, steer: 0, handbrake: 0 };
    c.steer = clamp(dAng * T.STEER_GAIN, -1, 1);
    const speed = this.speed;
    if (this.recoverT > 0) {
      this.recoverT -= dt;
      c.throttle = 0;
      c.brake = 1;
      c.steer = -c.steer;
    } else if (this.mode === 'ambush' && !this.lightsOn && dist(this.x, this.y, tx, ty) < T.AMBUSH_HOLD_DIST) {
      c.throttle = 0;
      c.brake = 0.4;
    } else {
      c.throttle = Math.abs(dAng) < 1.15 ? 1 : 0.45;
      if (Math.abs(dAng) > 2.2 && speed > 130) {
        c.brake = 0.85;
        c.throttle = 0;
      }
      c.handbrake = Math.abs(dAng) > 0.85 && speed > 210 ? 1 : 0;
    }

    if (speed < T.STUCK_SPEED && c.throttle > 0.4) this.stuckT += dt;
    else this.stuckT = 0;
    if (this.stuckT > T.STUCK_TIME) {
      this.recoverT = T.RECOVER_TIME;
      this.stuckT = 0;
    }

    const events = super.step(dt, c, game.world);
    for (const e of events) if (e.type === 'crash') e.by = 'police';
    return events;
  }
}
