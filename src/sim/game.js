// game.js — deterministic fixed-step simulation orchestrator.
// Owns world, player, traffic, pedestrians, police, missions, heat,
// the online RouteLearner, and the police Dispatcher.
// Game.step(dt, controls) is the sole state mutation entry point.
// Pure sim: zero DOM references, zero Math.random(), zero wall-clock timers.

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

const HEAT = Object.freeze({
  TRAFFIC_HIT_SPEED: 140,
  TRAFFIC_HIT: 0.35,
  PED_HIT: 1.0,
  SPEED_NEAR_POLICE: 0.10,  // per second while >270 px/s within 260 px
  SPEEDING: 270,
  POLICE_SENSE_RANGE: 260,
  DECAY: 0.012,             // per second baseline
  MAX_HEAT: 6,
  BUST_RANGE: 26,
  BUST_RATE: 0.6,           // bust meter fill per second in contact
  BUST_DRAIN: 0.45,
  BUST_NEED: 1.0,
});

const SIM_LIMITS = Object.freeze({
  OBSERVE_EVERY: 6,         // learner observes player position at 10 Hz
  MAX_POLICE_HARD: 8,
  MAX_SKIDS: 500,
  DESPAWN_DIST: 1800,
  RECYCLE_EVERY: 120,
  NEAR_MISS_DIST: 34,
  NEAR_MISS_SPEED: 240,
  NEAR_MISS_COOLDOWN: 2,
  EPISODE_RNG_MIX: 0x9E3779B9,
});

/**
 * Deterministic fixed-step simulation container for one episode.
 */
export class Game {
  /**
   * @param {number} seed - World + dynamics seed (same seed => identical run).
   * @param {{learning?: boolean, episode?: number, learner?: RouteLearner}} [opts]
   */
  constructor(seed, opts = {}) {
    if (typeof seed !== 'number' || !Number.isFinite(seed)) {
      throw new TypeError(`Game seed must be a finite number, got ${seed}`);
    }
    this.seed = seed >>> 0;
    this.episode = opts.episode || 0;
    this.world = new World(this.seed);
    this.rng = new Rng((this.seed ^ (this.episode * SIM_LIMITS.EPISODE_RNG_MIX)) >>> 0);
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
    this.crashFx = [];        // sim data: recent impact points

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
  }

  /**
   * Spawns a police unit up to the hard unit cap.
   * @param {number} x
   * @param {number} y
   * @param {number} h
   * @param {'chase'|'ambush'|'patrol'} mode
   * @param {number|null} targetNode
   * @returns {PoliceCar|null}
   */
  spawnPolice(x, y, h, mode, targetNode) {
    if (this.police.length >= SIM_LIMITS.MAX_POLICE_HARD) return null;
    const car = new PoliceCar(x, y, h, mode, targetNode);
    this.police.push(car);
    return car;
  }

  /**
   * Advances the entire simulation by one fixed step.
   * @param {number} dt - Positive finite timestep (normally STEP = 1/60).
   * @param {import('./car.js').CarControls} controls
   * @returns {Array<string|{type: string, impact: number, by?: string}>}
   */
  step(dt, controls) {
    if (!(dt > 0) || !Number.isFinite(dt)) {
      throw new RangeError(`Game.step requires finite dt > 0, got ${dt}`);
    }
    const ev = [];
    this.time += dt;
    this.steps++;

    if (this.state === 'drive') {
      this._stepPlayer(dt, controls, ev);
      this._stepLearner();
      this._stepHeat(dt, ev);
      this._stepPolice(dt, ev);
      this._stepAmbushes();
      this._stepBarriers(ev);
      this._stepMission(dt, ev);
    }

    this._stepTrafficAndPeds(dt, ev);

    if (this.state === 'busted') {
      this.bustTimer += dt;
    }
    if (this.skids.length > SIM_LIMITS.MAX_SKIDS) {
      this.skids.splice(0, this.skids.length - SIM_LIMITS.MAX_SKIDS);
    }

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

    const drifting = Math.abs(this.player.vlat) > CAR_TUNING.SKID_SPEED && this.player.speed > 110;
    if (drifting) {
      ev.push('skid');
      this.skids.push({ x: this.player.x, y: this.player.y, h: this.player.h, born: this.time });
    }

    if (this.time - this.lastNearMissT > SIM_LIMITS.NEAR_MISS_COOLDOWN) {
      for (const t of this.traffic) {
        if (dist(t.x, t.y, this.player.x, this.player.y) < SIM_LIMITS.NEAR_MISS_DIST && this.player.speed > SIM_LIMITS.NEAR_MISS_SPEED) {
          this.stats.nearMisses++;
          this.lastNearMissT = this.time;
          ev.push('near_miss');
          break;
        }
      }
    }
  }

  _stepLearner() {
    if (this.steps % SIM_LIMITS.OBSERVE_EVERY === 0) {
      this.learner.observePos(this.player.x, this.player.y, this.steps);
    }
    const cur = this.world.nearestNode(this.player.x, this.player.y);
    if (cur !== this.lastNode) {
      this.learner.observeTransition(this.lastNode, cur, this.steps);
      this.lastNode = cur;
      this.predictedPath = null;
    }
  }

  _stepHeat(dt, ev) {
    const p = this.player;
    let policeNear = false;
    for (const pc of this.police) {
      if (dist(pc.x, pc.y, p.x, p.y) < HEAT.POLICE_SENSE_RANGE) {
        policeNear = true;
        break;
      }
    }
    if (policeNear && p.speed > HEAT.SPEEDING) {
      this.heat += HEAT.SPEED_NEAR_POLICE * dt;
      this.stats.timeOverHeat += dt;
    }
    this.heat = clamp(this.heat - HEAT.DECAY * dt, 0, HEAT.MAX_HEAT);
    this.policeCap = this.heat >= 1 ? Math.min(1 + Math.floor(this.heat), 6) : 0;

    if (this.police.length < this.policeCap) {
      for (let tries = 0; tries < 24; tries++) {
        const pt = this.world.randomLanePoint(this.rng);
        const d = dist(pt.x, pt.y, p.x, p.y);
        if (d > 650 && d < 1100) {
          this.spawnPolice(pt.x, pt.y, Math.atan2(pt.uy, pt.ux), 'chase', null);
          break;
        }
      }
    }
    if (this.heat < 0.6) {
      for (const pc of this.police) if (pc.mode === 'chase') pc.mode = 'patrol';
    } else if (this.heat >= 1) {
      for (const pc of this.police) if (pc.mode === 'patrol') pc.mode = 'chase';
    }
    if (this.police.length > this.policeCap && this.policeCap > 0) {
      const idx = this.police.findIndex(pc => pc.mode === 'patrol');
      if (idx >= 0) this.police.splice(idx, 1);
    }

    this.dispatcher.update(this);

    let contact = false;
    for (const pc of this.police) {
      if (dist(pc.x, pc.y, p.x, p.y) < HEAT.BUST_RANGE) {
        contact = true;
        break;
      }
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

  _stepAmbushes() {
    let dirty = false;
    for (const a of this.ambushes) {
      if (a.expired) continue;
      const d = dist(this.player.x, this.player.y, a.x, a.y);
      if (d < DISPATCH_TUNING.HIT_R) a.hit = true;
      if (this.time - a.placedAt > DISPATCH_TUNING.WINDOW) {
        a.expired = true;
        dirty = true;
      }
    }
    if (this.steps % SIM_LIMITS.RECYCLE_EVERY === 0 || dirty) {
      for (let i = this.police.length - 1; i >= 0; i--) {
        const pc = this.police[i];
        if (pc.mode === 'ambush') {
          const stillActive = this.ambushes.some(a => !a.expired && a.node === pc.targetNode);
          if (!stillActive) this.police.splice(i, 1);
        } else if (dist(pc.x, pc.y, this.player.x, this.player.y) > SIM_LIMITS.DESPAWN_DIST) {
          this.police.splice(i, 1);
        }
      }
    }
  }

  _stepBarriers(ev) {
    const p = this.player;
    for (let i = this.barriers.length - 1; i >= 0; i--) {
      const b = this.barriers[i];
      if (this.time - b.bornAt > DISPATCH_TUNING.BARRIER_TTL) {
        this.barriers.splice(i, 1);
        continue;
      }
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

  // ---- Read-only presentation & inspection views ----

  /** Returns the active mission waypoint {x, y}, or null. */
  missionTargetPos() {
    if (!this.mission || this.mission.done || this.mission.failed) return null;
    return missionTarget(this.mission);
  }

  /** Returns the cached predicted path for HUD rendering. */
  predictionForHud() {
    if (this.predictedPath) return this.predictedPath;
    const from = this.world.nearestNode(this.player.x, this.player.y);
    const path = this.learner.predictPath(from, DISPATCH_TUNING.AHEAD);
    this.predictedPath = path.map(pt => ({ x: this.world.nodes[pt.node].x, y: this.world.nodes[pt.node].y, p: pt.p }));
    return this.predictedPath;
  }

  /** Returns a compact end-of-run summary object. */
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

  /**
   * Returns a deterministic, JSON-serializable state snapshot for replay
   * verification and telemetry inspection.
   */
  snapshot() {
    return {
      seed: this.seed,
      episode: this.episode,
      steps: this.steps,
      time: this.time,
      state: this.state,
      heat: this.heat,
      cash: this.cash,
      bustMeter: this.bustMeter,
      rngCalls: this.rng.calls,
      player: {
        x: this.player.x,
        y: this.player.y,
        h: this.player.h,
        vx: this.player.vx,
        vy: this.player.vy,
      },
      police: this.police.map(pc => ({
        x: pc.x, y: pc.y, h: pc.h, mode: pc.mode, targetNode: pc.targetNode,
      })),
      ambushes: {
        total: this.ambushes.length,
        active: this.ambushes.filter(a => !a.expired).length,
        hits: this.ambushes.filter(a => a.hit).length,
      },
      learner: this.learner.stats(),
    };
  }
}

export { HEAT, CITY, TRAFFIC, PED };
