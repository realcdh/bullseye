"""Paired per-person comparison + bootstrap CI from rows_<split>.csv (k = all).
usage: python3 tools/stats.py out/rows_test.csv results/stats_test.json [final config name]"""
import csv, json, random, statistics as st, sys
src, out = sys.argv[1], sys.argv[2]
fin = sys.argv[3] if len(sys.argv) > 3 else 'final'

rows = [r for r in csv.DictReader(open(src)) if r['k'] == 'all']
by = {}
for r in rows:
    by.setdefault(r['cfg'], {})[r['user']] = (float(r['worst']), float(r['kept']))
cfgs = list(by)
users = sorted(set.intersection(*[set(v) for v in by.values()]))
def boot(vals, f=st.median, n=4000, seed='x'):
    rnd = random.Random(seed)  # one seed per quantity, so adding a configuration never moves another's interval
    xs = sorted(f([rnd.choice(vals) for _ in vals]) for _ in range(n))
    return [round(xs[int(n * .025)], 1), round(xs[int(n * .975)], 1)]
res = {'users': len(users), 'configs': {}}
for c in cfgs:
    w = [by[c][u][0] for u in users]; k = [by[c][u][1] for u in users]
    res['configs'][c] = {'no_home_end_left': sum(x == float('inf') for x in w), 'median_error_m': round(st.median(w), 1), 'ci95': boot(w, seed=c), 'median_kept': round(st.median(k), 4),
                         'share_under_50m': round(sum(x < 50 for x in w) / len(w), 3), 'share_over_200m': round(sum(x >= 200 for x in w) / len(w), 3)}
if fin in by:  # final minus every other configuration, same person
    res['final'] = fin
    res['paired'] = {}
    for c in cfgs:
        if c == fin: continue
        # Infinity = every home end was hidden, nothing to attack; inf - inf counts as no change, not NaN
        d = [0.0 if by[fin][u][0] == by[c][u][0] else by[fin][u][0] - by[c][u][0] for u in users]
        res['paired'][c] = {'median_m': round(st.median(d), 1), 'ci95': boot(d, seed='paired|' + c), 'people_farther': sum(x > 0 for x in d)}
json.dump(res, open(out, 'w'), indent=1)
print(json.dumps(res, indent=1))
