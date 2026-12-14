# NEON PRECINCT

**A top-down open-city driving game where the police AI actually learns your routes — in your browser, offline, with zero external AI services.**

You drive contracts through a procedurally generated neon city. Break traffic laws and the heat rises. The police chief watches where you drive, builds a live model of your habits, and starts placing ambush units and roadblocks **on the roads you are about to use**. An on-screen AI panel shows you exactly what it has learned — and a seeded benchmark proves the learning works.

- Playable build (deployed): **https://kkkkikun.github.io/contest-c25-neon-precinct/**
- Public repository: **https://github.com/kkkkikun/contest-c25-neon-precinct**
- Video: see the submission form attachment (real gameplay capture, ≤5 min)

---

## How to play

1. Drive with `W/A/S/D` or arrows. `SPACE` = handbrake (drift). `ENTER` = start / retry.
2. Take contracts: deliveries (stop at the green pickup, reach the gold drop-off), fares, checkpoint runs. Earn cash per contract.
3. Crashing into traffic or pedestrians raises **HEAT** (stars, top-left). Speeding past police raises it too. Police chase; stay in their grip long enough and you are **BUSTED** — one run ends, press ENTER and go again.
4. Watch the **AI LEARNING PANEL** (top-right, toggle with `L`): route heat map, confidence %, observation counts, and the chief's current interception plan drawn on the road ahead of you (pink dashed line, red X = planned ambush point).
5. `M` sound · `P` pause · `C` language (English / 中文) · gamepad (left stick + triggers + A) and touch are supported.

## How to run it

The game is plain HTML + JavaScript with **zero runtime dependencies** — no install, no build, no server, no API keys, and it works offline.

| Way | Steps |
|---|---|
| From the zip | Unzip, open **`index-offline.html`** (single-file build) in any modern browser. |
| From the repo | Open `index.html` (ES modules version) — if your browser blocks modules on `file://`, run `python3 -m http.server` and open `http://localhost:8000`. |
| Reproduce everything | `npm test` (54 tests, ~105 assertions) · `node tools/benchmark.mjs` (re-generates the numbers below) · `python3 tools/build_bundle.py` (rebuilds `neon.bundle.js`). |

URL parameters: `?seed=1234` picks a different city (same seed = same city and same physics replay), `?ai=0` swaps the learning chief for the static control chief (useful to feel the difference yourself).

## The learning AI (the honest core)

Everything the police chief knows lives in [`src/sim/learner.js`](src/sim/learner.js) and updates **while you play, inside your browser** — no API calls, no paid service, no model download:

- **Route heat grid** — 160 px cells over the city, visit counts with exponential decay (90 s half-life), so recent habits matter more than old ones.
- **Markov transition table** — every time you cross an intersection, the model counts `from → to`. `predictNext()` turns a row into next-turn probabilities; `predictPath()` chains a 3-intersection hypothesis of where you are going.
- **Confidence** — saturates with observation count, weighted by how peaked the rows are. Shown live in the panel.
- **Dispatch** — [`src/ai/dispatcher.js`](src/ai/dispatcher.js): every 7 s under heat, the chief picks the far end of your predicted path and either redirects a chaser or spawns an ambush unit (lights off, waiting at the node), plus a roadblock on the predicted approach when confident enough. In the **static** control condition it picks a random node near you instead — same budget, no memory.

## Measured: does the learning actually help?

We do not ask you to take our word for it. [`tools/benchmark.mjs`](tools/benchmark.mjs) drives a **scripted bot with a fixed habitual ring route** (real physics, real controls, no teleports) through 24 identical 40-second episodes under two chiefs — one learning, one static (random placements, no memory). An **ambush hit** = the bot passes within 140 px of the node the chief chose within 12 s of the placement (i.e. the chief predicted right, in time to matter).

Seed `20261213`, Node v22.21.1, Linux server (results reproduce bit-identically on any machine — the whole simulation is deterministic):

| Condition | Ambushes placed | Hits | Overall rate | Confidence (start → end) |
|---|---|---|---|---|
| **Learning chief** | 114 | **66** | **57.9 %** | 34 % → 100 % (first vs last episode; thirds-averages in docs/benchmark.md) |
| **Static chief (control)** | 141 | 14 | 9.9 % | n/a (ignores memory) |

**The learning chief predicts your route 5.8× more often than a non-learning one (57.9% vs 9.9%; +48.0 percentage points).** Full per-episode data: [`docs/benchmark.md`](docs/benchmark.md) / regenerate with `node tools/benchmark.mjs`.

Two honest footnotes:
- Within the learning condition the hit rate is already high early (the transition table concentrates after roughly two laps of a consistent habit), so the interesting comparison is **learning vs static**, not episode 1 vs episode 24; we report both.
- In-game busts are *not* the benchmark metric: an ambush unit waiting on your lane usually forces you to slow down or swerve, which the chase units then exploit. The benchmark isolates placement quality on purpose.

## Architecture

```
┌────────────────────── browser ──────────────────────┐
│ src/render/   city tiles · cars · fx · minimap · AI panel   (Canvas 2D, DOM HUD)
│ src/ui/       keyboard + gamepad + touch, screens, i18n (EN/中文)
│ src/audio/    Web Audio synthesis — engine/skid/siren/SFX, zero audio files
│ src/main.js   fixed-step loop (60 Hz), event routing
└───────────────────────────────┬─────────────────────┘
                                │ reads state only
┌───────────────────────────────┴─────────────────────┐
│ src/sim/     deterministic fixed-step simulation     │
│   world.js  seeded procedural city (roads, blocks)   │
│   car.js    arcade drift physics + collisions        │
│   traffic.js ambient cars + pedestrians              │
│   police.js chase/ambush/patrol driving AI           │
│   learner.js ← the learning memory (pure, testable)  │
│   missions.js contracts        game.js  orchestrator │
│ src/ai/      dispatcher: placement + roadblocks      │
└──────────────────────────────────────────────────────┘
```

- `src/sim/` never touches the DOM and imports only its own modules — that is why the same code runs in Node for tests and the benchmark.
- **Determinism**: one seeded RNG (`src/core/rng.js`) feeds the entire simulation; the same seed + same inputs replay bit-identically (tested). This is what makes the seeded-bot benchmark meaningful.
- **Zero runtime dependencies**: no frameworks, no bundler required to develop, no assets — the city is drawn from code, all audio is synthesized (`src/audio/synth.js`).
- `neon.bundle.js` is the generated single-file build for `file://` play; regenerate with `python3 tools/build_bundle.py`.

### Tests

`npm test` → **54 tests, ~105 assertions** (`node --test`, built-in runner, no dev dependencies) covering: RNG determinism and bounds, city generation (connectivity, buildings inside blocks, lane geometry), vehicle physics (accel, brake/reverse, steering, handbrake drift, wall collision), the learner (counts, decay, argmax prediction, confidence saturation), dispatcher placement (learning targets the predicted chain; static scatters; no-setup radius), missions (order, dwell pickup, timeouts, rewards), traffic/pedestrian invariants, and full-game bit-identical replay.

## How we used AI

Built for the Ultimate AI Game Hackathon with an **AI coding agent doing the entire build**, per the event's main rule ("which tools and models you used, and what each one did"):

| Stage | Tool | What it actually did |
|---|---|---|
| All code (sim, render, AI, audio, UI, tests, tools) | GLM, an AI coding agent (ZCode CLI) | Wrote every line of this repository, iterated against failing tests and headless-browser screenshots |
| Game design & direction | AI agent + human director | The agent proposed the concept directions and scoring; the human chose the track. All design decisions are documented in the repo history and docs |
| Testing & benchmark | same agent | Authored the 54-test suite and the seeded-bot benchmark; benchmark numbers above are machine-generated by `tools/benchmark.mjs` |
| Docs, README, video cards | same agent | Written and typeset by the agent; the human reviews and approves before submission |

Human role: concept confirmation and final review (**review pending — the author has not yet approved this build**; this section will be updated at submission). No generated art, music or voice models were used — all visuals are procedural Canvas drawing and all audio is Web Audio synthesis, so every asset is original to this repository.

## Known issues / unfinished

- The traffic AI is polite but simple (no traffic lights; yield-and-go at intersections).
- Police physics use the same car model as the player, so a clean player can outrun chasers indefinitely in straights; pressure comes from ambush placement and corners.
- The benchmark's "ambush hit" measures placement quality; converting hits into busts depends on the player's mistakes, so in-game bust rates are naturally lower than hit rates.
- Touch controls are functional but minimal (steer zone + three buttons).
- The 学习面板 heatmap and the minimap heat overlay read the same memory; they are throttled to 5 Hz for CPU hygiene.

## License

MIT — see [LICENSE](LICENSE). All code, visuals and audio in this repository are original and generated for this hackathon; no third-party game assets, trademarks or characters are used. "Inspired by" classic top-down driving games means the vibe and the ambition, nothing copied.

---

## 中文摘要

《霓虹辖区》是一款俯视角开放城市驾驶游戏：程序化生成的霓虹夜城、漂移手感、送货/接人/计时委托、交通流与行人。核心特色是**会学习的警队 AI**——它在你的浏览器里在线记录你的路线热力图与路口转移习惯（带衰减的频率模型），据此预判你的走向并提前布设伏击单位和路障；右侧 AI 学习面板实时展示它学到的一切。带种子的机器人基准实测：学习型警长对玩家路线的伏击命中率 57.9%，随机布防的对照警长只有 9.9%（+48 个百分点）。零运行时依赖、可离线双击游玩；54 个自动化测试、逐位一致的决定性回放；全部代码/程序化视觉/合成音效由 AI 编码智能体产出，无任何第三方素材。
