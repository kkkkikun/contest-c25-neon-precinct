# Contributing to Neon Precinct

Thank you for your interest in contributing. This project follows a **zero-dependency, deterministic-first** engineering standard.

## Development Workflow

Requirements: Node.js >= 20 and Python 3.10+ (standard library only — no `npm install` or `pip install` needed).

```bash
# Run the full verification gate (bundle + lint + tests + AI & perf benchmarks)
make verify
# or
npm run verify
```

Individual targets:
- `make build` / `npm run build` — regenerate `neon.bundle.js` from `src/`
- `make lint` / `npm run lint` — syntax, architectural boundary, security, and formatting checks
- `make test` / `npm test` — deterministic unit, serialization, edge-case, and replay tests
- `make bench` / `npm run bench` — AI learning benchmark + simulation frame-time p50/p95/p99 benchmark

## Coding & Architectural Rules

1. **Zero runtime dependencies**: Do not add entries to `dependencies` in `package.json` or pull external CDN scripts/assets.
2. **Pure simulation core**: Code in `src/core/`, `src/sim/`, and `src/ai/` must remain pure, deterministic, and runnable in Node.js without DOM APIs, `Math.random()`, or wall-clock timers.
3. **Frozen configuration**: New tuning constants belong in a frozen `Object.freeze({...})` table rather than scattered inline literals.
4. **Defensive invariants**: Validate untrusted or boundary inputs (`dt > 0`, node index bounds, serialized JSON payloads) and throw `TypeError` / `RangeError` with clear messages.
5. **No `innerHTML`**: DOM updates in `src/render/` and `src/ui/` must use `textContent` and explicit DOM nodes.
6. **Bundle sync**: Whenever you modify files under `src/`, run `make build` and include the updated `neon.bundle.js` in the same commit.
7. **Deterministic tests**: Every simulation feature or bug fix must include a deterministic test in `tests/` (and pass `tests/determinism.test.mjs`).

## Commit & Pull Request Checklist

- [ ] `make verify` passes with zero warnings or errors
- [ ] `git diff --exit-code neon.bundle.js` is clean after `make build`
- [ ] No secrets, tokens, or local machine paths introduced
- [ ] Public documentation (`README.md`, `ARCHITECTURE.md`, `CHANGELOG.md`) updated if behavior or metrics changed
