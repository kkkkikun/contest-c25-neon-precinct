// benchmark.mjs — measures whether the learning police chief actually
// intercepts better than a non-learning one, using the scripted bot as a
// "player with habits". Run:  node tools/benchmark.mjs
//
// Design:
//   * Same world seed, same bot habit loop, same episode length/count for
//     both conditions; the bot has NO memory across conditions.
//   * learning=true : the dispatcher reads the RouteLearner, which carries
//     across episodes (it keeps learning the bot's habits).
//   * learning=false: control dispatcher — random nodes near the player.
//   * An "ambush hit" = the bot passes within HIT_R of the predicted node
//     within WINDOW seconds of the placement (i.e. the chief guessed right
//     AND set up in time). This isolates the *placement* quality.
//   * We also record busts (police contact) as a secondary metric.
//
// Results are printed and written to out/benchmark/benchmark.json + .md.
// If learning does NOT help, the data will say so — we do not fudge it.

import { mkdirSync, writeFileSync } from 'node:fs';
import { Game, STEP } from '../src/sim/game.js';
import { World } from '../src/sim/world.js';
import { WaypointBot, habitLoop } from './botplayer.mjs';
import { RouteLearner } from '../src/sim/learner.js';
import { DISPATCH_TUNING } from '../src/ai/dispatcher.js';

const CFG = {
  SEED: 20261213,
  EPISODES: 24,
  EPISODE_STEPS: 60 * 40, // 40 s per episode
  LEARNER_CARRY: true,
};

function mean(a) { return a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0; }

function runCondition(learning) {
  const learner = new RouteLearner(new World(CFG.SEED)); // fresh memory
  const episodes = [];
  let carried = null;
  for (let ep = 0; ep < CFG.EPISODES; ep++) {
    const g = new Game(CFG.SEED, { learning, episode: ep, learner });
    const bot = new WaypointBot(g.world, habitLoop(g.world));
    // force heat so the chief is always active (we are measuring placement,
    // not the player's ability to avoid crimes)
    g.heat = 2.0;
    let laps = 0, lastWp = bot.wpIndex;
    const bustTimes = [];
    for (let i = 0; i < CFG.EPISODE_STEPS; i++) {
      g.heat = Math.max(g.heat, 1.2); // keep pressure on for the whole run
      g.step(STEP, bot.controls(g));
      if (bot.wpIndex !== lastWp) { laps++; lastWp = bot.wpIndex; }
      if (g.state === 'busted') {
        // experimental design (identical for both conditions): the bot keeps
        // driving so every episode yields full-length placement data;
        // busts are tallied with their times instead.
        bustTimes.push(g.time);
        g.state = 'drive';
        g.bustMeter = 0;
      }
    }
    const hits = g.ambushes.filter(a => a.hit).length;
    episodes.push({
      episode: ep,
      ambushesPlaced: g.ambushes.length,
      ambushHits: hits,
      hitRate: g.ambushes.length ? hits / g.ambushes.length : 0,
      busts: bustTimes.length,
      firstBustAt: bustTimes.length ? Math.min(...bustTimes) : null,
      laps,
      confidence: g.learner.confidence(),
      police: g.police.length,
    });
    carried = g.learner;
  }
  return { learning, episodes, learner: carried };
}

function summarize(cond) {
  const eps = cond.episodes;
  const third = Math.max(1, Math.floor(eps.length / 3));
  const first = eps.slice(0, third);
  const last = eps.slice(-third);
  const placed = eps.reduce((s, e) => s + e.ambushesPlaced, 0);
  const hits = eps.reduce((s, e) => s + e.ambushHits, 0);
  const bustTimes = eps.filter(e => e.firstBustAt != null).map(e => e.firstBustAt);
  return {
    learning: cond.learning,
    episodes: eps.length,
    ambushesPlaced: placed,
    ambushHits: hits,
    overallHitRate: placed ? hits / placed : 0,
    earlyHitRate: mean(first.map(e => e.hitRate)),
    lateHitRate: mean(last.map(e => e.hitRate)),
    earlyConfidence: mean(first.map(e => e.confidence)),
    lateConfidence: mean(last.map(e => e.confidence)),
    totalBusts: eps.reduce((s, e) => s + e.busts, 0),
    meanFirstBustAt: bustTimes.length ? mean(bustTimes) : null,
    meanLaps: mean(eps.map(e => e.laps)),
  };
}

const learningCond = runCondition(true);
const staticCond = runCondition(false);
const sLearning = summarize(learningCond);
const sStatic = summarize(staticCond);

const report = {
  config: CFG,
  timestamp: new Date().toISOString(),
  metricDefinition: `ambush hit = bot passes within ${DISPATCH_TUNING.HIT_R} px of the predicted node within ${DISPATCH_TUNING.WINDOW} s of placement`,
  learning: sLearning,
  static: sStatic,
  improvement: {
    overallHitRatePct: (sLearning.overallHitRate - sStatic.overallHitRate) * 100,
    lateVsEarlyLearningPct: (sLearning.lateHitRate - sLearning.earlyHitRate) * 100,
    lateVsEarlyStaticPct: (sStatic.lateHitRate - sStatic.earlyHitRate) * 100,
  },
  episodes: { learning: learningCond.episodes, static: staticCond.episodes },
};

const md = `# Neon Precinct — learning AI benchmark

Bot: scripted driver with a fixed habitual ring route (WaypointBot, real physics, no teleports).
Config: seed ${CFG.SEED}, ${CFG.EPISODES} episodes x 40 s, identical for both conditions.
Metric: an ambush "hit" = the bot passes within ${DISPATCH_TUNING.HIT_R} px of the node the chief chose, within ${DISPATCH_TUNING.WINDOW} s of placement.
Busts are tallied with their times; the bot continues driving after a bust so every episode yields
full-length placement data (identical treatment for both conditions).

| Condition | Placed | Hits | Overall rate | First third | Last third | Busts | Mean first bust | Confidence (start→end) |
|---|---|---|---|---|---|---|---|---|
| Learning chief | ${sLearning.ambushesPlaced} | ${sLearning.ambushHits} | ${(sLearning.overallHitRate * 100).toFixed(1)}% | ${(sLearning.earlyHitRate * 100).toFixed(1)}% | ${(sLearning.lateHitRate * 100).toFixed(1)}% | ${sLearning.totalBusts} | ${sLearning.meanFirstBustAt ? sLearning.meanFirstBustAt.toFixed(1) + ' s' : '—'} | ${(sLearning.earlyConfidence * 100).toFixed(0)}% → ${(sLearning.lateConfidence * 100).toFixed(0)}% |
| Static chief (control) | ${sStatic.ambushesPlaced} | ${sStatic.ambushHits} | ${(sStatic.overallHitRate * 100).toFixed(1)}% | ${(sStatic.earlyHitRate * 100).toFixed(1)}% | ${(sStatic.lateHitRate * 100).toFixed(1)}% | ${sStatic.totalBusts} | ${sStatic.meanFirstBustAt ? sStatic.meanFirstBustAt.toFixed(1) + ' s' : '—'} | n/a (ignores memory) |

Verdict: ${sLearning.overallHitRate > sStatic.overallHitRate
  ? `learning beats static by ${(report.improvement.overallHitRatePct).toFixed(1)} percentage points overall; learning chief improved ${(report.improvement.lateVsEarlyLearningPct).toFixed(1)} pp from first to last third.`
  : `NO improvement measured (learning ${(sLearning.overallHitRate * 100).toFixed(1)}% vs static ${(sStatic.overallHitRate * 100).toFixed(1)}%) — reported honestly, no fudging.`}

Per-episode data lives in benchmark.json.
`;

mkdirSync('out/benchmark', { recursive: true });
writeFileSync('out/benchmark/benchmark.json', JSON.stringify(report, null, 2));
writeFileSync('out/benchmark/benchmark.md', md);
console.log(md);
console.log('written: out/benchmark/benchmark.json, out/benchmark/benchmark.md');
