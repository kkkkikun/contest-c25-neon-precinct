# Changelog

All notable changes to Neon Precinct are documented in this file.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [1.1.0] - 2026-12-29

### Added
- Versioned, validated state serialization: `RouteLearner.toJSON()` / `RouteLearner.fromJSON(world, data)` and `Game.snapshot()`.
- Zero-dependency static analyzer (`tools/lint.mjs`) enforcing syntax, pure-simulation layer boundaries, security hygiene (no `innerHTML`/`eval`), and formatting.
- Headless simulation performance benchmark (`tools/perf_bench.mjs`) measuring fixed-step frame-time mean/p50/p95/p99/max and online learner micro-op latency.
- Expanded deterministic test suite (`tests/serialization.test.mjs`, `tests/edge_cases.test.mjs`) covering round-trip serialization, schema rejection, frozen tuning tables, input guards, boundary/penetration physics, and confidence monotonicity.
- Open-source governance and build tooling: `ARCHITECTURE.md`, `CONTRIBUTING.md`, `SECURITY.md`, `CHANGELOG.md`, `Makefile`, expanded `package.json` scripts, and `.github/workflows/ci.yml`.

### Changed
- Froze all simulation tuning tables (`Object.freeze`) and eliminated cross-module magic-number duplication (`DISPATCH_TUNING.WINDOW`, `DISPATCH_TUNING.BARRIER_TTL`, `CAR_TUNING.RADIUS`, `CAR_TUNING.SKID_SPEED`, `LEARNER_CELL`).
- Replaced `innerHTML` in `src/render/hud.js` with pre-built DOM nodes and `textContent`.
- Polished city tile rendering (`src/render/city.js`) by fixing the ground/road overpaint bug and adding rooftop mechanical detail; enhanced player underglow and predicted-route directional chevrons (`src/render/actors.js`).
- Wired gamepad Start button edge-trigger cleanly in `src/ui/input.js` and removed unused imports/dead fields across `src/`.

## [1.0.0] - 2026-12-14

### Added
- Initial Ultimate AI Game Hackathon release: deterministic procedural neon city, arcade drift vehicle physics, ambient traffic and pedestrians, delivery/fare/checkpoint contracts, online RouteLearner + learning/static Dispatcher, Canvas 2D offscreen-tile renderer, live AI Learning Panel, Web Audio procedural synthesizer, EN/中文 i18n, 54-test suite, and seeded-bot AI benchmark.
