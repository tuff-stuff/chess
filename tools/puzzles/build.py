# Builds data/puzzles.json: puzzles in day order, easiest on Mondays, hardest on Sundays.
# Day 0 of the list is Thursday 1 Jan 2026 (see dayNumber in js/puzzle.js).
# Today's puzzle stays put, and puzzles already in the old list come after all the new ones.
import json, sys, random, os
from datetime import date
src, out = sys.argv[1], sys.argv[2]
today = date.fromisoformat(sys.argv[3]) if len(sys.argv) > 3 else date.today()
day = (today - date(2026, 1, 1)).days

old = json.load(open(out)) if os.path.exists(out) else []
keep = old[day % len(old)] if old else None
seen = {p['id'] for p in old}
ps = [p for p in json.load(open(src)) if not keep or p['id'] != keep['id']]
n = (len(ps) + (1 if keep else 0)) // 7 * 7  # whole weeks, so weekdays stay lined up when the list repeats
drop = len(ps) + (1 if keep else 0) - n
ps.sort(key=lambda p: p['id'] in seen)  # new first, so any extras dropped are old ones
ps = sorted(ps[: len(ps) - drop], key=lambda p: p['rating'])

t = day % n  # today's place in the new list
sizes = [n // 7 - (1 if keep and (t + 3) % 7 == w else 0) for w in range(7)]
rnd = random.Random(2026)
buckets, i = [], 0
for s in sizes:  # bucket 0 = easiest (Monday)
    b = ps[i:i + s]; i += s
    new = [p for p in b if p['id'] not in seen]; rnd.shuffle(new)
    again = [p for p in b if p['id'] in seen]; rnd.shuffle(again)
    buckets.append(new + again)

days = [None] * n
if keep: days[t] = keep
for j in range(1, n + 1):  # from tomorrow onwards, round the whole list
    pos = (t + j) % n
    if days[pos] is None: days[pos] = buckets[(pos + 3) % 7].pop(0)  # Monday = 0; day 0 is a Thursday
slim = [{'id': p['id'], 'rating': p['rating'], 'fen': p['fen'], 'last': p['last'], 'moves': p['moves'], 'themes': p['themes']} for p in days]
json.dump(slim, open(out, 'w'), separators=(',', ':'))
print(len(slim), 'puzzles,', n // 7, 'weeks; today is', keep['id'] if keep else slim[t]['id'])
