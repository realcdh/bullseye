"""Paired per-person comparison + bootstrap CI from rows_<split>.csv (k = all)."""
import csv, json, random, statistics as st, sys
src, out = sys.argv[1], sys.argv[2]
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
    res['configs'][c] = {'median_error_m': round(st.median(w), 1), 'ci95': boot(w, seed=c), 'median_kept': round(st.median(k), 4),
                         'share_under_50m': round(sum(x < 50 for x in w) / len(w), 3), 'share_over_200m': round(sum(x >= 200 for x in w) / len(w), 3)}
fin, ref = 'final_scatter_R450', 'B2_circle200'
if fin in by and ref in by:
    d = [by[fin][u][0] - by[ref][u][0] for u in users]
    res['paired_final_minus_circle200'] = {'median_m': round(st.median(d), 1), 'ci95': boot(d, seed='paired'), 'people_farther': sum(x > 0 for x in d)}
json.dump(res, open(out, 'w'), indent=1)
print(json.dumps(res, indent=1))
