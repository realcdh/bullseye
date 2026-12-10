# Bullseye

Before you post a run or ride, Bullseye hides the start and end of your GPX files and then attacks its own output, so you see how far a stranger's best guess of your home lands.

- Try it: https://realcdh.github.io/bullseye/ ("Try 12 demo runs" needs no files)
- Test results: https://realcdh.github.io/bullseye/results.html
- Everything runs in the browser tab. GPX files are never uploaded. The map background asks OpenStreetMap's tile server for the area on screen; untick "map background" to stop that.

## How it works

1. Load GPX files. Bullseye looks for a spot where 3 or more file ends sit within 150 m (`findAnchors`).
2. It runs six attacks on the files as you would share them today (raw, or with a 200 m circle centred on the start, like most apps): centre of the cut ends, circle fit, robust circle fit (RANSAC), where the cut tracks point, and two attacks written as if the attacker has read this code.
3. "Hide and attack" gives every file its own circle (default radius 450 m) whose centre sits 25–75 % of the radius away from the start spot, in a direction picked from your privacy key and a hash of the file. The same file always gets the same cut. The six attacks run again and the closest guess is shown, with the share of route distance still shared.
4. Download the protected files (points inside the circles removed, times and elevation kept for the rest).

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
# 2. evaluate (odd user ids = tuning half, even = held-out half)
node tools/eval.mjs "Geolife Trajectories 1.3/Data" out --split tune
node tools/eval.mjs "Geolife Trajectories 1.3/Data" out --split test
python3 tools/stats.py out/rows_test.csv results/stats_test.json
node tools/make_results.mjs
```

The configurations in `results/` were run with `--configs` (see `results/summary_*.json` → `meta.configs`). Home stand-in: per person, the median of the densest cluster of 10+ trip ends within 100 m. Trips 1–50 km that start or end within 200 m of it count as home trips. The attacker gets all home trips of a person and is told which end is home.

## What testing changed

| Version | Held-out best-attack distance | Route kept | What the test showed |
|---|---|---|---|
| Path trim 200 m (like Strava's default) | 73 m | 94.9 % | Cut ends still cluster round the door |
| App circle 200 m (baseline) | 6 m | 92.8 % | Robust circle fit finds the centre |
| v1 random radius, centred | 183 m | 84.9 % | Different radii stop the circle fit; centre and heading attacks remain |
| v2 one secret circle per person | 120 m | 85.8 % | Worse: robust fit locks onto the one fixed circle |
| v3 circle leans along usual route | 226 m | 81.9 % | Farther, but hides too much route |
| Final: new off-centre circle per file | 223 m | 84.5 % | Chosen on the tuning half (211 m, 86.1 %) |

Medians over 47 held-out people; 95 % intervals in `results/stats_test.json`.

## Limits

- GeoLife is mostly Beijing commutes and walks from 2007–2012, not runs. Home is a stand-in (most frequent trip end).
- Six attacks, not every attack. Road-network attacks (Dhondt et al., CCS 2022) are not implemented.
- The pre-registered bar (300 m at 85 % route kept) was missed: 223 m at 84.5 %.
- Short loops lose more route: the 12 demo runs (about 4 km) keep 79 % at 450 m.

## Credits

- Leaflet 1.9.4 (BSD-2-Clause, `vendor/leaflet/LICENSE`) · map tiles and demo streets © OpenStreetMap contributors (ODbL)
- Microsoft GeoLife Trajectories 1.3 (Zheng et al., Microsoft Research) — used for evaluation only, not redistributed
- Attack ideas from Hassan et al., USENIX Security 2018, and Dhondt et al., ACM CCS 2022
- Built with help from an AI coding assistant (Claude); every number comes from the scripts in `tools/`.

MIT licence (`LICENSE`).
