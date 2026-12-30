# NEON PRECINCT

**A top-down open-city driving game where the police AI learns your routes — in your browser, offline, with zero runtime dependencies.**

You run contracts through a procedurally generated neon city. Break traffic laws and **HEAT** rises. The police chief observes your driving, builds an online spatial heat grid and first-order Markov transition model of your habits, and dispatches ambush units and roadblocks **ahead of the roads you are about to take**. An on-screen **AI Learning Panel** exposes the chief's live memory — and deterministic benchmarks prove both the learning gain and 60 fps simulation headroom.

- **Playable build (deployed):** https://kkkkikun.github.io/contest-c25-neon-precinct/
- **Public repository:** https://github.com/kkkkikun/contest-c25-neon-precinct
- **Demo video:** attached in the submission form (real gameplay capture, ≤5 min, 1080p)
- **License:** [MIT](LICENSE) · **Architecture:** [ARCHITECTURE.md](ARCHITECTURE.md) · **Contributing:** [CONTRIBUTING.md](CONTRIBUTING.md) · **Security:** [SECURITY.md](SECURITY.md)

---

## Quickstart

Zero runtime dependencies, no package install, no build server, no API keys, and 100% offline-capable.

| Mode | Command / Steps |
|---|---|
| **Offline single-file (`file://`)** | Unzip the release or clone the repo, then open **`index-offline.html`** directly in any modern browser. |
| **ES modules (local server)** | `python3 -m http.server 8000` and open `http://localhost:8000/` (`index.html`). |
| **Full verification gate** | `make verify` (or `npm run verify`) — rebuilds `neon.bundle.js`, runs static lint, executes 62 deterministic tests, and reproduces both AI and performance benchmarks. |

URL parameters:
- `?seed=1234` — selects a deterministic city & replay seed.
- `?ai=0` — swaps the learning police chief for the static random-dispatch control chief so you can feel the difference directly.

## How to Play

1. **Drive:** `W/A/S/D` or arrow keys · `SPACE` handbrake (drift) · `ENTER` start / retry.
2. **Contracts:** Deliveries (dwell at green pickup, reach gold drop-off), fares, and timed checkpoint runs.
3. **Heat & Chase:** Colliding with traffic/pedestrians or speeding past cruisers raises **HEAT** (stars, top-left). Stay pinned by police and you are **BUSTED** — press `ENTER` for an immediate next run (the AI keeps its memory of your routes across runs).
4. **AI Learning Panel (`L`):** Live route heatmap, confidence %, observation counts, and the chief's predicted 3-intersection interception plan drawn on the road ahead (pink dashed chevrons + red `X` ambush reticle).
5. **Utilities:** `M` mute · `P` / `ESC` pause · `C` language (`EN` / `中文`) · Gamepad (left stick + triggers + `A` + `Start`) and touch controls supported.

---

## Architecture

```
+-------------------------------------------------------------------------+
| PRESENTATION & I/O  (browser-only; reads sim state, never mutates it)   |
|  src/render/   city tiles (1024px cache) · actors · fx · minimap · HUD  |
|  src/ui/       keyboard + gamepad + touch · screens · i18n (EN/中文)     |
|  src/audio/    Web Audio procedural synthesis (zero audio files)        |
+------------------------------------+------------------------------------+
                                     | src/main.js (60 Hz fixed-step loop)
                                     v
+-------------------------------------------------------------------------+
| PURE SIMULATION CORE  (Node + browser; zero DOM, zero Math.random())    |
|  src/sim/      game.js · world.js · car.js · police.js · traffic.js     |
|                missions.js · learner.js (online heat + Markov memory)   |
|  src/ai/       dispatcher.js (learning vs static ambush planner)        |
|  src/core/     rng.js (mulberry32 PRNG) · math2.js (pure 2D math)       |
+-------------------------------------------------------------------------+
```

- **Strict layer isolation:** Enforced automatically by `tools/lint.mjs` (`src/core/`, `src/sim/`, `src/ai/` cannot touch DOM globals, `Math.random()`, `Date.now()`, or presentation modules).
- **Determinism & serialization:** Single seeded `mulberry32` PRNG (`src/core/rng.js`), fixed `1/60 s` step (`Game.step`), frozen tuning tables (`Object.freeze`), versioned validated `RouteLearner.toJSON()` / `RouteLearner.fromJSON()`, and `Game.snapshot()`.
- **Offline bundle:** `neon.bundle.js` is generated deterministically from `src/` via `python3 tools/build_bundle.py` with global identifier collision checking.

Full design invariants: [ARCHITECTURE.md](ARCHITECTURE.md).

---

## Online Learning AI (`src/sim/learner.js` + `src/ai/dispatcher.js`)

Everything the police chief learns lives in [`src/sim/learner.js`](src/sim/learner.js) and updates live in your browser:

- **Spatial heat grid:** 160 px cells over the city, sampled at 10 Hz with lazy exponential decay (90 s half-life) so recent habits outweigh old ones.
- **First-order Markov transition table:** Records directed `from -> to` turns across the 165 intersections. `predictNext()` computes next-turn probabilities; `predictPath(from, 3)` chains a non-backtracking 3-intersection route hypothesis.
- **Confidence (`0..1`):** Combines observation volume with weighted transition-row sharpness.
- **Tactical dispatch:** Every 7 s under heat, [`src/ai/dispatcher.js`](src/ai/dispatcher.js) targets the terminal node of the predicted path with an ambush unit (lights off) and places a roadblock on the approach edge once confidence reaches `0.55`. The static control chief (`?ai=0`) picks a random node within Manhattan radius 4 using the exact same force budget.

---

## Reproducible Benchmarks

### 1. Learning Effectiveness (`npm run bench:ai` / `node tools/benchmark.mjs`)

A scripted bot (`WaypointBot`, real physics, real controls, no teleports) drives a fixed habitual ring route for 24 identical 40-second episodes under both chiefs. An **ambush hit** = the bot passes within 140 px of the chosen node within 12 s of placement.

Seed `20261213`, Node v22.21.1, Linux (`linux-x64`) — bit-identical on any machine:

| Condition | Ambushes placed | Hits | Overall rate | Confidence (start → end) |
|---|---|---|---|---|
| **Learning chief** | 114 | **66** | **57.9%** | 34% → 100% (first vs last episode; thirds-averages 71% → 99% in `docs/benchmark.md`) |
| **Static chief (control)** | 141 | 14 | 9.9% | n/a (ignores memory) |

**The learning chief predicts your route 5.8× more often than the static control (57.9% vs 9.9%; +48.0 percentage points).** Full per-episode data: [`docs/benchmark.md`](docs/benchmark.md) and [`docs/benchmark.json`](docs/benchmark.json).

### 2. Simulation Frame-Time & Learner Latency (`npm run bench:perf` / `node tools/perf_bench.mjs`)

10,000 fixed 60 Hz steps (after 600-step warmup) under full-city active chase load (26 traffic cars, pedestrians, heat ≥ 2.5, chasing + ambush police, online learner), Node v22.21.1 (`linux-x64`):

| Metric | Measured |
|---|---|
| Mean step time | **0.0222 ms** |
| p50 step time | **0.0157 ms** |
| p95 step time | **0.0639 ms** |
| p99 step time | **0.106 ms** (**0.64%** of 16.667 ms 60 fps frame budget) |
| Max step time | **0.593 ms** |
| Throughput | **43,546 steps/s** |
| Online `RouteLearner` update | **0.39 µs/op** (50,000 ops in 19.49 ms) |

Full report: [`docs/perf_benchmark.md`](docs/perf_benchmark.md) and [`docs/perf_benchmark.json`](docs/perf_benchmark.json).

---

## Verification & Testing

| Command | What it verifies |
|---|---|
| `npm run build` | Rebuilds `neon.bundle.js` from 22 ES modules and checks for top-level name collisions |
| `npm run lint` | `node --check` on all 36 JS/MJS files + bundle, pure-sim boundary isolation, zero `innerHTML`/`eval`, LF & formatting hygiene |
| `npm test` | **62 tests (`node --test`, 0 failures)** across 10 test files: RNG, procedural city graph, drift physics & collisions, learner decay/convergence/bounds, dispatcher placement, missions, traffic/pedestrians, `RouteLearner` JSON serialization/corruption rejection, defensive input guards, frozen configs, and full-game bit-identical replay |
| `npm run bench` | Reproduces both the AI learning benchmark and the simulation frame-time p50/p95/p99 benchmark |
| `make verify` / `npm run verify` | Runs the complete pipeline end-to-end (also wired in [`.github/workflows/ci.yml`](.github/workflows/ci.yml)) |

---

## How we used AI

Built for the Ultimate AI Game Hackathon with AI coding agents executing the implementation, per the event rule ("which tools and models you used, and what each one did"):

| Stage | Tool | What it actually did |
|---|---|---|
| Core game, renderer, AI, audio, UI, tools | GLM AI coding agent (ZCode CLI) + Antigravity engineering pass | Authored and refactored the simulation, Canvas 2D renderer, online learner, dispatcher, Web Audio synth, static linter, benchmarks, and OSS governance docs; iterated against automated tests and headless Chromium screenshots |
| Game design & direction | AI agent + human director | The agent proposed 3 concept directions with a 100-point rubric; the human selected this track |
| Tests & benchmarks | AI coding agents | Authored the 62-test deterministic suite, seeded-bot AI benchmark, and frame-time p50/p95/p99 benchmark; all published metrics are machine-generated by `tools/benchmark.mjs` and `tools/perf_bench.mjs` |
| Docs, README, deck & video cards | AI coding agents | Written and typeset programmatically; the human author reviews and approves before submission |

Human role: concept confirmation and final review (**review pending — the author has not yet approved this build**; this line will be updated at submission). No generative art, music, or voice models were used — all visuals are procedural Canvas 2D drawing and all audio is Web Audio synthesis, so every asset is original to this repository.

## Known Limits

- Ambient traffic uses polite yield-and-go logic without traffic lights.
- Police cruisers share the player's car physics model; pressure comes from ambush interception and cornering rather than rubber-banding top speed.
- The AI benchmark measures placement quality ("ambush hit"); in-game busts also depend on player mistakes.
- Touch controls are functional and intentionally minimal (steering zone + 3 buttons).

## License

MIT — see [LICENSE](LICENSE). Original work created for the Ultimate AI Game Hackathon; no third-party game characters, art, maps, music, or code are used.

---

## 中文摘要

《霓虹辖区》（Neon Precinct）是一款零运行时依赖、可离线运行的俯视角开放城市驾驶游戏。核心特性是**浏览器内在线学习的警队 AI**：`RouteLearner` 在本地维护带 90 秒半衰期的空间热力网格与一阶马尔可夫路口转移表，实时预判玩家未来 3 个路口的走向并提前布设伏击警车与路障；右侧 AI 学习面板实时可视化热图、置信度与拦截计划。全仓遵循经典开源工程规范（纯仿真与表现层严格隔离、静态边界检查 `lint`、状态序列化、62 项确定性测试全通、GitHub Actions CI）。服务器实测：学习型警长伏击命中率 **57.9%** vs 静态对照 **9.9%**（**+48.0 个百分点，5.8×**）；60 Hz 固定步长模拟 p99 步耗时仅 **0.106 ms**（占 16.67 ms 帧预算 **0.64%**，吞吐 **43,546 steps/s**）。
