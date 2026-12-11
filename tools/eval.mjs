// Evaluate Bullseye on Microsoft GeoLife 1.3 with the same core.js the browser uses.
// usage: node tools/eval.mjs <GeoLife "Data" dir> <out dir> [--split tune|test|all]
//    or: node tools/eval.mjs <tracks.jsonl from tools/endomondo_extract.py> <out dir> --sport run [--max-trips 100]
import fs from 'node:fs';
import path from 'node:path';
import { makeProj, findAnchors, pathLength, dist, protectAndAttack, median, rng } from '../src/core.js';

const [, , dataDir, outDir, ...rest] = process.argv;
const split = rest.includes('--split') ? rest[rest.indexOf('--split') + 1] : 'all';
// --configs takes a JSON string or a .json file; default = results/configs.json (the published runs)
const cfgArg = rest.includes('--configs') ? rest[rest.indexOf('--configs') + 1] : new URL('../results/configs.json', import.meta.url);
const CONFIGS = JSON.parse(typeof cfgArg === 'string' && cfgArg.trim().startsWith('[') ? cfgArg : fs.readFileSync(cfgArg, 'utf8')) || [
  { name: 'none', method: 'none', opt: {} },
  { name: 'centred200', method: 'centred', opt: { R: 200 } },
  { name: 'centred400', method: 'centred', opt: { R: 400 } },
  { name: 'v1_random_radius', method: 'v1_random_radius', opt: { Rmin: 200, Rmax: 600 } },
  { name: 'v1_random_centre', method: 'v1_random_centre', opt: { R: 400 } },
  { name: 'v2_R400', method: 'v2_fixed_secret', opt: { R: 400 } },
];
const SPORT = rest.includes('--sport') ? rest[rest.indexOf('--sport') + 1] : null;
const MAX_TRIPS = rest.includes('--max-trips') ? +rest[rest.indexOf('--max-trips') + 1] : Infinity;
const KS = [1, 3, 5, 10, 'all'];
const REPS = 5;
fs.mkdirSync(outDir, { recursive: true });

function readPlt(file) {
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/).slice(6);
  const pts = [];
  for (const l of lines) {
    const f = l.split(',');
    if (f.length < 7) continue;
    const lat = +f[0], lon = +f[1];
    if (!isFinite(lat) || !isFinite(lon) || lat < 1 || lat > 89) continue;
    pts.push({ lat, lon });
  }
  return pts;
}

// thin to >= 10 m spacing
function thin(xy, step = 10) {
  const out = [xy[0]];
  for (let i = 1; i < xy.length; i++) if (dist(out[out.length - 1], xy[i]) >= step) out.push(xy[i]);
  if (out[out.length - 1] !== xy[xy.length - 1]) out.push(xy[xy.length - 1]);
  return out;
}

// GeoLife: one folder per person. JSONL: one workout per line {"u": person, "s": sport, "p": [[lat, lon], ...]}.
// A folder of <person>.jsonl files (tools/endomondo_split.py) is read one person at a time.
const perFile = fs.statSync(dataDir).isDirectory() && fs.readdirSync(dataDir).some((f) => f.endsWith('.jsonl'));
const jsonl = dataDir.endsWith('.jsonl');
const readWorkouts = (file) => fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
  .filter((w) => !SPORT || w.s === SPORT).map((w) => w.p.map(([lat, lon]) => ({ lat, lon })));
const byPerson = {};
if (jsonl) {
  for (const l of fs.readFileSync(dataDir, 'utf8').split('\n')) {
    if (!l) continue;
    const w = JSON.parse(l);
    if (SPORT && w.s !== SPORT) continue;
    (byPerson[String(w.u)] ||= []).push(w.p.map(([lat, lon]) => ({ lat, lon })));
  }
}
const users = perFile ? fs.readdirSync(dataDir).filter((f) => f.endsWith('.jsonl')).map((f) => f.slice(0, -6)).sort()
  : jsonl ? Object.keys(byPerson).sort() : fs.readdirSync(dataDir).filter((u) => /^\d+$/.test(u)).sort();
function loadPerson(u) {
  if (perFile) return readWorkouts(path.join(dataDir, u + '.jsonl'));
  if (jsonl) return byPerson[u];
  const dir = path.join(dataDir, u, 'Trajectory');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith('.plt')).sort().map((f) => readPlt(path.join(dir, f)));
}
const rows = [];
const userSummary = [];
let nTrips = 0, nUsersUsed = 0;
for (const u of users) {
  const id = +u;
  if (split === 'tune' && id % 2 === 0) continue;
  if (split === 'test' && id % 2 === 1) continue;
  const raw = loadPerson(u).filter((p) => p.length > 20);
  if (raw.length < 10) continue;
  const proj = makeProj(raw[0][0].lat, raw[0][0].lon);
  let tracks = raw.map((p) => thin(p.map(proj.xy)));
  tracks = tracks.filter((xy) => { const L = pathLength(xy); return L >= 1000 && L <= 50000 && xy.length > 10; });
  if (tracks.length < 10) continue;
  const anchors = findAnchors(tracks, 100, 10);
  if (!anchors.length) continue;
  const home = [anchors[0].x, anchors[0].y];
  let homeTrips = tracks.filter((xy) => dist(xy[0], home) < 200 || dist(xy[xy.length - 1], home) < 200);
  if (homeTrips.length < 10) continue;
  if (homeTrips.length > MAX_TRIPS) { const R = rng(`cap|${u}`); homeTrips = homeTrips.map((t) => [R(), t]).sort((a, b) => a[0] - b[0]).slice(0, MAX_TRIPS).map((x) => x[1]); }
  nUsersUsed++; nTrips += homeTrips.length;
  userSummary.push({ user: u, homeTrips: homeTrips.length, medianKm: +(median(homeTrips.map(pathLength)) / 1000).toFixed(2) });
  for (const cfg of CONFIGS) {
    for (const k of KS) {
      const reps = k === 'all' ? 1 : REPS;
      if (k !== 'all' && k > homeTrips.length) continue;
      for (let r = 0; r < reps; r++) {
        let subset = homeTrips;
        if (k !== 'all') {
          const R = rng(`${u}|${k}|${r}`);
          subset = homeTrips.map((t) => [R(), t]).sort((a, b) => a[0] - b[0]).slice(0, k).map((x) => x[1]);
        }
        const res = protectAndAttack(subset, home, cfg.method, cfg.opt, `secret-${u}`);
        const bb = Math.min(res.errors.centroid, res.errors.circle, res.errors.ransac, res.errors.heading);
        rows.push({ user: u, cfg: cfg.name, k: String(k), rep: r, worst: res.worst, blackbox: bb, centroid: res.errors.centroid, circle: res.errors.circle, ransac: res.errors.ransac, heading: res.errors.heading, arc: res.errors.arc, mirror: res.errors.mirror, zone: res.errors.zone, step: res.errors.step, kept: res.kept, nObs: res.nObs });
      }
    }
  }
}

// aggregate: per user, median over reps; then median / quantiles over users
function q(a, p) { const s = [...a].filter(isFinite).sort((x, y) => x - y); if (!s.length) return null; const i = (s.length - 1) * p; const lo = Math.floor(i), hi = Math.ceil(i); return s[lo] + (s[hi] - s[lo]) * (i - lo); }
const summary = {};
for (const cfg of CONFIGS) {
  summary[cfg.name] = {};
  for (const k of KS) {
    const byUser = {};
    rows.filter((r) => r.cfg === cfg.name && r.k === String(k)).forEach((r) => (byUser[r.user] ||= []).push(r));
    const per = Object.values(byUser).map((rs) => ({
      worst: median(rs.map((r) => r.worst)), blackbox: median(rs.map((r) => r.blackbox)), arc: median(rs.map((r) => r.arc)), mirror: median(rs.map((r) => r.mirror)), zone: median(rs.map((r) => r.zone)), centroid: median(rs.map((r) => r.centroid)), circle: median(rs.map((r) => r.circle)), ransac: median(rs.map((r) => r.ransac)), heading: median(rs.map((r) => r.heading)), kept: median(rs.map((r) => r.kept)),
    }));
    if (!per.length) continue;
    const f = (key) => ({ median: +q(per.map((p) => p[key]), 0.5).toFixed(1), p25: +q(per.map((p) => p[key]), 0.25).toFixed(1), p75: +q(per.map((p) => p[key]), 0.75).toFixed(1) });
    summary[cfg.name][k] = {
      users: per.length,
      worst: f('worst'), blackbox: f('blackbox'), arc: f('arc'), mirror: f('mirror'), zone: f('zone'), centroid: f('centroid'), circle: f('circle'), ransac: f('ransac'), heading: f('heading'),
      kept: +q(per.map((p) => p.kept), 0.5).toFixed(4),
      under100: +(per.filter((p) => p.worst < 100).length / per.length).toFixed(3),
      under300: +(per.filter((p) => p.worst < 300).length / per.length).toFixed(3),
    };
  }
}
const meta = { split, sport: SPORT, maxTrips: isFinite(MAX_TRIPS) ? MAX_TRIPS : null, users: nUsersUsed, homeTrips: nTrips, configs: CONFIGS, ks: KS, reps: REPS, generated: new Date().toISOString() };
fs.writeFileSync(path.join(outDir, `summary_${split}.json`), JSON.stringify({ meta, summary }, null, 1));
fs.writeFileSync(path.join(outDir, `users_${split}.json`), JSON.stringify(userSummary, null, 1));
const csv = ['user,cfg,k,rep,worst,blackbox,centroid,circle,ransac,heading,arc,mirror,zone,step,kept,nObs', ...rows.map((r) => [r.user, r.cfg, r.k, r.rep, r.worst, r.blackbox, r.centroid, r.circle, r.ransac, r.heading, r.arc, r.mirror, r.zone, r.step].map((v, i) => (i > 3 ? (+v).toFixed(1) : v)).concat([r.kept.toFixed(4), r.nObs]).join(','))].join('\n');
fs.writeFileSync(path.join(outDir, `rows_${split}.csv`), csv);
console.log(JSON.stringify(meta));
for (const [c, v] of Object.entries(summary)) console.log(c, JSON.stringify(Object.fromEntries(Object.entries(v).map(([k, s]) => [k, [s.worst.median, s.blackbox.median, s.ransac.median, s.zone.median, s.kept]]))));
