# Neon Precinct — Simulation Performance Benchmark

- Runtime: Node v22.21.1 (linux-x64)
- Load: full procedural city (26 traffic cars, pedestrians, active heat >= 2.5, chasing + ambush police, online RouteLearner)
- Sample: 10000 fixed 60 Hz steps after 600-step warmup (16.667 ms frame budget)

| Metric | Value |
|---|---|
| Mean step time | 0.0222 ms |
| p50 step time | 0.0157 ms |
| p95 step time | 0.0639 ms |
| p99 step time | 0.106 ms (0.64% of 60 fps budget) |
| Max step time | 0.593 ms |
| Throughput | 43,546 steps/s |
| Online RouteLearner update | 0.39 us/op (50,000 ops in 19.49 ms) |
