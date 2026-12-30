# Architecture

Neon Precinct is engineered as a **strictly layered, deterministic, zero-dependency** client-side application. Every simulation module executes identically in Node.js (headless tests and benchmarks) and in the browser (60 Hz fixed-step gameplay).

## 1. Layer Boundaries

```
+-------------------------------------------------------------------------+
| PRESENTATION & I/O  (browser-only; reads sim state, never mutates it)   |
|  src/render/   city.js (1024px offscreen tiles) · actors.js · fx.js     |
|                camera.js · minimap.js · panel.js · hud.js               |
|  src/ui/       input.js (keyboard/gamepad/touch) · screens.js · i18n.js |
|  src/audio/    synth.js (Web Audio procedural engine/skid/siren/SFX)    |
+------------------------------------+------------------------------------+
                                     | src/main.js (fixed-step loop + event router)
                                     v
+-------------------------------------------------------------------------+
| PURE SIMULATION CORE  (Node + browser; zero DOM, zero Math.random())    |
|  src/sim/      game.js (orchestrator) · world.js (seeded city graph)    |
|                car.js (drift physics) · police.js · traffic.js          |
|                missions.js · learner.js (online heat + Markov model)    |
|  src/ai/       dispatcher.js (learning vs static ambush planner)        |
|  src/core/     rng.js (mulberry32 PRNG) · math2.js (pure 2D math)       |
+-------------------------------------------------------------------------+
```

**Hard invariants (enforced automatically by `tools/lint.mjs`):**
1. `src/core/`, `src/sim/`, and `src/ai/` MUST NOT reference `window`, `document`, `localStorage`, `navigator`, `Math.random()`, `Date.now()`, or `performance.now()`.
2. `src/core/`, `src/sim/`, and `src/ai/` MUST NOT import from `src/render/`, `src/ui/`, or `src/audio/`.
3. All tuning tables (`CITY`, `DISTRICTS`, `CAR_TUNING`, `LEARNER_CONFIG`, `DISPATCH_TUNING`, `POLICE_TUNING`, `HEAT`, `TRAFFIC`, `PED`, `MISSION_TUNING`) are deeply frozen with `Object.freeze()`.
4. `src/` MUST NOT use `eval()`, `new Function()`, or `.innerHTML =`.

## 2. Determinism Contract

- **Single PRNG**: `Rng` (`src/core/rng.js`) implements 32-bit `mulberry32`. `Game` seeds each episode deterministically via `(seed ^ (episode * 0x9E3779B9)) >>> 0`.
- **Fixed Timestep**: `Game.step(STEP, controls)` with `STEP = 1 / 60` is the sole mutation entry point. Invalid (`<= 0` or non-finite) timesteps throw `RangeError`.
- **Cross-Episode Memory**: `RouteLearner` is intentionally preserved across episodes when a player retries after being busted, so the police chief remembers habits across runs.
- **Serialization**: `RouteLearner.toJSON()` / `RouteLearner.fromJSON(world, data)` persists sparse heat cells and Markov transition rows with schema versioning and bounds validation; `Game.snapshot()` emits a JSON-serializable state snapshot for replay verification.

## 3. Online Police AI (`learner.js` + `dispatcher.js`)

The in-browser police chief runs 100% locally with zero network calls:
- **Spatial Heat Grid**: 160 px cells over the procedural city, updated at 10 Hz (`OBSERVE_EVERY = 6`), with lazy exponential decay (`HALF_LIFE_STEPS = 5400`, 90 s at 60 Hz).
- **First-Order Markov Table**: Directed intersection transitions `from -> to` across the 165-node road graph (`15 x 11`), lazily allocated and decayed on touch.
- **Path Prediction**: `predictPath(from, 3)` greedily chains non-backtracking argmax transitions 3 intersections ahead.
- **Confidence Metric**: `confidence() in [0, 1]` combines observation volume (`1 - exp(-n / 60)`) with weighted row sharpness across active intersections.
- **Dispatch & Control**: Under heat (`>= 1`), every `7 s` (`DISPATCH_TUNING.COOLDOWN`), the learning chief targets the predicted chain's terminal node (and drops a roadblock on the approach edge once `confidence >= 0.55`). The static control chief (`?ai=0` or `learning: false`) picks a random node within Manhattan radius 4 using the exact same force budget.
- **Single Source of Truth**: `AIPanel`, `Minimap`, and `drawPredictedRoute()` read the exact `RouteLearner` and `Dispatcher` objects driving gameplay — no synthetic display state.

## 4. Rendering & Audio Pipeline

- **Tile Cache**: `CityRenderer` rasterizes static city geometry (asphalt, lane markings, crosswalks, sidewalks, parks, neon building rims, deterministic windows) once on demand into `1024 x 1024` offscreen canvases and blits only visible tiles (~4 tiles at 1080p).
- **Dynamic Layer**: Drawn in O(visible entities) per frame (~26 traffic cars, ~50 pedestrians, <=8 police units, player, skids, barriers, mission ring, predicted route chevrons, cosmetic particles).
- **Throttled Telemetry**: HUD updates at ~12 Hz; AI Learning Panel redraws at 5 Hz.
- **Zero-Asset Audio**: `Synth` (`src/audio/synth.js`) synthesizes engine saw/sub oscillators, bandpass noise tire skid, two-tone proximity siren, and event one-shots via Web Audio API on first user gesture.

## 5. Offline Single-File Build

Browsers often block ES module imports on `file://`. `tools/build_bundle.py` concatenates the 22 modules under `src/` in topological dependency order, strips `import`/`export`, asserts global identifier uniqueness across all modules, and wraps the result in a strict IIFE (`neon.bundle.js`) loaded by `index-offline.html`.
