// dispatcher.js — the police chief. Decides WHERE to place interception
// units and roadblocks ahead of the player's predicted route.
//
// learning=true : reads RouteLearner.predictPath(). Below MIN_CONF it guesses
//                 from adjacent nodes; once confident it dispatches ambushes
//                 to the predicted chain's far end and roadblocks on approach.
// learning=false: control condition — selects a random node within Manhattan
//                 radius RANDOM_RADIUS (same force budget, zero memory).

export const DISPATCH_TUNING = Object.freeze({
  COOLDOWN: 7,           // seconds between placement attempts
  FIRST_ATTEMPT_AT: 3,   // seconds of heat before first dispatch
  AHEAD: 3,              // prediction depth (intersections)
  HIT_R: 140,            // ambush "hit" radius (matches corner-cutting)
  WINDOW: 12,            // seconds for the player to pass the predicted node
  MIN_SETUP_DIST: 220,   // minimum distance from player to allow ambush setup
  MIN_CONF: 0.15,        // below this the learning chief guesses
  BLOCK_CONF: 0.55,      // confidence threshold to also place a roadblock
  BARRIER_CHANCE: 0.6,   // probability of placing a roadblock when confident
  BARRIER_TTL: 20,       // seconds before a roadblock clears
  RANDOM_RADIUS: 4,      // static chief: Manhattan radius of candidate nodes
});

const CITY_ROADBLOCK_W = 64; // spans most of one road width

/**
 * Police tactical dispatcher: converts learner predictions into ambush orders.
 */
export class Dispatcher {
  /**
   * @param {import('../sim/world.js').World} world
   * @param {import('../sim/learner.js').RouteLearner} learner
   * @param {{learning?: boolean, cooldown?: number}} [opts]
   */
  constructor(world, learner, opts = {}) {
    this.world = world;
    this.learner = learner;
    this.learning = opts.learning !== false;
    this.cooldown = opts.cooldown ?? DISPATCH_TUNING.COOLDOWN;
    this.nextAt = DISPATCH_TUNING.FIRST_ATTEMPT_AT;
    this.lastPlan = null; // [{x, y, p}] read by renderer for live HUD overlay
  }

  /**
   * Checks cooldown and issues an interception order when heat is active.
   * @param {import('../sim/game.js').Game} game
   */
  update(game) {
    if (game.heat < 1 || game.state !== 'drive') return;
    if (game.time < this.nextAt) return;
    this.nextAt = game.time + this.cooldown;
    this._place(game);
  }

  _pickPredicted(game) {
    const w = this.world;
    const from = w.nearestNode(game.player.x, game.player.y);
    const conf = this.learner.confidence();
    if (!this.learning || conf < DISPATCH_TUNING.MIN_CONF) {
      const adj = w.nodes[from].adj;
      return { node: adj[game.rng.int(0, adj.length - 1)], conf, path: null };
    }
    const path = this.learner.predictPath(from, DISPATCH_TUNING.AHEAD);
    const target = path[path.length - 1];
    return { node: target.node, conf, path };
  }

  _pickStatic(game) {
    const w = this.world;
    const from = w.nearestNode(game.player.x, game.player.y);
    const R = DISPATCH_TUNING.RANDOM_RADIUS;
    const ci = from % (w.gw + 1);
    const cj = Math.floor(from / (w.gw + 1));
    const cands = [];
    for (let j = Math.max(0, cj - R); j <= Math.min(w.gh, cj + R); j++) {
      for (let i = Math.max(0, ci - R); i <= Math.min(w.gw, ci + R); i++) {
        const d = Math.abs(i - ci) + Math.abs(j - cj);
        if (d >= 2 && d <= R) cands.push(w.nodeId(i, j));
      }
    }
    if (!cands.length) cands.push(from);
    return { node: cands[game.rng.int(0, cands.length - 1)], conf: 0, path: null };
  }

  _place(game) {
    const w = this.world;
    const pick = this.learning ? this._pickPredicted(game) : this._pickStatic(game);
    const node = w.nodes[pick.node];
    const dx = node.x - game.player.x;
    const dy = node.y - game.player.y;
    if (Math.hypot(dx, dy) < DISPATCH_TUNING.MIN_SETUP_DIST) return;

    const activeRecords = new Set(game.ambushes.filter(a => !a.expired).map(a => a.node));
    if (activeRecords.has(pick.node)) return;

    // Executing unit priority: idle ambush unit -> farthest chaser -> fresh spawn under cap.
    let unit = game.police.find(pc => pc.mode === 'ambush' && !activeRecords.has(pc.targetNode));
    if (!unit) {
      let best = null;
      let bestD = -1;
      for (const pc of game.police) {
        if (pc.mode !== 'chase') continue;
        const d = Math.hypot(pc.x - game.player.x, pc.y - game.player.y);
        if (d > bestD) { bestD = d; best = pc; }
      }
      unit = best;
    }
    if (!unit && game.police.length < game.policeCap + 1) {
      const from = w.nearestNode(node.x, node.y);
      const adj = w.nodes[from].adj;
      const app = adj[game.rng.int(0, adj.length - 1)];
      const p = w.lanePoint(app, from, 0.85);
      unit = game.spawnPolice(p.x, p.y, Math.atan2(p.uy, p.ux), 'ambush', pick.node);
    }
    if (unit) {
      unit.mode = 'ambush';
      unit.targetNode = pick.node;
      unit.lightsOn = false;
      unit.siren = false;
      game.ambushes.push({
        node: pick.node,
        x: node.x,
        y: node.y,
        placedAt: game.time,
        hit: false,
        expired: false,
        byLearning: this.learning,
      });
    }

    // Roadblock on the predicted approach edge once confidence exceeds threshold.
    if (
      this.learning &&
      pick.conf >= DISPATCH_TUNING.BLOCK_CONF &&
      pick.path &&
      pick.path.length >= 2 &&
      game.rng.chance(DISPATCH_TUNING.BARRIER_CHANCE)
    ) {
      const b = pick.path[pick.path.length - 2].node;
      const t = pick.path[pick.path.length - 1].node;
      const A = w.nodes[b];
      const B = w.nodes[t];
      const alongX = Math.abs(B.x - A.x) > Math.abs(B.y - A.y);
      game.barriers.push({
        x: B.x,
        y: B.y,
        w: alongX ? 10 : CITY_ROADBLOCK_W,
        h: alongX ? CITY_ROADBLOCK_W : 10,
        bornAt: game.time,
      });
    }

    if (pick.path) {
      this.lastPlan = pick.path.map(pt => ({ x: w.nodes[pt.node].x, y: w.nodes[pt.node].y, p: pt.p }));
    } else {
      this.lastPlan = [{ x: node.x, y: node.y, p: 1 }];
    }
  }
}

export { CITY_ROADBLOCK_W as ROADBLOCK_W };
