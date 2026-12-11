"""Pull run/bike GPS tracks out of the FitRec Endomondo raw dump (endomondoHR.json.gz, Ni et al., WWW 2019).
usage: gzip -dc endomondoHR.json.gz | python3 tools/endomondo_extract.py out/endomondo_tracks.jsonl
Each input line is a Python dict literal; only userId, sport, latitude and longitude are kept. Heart rate,
speed, timestamps and every other field are dropped. Output: one JSON object per workout {"u","s","p":[[lat,lon],...]}."""
import json, re, sys
KEEP = {'run', 'bike'}
num = r"\[([^\]]*)\]"
rx = {k: re.compile(r"'%s':\s*%s" % (k, num)) for k in ('latitude', 'longitude')}
ru = re.compile(r"'userId':\s*(\d+)")
rs = re.compile(r"'sport':\s*'([^']*)'")
n = kept = 0
with open(sys.argv[1], 'w') as out:
    for line in sys.stdin:
        n += 1
        s = rs.search(line)
        if not s or s.group(1) not in KEEP:
            continue
        u = ru.search(line); la = rx['latitude'].search(line); lo = rx['longitude'].search(line)
        if not (u and la and lo):
            continue
        try:
            lat = [float(x) for x in la.group(1).split(',') if x.strip()]
            lon = [float(x) for x in lo.group(1).split(',') if x.strip()]
        except ValueError:
            continue
        pts = [[round(a, 6), round(b, 6)] for a, b in zip(lat, lon) if 1 < abs(a) < 89 and abs(b) <= 180]
        if len(pts) < 20:
            continue
        out.write(json.dumps({'u': int(u.group(1)), 's': s.group(1), 'p': pts}, separators=(',', ':')) + '\n')
        kept += 1
print(json.dumps({'lines': n, 'kept': kept}), file=sys.stderr)
