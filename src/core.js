// Bullseye core: parse GPX, find start/end clusters, mask, attack.
// Pure functions, no DOM. The browser app and the Node evaluation import this same file.

const EARTH = 6371008.8;

// ---------- parsing ----------
export function parseGPX(text) {
  const pts = [];
  const re = /<(?:trkpt|rtept)\b([^>]*?)(\/>|>([\s\S]*?)<\/(?:trkpt|rtept)>)/g;
  let m;
  while ((m = re.exec(text))) {
    const attrs = m[1];
    const lat = parseFloat((attrs.match(/lat\s*=\s*["']([^"']+)["']/) || [])[1]);
    const lon = parseFloat((attrs.match(/lon\s*=\s*["']([^"']+)["']/) || [])[1]);
    if (!isFinite(lat) || !isFinite(lon)) continue;
    const body = m[3] || '';
    const tm = body.match(/<time>([^<]+)<\/time>/);
    const el = body.match(/<ele>([^<]+)<\/ele>/);
    pts.push({ lat, lon, t: tm ? tm[1].trim() : null, ele: el ? parseFloat(el[1]) : null });
  }
  const nm = text.match(/<trk>[\s\S]*?<name>([^<]*)<\/name>/);
  return { name: nm ? nm[1] : '', points: pts };
}

export function toGPX(segments, name = 'activity') {
  const esc = (s) => String(s).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
  let out = '<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Bullseye" xmlns="http://www.topografix.com/GPX/1/1">\n';
  out += `<trk><name>${esc(name)}</name>\n`;
  for (const seg of segments) {
    if (!seg.length) continue;
    out += '<trkseg>\n';
    for (const p of seg) {
      out += `<trkpt lat="${p.lat.toFixed(6)}" lon="${p.lon.toFixed(6)}">`;
      if (p.ele != null && isFinite(p.ele)) out += `<ele>${p.ele}</ele>`;
      if (p.t) out += `<time>${esc(p.t)}</time>`;
      out += '</trkpt>\n';
    }
    out += '</trkseg>\n';
  }
  return out + '</trk>\n</gpx>\n';
}

// ---------- geometry (local metric plane) ----------
export function makeProj(lat0, lon0) {
  const k = Math.cos((lat0 * Math.PI) / 180);
  const f = (Math.PI / 180) * EARTH;
  return {
    xy: (p) => [(p.lon - lon0) * f * k, (p.lat - lat0) * f],
    ll: (x, y) => ({ lat: lat0 + y / f, lon: lon0 + x / (f * k) }),
  };
}
export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export function pathLength(xy) {
  let s = 0;
  for (let i = 1; i < xy.length; i++) s += dist(xy[i - 1], xy[i]);
  return s;
}

// deterministic PRNG from a string key (xmur3 + mulberry32)
export function rng(seedStr) {
  let h = 1779033703 ^ seedStr.length;
  for (let i = 0; i < seedStr.length; i++) {
    h = Math.imul(h ^ seedStr.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- anchors: where do this person's files start and end? ----------
// Greedy density clustering of start/end points. Returns [{x,y,count}] sorted by count.
export function findAnchors(tracksXY, radius = 150, minCount = 3) {
  const ends = [];
  tracksXY.forEach((xy) => { if (xy.length) { ends.push(xy[0]); ends.push(xy[xy.length - 1]); } });
  const used = new Array(ends.length).fill(false);
  const anchors = [];
  for (;;) {
    let best = -1, bestN = 0;
    for (let i = 0; i < ends.length; i++) {
      if (used[i]) continue;
      let n = 0;
      for (let j = 0; j < ends.length; j++) if (!used[j] && dist(ends[i], ends[j]) <= radius) n++;
      if (n > bestN) { bestN = n; best = i; }
    }
    if (best < 0 || bestN < minCount) break;
    const members = [];
    for (let j = 0; j < ends.length; j++) if (!used[j] && dist(ends[best], ends[j]) <= radius) { members.push(ends[j]); used[j] = true; }
    anchors.push({ x: median(members.map((p) => p[0])), y: median(members.map((p) => p[1])), count: members.length });
  }
  return anchors;
}

export function median(a) {
  const s = [...a].sort((x, y) => x - y);
  const n = s.length;
  return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : NaN;
}

// ---------- masking ----------
// A zone is {cx, cy, R}. Points inside any zone are removed; the track splits into visible segments.
export function maskXY(xy, zones) {
  const inside = (p) => zones.some((z) => Math.hypot(p[0] - z.cx, p[1] - z.cy) < z.R);
  const segs = [];
  let cur = [];
  const idx = [];
  let curIdx = [];
  for (let i = 0; i < xy.length; i++) {
    if (inside(xy[i])) { if (cur.length) { segs.push(cur); idx.push(curIdx); } cur = []; curIdx = []; }
    else { cur.push(xy[i]); curIdx.push(i); }
  }
  if (cur.length) { segs.push(cur); idx.push(curIdx); }
  return { segs, idx };
}

// Mask one file: zones, or (path_trim) the first and last opt.D metres of path.
// opt.fuzz: every cut a zone makes is pushed back by a further random 0–fuzz m of path, so cut points stop sitting on the circle.
export function maskFile(xy, zones, method, opt, fileKey = '') {
  if (method === 'path_trim') { const s = trimSide(xy, opt.D ?? 200, opt.D ?? 200); return { segs: s.length > 1 ? [s] : [] }; }
  const m = maskXY(xy, zones);
  if (!opt.fuzz) return m;
  const r = rng('f|' + fileKey), n = xy.length;
  const segs = m.segs.map((s, j) => {
    const a = m.idx[j][0] > 0 ? r() * opt.fuzz : 0, b = m.idx[j][m.idx[j].length - 1] < n - 1 ? r() * opt.fuzz : 0;
    return a || b ? trimSide(s, a, b) : s;
  }).filter((s) => s.length > 1);
  return { segs };
}

// Zone builders. `home` = [x,y]; `key` = per-person secret string.
export const METHODS = {
  // B1: share as is
  none: () => [],
  // B3: hide the first and last D metres of path of every file (handled in maskFile, no zone)
  path_trim: () => [],
  // B2: the common app default — a fixed circle centred on the address
  centred: (home, opt) => [{ cx: home[0], cy: home[1], R: opt.R ?? 200 }],
  // v1: a fresh random radius for every file, centred on home
  v1_random_radius: (home, opt, fileKey) => {
    const r = rng('r|' + fileKey);
    return [{ cx: home[0], cy: home[1], R: (opt.Rmin ?? 200) + r() * ((opt.Rmax ?? 600) - (opt.Rmin ?? 200)) }];
  },
  // v1b: a fresh random centre for every file
  v1_random_centre: (home, opt, fileKey) => {
    const r = rng('c|' + fileKey);
    const R = opt.R ?? 400, u = R * (0.25 + 0.5 * r()), a = 2 * Math.PI * r();
    return [{ cx: home[0] + u * Math.cos(a), cy: home[1] + u * Math.sin(a), R }];
  },
  // v4: a fresh centre AND radius for every file, seeded by the file itself + the key
  // (re-sharing the same file gives the same cut; a new file gets a new one)
  v4_scatter: (home, opt, fileKey, key) => {
    const r = rng('s|' + key + '|' + fileKey);
    const R = (opt.Rmin ?? 400) + r() * ((opt.Rmax ?? 600) - (opt.Rmin ?? 400));
    const u = R * ((opt.umin ?? 0.25) + r() * ((opt.umax ?? 0.75) - (opt.umin ?? 0.25))), a = 2 * Math.PI * r();
    return [{ cx: home[0] + u * Math.cos(a), cy: home[1] + u * Math.sin(a), R }];
  },
  // final: same as v1_random_centre; the browser app seeds it with your key + a hash of the file
  scatter: (home, opt, fileKey) => METHODS.v1_random_centre(home, opt, fileKey),
  // v2: one secret offset per person, reused for every file
  v2_fixed_secret: (home, opt, fileKey, key) => {
    const r = rng('k|' + key);
    const R = opt.R ?? 400, u = R * ((opt.umin ?? 0.25) + ((opt.umax ?? 0.75) - (opt.umin ?? 0.25)) * r()), a = 2 * Math.PI * r();
    return [{ cx: home[0] + u * Math.cos(a), cy: home[1] + u * Math.sin(a), R }];
  },
  // v5: one secret centre per person (as v2), then each file's circle is nudged up to opt.J metres from it (seeded by the file)
  v5_secret_jitter: (home, opt, fileKey, key) => {
    const [c] = METHODS.v2_fixed_secret(home, opt, fileKey, key);
    const r = rng('j|' + key + '|' + fileKey), d = (opt.J ?? 100) * Math.sqrt(r()), b = 2 * Math.PI * r();
    return [{ cx: c.cx + d * Math.cos(b), cy: c.cy + d * Math.sin(b), R: c.R }];
  },
  // v3: the zone leans the way this person usually leaves home, so cut ends pile up on the far side.
  // Direction comes from the person's own files (ctx.dir), snapped to 8 compass sectors so it stays put as files are added,
  // plus a secret turn of up to ±22.5° from the key.
  v3_lean: (home, opt, fileKey, key, ctx) => {
    const r = rng('k|' + key);
    const R = opt.R ?? 500, u = R * (opt.u ?? 0.7);
    const sector = Math.round(((ctx && ctx.dir) || 0) / (Math.PI / 4)) * (Math.PI / 4);
    const a = sector + (r() - 0.5) * (Math.PI / 4);
    return [{ cx: home[0] + u * Math.cos(a), cy: home[1] + u * Math.sin(a), R }];
  },
};

// Which way does this person usually leave home? Mean direction from home to where each file first gets `reach` m away.
export function leaveDirection(tracks, home, reach = 500, homeRadius = 200) {
  let sx = 0, sy = 0;
  for (const xy of tracks) {
    for (const [atStart, seq] of [[true, xy], [false, [...xy].reverse()]]) {
      if (dist(seq[0], home) >= homeRadius) continue;
      const p = seq.find((q) => dist(q, home) >= reach);
      if (!p) continue;
      const d = dist(p, home); sx += (p[0] - home[0]) / d; sy += (p[1] - home[1]) / d;
    }
  }
  return Math.atan2(sy, sx);
}

// After masking, extra trim: drop a further stretch of path from each cut end (v3 option).
export function trimEnds(seg, meters) {
  if (!meters) return seg;
  let a = 0, s = 0;
  while (a < seg.length - 1 && s < meters) { s += dist(seg[a], seg[a + 1]); a++; }
  let b = seg.length - 1; s = 0;
  while (b > a && s < meters) { s += dist(seg[b], seg[b - 1]); b--; }
  return seg.slice(a, b + 1);
}

// ---------- attacks ----------
// Input: list of "end observations" {p:[x,y], dir:[dx,dy]} — the visible point next to the hidden home end,
// and the unit direction pointing from the visible track toward the hidden part.
export function endObservation(seg, atStart, lookback = 60) {
  if (!seg.length) return null;
  const p = atStart ? seg[0] : seg[seg.length - 1];
  let q = p, s = 0;
  if (atStart) { for (let i = 1; i < seg.length && s < lookback; i++) { s += dist(seg[i - 1], seg[i]); q = seg[i]; } }
  else { for (let i = seg.length - 2; i >= 0 && s < lookback; i--) { s += dist(seg[i + 1], seg[i]); q = seg[i]; } }
  const dx = p[0] - q[0], dy = p[1] - q[1], n = Math.hypot(dx, dy);
  return { p, dir: n > 1 ? [dx / n, dy / n] : null };
}

export function attackCentroid(obs) {
  const n = obs.length;
  return [obs.reduce((s, o) => s + o.p[0], 0) / n, obs.reduce((s, o) => s + o.p[1], 0) / n];
}

// Kasa algebraic circle fit through the visible end points
export function attackCircle(obs) {
  if (obs.length < 3) return attackCentroid(obs);
  const c = attackCentroid(obs);
  let Suu = 0, Svv = 0, Suv = 0, Suuu = 0, Svvv = 0, Suvv = 0, Svuu = 0;
  for (const o of obs) {
    const u = o.p[0] - c[0], v = o.p[1] - c[1];
    Suu += u * u; Svv += v * v; Suv += u * v;
    Suuu += u * u * u; Svvv += v * v * v; Suvv += u * v * v; Svuu += v * u * u;
  }
  const det = Suu * Svv - Suv * Suv;
  if (Math.abs(det) < 1e-6) return c;
  const b1 = 0.5 * (Suuu + Suvv), b2 = 0.5 * (Svvv + Svuu);
  const uc = (b1 * Svv - b2 * Suv) / det, vc = (Suu * b2 - Suv * b1) / det;
  if (!isFinite(uc) || Math.hypot(uc, vc) > 5000) return c;
  return [c[0] + uc, c[1] + vc];
}

// Least-squares meeting point of the lines that continue each track into the hidden zone
export function attackHeading(obs) {
  const L = obs.filter((o) => o.dir);
  if (L.length < 2) return attackCentroid(obs);
  let a11 = 0, a12 = 0, a22 = 0, b1 = 0, b2 = 0;
  for (const o of L) {
    const [dx, dy] = o.dir;
    const m11 = 1 - dx * dx, m12 = -dx * dy, m22 = 1 - dy * dy;
    a11 += m11; a12 += m12; a22 += m22;
    b1 += m11 * o.p[0] + m12 * o.p[1];
    b2 += m12 * o.p[0] + m22 * o.p[1];
  }
  const det = a11 * a22 - a12 * a12;
  if (Math.abs(det) < 1e-3 * L.length * L.length) return attackCentroid(obs);
  const g = [(b1 * a22 - b2 * a12) / det, (a11 * b2 - a12 * b1) / det];
  const c = attackCentroid(obs);
  return dist(g, c) > 3000 ? c : g;
}

// Robust circle fit: try circles through triples of cut ends, keep the one most ends sit on (within 25 m),
// refit on those. Deterministic (fixed seed) so the browser and the evaluation give the same answer.
export function attackRansac(obs, tol = 25, iters = 300) {
  const P = obs.map((o) => o.p);
  if (P.length < 4) return attackCircle(obs);
  const r = rng('ransac|' + P.length);
  let best = null, bestIn = 0;
  for (let it = 0; it < iters; it++) {
    const i = Math.floor(r() * P.length), j = Math.floor(r() * P.length), k = Math.floor(r() * P.length);
    if (i === j || j === k || i === k) continue;
    const c = circle3(P[i], P[j], P[k]);
    if (!c || c[2] > 3000 || c[2] < 30) continue;
    let n = 0;
    for (const p of P) if (Math.abs(dist(p, c) - c[2]) < tol) n++;
    if (n > bestIn) { bestIn = n; best = c; }
  }
  if (!best || bestIn < 4) return attackCircle(obs);
  const inl = obs.filter((o) => Math.abs(dist(o.p, best) - best[2]) < tol);
  return attackCircle(inl);
}
function circle3(a, b, c) {
  const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
  if (Math.abs(d) < 1e-9) return null;
  const a2 = a[0] ** 2 + a[1] ** 2, b2 = b[0] ** 2 + b[1] ** 2, c2 = c[0] ** 2 + c[1] ** 2;
  const x = (a2 * (b[1] - c[1]) + b2 * (c[1] - a[1]) + c2 * (a[1] - b[1])) / d;
  const y = (a2 * (c[0] - b[0]) + b2 * (a[0] - c[0]) + c2 * (b[0] - a[0])) / d;
  return [x, y, Math.hypot(a[0] - x, a[1] - y)];
}

// White-box attacks: the attacker has read this code. Bullseye puts the home inside a circle whose centre is moved
// a fraction of the radius away. Cut ends pile up on the arc nearest the home ("arc"), or, if the circle leans along
// the usual route, on the far side ("mirror"). Both guesses step from the fitted centre toward / away from the ends.
function whiteBox(obs, sign) {
  const c = attackRansac(obs), m = attackCentroid(obs);
  const Rest = obs.reduce((s, o) => s + dist(o.p, c), 0) / obs.length;
  const dx = m[0] - c[0], dy = m[1] - c[1], n = Math.hypot(dx, dy);
  if (n < 1e-6 || !isFinite(Rest)) return c;
  const u = 0.7 * Rest;
  return [c[0] + (sign * u * dx) / n, c[1] + (sign * u * dy) / n];
}
export const attackArc = (obs) => (obs.length < 3 ? attackCentroid(obs) : whiteBox(obs, +1));
export const attackMirror = (obs) => (obs.length < 3 ? attackCentroid(obs) : whiteBox(obs, -1));
// Round 5, written against the current setting: the attacker knows the radius and how far the secret centre sits from home.
// Fit the shared centre (RANSAC), then step the middle of the allowed offset toward the side where the cut ends pile up.
export function attackStep(obs, files, know) {
  if (obs.length < 3 || !know || !(know.uhi > 0)) return attackArc(obs);
  const c = attackRansac(obs), m = attackCentroid(obs);
  const dx = m[0] - c[0], dy = m[1] - c[1], n = Math.hypot(dx, dy);
  if (n < 1e-6) return c;
  const u = ((know.ulo + know.uhi) / 2) * Math.max(...know.Rs);
  return [c[0] + (u * dx) / n, c[1] + (u * dy) / n];
}

// White-box "zone fit": the attacker knows how zones are built (radius or radius range, how far the centre moves, fuzz).
// Each file's cut points must sit on one circle of an allowed radius whose centre lies an allowed distance from home.
// For each file, sample centres that put all its cut points on such a circle, mark every 15 m grid cell an allowed distance
// from one of them, and add up the marks over files; guess = mean of the cells consistent with the most files.
export function attackerKnowledge(method, opt = {}) {
  const fz = opt.fuzz ?? 0;
  const range = (a, b) => { const o = []; for (let x = a; x <= b + 1e-9; x += 25) o.push(x); return o; };
  if (method === 'centred') return { Rs: [opt.R ?? 200], ulo: 0, uhi: 0, fz };
  if (method === 'v1_random_radius') return { Rs: range(opt.Rmin ?? 200, opt.Rmax ?? 600), ulo: 0, uhi: 0, fz };
  if (method === 'v1_random_centre' || method === 'scatter') return { Rs: [opt.R ?? 400], ulo: 0.25, uhi: 0.75, fz };
  if (method === 'v4_scatter') return { Rs: range(opt.Rmin ?? 400, opt.Rmax ?? 600), ulo: opt.umin ?? 0.25, uhi: opt.umax ?? 0.75, fz };
  if (method === 'v2_fixed_secret') return { Rs: [opt.R ?? 400], ulo: opt.umin ?? 0.25, uhi: opt.umax ?? 0.75, fz };
  if (method === 'v5_secret_jitter') { const R = opt.R ?? 400, j = (opt.J ?? 100) / R; return { Rs: [R], ulo: Math.max(0, (opt.umin ?? 0.25) - j), uhi: (opt.umax ?? 0.75) + j, fz }; }
  if (method === 'v3_lean') return { Rs: [opt.R ?? 500], ulo: opt.u ?? 0.7, uhi: opt.u ?? 0.7, fz };
  return null;
}
export function attackZone(obs, files, know) {
  if (!know || !files || !files.length) return attackCentroid(obs);
  const lo = -5, hi = 30 + know.fz, tol = 25, G = 15, Rmax = Math.max(...know.Rs);
  const fs = files.filter((f) => f.length);
  if (!fs.length) return attackCentroid(obs);
  const all = fs.flat(), g0 = [all.reduce((s, p) => s + p[0], 0) / all.length, all.reduce((s, p) => s + p[1], 0) / all.length];
  const half = Math.ceil((2 * Rmax) / G), W = 2 * half + 1, score = new Uint16Array(W * W), mark = new Uint8Array(W * W);
  const steps = know.Rs.length > 1 ? 60 : 90, rhos = [lo, (lo + hi) / 2, hi];
  const ring = (cx, cy, r0, r1) => { // mark grid cells whose distance to (cx, cy) is within [r0, r1]
    const ci = Math.round((cx - g0[0]) / G) + half, cj = Math.round((cy - g0[1]) / G) + half, cr = Math.ceil(r1 / G) + 1;
    for (let i = Math.max(0, ci - cr); i <= Math.min(W - 1, ci + cr); i++) for (let j = Math.max(0, cj - cr); j <= Math.min(W - 1, cj + cr); j++) {
      const d = Math.hypot(g0[0] + (i - half) * G - cx, g0[1] + (j - half) * G - cy);
      if (d >= r0 && d <= r1) mark[i * W + j] = 1;
    }
  };
  for (const pts of fs) {
    mark.fill(0);
    if (pts.length === 1) { // one cut point: home lies in a ring around it
      for (const R of know.Rs) ring(pts[0][0], pts[0][1], Math.max(0, R * (1 - know.uhi) + lo - tol), R * (1 + know.uhi) + hi + tol);
      for (let q = 0; q < mark.length; q++) score[q] += mark[q];
      continue;
    }
    const seen = new Set();
    for (const R of know.Rs) {
      const r0 = know.ulo * R - tol, r1 = know.uhi * R + tol;
      for (let s = 0; s < steps; s++) for (const rho of rhos) {
        const th = (2 * Math.PI * s) / steps, c = [pts[0][0] + (R + rho) * Math.cos(th), pts[0][1] + (R + rho) * Math.sin(th)];
        if (!pts.every((p) => { const d = dist(p, c) - R; return d >= lo && d <= hi; })) continue;
        const id = R + ':' + Math.round(c[0] / 10) + ':' + Math.round(c[1] / 10); // ponytail: 10 m dedupe of sampled centres
        if (seen.has(id)) continue; seen.add(id);
        ring(c[0], c[1], r0, r1);
      }
    }
    for (let q = 0; q < mark.length; q++) score[q] += mark[q];
  }
  let best = 0; for (const v of score) if (v > best) best = v;
  if (!best) return attackCentroid(obs);
  let sx = 0, sy = 0, n = 0;
  for (let i = 0; i < W; i++) for (let j = 0; j < W; j++) if (score[i * W + j] === best) { sx += g0[0] + (i - half) * G; sy += g0[1] + (j - half) * G; n++; }
  return [sx / n, sy / n];
}
// Cut points of one file near an anchor: the home-side ends plus the ends of any gap within 2·Rmax of them.
function fileCuts(xy, segs, a, homeRadius, reach) {
  if (!segs.length) return [];
  const pts = [];
  if (dist(xy[0], a) < homeRadius) pts.push(segs[0][0]);
  if (dist(xy[xy.length - 1], a) < homeRadius) pts.push(segs[segs.length - 1][segs[segs.length - 1].length - 1]);
  if (!pts.length) return [];
  for (let j = 0; j + 1 < segs.length; j++) for (const p of [segs[j][segs[j].length - 1], segs[j + 1][0]]) if (dist(p, pts[0]) < reach) pts.push(p);
  return pts;
}

// every attack is called as f(obs, files, know); only zone uses the last two
export const ATTACKS = { centroid: (o) => attackCentroid(o), circle: (o) => attackCircle(o), ransac: (o) => attackRansac(o), heading: (o) => attackHeading(o), arc: attackArc, mirror: attackMirror, zone: attackZone, step: attackStep };

// ---------- one full round: mask a person's files, attack them, score ----------
// tracks: array of xy arrays (metric). home: [x,y] (true or detected). Returns per-attack error and length kept.
export function protectAndAttack(tracks, home, method, opt = {}, key = 'k', homeRadius = 200) {
  const obs = [], files = [];
  const know = attackerKnowledge(method, opt), reach = 2 * (know ? Math.max(...know.Rs) : 500);
  const ctx = { dir: leaveDirection(tracks, home, opt.R ?? 500, homeRadius) };
  let lenAll = 0, lenKept = 0;
  const out = [];
  tracks.forEach((xy, i) => {
    const zones = METHODS[method](home, opt, key + '|' + i, key, ctx);
    let { segs } = maskFile(xy, zones, method, opt, key + '|' + i);
    if (opt.trim) segs = segs.map((s, j) => {
      const first = j === 0 && dist(xy[0], home) < homeRadius;
      const last = j === segs.length - 1 && dist(xy[xy.length - 1], home) < homeRadius;
      if (!first && !last) return s;
      return trimSide(s, first ? opt.trim : 0, last ? opt.trim : 0);
    }).filter((s) => s.length > 1);
    lenAll += pathLength(xy);
    segs.forEach((s) => (lenKept += pathLength(s)));
    out.push(segs);
    files.push(fileCuts(xy, segs, home, homeRadius, reach));
    if (!segs.length) return;
    if (dist(xy[0], home) < homeRadius) { const o = endObservation(segs[0], true); if (o) obs.push(o); }
    if (dist(xy[xy.length - 1], home) < homeRadius) { const o = endObservation(segs[segs.length - 1], false); if (o) obs.push(o); }
  });
  const res = { kept: lenAll ? lenKept / lenAll : 1, nObs: obs.length, errors: {}, guesses: {}, segments: out };
  if (!obs.length) { for (const k in ATTACKS) res.errors[k] = Infinity; res.worst = Infinity; return res; }
  for (const [k, f] of Object.entries(ATTACKS)) {
    const g = f(obs, files, know);
    res.guesses[k] = g;
    res.errors[k] = dist(g, home);
  }
  res.worst = Math.min(...Object.values(res.errors));
  return res;
}

export function trimSide(seg, startM, endM) {
  let a = 0, s = 0;
  while (startM && a < seg.length - 1 && s < startM) { s += dist(seg[a], seg[a + 1]); a++; }
  let b = seg.length - 1; s = 0;
  while (endM && b > a && s < endM) { s += dist(seg[b], seg[b - 1]); b--; }
  return seg.slice(a, b + 1);
}

// ---------- several start spots (home, work …): protect all, score each ----------
// short content hash for seeding (FNV-1a over the point list)
export function fileHash(points) {
  let h = 2166136261;
  for (const p of points) { const s = p.lat.toFixed(6) + ',' + p.lon.toFixed(6) + ';'; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } }
  return (h >>> 0).toString(36);
}

export function protectMulti(tracks, anchors, method, opt = {}, key = 'k', homeRadius = 200) {
  let lenAll = 0, lenKept = 0;
  const ctxs = anchors.map((a) => ({ dir: leaveDirection(tracks, a, opt.R ?? 500, homeRadius) }));
  const segsAll = [], zonesAll = [];
  const obsBy = anchors.map(() => []), filesBy = anchors.map(() => []);
  const know = attackerKnowledge(method, opt), reach = 2 * (know ? Math.max(...know.Rs) : 500);
  tracks.forEach((xy, i) => {
    const zones = [];
    const fid = opt.fileIds ? opt.fileIds[i] : i;
    anchors.forEach((a, ai) => { const aid = opt.anchorIds ? opt.anchorIds[ai] : ai; zones.push(...METHODS[method](a, opt, key + '|' + aid + '|' + fid, key + '|' + aid, ctxs[ai])); });
    zonesAll.push(zones);
    const { segs } = maskFile(xy, zones, method, opt, key + '|' + fid);
    lenAll += pathLength(xy);
    segs.forEach((s) => (lenKept += pathLength(s)));
    segsAll.push(segs);
    anchors.forEach((a, ai) => filesBy[ai].push(fileCuts(xy, segs, a, homeRadius, reach)));
    if (!segs.length) return;
    anchors.forEach((a, ai) => {
      if (dist(xy[0], a) < homeRadius) { const o = endObservation(segs[0], true); if (o) obsBy[ai].push(o); }
      if (dist(xy[xy.length - 1], a) < homeRadius) { const o = endObservation(segs[segs.length - 1], false); if (o) obsBy[ai].push(o); }
    });
  });
  const perAnchor = anchors.map((a, ai) => {
    const obs = obsBy[ai];
    if (!obs.length) return { errors: {}, guesses: {}, worst: Infinity, best: null, nObs: 0 };
    const errors = {}, guesses = {};
    for (const [k, f] of Object.entries(ATTACKS)) { guesses[k] = f(obs, filesBy[ai], know); errors[k] = dist(guesses[k], a); }
    const best = Object.keys(errors).reduce((x, y) => (errors[x] <= errors[y] ? x : y));
    return { errors, guesses, worst: errors[best], best, nObs: obs.length };
  });
  return { kept: lenAll ? lenKept / lenAll : 1, segments: segsAll, zones: zonesAll, perAnchor };
}
