# Neon Precinct — learning AI benchmark

Bot: scripted driver with a fixed habitual ring route (WaypointBot, real physics, no teleports).
Config: seed 20261213, 24 episodes x 40 s, identical for both conditions.
Metric: an ambush "hit" = the bot passes within 140 px of the node the chief chose, within 12 s of placement.
Busts are tallied with their times; the bot continues driving after a bust so every episode yields
full-length placement data (identical treatment for both conditions).

| Condition | Placed | Hits | Overall rate | First third | Last third | Busts | Mean first bust | Confidence (start→end) |
|---|---|---|---|---|---|---|---|---|
| Learning chief | 114 | 66 | 57.9% | 56.7% | 58.8% | 1 | 34.6 s | 71% → 99% |
| Static chief (control) | 141 | 14 | 9.9% | 6.3% | 6.3% | 1 | 34.9 s | n/a (ignores memory) |

Verdict: learning beats static by 48.0 percentage points overall; learning chief improved 2.1 pp from first to last third.

Per-episode data lives in benchmark.json.
