import { parseGPX, toGPX, makeProj, findAnchors, protectMulti, fileHash, dist } from './core.js';

const $ = (id) => document.getElementById(id);
const live = (t) => { $('live').textContent = t; };
const S = { files: [], proj: null, xy: [], anchors: [], base: null, prot: null };
// Round 4 setting (picked on odd-numbered Endomondo runners, checked once on even ones): see results/round4_*.json
const SETTING = { umin: 0.5, umax: 0.75, J: 50, fuzz: 150 };
window.__bullseye = S; // read by the scripted demo

// ---------- map ----------
const map = L.map('map', { zoomControl: true }).setView([37.4445, -122.14], 14);
const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' });
tiles.addTo(map);
$('tiles').addEventListener('change', (e) => (e.target.checked ? tiles.addTo(map) : map.removeLayer(tiles)));
let layer = L.layerGroup().addTo(map);

// ---------- privacy key: one per person, kept in this browser ----------
const WORDS = ['maple', 'harbor', 'pixel', 'tango', 'cedar', 'orbit', 'lumen', 'quartz', 'river', 'falcon', 'ember', 'meadow', 'comet', 'violet', 'summit', 'pepper'];
let key = localStorage.getItem('bullseye-key');
if (!key) {
  const r = crypto.getRandomValues(new Uint32Array(3));
  key = [...r].map((x) => WORDS[x % WORDS.length]).join('-') + '-' + (r[0] % 1000);
  localStorage.setItem('bullseye-key', key);
}
$('key').value = key;
$('key').addEventListener('change', (e) => { localStorage.setItem('bullseye-key', e.target.value.trim()); if (S.prot) protect(); });

// Start spots already protected in this browser: [{lat, lon, id}]. Reusing them keeps "same file, same cut" true
// when you add a file later and the detected spot moves a few metres.
const spots = JSON.parse(localStorage.getItem('bullseye-spots') || '[]');
const savedR = localStorage.getItem('bullseye-radius');
if (savedR) { $('radius').value = savedR; $('rOut').textContent = savedR + ' m'; }

// ---------- loading ----------
const drop = $('drop');
drop.addEventListener('click', () => $('file').click());
drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('file').click(); } });
drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', async (e) => { e.preventDefault(); drop.classList.remove('over'); await readFiles([...e.dataTransfer.files]); });
$('file').addEventListener('change', async (e) => readFiles([...e.target.files]));
$('demo').addEventListener('click', async () => {
  const names = Array.from({ length: 12 }, (_, i) => `run_${String(i + 1).padStart(2, '0')}.gpx`);
  const texts = await Promise.all(names.map((n) => fetch('demo/' + n).then((r) => r.text())));
  load(names.map((n, i) => ({ name: n, text: texts[i] })));
});

async function readFiles(list) {
  const items = await Promise.all(list.filter((f) => /\.gpx$/i.test(f.name)).map(async (f) => ({ name: f.name, text: await f.text() })));
  if (items.length) load(items);
}

function load(items) {
  S.files = items.map((it) => ({ name: it.name, ...parseGPX(it.text) })).filter((f) => f.points.length > 1);
  if (!S.files.length) { live('No track points found in those files.'); return; }
  const p0 = S.files[0].points[0];
  S.proj = makeProj(p0.lat, p0.lon);
  S.xy = S.files.map((f) => f.points.map(S.proj.xy));
  S.ids = S.files.map((f) => fileHash(f.points));
  let found = findAnchors(S.xy, 150, 3);
  const few = !found.length;
  if (few) found = findAnchors(S.xy, 150, 1).slice(0, 1); // one or two files: treat their most shared end as the start spot
  // A start spot you protected before is reused (same place, same name), so the same file keeps the same cut.
  S.anchors = found.map((a) => {
    const s = spots.find((q) => dist(S.proj.xy(q), [a.x, a.y]) < 150);
    if (s) { const p = S.proj.xy(s); return [p[0], p[1], a.count, s.id]; }
    const g = S.proj.ll(a.x, a.y);
    return [a.x, a.y, a.count, `${g.lat.toFixed(4)},${g.lon.toFixed(4)}`];
  });
  $('step1').hidden = false;
  const a = S.anchors[0];
  $('anchorText').innerHTML = few
    ? `<b>${S.files.length} file${S.files.length > 1 ? 's' : ''}</b>. Fewer than 3 start or end points share a spot, so Bullseye treats the blue dot (a start or end of your file) as your start spot. If you leave from home, that dot is your home.`
    : `<b>${S.files.length} files</b>. <b>${a[2]}</b> of their ${S.files.length * 2} start and end points sit within 150 m of one spot (blue).` +
      (S.anchors.length > 1 ? ` ${S.anchors.length - 1} more repeated spot${S.anchors.length > 2 ? 's' : ''} found (work, a friend's place…), protected too.` : '');
  $('step2').hidden = false;
  S.prot = null; $('m1').hidden = true; $('dl').hidden = true; $('links').innerHTML = ''; $('attacks').innerHTML = '';
  baseline();
}

// ---------- step 1: as shared today ----------
$('baseline').addEventListener('change', baseline);
function baseline() {
  if (!S.anchors.length) return;
  const m = $('baseline').value;
  S.base = protectMulti(S.xy, S.anchors, m, { R: 200 }, 'base');
  const w = S.base.perAnchor[0];
  $('e0').textContent = fmt(w.worst);
  live(`Shared as ${m === 'none' ? 'raw files' : 'with a 200 metre circle'}: the attacker's best guess lands ${fmt(w.worst)} from your start spot.`);
  draw(S.base, 'base');
}

// ---------- step 2: Bullseye ----------
$('radius').addEventListener('input', (e) => { $('rOut').textContent = e.target.value + ' m'; if (S.prot) protect(); });
$('go').addEventListener('click', protect);
function protect() {
  const R = +$('radius').value, k = $('key').value.trim() || 'k';
  S.prot = protectMulti(S.xy, S.anchors, 'v5_secret_jitter', { ...SETTING, R, fileIds: S.ids, anchorIds: S.anchors.map((a) => a[3]) }, k);
  S.anchors.forEach((a) => { if (!spots.some((s) => s.id === a[3])) { const g = S.proj.ll(a[0], a[1]); spots.push({ lat: g.lat, lon: g.lon, id: a[3] }); } });
  localStorage.setItem('bullseye-spots', JSON.stringify(spots));
  localStorage.setItem('bullseye-radius', String(R));
  const w = S.prot.perAnchor[0];
  $('m1').hidden = false;
  $('e1').textContent = fmt(w.worst);
  $('kept').textContent = `${Math.round(S.prot.kept * 100)} % of your route distance still shared`;
  const names = { centroid: 'Centre of cut ends', circle: 'Circle fit', ransac: 'Robust circle fit', heading: 'Where tracks point', arc: 'Knows-the-code: near arc', mirror: 'Knows-the-code: far side', zone: 'Knows-the-code: zone fit', step: 'Knows-the-code: step from centre' };
  const b = S.base.perAnchor[0];
  $('attacks').innerHTML = '<table><tr><th>Attack</th><th>before</th><th>after</th></tr>' +
    Object.keys(names).map((x) => `<tr><td>${names[x]}</td><td>${fmt(b.errors[x])}</td><td>${fmt(w.errors[x])}</td></tr>`).join('') + '</table>';
  $('dl').hidden = false;
  live(`After Bullseye: the attacker's best guess lands ${fmt(w.worst)} from your start spot. ${Math.round(S.prot.kept * 100)} percent of your route is still shared.`);
  draw(S.prot, 'prot');
}

$('dl').addEventListener('click', () => {
  const links = $('links'); links.innerHTML = '';
  S.prot.segments.forEach((segs, i) => {
    const f = S.files[i];
    // map the kept metric points back to the original points (keeps time and elevation)
    const at = new Map(S.xy[i].map((p, j) => [p, j]));
    const keepSegs = segs.map((seg) => seg.map((p) => f.points[at.get(p)]));
    const blob = new Blob([toGPX(keepSegs, f.name.replace(/\.gpx$/i, ''))], { type: 'application/gpx+xml' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = f.name.replace(/\.gpx$/i, '') + '_bullseye.gpx'; a.textContent = a.download;
    links.appendChild(a);
  });
  live(`${S.prot.segments.length} protected files ready. Each link downloads one file.`);
});

// ---------- drawing ----------
function fmt(m) { return !isFinite(m) ? 'nothing to guess' : m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(2)} km`; }
function ll(p) { const q = S.proj.ll(p[0], p[1]); return [q.lat, q.lon]; }
function drawBase() {
  layer.clearLayers();
  const all = [];
  S.xy.forEach((xy) => { const pts = xy.map(ll); all.push(...pts); L.polyline(pts, { color: '#333', weight: 3, opacity: 0.55 }).addTo(layer); });
  if (all.length) map.fitBounds(all, { padding: [30, 30] });
}
function draw(res, mode) {
  layer.clearLayers();
  const all = [];
  res.segments.forEach((segs) => segs.forEach((s) => { const pts = s.map(ll); all.push(...pts); L.polyline(pts, { color: mode === 'prot' ? '#13865a' : '#333', weight: 3, opacity: 0.6 }).addTo(layer); }));
  if (mode === 'prot') {
    const seen = new Set();
    res.zones.flat().forEach((z) => { const k = z.cx.toFixed(1) + ',' + z.cy.toFixed(1); if (seen.has(k)) return; seen.add(k); L.circle(ll([z.cx, z.cy]), { radius: z.R, color: '#13865a', weight: 1.5, opacity: 0.45, dashArray: '6 6', fill: false }).addTo(layer); });
  }
  S.anchors.forEach((a, i) => {
    L.circleMarker(ll(a), { radius: 8, color: '#fff', weight: 2, fillColor: '#1d4ed8', fillOpacity: 1 }).addTo(layer)
      .bindTooltip(i === 0 ? 'your start spot' : 'repeated spot', { permanent: i === 0, direction: 'left', className: 'home-label', offset: [-8, 0] });
    const w = res.perAnchor[i];
    if (w && w.best) {
      const g = ll(w.guesses[w.best]);
      L.polyline([ll(a), g], { color: '#e0312b', weight: 2, dashArray: '4 4' }).addTo(layer);
      L.circleMarker(g, { radius: 9, color: '#fff', weight: 2, fillColor: '#e0312b', fillOpacity: 1 }).addTo(layer)
        .bindTooltip(`guess · ${fmt(w.worst)}`, { permanent: i === 0, direction: 'right', className: 'guess-label', offset: [8, 0] });
      all.push(g);
    }
  });
  if (all.length) map.fitBounds(all, { padding: [30, 30] });
}
