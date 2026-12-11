// Build results.html from results/stats_*.json and results/summary_*.json (numbers are never typed by hand here).
import fs from 'node:fs';
const R = (f) => JSON.parse(fs.readFileSync(new URL('../results/' + f, import.meta.url)));
const st = { tune: R('stats_tune.json'), test: R('stats_test.json') };
const sm = { tune: R('summary_tune.json'), test: R('summary_test.json') };

const ROWS = [
  ['B1_raw', 'Raw file', 'Shared as recorded'],
  ['B3_path_trim200', 'Path trim 200 m', 'First and last 200 m of path removed (like Strava\'s default)'],
  ['B2_circle200', 'App circle 200 m', 'Circle centred on the start spot'],
  ['B2_circle450', 'App circle 450 m', 'Same, with the radius Bullseye uses'],
  ['v1_random_radius', 'v1 random radius', 'Centred on the door, new radius 200–600 m per file'],
  ['v2_one_secret_R500', 'v2 one secret circle', 'One circle per person, moved 350 m off the door'],
  ['v3_lean_R500', 'v3 lean', 'Circle leans the way you usually leave home'],
  ['v4_scatter_R450', 'v4 off-centre per file', 'New off-centre 450 m circle per file'],
  ['final', 'Bullseye (final)', 'v4 at 400 m, each cut pushed back a random 0–150 m'],
];
const fmt = (m) => (m < 1000 ? Math.round(m) + ' m' : (m / 1000).toFixed(2) + ' km');
const pct = (x) => Math.round(x * 1000) / 10 + ' %';

function bars(split, rows = ROWS) {
  const W = 760, rowH = 34, left = 190, max = 320;
  const xs = rows.map(([k, lab]) => ({ lab, v: st[split].configs[k].median_error_m, ci: st[split].configs[k].ci95, kept: st[split].configs[k].median_kept, fin: k === 'final' || k === 'c4_v5' }));
  let s = `<svg viewBox="0 0 ${W} ${xs.length * rowH + 30}" role="img" aria-label="Median distance from home to the attacker's best guess, ${split} people">`;
  xs.forEach((r, i) => {
    const y = i * rowH + 6, w = ((W - left - 120) * Math.min(r.v, max)) / max;
    const c0 = left + ((W - left - 120) * Math.min(r.ci[0], max)) / max, c1 = left + ((W - left - 120) * Math.min(r.ci[1], max)) / max;
    s += `<text x="${left - 8}" y="${y + 18}" text-anchor="end" font-size="14">${r.lab}</text>`;
    s += `<rect x="${left}" y="${y + 4}" width="${Math.max(w, 2)}" height="20" rx="3" fill="${r.fin ? '#13865a' : r.v < 100 ? '#e0312b' : '#8a8f99'}"/>`;
    s += `<line x1="${c0}" x2="${c1}" y1="${y + 14}" y2="${y + 14}" stroke="#16181d" stroke-width="1.5"/>`;
    s += `<text x="${Math.max(left + Math.max(w, 2), c1) + 8}" y="${y + 19}" font-size="14" font-weight="700">${fmt(r.v)}</text>`;
    s += `<text x="${W - 4}" y="${y + 19}" font-size="13" text-anchor="end" fill="#5b6270">${pct(r.kept)} kept</text>`;
  });
  return s + `<text x="${left}" y="${xs.length * rowH + 24}" font-size="12" fill="#5b6270">bar = median over people · line = 95 % bootstrap interval · axis capped at ${max} m</text></svg>`;
}

function byK(split) {
  const keys = [['B1_raw', 'Raw', '#e0312b'], ['B2_circle200', 'App circle 200 m', '#8a8f99'], ['final', 'Bullseye', '#13865a']];
  const ks = ['1', '3', '5', '10', 'all'];
  let t = '<table><tr><th>Files the attacker has</th>' + ks.map((k) => `<th>${k}</th>`).join('') + '</tr>';
  for (const [k, lab] of keys) t += `<tr><td>${lab}</td>` + ks.map((x) => `<td>${fmt(sm[split].summary[k][x].worst.median)}</td>`).join('') + '</tr>';
  return t + '</table>';
}

const p = st.test.paired.B2_circle200;
// Round 3: real runs and rides from Endomondo (FitRec), people never used for tuning, run once
const ext = {};
for (const sp of ['run', 'bike']) {
  try { ext[sp] = { st: R(`external_${sp}_stats.json`), sm: R(`external_${sp}_summary.json`) }; } catch { /* not run */ }
}
// Round 4: the current page setting, picked on odd-numbered runners, checked once on even-numbered runners, riders and GeoLife
const R4 = [['B1_raw', 'Raw file'], ['B3_path_trim200', 'Path trim 200 m'], ['B2_circle200', 'App circle 200 m'], ['c0_final', 'Round 2 setting'], ['c4_v5', 'Bullseye now']];
function r4Section() {
  let r4; try { r4 = { run: R('round5_test_run_stats.json'), bike: R('round5_test_bike_stats.json'), geo: R('round5_test_geolife_stats.json'), tune: R('round4_tune_run_stats.json'), demo: R('demo_keys_round5.json') }; } catch { return ''; }
  let h = `<h2>Bullseye now: held-out people, eight attacks</h2><p>Round 3 showed that one secret circle per person beat a new circle per file on real runs. Round 4 tried six settings on odd-numbered Endomondo runners (${r4.tune.users} people) and kept the one with the farthest best guess among those keeping ≥ 85 % of the route: one secret centre per start spot, 50–75 % of the 400 m radius away, each file's circle nudged up to 50 m from it, cuts pushed back 0–150 m. It was run once on the even-numbered people. Round 5 then added an eighth attack aimed at this setting (fit the shared centre, step the known offset toward the cut ends) and ran the held-out people once more; the numbers below include it. (Round 3 had already shown the round 2 setting on these runners.)</p>`;
  for (const [k, lab] of [['run', 'Runners'], ['bike', 'Riders'], ['geo', 'GeoLife held-out']]) {
    st['r4_' + k] = r4[k];
    const q = r4[k].paired;
    h += `<h3>${lab} — ${r4[k].users} people</h3>${bars('r4_' + k, R4)}<p>Same person, now vs round 2 setting: <b>${fmt(q.c0_final.median_m)}</b> farther (95 % interval ${fmt(q.c0_final.ci95[0])} to ${fmt(q.c0_final.ci95[1])}), farther for ${q.c0_final.people_farther} of ${r4[k].users}.</p>`;
  }
  return h + `<p class="small">12 demo runs on the page, 400 privacy keys: median ${fmt(r4.demo.median)}, 10 % of keys under ${fmt(r4.demo.p10)}, ${pct(r4.demo.keptMedian)} of the route kept.</p>`;
}
function extSection() {
  const keys = Object.keys(ext);
  if (!keys.length) return '';
  let h = `<h2>Round 3: real runs and rides with the round 2 setting, never used for tuning</h2><p>Data: Endomondo workouts from the FitRec dataset (Ni, Muhlstein and McAuley, WWW 2019), academic use, not redistributed. Same home stand-in and settings as above, chosen before this data was opened; run once. Up to 100 home trips per person.</p>`;
  for (const sp of keys) {
    st['ext_' + sp] = ext[sp].st;
    const q = ext[sp].st.paired;
    h += `<h3>${sp === 'run' ? 'Runs' : 'Rides'} — ${ext[sp].st.users} people, ${ext[sp].sm.meta.homeTrips} home trips</h3>${bars('ext_' + sp)}`;
    h += `<p>Same person, Bullseye vs app circle 200 m: <b>${fmt(q.B2_circle200.median_m)}</b> farther (95 % interval ${fmt(q.B2_circle200.ci95[0])}–${fmt(q.B2_circle200.ci95[1])}), farther for ${q.B2_circle200.people_farther} of ${ext[sp].st.users}. Vs path trim 200 m: ${fmt(q.B3_path_trim200.median_m)} (${fmt(q.B3_path_trim200.ci95[0])}–${fmt(q.B3_path_trim200.ci95[1])}), ${q.B3_path_trim200.people_farther} of ${ext[sp].st.users}.</p>`;
  }
  return h;
}
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Bullseye — test results</title><style>
body{font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#16181d;background:#f6f5f1;margin:0}
main{max-width:860px;margin:auto;padding:20px}h1{font-size:26px}h2{font-size:19px;margin-top:28px}
table{border-collapse:collapse;background:#fff;margin:8px 0}td,th{border:1px solid #d9d6cd;padding:4px 8px;text-align:right}td:first-child,th:first-child{text-align:left}
svg{background:#fff;border:1px solid #d9d6cd;border-radius:8px;width:100%;height:auto}.small{color:#5b6270;font-size:14px}a{color:#16181d}
</style></head><body><main>
<p><a href="index.html">← Bullseye</a></p>
<h1>How far does a stranger's guess land from home?</h1>
<p>Data: Microsoft GeoLife 1.3. ${st.tune.users + st.test.users} people had a spot where 10 or more of their trips started or ended (stand-in for home), ${sm.tune.meta.homeTrips + sm.test.meta.homeTrips} such trips in all. Odd-numbered people (${st.tune.users}) were used to choose settings; even-numbered people (${st.test.users}) were held out. The attacker gets every home trip of a person and is told which end of each trip is the home end. In round 2 seven attacks ran, three of them written as if the attacker has read the code (round 5 added an eighth, used in the first section); for each person the one that lands closest counts. Same masking and attack functions (<code>core.js</code>) as the app.</p>
${r4Section()}
<h2>Round 2, GeoLife held-out people (${st.test.users})</h2>${bars('test')}
<p>Bullseye vs the app circle, same person, held out: guess moved <b>${fmt(p.median_m)}</b> farther (median, 95 % interval ${fmt(p.ci95[0])}–${fmt(p.ci95[1])}); farther for ${p.people_farther} of ${st.test.users} people.</p>
<h2>Round 2, GeoLife tuning people (${st.tune.users})</h2>${bars('tune')}
<h2>Round 2: more files, better guess (GeoLife held-out, median)</h2>${byK('test')}
${extSection()}
<p class="small">Pre-registered bar before the first run: best attack ≥ 300 m and ≥ 85 % of route distance kept. The round 2 setting reached ${fmt(st.test.configs.final.median_error_m)} and ${pct(st.test.configs.final.median_kept)} on GeoLife held-out people — short of both — and the round 4 setting is still short of 300 m everywhere. GeoLife trips are Beijing commutes and walks, not runs; home is a stand-in. Raw numbers: <a href="https://github.com/realcdh/bullseye/tree/main/results">results/</a> in the repository.</p>
</main></body></html>`;
fs.writeFileSync(new URL('../results.html', import.meta.url), html);
console.log('results.html written');
