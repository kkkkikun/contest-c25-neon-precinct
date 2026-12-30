#!/usr/bin/env node
// perf_bench.mjs — measures fixed-step simulation frame-time latency (mean,
// p50, p95, p99, max) and online RouteLearner micro-op cost under realistic
// full-city chase load (traffic, pedestrians, active police, ambush dispatch).
//
// Usage: node tools/perf_bench.mjs
// Writes: out/benchmark/perf_benchmark.json + perf_benchmark.md

import { mkdirSync, writeFileSync } from 'node:fs';
import { Game, STEP } from '../src/sim/game.js';
import { World } from '../src/sim/world.js';
import { RouteLearner } from '../src/sim/learner.js';
import { WaypointBot, habitLoop } from './botplayer.mjs';

const CFG = Object.freeze({
  SEED: 20261213,
  WARMUP_STEPS: 600,     // 10 s warmup to JIT-compile hot paths
  MEASURE_STEPS: 10000,  // 166.7 s of simulated gameplay at 60 Hz
  LEARNER_OPS: 50000,
  FRAME_BUDGET_MS: 1000 / 60, // 16.667 ms
});

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p));
  return sorted[idx];
}

// 1. Full simulation step latency distribution
const game = new Game(CFG.SEED, { learning: true, episode: 1 });
const bot = new WaypointBot(game.world, habitLoop(game.world));
game.heat = 3.0; // active police chase + ambush dispatch load

for (let i = 0; i < CFG.WARMUP_STEPS; i++) {
  game.heat = Math.max(game.heat, 2.5);
  game.step(STEP, bot.controls(game));
  if (game.state === 'busted') { game.state = 'drive'; game.bustMeter = 0; }
}

const stepNs = new Float64Array(CFG.MEASURE_STEPS);
const tStart = process.hrtime.bigint();
for (let i = 0; i < CFG.MEASURE_STEPS; i++) {
  game.heat = Math.max(game.heat, 2.5);
  const ctrl = bot.controls(game);
  const t0 = process.hrtime.bigint();
  game.step(STEP, ctrl);
  const t1 = process.hrtime.bigint();
  stepNs[i] = Number(t1 - t0);
  if (game.state === 'busted') { game.state = 'drive'; game.bustMeter = 0; }
}
const totalMs = Number(process.hrtime.bigint() - tStart) / 1e6;

const sortedMs = Array.from(stepNs, ns => ns / 1e6).sort((a, b) => a - b);
const meanMs = sortedMs.reduce((s, v) => s + v, 0) / sortedMs.length;
const p50Ms = percentile(sortedMs, 0.50);
const p95Ms = percentile(sortedMs, 0.95);
const p99Ms = percentile(sortedMs, 0.99);
const maxMs = sortedMs[sortedMs.length - 1];
const stepsPerSec = (CFG.MEASURE_STEPS / totalMs) * 1000;
const budgetPctP99 = (p99Ms / CFG.FRAME_BUDGET_MS) * 100;

// 2. RouteLearner micro-benchmark (observePos + observeTransition + predictPath)
const world = new World(CFG.SEED);
const learner = new RouteLearner(world);
const nNodes = world.nodes.length;
const lt0 = process.hrtime.bigint();
for (let i = 0; i < CFG.LEARNER_OPS; i++) {
  const from = i % nNodes;
  const adj = world.nodes[from].adj;
  const to = adj[i % adj.length];
  const node = world.nodes[from];
  learner.observePos(node.x, node.y, i);
  learner.observeTransition(from, to, i);
  if ((i & 7) === 0) learner.predictPath(to, 3);
}
const learnerTotalMs = Number(process.hrtime.bigint() - lt0) / 1e6;
const learnerUsPerOp = (learnerTotalMs * 1000) / CFG.LEARNER_OPS;

const report = {
  config: CFG,
  nodeVersion: process.version,
  platform: `${process.platform}-${process.arch}`,
  timestamp: new Date().toISOString(),
  simStep: {
    steps: CFG.MEASURE_STEPS,
    totalMs: Number(totalMs.toFixed(2)),
    stepsPerSec: Math.round(stepsPerSec),
    meanMs: Number(meanMs.toFixed(4)),
    p50Ms: Number(p50Ms.toFixed(4)),
    p95Ms: Number(p95Ms.toFixed(4)),
    p99Ms: Number(p99Ms.toFixed(4)),
    maxMs: Number(maxMs.toFixed(4)),
    frameBudgetMs: Number(CFG.FRAME_BUDGET_MS.toFixed(3)),
    p99BudgetPct: Number(budgetPctP99.toFixed(2)),
  },
  learnerOp: {
    ops: CFG.LEARNER_OPS,
    totalMs: Number(learnerTotalMs.toFixed(2)),
    usPerOp: Number(learnerUsPerOp.toFixed(3)),
  },
};

const md = `# Neon Precinct — Simulation Performance Benchmark

- Runtime: Node ${report.nodeVersion} (${report.platform})
- Load: full procedural city (26 traffic cars, pedestrians, active heat >= 2.5, chasing + ambush police, online RouteLearner)
- Sample: ${CFG.MEASURE_STEPS} fixed 60 Hz steps after ${CFG.WARMUP_STEPS}-step warmup (16.667 ms frame budget)

| Metric | Value |
|---|---|
| Mean step time | ${report.simStep.meanMs} ms |
| p50 step time | ${report.simStep.p50Ms} ms |
| p95 step time | ${report.simStep.p95Ms} ms |
| p99 step time | ${report.simStep.p99Ms} ms (${report.simStep.p99BudgetPct}% of 60 fps budget) |
| Max step time | ${report.simStep.maxMs} ms |
| Throughput | ${report.simStep.stepsPerSec.toLocaleString()} steps/s |
| Online RouteLearner update | ${report.learnerOp.usPerOp} us/op (${CFG.LEARNER_OPS.toLocaleString()} ops in ${report.learnerOp.totalMs} ms) |
`;

mkdirSync('out/benchmark', { recursive: true });
writeFileSync('out/benchmark/perf_benchmark.json', JSON.stringify(report, null, 2) + '\n');
writeFileSync('out/benchmark/perf_benchmark.md', md);
console.log(md);
console.log('written: out/benchmark/perf_benchmark.json, out/benchmark/perf_benchmark.md');
