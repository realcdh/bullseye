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

## Round 3 (real runs and rides, 2026-12-11, run once)
- Pre-registered before the full run: same `results/configs.json`, no re-tuning, FitRec Endomondo raw dump (Ni et al., WWW 2019),
  sport run (main) and bike, same home stand-in, up to 100 home trips per person, everyone counts (nobody was used for tuning).
  Pass: the old bar (300 m, 85 %); the problem is real if raw, 200 m circle and 200 m path trim are all < 100 m; the final must beat
  the circle and the trim for the same person with a 95 % interval above 0. A loader smoke test used 4 runners from the first 30 MB.
- Runs, 635 people: raw 6 m, trim 43 m, circle 4 m, final 57 m at 85.4 % kept. Final − circle +50 m (46–53), 618/635;
  final − trim +15 m (10–20), 398/635. Bar missed (57 m). v2 (one secret circle per person) 137 m beat the final by 59 m.
- Rides, 507 people: final 89 m at 95.8 %; v2 160 m.
- stats.py: a person whose every home end was hidden gets Infinity; inf − inf now counts as 0 instead of NaN (GeoLife numbers unchanged).

## Round 4 (secret centre + per-file nudge, 2026-12-12)
- Pre-registered: candidates `../round4_candidates.json` on odd-numbered Endomondo runners only; pick = farthest best-attack median
  with >= 85 % kept (ties within 5 m -> higher kept). Run the pick once on even-numbered runners, cyclists and GeoLife held-out.
  Switch the page to it only if, on held-out runners, pick - round 2 setting > 0 for the same person with a 95 % interval above 0.
- Tuning (327 runners): round 2 setting 55 m; v2 136 m; v5 J100 134 m; v5 50–75 % J50 152 m at 86.1 % (picked); v5 R450 147 m at 84.7 % (out).
- Held out: runners 156 m (139–171) at 86.4 %, +76 m over round 2 (62–85, 252/308) -> switched. Cyclists 171 m (+51 m).
  GeoLife 144 m (+22 m, -34 to +55: a tie). With one file it is slightly worse than round 2 (311 vs 333 m on runners).
- Bar (300 m) still missed. Caveat: these even-numbered runners had seen the round 2 setting in round 3.
