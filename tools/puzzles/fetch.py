# Collects easy Lichess puzzles (CC0) one request at a time, politely.
import json, time, urllib.request, sys, os
out = sys.argv[1]
have = {}
if os.path.exists(out):
    for p in json.load(open(out)): have[p['id']] = p
want, tries = 170, 0
while len(have) < want and tries < 400:
    tries += 1
    d = 'easiest' if tries % 2 else 'easier'
    req = urllib.request.Request(f'https://lichess.org/api/puzzle/next?difficulty={d}', headers={'Accept': 'application/json', 'User-Agent': 'school-chess-site puzzle collector'})
    try:
        j = json.load(urllib.request.urlopen(req, timeout=20))
    except urllib.error.HTTPError as e:
        if e.code == 429: time.sleep(65); continue
        time.sleep(5); continue
    except Exception:
        time.sleep(5); continue
    p = j['puzzle']
    if 600 <= p['rating'] <= 1500 and p['id'] not in have and p.get('fen'):
        have[p['id']] = {'id': p['id'], 'rating': p['rating'], 'fen': p['fen'], 'last': p.get('lastMove'), 'moves': p['solution'], 'themes': p['themes']}
        json.dump(list(have.values()), open(out, 'w'))
    time.sleep(1.2)
print('done', len(have), 'after', tries)
