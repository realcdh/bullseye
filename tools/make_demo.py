"""Make the demo files: 12 run/ride GPX tracks that start and end at a public park in Palo Alto.

Streets come from OpenStreetMap (Overpass API, ODbL). The "home" is the park's tennis-court corner,
a public place, so the demo never shows anyone's real home. Routes are random walks on the street graph
that turn back toward the start after half the distance (a loop run). Timestamps assume ~5:30 min/km.

usage: python3 tools/make_demo.py demo/
"""
import json, math, random, sys, urllib.request, urllib.parse, datetime, os, heapq

HOME = (37.44445, -122.14030)  # Rinconada Park, Palo Alto (public park)
BOX = (37.425, -122.170, 37.465, -122.110)
OUT = sys.argv[1] if len(sys.argv) > 1 else 'demo'

q = f"""[out:json][timeout:60];
way["highway"~"residential|tertiary|secondary|footway|path|cycleway|living_street|unclassified|service"]({BOX[0]},{BOX[1]},{BOX[2]},{BOX[3]});
(._;>;);out body;"""
cache = os.path.join(os.path.dirname(__file__), '.overpass_cache.json')
if os.path.exists(cache):
    data = json.load(open(cache))
else:
    req = urllib.request.Request('https://overpass-api.de/api/interpreter', data=urllib.parse.urlencode({'data': q}).encode(),
                                 headers={'User-Agent': 'bullseye-demo-maker/1.0'})
    data = json.load(urllib.request.urlopen(req, timeout=120))
    json.dump(data, open(cache, 'w'))

nodes = {e['id']: (e['lat'], e['lon']) for e in data['elements'] if e['type'] == 'node'}
adj = {}
for e in data['elements']:
    if e['type'] != 'way':
        continue
    nd = [n for n in e['nodes'] if n in nodes]
    for a, b in zip(nd, nd[1:]):
        adj.setdefault(a, set()).add(b)
        adj.setdefault(b, set()).add(a)

def d(a, b):
    la1, lo1 = nodes[a] if isinstance(a, int) else a
    la2, lo2 = nodes[b] if isinstance(b, int) else b
    k = math.cos(math.radians(la1))
    return math.hypot((lo2 - lo1) * k, la2 - la1) * 111195

start = min(adj, key=lambda n: d(n, HOME))

def shortest(src, dst):
    dist, prev, pq = {src: 0}, {}, [(0, src)]
    while pq:
        c, u = heapq.heappop(pq)
        if u == dst:
            break
        if c > dist.get(u, 1e18):
            continue
        for v in adj[u]:
            nc = c + d(u, v)
            if nc < dist.get(v, 1e18):
                dist[v], prev[v] = nc, u
                heapq.heappush(pq, (nc, v))
    path, u = [dst], dst
    while u != src:
        u = prev[u]
        path.append(u)
    return path[::-1]

os.makedirs(OUT, exist_ok=True)
rnd = random.Random(20261210)
t0 = datetime.datetime(2026, 11, 9, 6, 40, tzinfo=datetime.timezone.utc) + datetime.timedelta(hours=8)
made = 0
while made < 12:
    target = rnd.uniform(4000, 8000)
    # walk outward with a heading bias, then route home by shortest path
    heading = rnd.uniform(0, 2 * math.pi)
    path, seen, length, u = [start], {start}, 0.0, start
    while length < target / 2:
        cands = [v for v in adj[u] if v not in seen]
        if not cands:
            break
        def score(v):
            la, lo = nodes[v]; la0, lo0 = nodes[u]
            ang = math.atan2(la - la0, (lo - lo0) * math.cos(math.radians(la0)))
            return math.cos(ang - heading) + rnd.uniform(-0.6, 0.6)
        v = max(cands, key=score)
        length += d(u, v); path.append(v); seen.add(v); u = v
        heading += rnd.uniform(-0.25, 0.25)
    if length < 1500:
        continue
    back = shortest(u, start)
    full = path + back[1:]
    total = sum(d(a, b) for a, b in zip(full, full[1:]))
    if total < 3500:
        continue
    # densify to ~8 m spacing and stamp times
    pts, t = [], t0 + datetime.timedelta(days=made * 2, minutes=rnd.randint(-20, 20))
    pace = rnd.uniform(5.0, 6.2) * 60 / 1000  # s per m
    for a, b in zip(full, full[1:]):
        seg = d(a, b); n = max(1, int(seg // 8))
        for i in range(n):
            f = i / n
            la = nodes[a][0] + (nodes[b][0] - nodes[a][0]) * f
            lo = nodes[a][1] + (nodes[b][1] - nodes[a][1]) * f
            pts.append((la, lo, t)); t += datetime.timedelta(seconds=seg / n * pace)
    pts.append((nodes[full[-1]][0], nodes[full[-1]][1], t))
    made += 1
    name = f'Morning run {made:02d}'
    with open(os.path.join(OUT, f'run_{made:02d}.gpx'), 'w') as f:
        f.write('<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="bullseye-demo" xmlns="http://www.topografix.com/GPX/1/1">\n')
        f.write(f'<trk><name>{name}</name><trkseg>\n')
        for la, lo, tt in pts:
            f.write(f'<trkpt lat="{la:.6f}" lon="{lo:.6f}"><time>{tt.strftime("%Y-%m-%dT%H:%M:%SZ")}</time></trkpt>\n')
        f.write('</trkseg></trk>\n</gpx>\n')
    print(name, round(total), 'm', len(pts), 'pts')
