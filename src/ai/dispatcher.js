// dispatcher.js — the police chief. Decides WHERE to place interception
// units (and roadblocks) ahead of the player's predicted route.
//
// learning=true : uses the RouteLearner's predicted path. Early on (low
//                 confidence) it guesses like everyone else; as confidence
//                 grows it places ambushes on the player's *likely* route.
// learning=false: the control condition — always picks a random node within
//                 a fixed radius of the player. Used by the benchmark to
//                 prove the learning actually helps (or honestly show it
//                 does not).

export const DISPATCH_TUNING = {
  COOLDOWN: 7,          // seconds between placement attempts
  AHEAD: 3,             // prediction depth (intersections)
  HIT_R: 140,           // ambush "success" radius (matches a car's natural corner-cut)
  WINDOW: 12,           // seconds for the player to pass the predicted node
  MIN_CONF: 0.15,       // below this the learning chief guesses
  BLOCK_CONF: 0.55,     // confidence needed to also drop a roadblock
  RANDOM_RADIUS: 4,     // static chief: manhattan radius of candidate nodes
};

export class Dispatcher {
  constructor(world, learner, opts = {}) {
    this.world = world;
    this.learner = learner;
    this.learning = opts.learning !== false;
    this.cooldown = opts.cooldown ?? DISPATCH_TUNING.COOLDOWN;
    this.nextAt = 3; // first attempt after 3 s of heat
    this.lastPlan = null; // [{x, y, p}] for the HUD to draw
    this.rng = opts.rng || null; // game injects its own rng each episode
  }

  update(game, dt) {
    this.t = game.time;
    if (game.heat < 1 || game.state !== 'drive') return;
    if (this.t < this.nextAt) return;
    this.nextAt = this.t + this.cooldown;
    this._place(game);
  }

  _pickPredicted(game) {
    const w = this.world;
    const from = w.nearestNode(game.player.x, game.player.y);
    const conf = this.learner.confidence();
    if (!this.learning || conf < DISPATCH_TUNING.MIN_CONF) {
      // no usable habit data yet: pick a neighbor of the player's node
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
    const gi = (id) => [id % (w.gw + 1), Math.floor(id / (w.gw + 1))];
    const [ci, cj] = gi(from);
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
    const dx = node.x - game.player.x, dy = node.y - game.player.y;
    if (Math.hypot(dx, dy) < 220) return; // too close: no time to set up
    // already covered by an active ambush: units are en route, don't stack
    const activeRecords = new Set(game.ambushes.filter(a => !a.expired).map(a => a.node));
    if (activeRecords.has(pick.node)) return;

    // find an executing unit: prefer a free ambush unit, then redirect the
    // farthest chaser (dispatch order — keeps the force size unchanged),
    // and only spawn a fresh unit when below the force cap.
    let unit = game.police.find(pc => pc.mode === 'ambush' && !activeRecords.has(pc.targetNode));
    if (!unit) {
      let best = null, bestD = -1;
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
      const app = adj[game.rng.int(0, adj.length - 1)]; // approach node
      const p = w.lanePoint(app, from, 0.85);
      unit = game.spawnPolice(p.x, p.y, Math.atan2(p.uy, p.ux), 'ambush', pick.node);
    }
    if (unit) {
      unit.mode = 'ambush';
      unit.targetNode = pick.node;
      unit.lightsOn = false;
      unit.siren = false;
      game.ambushes.push({
        node: pick.node, x: node.x, y: node.y,
        placedAt: game.time, hit: false, expired: false, byLearning: this.learning,
      });
    }

    // roadblock on the predicted approach edge once the chief is confident
    if (this.learning && pick.conf >= DISPATCH_TUNING.BLOCK_CONF && pick.path && pick.path.length >= 2 && game.rng.chance(0.6)) {
      const b = pick.path[pick.path.length - 2].node;
      const t = pick.path[pick.path.length - 1].node;
      const A = w.nodes[b], B = w.nodes[t];
      const alongX = Math.abs(B.x - A.x) > Math.abs(B.y - A.y);
      game.barriers.push({
        x: B.x, y: B.y,
        w: alongX ? 10 : CITY_ROADBLOCK_W,
        h: alongX ? CITY_ROADBLOCK_W : 10,
        bornAt: game.time,
      });
    }

    // HUD plan preview (learned route hypothesis)
    if (pick.path) {
      this.lastPlan = pick.path.map(pt => ({ x: w.nodes[pt.node].x, y: w.nodes[pt.node].y, p: pt.p }));
    } else {
      this.lastPlan = [{ x: node.x, y: node.y, p: 1 }];
    }
  }
}

const CITY_ROADBLOCK_W = 64; // spans most of one road width
export { CITY_ROADBLOCK_W as ROADBLOCK_W };
