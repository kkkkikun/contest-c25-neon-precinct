// police.js — police car AI (steering/decision layer on top of Car physics).
// Modes:
//   chase  : pursue the player (with velocity lead, powerslides on sharp turns)
//   ambush : drive to the dispatched interception node and wait hidden with
//            lights off until the player closes in, then lights-on chase.
//   patrol : slow roadside patrol once heat cools down.
// Pure sim: no DOM, no randomness (stuck recovery is timer-based).

import { clamp, angDiff, dist } from '../core/math2.js';
import { Car } from './car.js';

export class PoliceCar extends Car {
  constructor(x, y, heading, mode = 'chase', targetNode = null) {
    super(x, y, heading);
    this.mode = mode;
    this.targetNode = targetNode;
    this.stuckT = 0;
    this.recoverT = 0;
    this.lightsOn = mode === 'chase';
    this.siren = mode === 'chase';
    this.blink = 0; // lightbar phase
  }

  step(dt, game) {
    this.blink += dt;
    const p = game.player;
    let tx = p.x, ty = p.y;

    if (this.mode === 'ambush' && this.targetNode != null) {
      const n = game.world.nodes[this.targetNode];
      const dNode = dist(this.x, this.y, n.x, n.y);
      const dPlayer = dist(this.x, this.y, p.x, p.y);
      if (dPlayer > 300 && dNode > 55) {
        // set up at the node, lights off
        tx = n.x; ty = n.y;
        this.lightsOn = false; this.siren = false;
      } else {
        this.mode = 'chase';
      }
    }
    if (this.mode === 'chase') {
      // lead the target a little
      tx = p.x + p.vx * 0.45; ty = p.y + p.vy * 0.45;
      const d = dist(this.x, this.y, p.x, p.y);
      this.lightsOn = true;
      this.siren = d < 700;
    }
    if (this.mode === 'patrol') {
      // lazy follow of the player's general area, lights off
      tx = p.x; ty = p.y;
      this.lightsOn = false; this.siren = false;
    }

    const desired = Math.atan2(ty - this.y, tx - this.x);
    const dAng = angDiff(this.h, desired);

    const c = { throttle: 0, brake: 0, steer: 0, handbrake: 0 };
    c.steer = clamp(dAng * 2.4, -1, 1);
    const speed = this.speed;
    if (this.recoverT > 0) {
      // reverse out of a wall kiss
      this.recoverT -= dt;
      c.throttle = 0; c.brake = 1; c.steer = -c.steer;
    } else if (this.mode === 'ambush' && this.lightsOn === false && dist(this.x, this.y, tx, ty) < 70) {
      c.throttle = 0; c.brake = 0.4; // holding position
    } else {
      c.throttle = Math.abs(dAng) < 1.15 ? 1 : 0.45;
      if (Math.abs(dAng) > 2.2 && speed > 130) { c.brake = 0.85; c.throttle = 0; }
      c.handbrake = Math.abs(dAng) > 0.85 && speed > 210 ? 1 : 0;
    }

    // stuck detection (timer-based, deterministic)
    if (speed < 16 && c.throttle > 0.4) this.stuckT += dt; else this.stuckT = 0;
    if (this.stuckT > 1.4) { this.recoverT = 1.0; this.stuckT = 0; }

    const events = super.step(dt, c, game.world);
    for (const e of events) if (e.type === 'crash') e.by = 'police';
    return events;
  }
}
