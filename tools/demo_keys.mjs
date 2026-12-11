// Demo numbers: 400 privacy keys built the way the page builds them (3 words + number), round 4 setting, 12 demo runs.
// usage: node tools/demo_keys.mjs  ->  median, 10th and 90th percentile distance, median route kept, and the key at the median
import fs from 'node:fs';
import { fileURLToPath } from "node:url";
const P = fileURLToPath(new URL("..", import.meta.url));
const C = await import(new URL('../src/core.js', import.meta.url));
const WORDS = ['maple', 'harbor', 'pixel', 'tango', 'cedar', 'orbit', 'lumen', 'quartz', 'river', 'falcon', 'ember', 'meadow', 'comet', 'violet', 'summit', 'pepper'];
const files = Array.from({ length: 12 }, (_, i) => `run_${String(i + 1).padStart(2, '0')}.gpx`).map((n) => C.parseGPX(fs.readFileSync(P + '/demo/' + n, 'utf8')));
const p0 = files[0].points[0], proj = C.makeProj(p0.lat, p0.lon);
const xy = files.map((f) => f.points.map(proj.xy)), ids = files.map((f) => C.fileHash(f.points));
const anchors = C.findAnchors(xy, 150, 3).map((a) => { const g = proj.ll(a.x, a.y); return [a.x, a.y, a.count, `${g.lat.toFixed(4)},${g.lon.toFixed(4)}`]; });
const R = C.rng('demo-keys-2026-12-12');
const res = [];
for (let i = 0; i < 400; i++) {
  const r = [0, 0, 0].map(() => Math.floor(R() * 65536));
  const k = r.map((x) => WORDS[x % WORDS.length]).join('-') + '-' + (r[0] % 1000);
  const q = C.protectMulti(xy, anchors, 'v5_secret_jitter', { umin: 0.5, umax: 0.75, J: 50, fuzz: 150, R: 400, fileIds: ids, anchorIds: anchors.map((a) => a[3]) }, k);
  res.push([q.perAnchor[0].worst, k, q.kept]);
}
const base = C.protectMulti(xy, anchors, 'centred', { R: 200 }, 'base').perAnchor[0].worst;
res.sort((a, b) => a[0] - b[0]);
const ks = res.map((x) => x[2]).sort((a, b) => a - b);
console.log(JSON.stringify({ circle200: base, median: res[199][0], p10: res[39][0], p90: res[359][0], keptMedian: ks[199], medianKey: res[199] }));
