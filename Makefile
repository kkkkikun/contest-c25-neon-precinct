# Neon Precinct — Makefile
# Zero-dependency build, static analysis, deterministic tests, and benchmarks.

NODE   ?= node
PYTHON ?= python3

.PHONY: all build lint test bench bench-ai bench-perf verify clean help

all: verify

build: ## Rebuild the single-file offline bundle (neon.bundle.js)
	$(PYTHON) tools/build_bundle.py

lint: ## Run zero-dependency syntax, layer-boundary, security, and formatting checks
	$(NODE) tools/lint.mjs

test: ## Run the full deterministic unit, serialization, edge-case, and replay test suite
	$(NODE) --test tests/*.test.mjs

bench-ai: ## Reproduce the seeded-bot learning vs static police AI benchmark
	$(NODE) tools/benchmark.mjs

bench-perf: ## Measure fixed-step simulation frame-time p50/p95/p99 and learner latency
	$(NODE) tools/perf_bench.mjs

bench: bench-ai bench-perf ## Run both AI and performance benchmarks

verify: build lint test bench ## Full verification pipeline (build + lint + test + bench)

clean: ## Remove generated benchmark scratch output under out/
	rm -rf out/benchmark

help: ## Show available targets
	@grep -E '^[a-zA-Z0-9_-]+:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  %-12s %s\n", $$1, $$2}'
