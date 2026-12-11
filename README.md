# Bullseye

Before you post a run or ride, Bullseye hides the start and end of your GPX files and then attacks its own output, so you see how far a stranger's best guess of your home lands.

- Try it: https://realcdh.github.io/bullseye/ ("Try 12 demo runs" needs no files)
- Test results: https://realcdh.github.io/bullseye/results.html
- Everything runs in the browser tab. GPX files are never uploaded. The map background asks OpenStreetMap's tile server for the area on screen; untick "map background" to stop that. Your privacy key, radius and start spots are kept in this browser's local storage.

## How it works

1. Load GPX files. Bullseye looks for a spot where 3 or more file ends sit within 150 m (`findAnchors`). With one or two files it uses their most shared end.
2. It runs eight attacks on the files as you might share them today (raw, or with a 200 m circle centred on the start): centre of the cut ends, circle fit, robust circle fit (RANSAC), where the cut tracks point, and four attacks written as if the attacker has read this code ("near arc", "far side", "zone fit", "step from centre").
3. "Hide and attack" (round 4 setting, `v5_secret_jitter`) picks one secret centre per start spot from your privacy key, 50–75 % of the radius (default 400 m) away from it. Each file's circle is nudged up to 50 m from that centre (seeded by the key, the spot and a hash of the file), and each cut is pushed back a further random 0–150 m along the path. The same file with the same key and radius always gets the same cut. The seven attacks run again and the closest guess is shown, with the share of route distance still shared.
4. Download the protected files (points inside the circles removed; times and elevation kept for the rest; GPX extensions such as heart rate are dropped).

## Run locally

```
python3 -m http.server 8000      # then open http://localhost:8000/
```

No build step. `src/core.js` is plain ES module code, shared by the page and the evaluation.

## Reproduce the numbers

```
# 1. GeoLife 1.3 (Microsoft Research, ~313 MB, no login)
curl -L -o geolife.zip "https://download.microsoft.com/download/F/4/8/F4894AA5-FDBC-481E-9285-D5F8C4C4F039/Geolife%20Trajectories%201.3.zip"
unzip -q geolife.zip
# 2. evaluate the published configurations (results/configs.json); odd user ids = tuning half, even = held-out half
node tools/eval.mjs "Geolife Trajectories 1.3/Data" out --split tune
node tools/eval.mjs "Geolife Trajectories 1.3/Data" out --split test
python3 tools/stats.py out/rows_tune.csv results/stats_tune.json final
python3 tools/stats.py out/rows_test.csv results/stats_test.json final
cp out/summary_tune.json out/summary_test.json results/
node tools/make_results.mjs
# 3. round 3: real runs and rides (FitRec Endomondo raw dump, ~2 GB, academic use, not redistributed)
curl -L -o endomondoHR.json.gz "https://mcauleylab.ucsd.edu/public_datasets/gdrive/fitrec/endomondoHR.json.gz"
gzip -dc endomondoHR.json.gz | python3 tools/endomondo_extract.py out/endomondo_tracks.jsonl
python3 tools/endomondo_split.py out/endomondo_tracks.jsonl out/endomondo
node tools/eval.mjs out/endomondo/run out/ext_run --sport run --max-trips 100
node tools/eval.mjs out/endomondo/bike out/ext_bike --sport bike --max-trips 100
python3 tools/stats.py out/ext_run/rows_all.csv results/external_run_stats.json final
python3 tools/stats.py out/ext_bike/rows_all.csv results/external_bike_stats.json final
cp out/ext_run/summary_all.json results/external_run_summary.json; cp out/ext_bike/summary_all.json results/external_bike_summary.json
node tools/make_results.mjs
```

Home stand-in: per person, the median of the densest cluster of 10+ trip ends within 100 m. Trips 1–50 km that start or end within 200 m of it count as home trips. The attacker gets the person's home trips (1, 3, 5, 10 picked at random 5 times, or all) and is told which end is home. The evaluation calls `protectAndAttack` (one start spot per person); the page calls `protectMulti` (several spots); both use the same masking and attack functions.

## What testing changed

Held-out people (47), median distance of the closest attack, share of route distance kept. Round 1 had six attacks; round 2 added the zone-fit attack. Log: `results/history/NOTES.md`.

| Version | Round 1 | Round 2 | What the test showed |
|---|---|---|---|
| Path trim 200 m (like Strava's default) | 73 m | 73 m · 94.9 % | Cut ends still cluster round the door |
| App circle 200 m | 6 m | 5 m · 92.8 % | Robust circle fit finds the centre |
| v1 random radius, centred | 183 m | 28 m · 84.9 % | Zone fit undoes the random radius |
| v2 one secret circle per person | 120 m | 110 m · 85.8 % | RANSAC locks onto the one fixed circle |
| v3 circle leans along usual route | 226 m | 180 m · 81.9 % | Farther, but hides too much route |
| v4 new off-centre circle per file | 223 m | 98 m · 84.5 % | Zone fit: cut points sit on a known-size circle |
| Final: v4 at 400 m + cuts pushed back 0–150 m | — | 112 m · 84.5 % | Chosen on the tuning half only (189 m · 85.6 %) |

95 % intervals and paired comparisons are in `results/stats_test.json`.

Round 4 (2026-12-12): six settings tuned on odd-numbered Endomondo runners (`results/round4_candidates.json`, `round4_tune_run_*`), the pick run once on even-numbered runners, cyclists and GeoLife held-out (`round4_test_*`). Round 5 added an eighth attack aimed at this setting (`attackStep`) and re-ran the same held-out people once (`round5_test_*`); the table shows round 5.

| Held out | Runners, 308 | Cyclists, 253 | GeoLife, 47 |
|---|---|---|---|
| App circle 200 m | 4 m · 94.2 % | 17 m · 98.2 % | 5 m · 92.8 % |
| Path trim 200 m | 45 m · 95.4 % | 60 m · 98.2 % | 73 m · 94.9 % |
| Round 2 setting | 57 m · 85.5 % | 87 m · 95.8 % | 112 m · 84.5 % |
| Now (8 attacks) | 151 m · 86.4 % | 162 m · 95.9 % | 144 m · 84.8 % |

Demo page, 400 keys (`node tools/demo_keys.mjs`): median 179 m, 75 % kept, 10 % of keys under 49 m (200 m circle: 1 m). The demo video was recorded with the round 2 setting.

Round 3 (2026-12-11): the same settings, not re-tuned, run once on real runs and rides from the FitRec Endomondo set. Nobody in it was used for tuning.

| Never tuned on | Runs, 635 people | Rides, 507 people |
|---|---|---|
| Raw file | 6 m | 6 m |
| Path trim 200 m | 43 m · 95.3 % | 61 m · 98.2 % |
| App circle 200 m | 4 m · 94.2 % | 17 m · 98.2 % |
| v2 one secret circle per person | 137 m · 85.7 % | 160 m · 95.8 % |
| Final (unchanged) | 57 m · 85.4 % | 89 m · 95.8 % |

The final beats the 200 m circle for 618 of 635 runners, but 43 % are still within 50 m with all runs shared, and v2, dropped after round 1, does better on runs. `results/external_*_stats.json`.

## Limits

- GeoLife is mostly Beijing commutes and walks from 2007–2012, not runs. Round 3 uses real runs and rides (Endomondo). Home is a stand-in in both (most frequent trip end).
- The round 2 setting reached only 57 m on real runs (round 3); now 151 m on held-out runners with eight attacks. Radius alone does not close the gap: 800 m gives 280 m at 72.7 % kept (`results/round5_radius_curve_run_*`). Still short of the 300 m bar.
- Runners with more than 100 home runs were capped at a random 100.
- Eight attacks, not every attack. The road-network attack of Dhondt et al. (CCS 2022) is not implemented.
- The pre-registered bar (300 m at 85 % route kept) was missed in both rounds: 112 m at 84.5 % now. A radius sweep run afterwards (300–800 m, `results/history/curve_stats_*.json`) reached at most 274 m (tuning half, 700 m, 79.7 % kept): radius alone can't reach the bar.
- In round 1 the held-out half was looked at while comparing versions; in round 2 it was run once, after the choice.
- Short loops lose more route: on the 12 demo runs (about 4 km each) the median over 400 random keys is 190 m with 73 % kept.
- Bullseye trims files. If your watch also syncs the original activity to an app automatically, that copy is not protected.

## Credits

- The masking ideas come from Hassan, Hussain and Bates, USENIX Security 2018 (§6: larger radius, fuzzed intersection points, moved centre). Bullseye keeps one secret centre per start spot, nudges it per file, and runs the attacks on your own files.
- Attack ideas from Hassan et al. 2018 and Dhondt et al., ACM CCS 2022; the zone-fit attack was suggested in review.
- Leaflet 1.9.4 (BSD-2-Clause, `vendor/leaflet/LICENSE`) · map tiles and demo streets © OpenStreetMap contributors (ODbL)
- Microsoft GeoLife Trajectories 1.3 (Zheng et al., Microsoft Research), used for evaluation only, not redistributed
- FitRec Endomondo workouts (Ni, Muhlstein and McAuley, WWW 2019), academic use, round 3 evaluation only, not redistributed
- Built with help from an AI coding assistant (Claude); every number comes from the scripts in `tools/`.

MIT licence (`LICENSE`).
