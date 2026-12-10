// Why does v2 leak? For each home-end of each file: distance from the first visible point to home.
import fs from 'node:fs'; import path from 'node:path';
import { makeProj, findAnchors, pathLength, dist, METHODS, maskXY, median } from '../src/core.js';
const [, , dataDir, R = '500', umin = '0.7', umax = '0.7'] = process.argv;
const near = [], startOut = [];
let nEnds = 0;
for (const u of fs.readdirSync(dataDir).filter((x) => /^\d+$/.test(x)).sort()) {
  if (+u % 2 === 0) continue; // tuning users only
  const dir = path.join(dataDir, u, 'Trajectory'); if (!fs.existsSync(dir)) continue;
  const raw = fs.readdirSync(dir).filter((f) => f.endsWith('.plt')).sort().map((f) => fs.readFileSync(path.join(dir, f), 'utf8').split(/\r?\n/).slice(6).map((l) => l.split(',')).filter((f) => f.length >= 7).map((f) => ({ lat: +f[0], lon: +f[1] }))).filter((p) => p.length > 20);
  if (raw.length < 10) continue;
  const P = makeProj(raw[0][0].lat, raw[0][0].lon);
  const thin = (xy) => { const o = [xy[0]]; for (const p of xy) if (dist(o[o.length - 1], p) >= 10) o.push(p); return o; };
  const tr = raw.map((p) => thin(p.map(P.xy))).filter((xy) => { const L = pathLength(xy); return L >= 1000 && L <= 50000 && xy.length > 10; });
  if (tr.length < 10) continue;
  const A = findAnchors(tr, 100, 10); if (!A.length) continue;
  const home = [A[0].x, A[0].y];
  const ht = tr.filter((xy) => dist(xy[0], home) < 200 || dist(xy[xy.length - 1], home) < 200);
  if (ht.length < 10) continue;
  const z = METHODS.v2_fixed_secret(home, { R: +R, umin: +umin, umax: +umax }, '', 'secret-' + u)[0];
  for (const xy of ht) {
    const { segs } = maskXY(xy, [z]);
    if (!segs.length) continue;
    for (const [atStart, end, vis] of [[true, xy[0], segs[0][0]], [false, xy[xy.length - 1], segs[segs.length - 1][segs[segs.length - 1].length - 1]]]) {
      if (dist(end, home) >= 200) continue;
      nEnds++;
      near.push(dist(vis, home));
      startOut.push(Math.hypot(end[0] - z.cx, end[1] - z.cy) >= z.R ? 1 : 0);
    }
  }
}
const s = [...near].sort((a, b) => a - b);
console.log(JSON.stringify({ R, umin, umax, homeEnds: nEnds, medianVisibleToHome: Math.round(median(near)), shareVisibleWithin150: +(near.filter((d) => d < 150).length / nEnds).toFixed(3), shareFileEndOutsideZone: +(startOut.reduce((a, b) => a + b, 0) / nEnds).toFixed(3), p10: Math.round(s[Math.floor(s.length * 0.1)]) }));
