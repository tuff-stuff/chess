# Builds data/puzzles.json: puzzles in day order, easiest on Mondays, hardest on Sundays.
# Day 0 of the list is Thursday 1 Jan 2026 (see dayNumber in js/puzzle.js).
import json, sys, random
src, out = sys.argv[1], sys.argv[2]
ps = sorted(json.load(open(src)), key=lambda p: p['rating'])
ps = ps[: len(ps) // 7 * 7]  # whole weeks, so weekdays stay lined up when the list repeats
weeks = len(ps) // 7
buckets = [ps[i * weeks:(i + 1) * weeks] for i in range(7)]  # bucket 0 = easiest (Monday)
rnd = random.Random(2026)
for b in buckets: rnd.shuffle(b)
days = []
for i in range(len(ps)):
    weekday = (i + 3) % 7  # Monday = 0; day 0 is a Thursday
    days.append(buckets[weekday].pop())
slim = [{'id': p['id'], 'rating': p['rating'], 'fen': p['fen'], 'last': p['last'], 'moves': p['moves'], 'themes': p['themes']} for p in days]
json.dump(slim, open(out, 'w'), separators=(',', ':'))
print(len(slim), 'puzzles,', weeks, 'weeks')
