"""Split tools/endomondo_extract.py output into one file per person and sport, so the evaluation loads one person at a time.
usage: python3 tools/endomondo_split.py out/endomondo_tracks.jsonl out/endomondo   ->  out/endomondo/<sport>/<userId>.jsonl"""
import json, os, sys
src, dst = sys.argv[1], sys.argv[2]
handles = {}
for line in open(src):
    try:
        w = json.loads(line)
    except ValueError:
        continue
    key = (w['s'], w['u'])
    if key not in handles:
        if len(handles) > 200:
            for h in handles.values(): h.close()
            handles.clear()
        d = os.path.join(dst, w['s']); os.makedirs(d, exist_ok=True)
        handles[key] = open(os.path.join(d, f"{w['u']}.jsonl"), 'a')
    handles[key].write(line if line.endswith('\n') else line + '\n')
for h in handles.values(): h.close()
for s in sorted(os.listdir(dst)):
    print(s, len(os.listdir(os.path.join(dst, s))), 'people')
