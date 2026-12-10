# Test log

Dates are KST, 2026-12-10. Numbers are medians of the best (closest) attack per person.

## Round 1 (six attacks)
- Pre-registered before the first run: Bullseye passes if the best attack lands >= 300 m from home on held-out people
  while >= 85 % of route distance is kept; the problem is real only if raw files and a centred 200 m circle both land < 100 m.
- Split: odd GeoLife user ids tune, even ids held out.
- Versions v1 (random radius), v2 (one secret circle per person), v3 (lean), v4 (new off-centre 450 m circle per file).
  The held-out half was looked at while comparing these versions.
- Result for v4: 223 m, 84.5 % kept (held out). Bar missed. Files: `round1_six_attacks_*.json`.

## Round 2 (seven attacks)
- A reviewer wrote a zone-fit attack that knows how Bullseye builds circles (`attackZone` in `src/core.js`).
  It cut v4 from 223 m to 98 m on held-out people.
- Pre-registered: candidates c0–c5 (`round2_candidates_configs.json`) run on the tuning half only; pick the largest
  best-attack distance with >= 85 % kept, ties within 5 m go to the higher kept share; then run the held-out half once.
- Tuning results: `round2_candidates_summary_tune.json`. Picked c2: 400 m circle, each cut pushed back a random 0–150 m.
- Held-out, once: 112 m, 84.5 % kept (`../stats_test.json`, config `final`). Bar missed again.

## Radius sweep (after the final held-out run, did not pick anything)

`curve_configs.json`: random-centre circle with 0–150 m fuzz at R = 300, 500, 600, 700, 800 m, run on both halves with all seven attacks. Stats in `curve_stats_tune.json` / `curve_stats_test.json` (the `final` key there just names R700 for the paired column). Tuning half best: 700 m, 274 m, 79.7 % kept. Held-out: 700 m, 237 m, 74.6 % kept.
