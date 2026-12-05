// Cheat watch: spots patterns in recent rated games that often mean someone is boosting a rating.
// Pure, so it's tested; the Admin page feeds it the latest games.
import { plyCount } from './logic.js';

const DAY = 86400000;
export const WATCH = {
  days: 7,         // only games from the last week
  pairGames: 5,    // the same two players at least this often...
  pairShare: 0.8,  // ...with one of them winning this share of the games
  quickPly: 12,    // a loss in 6 moves or fewer each...
  quickWins: 3,    // ...given away this many times to the same winner
  jump: 150,       // rating gained in one category within the week
};

// games: [{ id, white, black, wName, bName, result, reason, endedAt, cat, wRating, bRating, moves, unrated, status }]
// Returns [{ kind: 'pair'|'quick'|'jump', uids, text, gids }], most games first.
export function watchList(games, now, w = WATCH) {
  const rated = games
    .filter(g => g.status === 'over' && !g.unrated && g.reason !== 'abort' && g.endedAt > now - w.days * DAY && g.white && g.black)
    .sort((a, b) => a.endedAt - b.endedAt);
  const name = {};
  for (const g of rated) { name[g.white] = g.wName || '?'; name[g.black] = g.bName || '?'; }
  const winner = g => (g.result === '1-0' ? g.white : g.result === '0-1' ? g.black : null);
  const flags = [];

  // The same two players over and over, with one winning nearly every time.
  const pairs = new Map();
  for (const g of rated) {
    const key = [g.white, g.black].sort().join('|');
    if (!pairs.has(key)) pairs.set(key, []);
    pairs.get(key).push(g);
  }
  for (const [key, list] of pairs) {
    if (list.length < w.pairGames) continue;
    for (const uid of key.split('|')) {
      const won = list.filter(g => winner(g) === uid).length;
      if (won / list.length < w.pairShare) continue;
      const other = key.split('|').find(u => u !== uid);
      flags.push({ kind: 'pair', uids: [uid, other], gids: list.map(g => g.id),
        text: `${name[uid]} beat ${name[other]} in ${won} of their ${list.length} rated games this week.` });
    }
  }

  // Losing on purpose: resigning or running out of time after only a few moves.
  const quick = new Map();
  for (const g of rated) {
    const win = winner(g);
    if (!win || g.reason === 'checkmate' || plyCount(g.moves) > w.quickPly) continue;
    const loser = win === g.white ? g.black : g.white;
    const key = `${win}|${loser}`;
    if (!quick.has(key)) quick.set(key, []);
    quick.get(key).push(g);
  }
  for (const [key, list] of quick) {
    if (list.length < w.quickWins) continue;
    const [win, loser] = key.split('|');
    flags.push({ kind: 'quick', uids: [win, loser], gids: list.map(g => g.id),
      text: `${name[loser]} lost to ${name[win]} ${list.length} times this week within ${w.quickPly / 2} moves, without being checkmated.` });
  }

  // A big rating climb in a short time. Ratings are stored as they were before each game.
  const seen = new Map();
  for (const g of rated) {
    for (const [uid, r] of [[g.white, g.wRating], [g.black, g.bRating]]) {
      if (r == null) continue;
      const key = `${uid}|${g.cat}`;
      if (!seen.has(key)) seen.set(key, { first: r, last: r, gids: [] });
      const s = seen.get(key);
      s.last = r; s.gids.push(g.id);
    }
  }
  for (const [key, s] of seen) {
    const gain = s.last - s.first;
    if (gain < w.jump) continue;
    const [uid, cat] = key.split('|');
    flags.push({ kind: 'jump', uids: [uid], gids: s.gids,
      text: `${name[uid]}'s ${cat} rating went up ${gain} points this week (${s.first} to ${s.last}) over ${s.gids.length} games.` });
  }

  return flags.sort((a, b) => b.gids.length - a.gids.length);
}
