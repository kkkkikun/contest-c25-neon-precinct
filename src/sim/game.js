// game.js — the deterministic fixed-step simulation orchestrator.
// Owns world, player, traffic, pedestrians, police, missions, heat,
// the learner and the dispatcher. step(dt, controls) is the ONLY way state
// changes; dt must be the fixed timestep so runs replay identically.
// Pure sim: no DOM anywhere in this file.

import { Rng } from '../core/rng.js';
import { clamp, dist } from '../core/math2.js';
import { World, CITY } from './world.js';
import { Car, CAR_TUNING } from './car.js';
import { spawnTraffic, spawnPedestrians, TRAFFIC, PED } from './traffic.js';
import { PoliceCar } from './police.js';
import { RouteLearner } from './learner.js';
import { Dispatcher, DISPATCH_TUNING } from '../ai/dispatcher.js';
import { makeMission, updateMission, missionTarget } from './missions.js';

export const STEP = 1 / 60;

const HEAT = {
  TRAFFIC_HIT_SPEED: 140,
  TRAFFIC_HIT: 0.35,
  PED_HIT: 1.0,
  SPEED_NEAR_POLICE: 0.10,  // per second while >270 px/s within 260 px
  SPEEDING: 270,
  DECAY: 0.012,             // per second, baseline
  BUST_RANGE: 26,
  BUST_RATE: 0.6,           // bust meter fill per second in contact
  BUST_DRAIN: 0.45,
  BUST_NEED: 1.0,
};

const OBSERVE_EVERY = 6; // learner observes player position at 10 Hz

export class Game {
  /**
   * @param seed        world + dynamics seed (same seed => identical run)
   * @param opts.learning   dispatcher uses the learner (default true)
   * @param opts.learner  carry a learner over from a previous episode
   */
  constructor(seed, opts = {}) {
    this.seed = seed >>> 0;
    this.episode = opts.episode || 0;
    this.world = new World(this.seed);
    this.rng = new Rng((this.seed ^ (this.episode * 0x9E3779B9)) >>> 0);
    this.learning = opts.learning !== false;
    this.learner = opts.learner || new RouteLearner(this.world);
    this.dispatcher = new Dispatcher(this.world, this.learner, { learning: this.learning });

    const sp = this.world.lanePoint(this.world.nodeId(2, 5), this.world.nodeId(3, 5), 0.5);
    this.player = new Car(sp.x, sp.y, Math.atan2(sp.uy, sp.ux));

    this.traffic = spawnTraffic(this.world, this.rng);
    this.peds = spawnPedestrians(this.world, this.rng);
    this.police = [];
    this.barriers = [];
    this.ambushes = [];
    this.skids = [];          // sim data: recent tyre marks
    this.crashFx = [];        // sim data: recent impact points (for fx)

    this.time = 0;
    this.steps = 0;
    this.heat = 0;
    this.cash = 0;
    this.bustMeter = 0;
    this.state = 'drive';     // 'drive' | 'busted'
    this.bustTimer = 0;
    this.policeCap = 0;

    this.mission = makeMission(this.world, this.rng, this.player, null, 0);
    this.nextMissionIn = 0;

    this.stats = {
      distance: 0,
      topSpeed: 0,
      missionsDone: 0,
      busts: 0,
      timeOverHeat: 0,
      nearMisses: 0,
    };

    this.lastNode = this.world.nearestNode(this.player.x, this.player.y);
    this.lastNearMissT = -9;
    this.predictedPath = null; // cached for HUD
    this.obsTick = 0;
  }

  spawnPolice(x, y, h, mode, targetNode) {
    if (this.police.length >= 8) return null;
    const car = new PoliceCar(x, y, h, mode, targetNode);
    this.police.push(car);
    return car;
  }

  // one fixed simulation step; returns event objects for audio/fx layers
  step(dt, controls) {
    const ev = [];
    this.time += dt;
    this.steps++;

    if (this.state === 'drive') {
      this._stepPlayer(dt, controls, ev);
      this._stepLearner();
      this._stepHeat(dt, ev);
      this._stepPolice(dt, ev);
      this._stepAmbushes(dt);
      this._stepBarriers(dt, ev);
      this._stepMission(dt, ev);
    }

    this._stepTrafficAndPeds(dt, ev);

    if (this.state === 'busted') {
      this.bustTimer += dt;
    }
    // skid marks fade slowly; drop ancient ones
    if (this.skids.length > 500) this.skids.splice(0, this.skids.length - 500);

    return ev;
  }

  _stepPlayer(dt, controls, ev) {
    const c = this.state === 'drive' ? controls : { throttle: 0, brake: 0.4, steer: 0, handbrake: 0 };
    const pEvents = this.player.step(dt, c, this.world);
    for (const e of pEvents) {
      this.crashFx.push({ x: this.player.x, y: this.player.y, t: this.time });
      ev.push(e);
    }
    this.stats.distance += this.player.speed * dt;
    this.stats.topSpeed = Math.max(this.stats.topSpeed, this.player.speed);

    // drifting => tyre marks + event (audio/fx layers decide what to do)
    const drifting = Math.abs(this.player.vlat) > CAR_TUNING.SKID_SPEED && this.player.speed > 110;
    if (drifting) {
      ev.push('skid');
      this.skids.push({ x: this.player.x, y: this.player.y, h: this.player.h, born: this.time });
    }

    // near miss: passing traffic fast within 34 px
    if (this.time - this.lastNearMissT > 2) {
      for (const t of this.traffic) {
        if (dist(t.x, t.y, this.player.x, this.player.y) < 34 && this.player.speed > 240) {
          this.stats.nearMisses++;
          this.lastNearMissT = this.time;
          ev.push('near_miss');
          break;
        }
      }
    }
  }

  _stepLearner() {
    if (this.steps % OBSERVE_EVERY === 0) {
      this.learner.observePos(this.player.x, this.player.y, this.steps);
    }
    const cur = this.world.nearestNode(this.player.x, this.player.y);
    if (cur !== this.lastNode) {
      this.learner.observeTransition(this.lastNode, cur, this.steps);
      this.lastNode = cur;
      this.predictedPath = null; // invalidate HUD cache
    }
  }

  _stepHeat(dt, ev) {
    const p = this.player;
    // speeding past police
    let policeNear = false;
    for (const pc of this.police) {
      if (dist(pc.x, pc.y, p.x, p.y) < 260) { policeNear = true; break; }
    }
    if (policeNear && p.speed > HEAT.SPEEDING) {
      this.heat += HEAT.SPEED_NEAR_POLICE * dt;
      this.stats.timeOverHeat += dt;
    }
    this.heat = Math.max(0, this.heat - HEAT.DECAY * dt);
    this.heat = Math.min(this.heat, 6);
    this.policeCap = this.heat >= 1 ? Math.min(1 + Math.floor(this.heat), 6) : 0;

    // maintain patrol/chase units
    if (this.police.length < this.policeCap) {
      // spawn out of sight: a lane point 700-1000 px away
      for (let tries = 0; tries < 24; tries++) {
        const pt = this.world.randomLanePoint(this.rng);
        const d = dist(pt.x, pt.y, p.x, p.y);
        if (d > 650 && d < 1100) {
          this.spawnPolice(pt.x, pt.y, Math.atan2(pt.uy, pt.ux), 'chase', null);
          break;
        }
      }
    }
    // heat cools down -> units stand down to patrol
    if (this.heat < 0.6) {
      for (const pc of this.police) if (pc.mode === 'chase') pc.mode = 'patrol';
    } else if (this.heat >= 1) {
      for (const pc of this.police) if (pc.mode === 'patrol') pc.mode = 'chase';
    }
    if (this.police.length > this.policeCap && this.policeCap > 0) {
      const idx = this.police.findIndex(pc => pc.mode === 'patrol');
      if (idx >= 0) this.police.splice(idx, 1);
    }

    this.dispatcher.update(this, dt);

    // bust contact
    let contact = false;
    for (const pc of this.police) {
      if (dist(pc.x, pc.y, p.x, p.y) < HEAT.BUST_RANGE) { contact = true; break; }
    }
    if (contact) {
      this.bustMeter += HEAT.BUST_RATE * dt;
      if (this.bustMeter >= HEAT.BUST_NEED) {
        this.state = 'busted';
        this.stats.busts++;
        ev.push('busted');
      }
    } else {
      this.bustMeter = Math.max(0, this.bustMeter - HEAT.BUST_DRAIN * dt);
    }
  }

  _stepPolice(dt, ev) {
    for (const pc of this.police) {
      const pEvents = pc.step(dt, this);
      for (const e of pEvents) {
        this.crashFx.push({ x: pc.x, y: pc.y, t: this.time });
        ev.push(e);
      }
    }
  }

  _stepAmbushes(dt) {
    let dirty = false;
    for (const a of this.ambushes) {
      if (a.expired) continue;
      const d = dist(this.player.x, this.player.y, a.x, a.y);
      if (d < DISPATCH_TUNING.HIT_R) a.hit = true;
      if (this.time - a.placedAt > 12) { a.expired = true; dirty = true; }
    }
    // recycle units whose ambush expired or that fell hopelessly behind
    if (this.steps % 120 === 0 || dirty) {
      for (let i = this.police.length - 1; i >= 0; i--) {
        const pc = this.police[i];
        if (pc.mode === 'ambush') {
          const stillActive = this.ambushes.some(a => !a.expired && a.node === pc.targetNode);
          if (!stillActive) this.police.splice(i, 1);
        } else if (dist(pc.x, pc.y, this.player.x, this.player.y) > 1800) {
          this.police.splice(i, 1);
        }
      }
    }
  }

  _stepBarriers(dt, ev) {
    const p = this.player;
    for (let i = this.barriers.length - 1; i >= 0; i--) {
      const b = this.barriers[i];
      if (this.time - b.bornAt > 20) { this.barriers.splice(i, 1); continue; }
      // circle (player) vs axis-aligned rect
      const cx = clamp(p.x, b.x - b.w / 2, b.x + b.w / 2);
      const cy = clamp(p.y, b.y - b.h / 2, b.y + b.h / 2);
      if (dist(p.x, p.y, cx, cy) < CAR_TUNING.RADIUS) {
        p.impede(0.25);
        ev.push('barrier_hit');
      }
    }
  }

  _stepTrafficAndPeds(dt, ev) {
    for (const t of this.traffic) {
      t.hitCd = Math.max(0, (t.hitCd || 0) - dt);
      const e = t.step(dt, this);
      if (e && t.hitCd <= 0) {
        t.hitCd = 0.7;
        if (e === 'traffic_hit' && this.player.speed > HEAT.TRAFFIC_HIT_SPEED) {
          this.heat += HEAT.TRAFFIC_HIT;
        }
        ev.push(e);
      }
    }
    for (const pd of this.peds) {
      pd.hitCd = Math.max(0, (pd.hitCd || 0) - dt);
      const e = pd.step(dt, this);
      if (e && pd.hitCd <= 0) {
        pd.hitCd = 1.0;
        if (e === 'ped_hit') this.heat += HEAT.PED_HIT;
        ev.push(e);
      }
    }
  }

  _stepMission(dt, ev) {
    if (this.mission && !this.mission.done && !this.mission.failed) {
      const mev = updateMission(this, this.mission, dt);
      for (const e of mev) ev.push(e);
    } else {
      this.nextMissionIn -= dt;
      if (this.nextMissionIn <= 0) {
        this.mission = makeMission(this.world, this.rng, this.player, null, this.mission ? this.mission.index + 1 : 0);
        ev.push('new_mission');
      }
    }
  }

  // HUD helpers (read-only views of sim state)
  missionTargetPos() {
    if (!this.mission || this.mission.done || this.mission.failed) return null;
    return missionTarget(this.mission, this.player);
  }

  predictionForHud() {
    if (this.predictedPath) return this.predictedPath;
    const from = this.world.nearestNode(this.player.x, this.player.y);
    const path = this.learner.predictPath(from, 3);
    this.predictedPath = path.map(pt => ({ x: this.world.nodes[pt.node].x, y: this.world.nodes[pt.node].y, p: pt.p }));
    return this.predictedPath;
  }

  summary() {
    return {
      episode: this.episode,
      seed: this.seed,
      cash: this.cash,
      missions: this.stats.missionsDone,
      distancePx: Math.round(this.stats.distance),
      topSpeedPx: Math.round(this.stats.topSpeed),
      busts: this.stats.busts,
      time: Math.round(this.time * 10) / 10,
      learner: this.learner.stats(),
    };
  }
}

export { HEAT, CITY, TRAFFIC, PED };
