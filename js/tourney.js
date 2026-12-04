// Tournament rules: knockout brackets, round robins and Swiss pairings. Pure functions over a plain
// tournament object (the same shape stored at tournaments/{id}), so any player's browser can advance it
// inside a database transaction, and the logic can be tested in Node.
//
// t = { format: 'ko'|'rr'|'swiss', bestOf, thirdPlace, double, rounds, seeding, status, players: { uid: { name, rating } },
//       seeds: [uid], matches: { mid: Match }, round, winner }
// Match = { r, i, a, b, pts: { a, b }, n, games: { gid: 'a'|'b'|'d'|'x' }, winner: 'a'|'b'|'d'|null,
//           status: 'wait'|'ready'|'live'|'done'|'bye', gid, ready: { uid: true }, white: 'a'|'b' }

export const FORMATS = {
  ko: { name: 'Knockout', blurb: 'Win and advance. One loss and you’re out. Ends with a final.' },
  rr: { name: 'Round robin', blurb: 'Everyone plays everyone. Most points wins.' },
  swiss: { name: 'Swiss', blurb: 'A set number of rounds. Each round you face someone on your score.' },
};

const nextPow2 = n => { let p = 2; while (p < n) p *= 2; return p; };

// Standard bracket order so seed 1 and 2 can only meet in the final: [1, 8, 4, 5, 2, 7, 3, 6] for 8.
export function bracketOrder(size) {
  let order = [1, 2];
  while (order.length < size) {
    const n = order.length * 2 + 1;
    order = order.flatMap(s => [s, n - s]);
  }
  return order;
}

export const koRounds = t => Math.log2(nextPow2(Object.keys(t.players || {}).length || 2));

export function roundName(t, r) {
  if (t.format !== 'ko') return `Round ${r}`;
  const left = koRounds(t) - r;
  return left === 0 ? 'Final' : left === 1 ? 'Semifinals' : left === 2 ? 'Quarterfinals' : `Round of ${2 ** (left + 1)}`;
}

function seedOrder(t, rand = Math.random) {
  const ids = Object.keys(t.players);
  if (t.seeding === 'random') {
    for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
    return ids;
  }
  return ids.sort((x, y) => (t.players[y].rating || 0) - (t.players[x].rating || 0) || (t.players[x].at || 0) - (t.players[y].at || 0));
}

const newMatch = (r, i, a, b, white = 'a') => ({ r, i, a: a || null, b: b || null, pts: { a: 0, b: 0 }, n: 0, winner: null, status: a && b ? 'ready' : 'wait', white });
export const matchId = (r, i) => `r${r}m${i}`;

// ---------- starting ----------

export function start(t, now = Date.now(), rand = Math.random) {
  t.seeds = seedOrder(t, rand);
  t.matches = {};
  t.status = 'running';
  t.startedAt = now;
  if (t.format === 'ko') startKO(t, now);
  else if (t.format === 'rr') startRR(t, now);
  else { t.round = 0; nextSwissRound(t, now); }
  return t;
}

function startKO(t, now) {
  const size = nextPow2(t.seeds.length), R = Math.log2(size);
  const order = bracketOrder(size);
  for (let r = 1; r <= R; r++) {
    for (let i = 0; i < size / 2 ** r; i++) {
      const m = r === 1 ? newMatch(1, i, t.seeds[order[2 * i] - 1], t.seeds[order[2 * i + 1] - 1]) : newMatch(r, i);
      if (m.status === 'ready') m.readyAt = now;
      t.matches[matchId(r, i)] = m;
    }
  }
  if (t.thirdPlace && R >= 2) t.matches.third = { ...newMatch(R, 1), third: true };
  // Byes: a lone player in round one goes straight through.
  for (let i = 0; i < size / 2; i++) {
    const m = t.matches[matchId(1, i)];
    if (!m.a || !m.b) { m.status = 'bye'; m.winner = m.a ? 'a' : 'b'; advance(t, matchId(1, i), now); }
  }
}

// Circle method: everyone meets once (twice when double), round by round.
function startRR(t, now) {
  const ids = [...t.seeds];
  if (ids.length % 2) ids.push(null);
  const n = ids.length, rounds = n - 1;
  let count = 0;
  for (let pass = 0; pass < (t.double ? 2 : 1); pass++) {
    const list = [...ids];
    for (let r = 0; r < rounds; r++) {
      for (let k = 0; k < n / 2; k++) {
        let a = list[k], b = list[n - 1 - k];
        if (!a || !b) continue;
        if ((r + k + pass) % 2) [a, b] = [b, a];
        const m = newMatch(pass * rounds + r + 1, count, a, b);
        m.readyAt = now;
        t.matches[matchId(m.r, count++)] = m;
      }
      list.splice(1, 0, list.pop()); // rotate everyone but the first
    }
  }
  t.round = 1;
}

// ---------- Swiss ----------

function nextSwissRound(t, now) {
  t.round = (t.round || 0) + 1;
  const st = standings(t);
  const played = opponents(t);
  const order = t.round === 1 ? [...t.seeds] : st.map(s => s.uid);
  const pool = [...order];
  const ms = [];
  // Bye for the lowest-ranked player who hasn't had one.
  if (pool.length % 2) {
    const byeIdx = [...pool].reverse().findIndex(u => !st.find(s => s.uid === u)?.bye);
    const u = pool.splice(pool.length - 1 - (byeIdx < 0 ? 0 : byeIdx), 1)[0];
    ms.push({ ...newMatch(t.round, 0, u, null), status: 'bye', winner: 'a' });
  }
  if (t.round === 1) {
    const half = pool.length / 2;
    for (let k = 0; k < half; k++) ms.push(newMatch(1, 0, pool[k], pool[k + half], k % 2 ? 'b' : 'a'));
  } else {
    // Pair top-down by score, backtracking so nobody meets the same opponent twice (if at all possible).
    let budget = 20000;
    const pairUp = list => {
      if (!list.length) return [];
      if (--budget < 0) return null;
      const [a, ...rest] = list;
      for (let j = 0; j < rest.length; j++) {
        if (played[a]?.has(rest[j])) continue;
        const sub = pairUp(rest.filter((_, k) => k !== j));
        if (sub) return [[a, rest[j]], ...sub];
      }
      return null;
    };
    const pairs = pairUp(pool) || pool.reduce((acc, u, k) => (k % 2 ? acc : [...acc, [u, pool[k + 1]]]), []);
    for (const [a, b] of pairs) {
      const whites = u => Object.values(t.matches).filter(m => m.status === 'done' && ((m.a === u && m.white === 'a') || (m.b === u && m.white === 'b'))).length;
      ms.push(newMatch(t.round, 0, a, b, whites(a) > whites(b) ? 'b' : 'a'));
    }
  }
  ms.forEach((m, i) => { m.i = i; if (m.status === 'ready') m.readyAt = now; t.matches[matchId(t.round, i)] = m; });
}

function opponents(t) {
  const out = {};
  for (const m of Object.values(t.matches || {})) {
    if (!m.a || !m.b) continue;
    (out[m.a] ||= new Set()).add(m.b);
    (out[m.b] ||= new Set()).add(m.a);
  }
  return out;
}

// ---------- results ----------

// Which side has White in the next game of this match.
export const whiteSide = m => ((m.n % 2 === 0) === (m.white !== 'b') ? 'a' : 'b');

// Records a finished game. Returns false if it was already counted. `g` is the game ({ white, result, reason }).
export function recordGame(t, mid, gid, g, now = Date.now()) {
  const m = t.matches?.[mid];
  if (!m || (m.games && m.games[gid]) || m.status === 'done') return false;
  m.games ||= {};
  m.gid = null;
  m.ready = null;
  if (g.reason === 'abort' || g.result === '*') {
    m.games[gid] = 'x';
    m.status = 'ready';
    m.readyAt = now;
    return true;
  }
  const whiteIs = g.white === m.a ? 'a' : 'b';
  const res = g.result === '1/2-1/2' ? 'd' : (g.result === '1-0') === (whiteIs === 'a') ? 'a' : 'b';
  m.games[gid] = res;
  m.n++;
  if (res === 'd') { m.pts.a += 0.5; m.pts.b += 0.5; } else m.pts[res] += 1;
  decide(t, mid, now);
  return true;
}

function decide(t, mid, now) {
  const m = t.matches[mid];
  if (t.format === 'ko') {
    const best = t.bestOf || 1;
    // Clinched, or all games played and someone leads (extra sudden-death games after a tie).
    if (m.pts.a > best / 2 || (m.n >= best && m.pts.a > m.pts.b)) m.winner = 'a';
    else if (m.pts.b > best / 2 || (m.n >= best && m.pts.b > m.pts.a)) m.winner = 'b';
    if (!m.winner) { m.status = 'ready'; m.readyAt = now; return; }
    m.status = 'done';
    advance(t, mid, now);
  } else {
    m.winner = m.pts.a > m.pts.b ? 'a' : m.pts.b > m.pts.a ? 'b' : 'd';
    m.status = 'done';
    finishRoundIfDone(t, now);
  }
}

// Awards a match without playing (no-show, or the host deciding). side = 'a'|'b'.
export function award(t, mid, side, reason = 'forfeit', now = Date.now()) {
  const m = t.matches?.[mid];
  if (!m || m.status === 'done' || m.status === 'bye' || !m.a || !m.b) return false;
  m.winner = side;
  m.forfeit = reason;
  m.pts[side] = Math.max(m.pts[side], t.format === 'ko' ? Math.floor((t.bestOf || 1) / 2) + 1 : 1);
  m.status = 'done';
  m.gid = null;
  m.ready = null;
  if (t.format === 'ko') advance(t, mid, now); else finishRoundIfDone(t, now);
  return true;
}

function advance(t, mid, now) {
  const m = t.matches[mid];
  const R = koRounds(t);
  const win = m[m.winner], lose = m.winner === 'a' ? m.b : m.a;
  if (m.third || m.r === R) { finishKOIfDone(t, now); return; }
  const next = t.matches[matchId(m.r + 1, Math.floor(m.i / 2))];
  next[m.i % 2 ? 'b' : 'a'] = win;
  if (next.a && next.b && next.status === 'wait') { next.status = 'ready'; next.readyAt = now; }
  if (m.r === R - 1 && t.matches.third && lose) {
    const th = t.matches.third;
    th[m.i % 2 ? 'b' : 'a'] = lose;
    if (th.a && th.b && th.status === 'wait') { th.status = 'ready'; th.readyAt = now; }
  }
}

function finishKOIfDone(t, now) {
  const R = koRounds(t);
  const final = t.matches[matchId(R, 0)];
  if (final.status !== 'done' && final.status !== 'bye') return;
  if (t.matches.third && t.matches.third.status !== 'done') return;
  t.status = 'done';
  t.finishedAt = now;
  t.winner = final[final.winner];
}

function finishRoundIfDone(t, now) {
  const all = Object.values(t.matches);
  if (t.format === 'rr') {
    if (all.every(m => m.status === 'done' || m.status === 'bye')) { t.status = 'done'; t.finishedAt = now; t.winner = standings(t)[0]?.uid || null; }
    return;
  }
  const cur = all.filter(m => m.r === t.round);
  if (!cur.every(m => m.status === 'done' || m.status === 'bye')) return;
  if (t.round >= (t.rounds || 3) || Object.keys(t.players).length < 2) { t.status = 'done'; t.finishedAt = now; t.winner = standings(t)[0]?.uid || null; return; }
  nextSwissRound(t, now);
}

// ---------- reading ----------

// Points, record and tiebreaks per player, best first.
export function standings(t) {
  const rows = {};
  for (const uid of Object.keys(t.players || {})) rows[uid] = { uid, name: t.players[uid].name, rating: t.players[uid].rating, pts: 0, w: 0, d: 0, l: 0, played: 0, bye: false, sb: 0, bh: 0, results: {} };
  const ms = Object.values(t.matches || {}).filter(m => m.status === 'done' || m.status === 'bye');
  for (const m of ms) {
    if (m.status === 'bye') { const u = m[m.winner]; if (rows[u]) { rows[u].pts += 1; rows[u].bye = true; } continue; }
    for (const side of ['a', 'b']) {
      const u = m[side], o = side === 'a' ? 'b' : 'a', row = rows[u];
      if (!row) continue;
      const score = t.format === 'ko' ? (m.winner === side ? 1 : 0) : m.winner === side ? 1 : m.winner === 'd' ? 0.5 : 0;
      row.pts += score; row.played++;
      if (score === 1) row.w++; else if (score === 0.5) row.d++; else row.l++;
      (row.results[m[o]] ||= []).push(score);
    }
  }
  for (const row of Object.values(rows)) {
    for (const [opp, scores] of Object.entries(row.results)) {
      const op = rows[opp]?.pts || 0;
      row.bh += op * scores.length;
      row.sb += scores.reduce((s, x) => s + x * op, 0);
    }
  }
  const list = Object.values(rows);
  if (t.format === 'ko') {
    // Knockout placing: champion, finalist, then by how far you got.
    const reach = {};
    for (const m of Object.values(t.matches || {})) for (const s of ['a', 'b']) if (m[s] && !m.third) reach[m[s]] = Math.max(reach[m[s]] || 0, m.r + (m.winner === s && m.status === 'done' ? 0.5 : 0));
    const th = t.matches?.third;
    return list.sort((x, y) => (y.uid === t.winner) - (x.uid === t.winner) || (reach[y.uid] || 0) - (reach[x.uid] || 0)
      || (th?.status === 'done' ? (th[th.winner] === y.uid) - (th[th.winner] === x.uid) : 0) || y.rating - x.rating);
  }
  return list.sort((x, y) => y.pts - x.pts || y.sb - x.sb || y.bh - x.bh || y.w - x.w || y.rating - x.rating);
}

// The match `uid` should be playing now (ready or live), if any.
export function currentMatch(t, uid) {
  if (t.status !== 'running') return null;
  const mine = Object.entries(t.matches || {}).filter(([, m]) => (m.a === uid || m.b === uid) && m.a && m.b && (m.status === 'ready' || m.status === 'live'));
  mine.sort((x, y) => x[1].r - y[1].r || x[1].i - y[1].i);
  return mine.length ? { mid: mine[0][0], m: mine[0][1] } : null;
}

// Top three finishers once a tournament is over.
export function podium(t) {
  if (t.status !== 'done') return [];
  return standings(t).slice(0, 3).map(s => s.uid);
}
