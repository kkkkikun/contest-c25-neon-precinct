# Architecture notes

## Layers

| Layer | Path | Rule |
|---|---|---|
| Simulation | `src/sim/`, `src/ai/` | Pure logic. No DOM, no `Math.random`, no timers. All randomness from the seeded `Rng`; all state changes go through `Game.step(dt, controls)` with the fixed step `STEP = 1/60`. |
| Presentation | `src/render/`, `src/ui/`, `src/audio/` | Reads sim state, never writes it. Particles/camera shake are cosmetic and never feed back. |
| Glue | `src/main.js` | Fixed-step accumulator loop, event routing (sim events → audio/fx/HUD toasts), lifecycle (title → drive → busted → next run with the same learner). |

## Determinism

- `src/core/rng.js` — mulberry32; every stochastic decision in the sim takes the game's `Rng` instance.
- `Game(seed, {episode, learner})` derives dynamics from `seed ^ (episode * 0x9E3779B9)`.
- The learner is deliberately **not** re-seeded per episode: it is the cross-episode memory.
- Test `tests/determinism.test.mjs` replays 1800 steps of a scripted session and asserts bit-identical snapshots (player, police, traffic, mission, learner stats, ambush hits), and asserts divergence when seed or inputs differ.

## Why the police AI is "real" learning

- Memory: a visit-count heat grid (160 px cells, lazily decayed, 90 s half-life) + a Markov transition table over the 165 intersections.
- The model updates in about 10 microseconds per relevant event — it runs every frame inside the game loop with no perceptible cost, entirely client-side.
- Prediction: `predictPath(from, 3)` greedy-chains row argmaxes to hypothesize the next three intersections. The dispatcher commits interception resources to the chain's far end, and a roadblock to its approach edge once confidence ≥ 0.55.
- The panel (`src/render/panel.js`), the route overlay (`drawPredictedRoute`) and the minimap heat all read the *same* learner object the dispatcher uses — there is no separate "display state" to fake.

## The benchmark's experimental design

See `tools/benchmark.mjs`. Both conditions share world seed, bot habit route, episode count/length and heat forcing; they differ only in `learning`. The bot keeps driving after a bust so placement samples stay comparable. Ambush "hit" = the bot passes within 140 px of the chosen node within 12 s. Full JSON with per-episode rows ships in `docs/benchmark.json`.

## Rendering performance

- The static city is rasterized once into 1024 px offscreen tiles (`CityRenderer`) and blitted per frame — typically 4 tiles at 1080p.
- Dynamic draw calls are O(visible entities): ~26 traffic cars, ~60 pedestrians, ≤8 police units.
- The AI panel and minimap redraw at 5 Hz; the world at up to 60 fps.
