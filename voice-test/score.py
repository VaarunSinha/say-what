"""Score transcripts. Usage: python3 -I score.py results/<name>.json"""
import json, re, sys, pathlib, collections
root = pathlib.Path(__file__).parent
sent = {s["id"]: s for s in json.loads((root / "sentences.json").read_text())}
def norm(t):
    t = t.lower().replace("’", "'")
    for a, b in [("i'm", "i am"), ("i'll", "i will"), ("i've", "i have"), ("'ve", " have"), ("thief's", "thief has"),
                 ("thief'd", "thief had"), ("i'd", "i had"), ("t.v.", "tv"), ("television", "tv")]:
        t = t.replace(a, b)
    return " ".join(re.sub(r"[^a-z ]", " ", t).split())
def partner(i):  # sentences are listed in right/mistake pairs
    n = int(i); return f"{n + 1 if n % 2 else n - 1:02d}"
rows = json.loads(pathlib.Path(sys.argv[1]).read_text())
tally = collections.defaultdict(collections.Counter); detail = []
for r in rows:
    s = sent[r["id"]]; heard = norm(r["heard"])
    if heard == norm(s["text"]): kind = "kept"
    elif heard == norm(sent[partner(s["id"])]["text"]): kind = "swapped"   # mistake silently fixed, or a right one broken
    else: kind = "garbled"
    g = "mistake" if not s["ok"] else "right"
    for key in [("all", g), (r["condition"], g), (r["voice"], g)] + ([("watch " + s["watch"], g)]):
        tally[key][kind] += 1
    if kind != "kept": detail.append((kind, g, r["voice"], r["condition"], s["text"], r["heard"]))
for (scope, g), c in sorted(tally.items()):
    n = sum(c.values())
    print(f"{scope:14} {g:8} n={n:3}  kept {c['kept']:3} ({100*c['kept']/n:3.0f}%)  swapped {c['swapped']:3}  garbled {c['garbled']:3}")
print()
for d in sorted(detail): print(" | ".join(d))
