// Game review logic: turns engine evaluations into move classifications, accuracy and the coach's words.
// Pure functions (no DOM, no chess.js) so they can be tested in Node.

export const CLASSES = {
  brilliant: { name: 'Brilliant', sym: '!!', color: '#3fbf9b' },
  great: { name: 'Great', sym: '!', color: '#6fa3bd' },
  best: { name: 'Best', sym: '★', color: '#86b814' },
  excellent: { name: 'Excellent', sym: '👍', color: '#7fad0a' },
  good: { name: 'Good', sym: '✓', color: '#8fa90c' },
  book: { name: 'Book', sym: '📖', color: '#d39a78' },
  inaccuracy: { name: 'Inaccuracy', sym: '?!', color: '#f2b40c' },
  mistake: { name: 'Mistake', sym: '?', color: '#f6965c' },
  miss: { name: 'Miss', sym: '✕', color: '#df3e3a' },
  blunder: { name: 'Blunder', sym: '??', color: '#c9302a' },
};
export const SUMMARY_ORDER = ['brilliant', 'great', 'best', 'excellent', 'good', 'book', 'inaccuracy', 'mistake', 'miss', 'blunder'];
export const BAD = ['inaccuracy', 'mistake', 'miss', 'blunder'];

// Engine result -> centipawns for the side to move (mates become huge numbers).
export function toCp(a) {
  if (!a) return 0;
  if (a.mate === 0) return -10000;
  if (a.mate != null) return a.mate > 0 ? 10000 - a.mate * 10 : -10000 - a.mate * 10;
  return a.score;
}

// Chance of winning (0-100) for a centipawn score; same curve lichess uses.
export const winPct = cp => {
  const c = Math.max(-1500, Math.min(1500, cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * c)) - 1);
};

export const moveAccuracy = loss => Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * loss) - 3.1669));

const RATING_CURVE = [[0, 100], [40, 300], [55, 600], [65, 900], [75, 1250], [82, 1550], [88, 1850], [92, 2150], [96, 2500], [100, 2800]];
export function gameRating(acc) {
  for (let i = 1; i < RATING_CURVE.length; i++) {
    const [a1, r1] = RATING_CURVE[i - 1], [a2, r2] = RATING_CURVE[i];
    if (acc <= a2) return Math.round((r1 + ((acc - a1) / (a2 - a1)) * (r2 - r1)) / 50) * 50;
  }
  return 2800;
}

// ---------- openings ----------

const OPENINGS = [
  ['King’s Pawn Opening', 'e2e4'], ['Queen’s Pawn Opening', 'd2d4'], ['English Opening', 'c2c4'], ['Réti Opening', 'g1f3'],
  ['Open Game', 'e2e4 e7e5'], ['King’s Knight Opening', 'e2e4 e7e5 g1f3'], ['Petrov Defense', 'e2e4 e7e5 g1f3 g8f6'],
  ['Philidor Defense', 'e2e4 e7e5 g1f3 d7d6'], ['Italian Game', 'e2e4 e7e5 g1f3 b8c6 f1c4'], ['Giuoco Piano', 'e2e4 e7e5 g1f3 b8c6 f1c4 f8c5'],
  ['Two Knights Defense', 'e2e4 e7e5 g1f3 b8c6 f1c4 g8f6'], ['Ruy Lopez', 'e2e4 e7e5 g1f3 b8c6 f1b5'], ['Ruy Lopez, Morphy Defense', 'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6'],
  ['Scotch Game', 'e2e4 e7e5 g1f3 b8c6 d2d4'], ['Four Knights Game', 'e2e4 e7e5 g1f3 b8c6 b1c3 g8f6'], ['King’s Gambit', 'e2e4 e7e5 f2f4'],
  ['Vienna Game', 'e2e4 e7e5 b1c3'], ['Bishop’s Opening', 'e2e4 e7e5 f1c4'], ['Center Game', 'e2e4 e7e5 d2d4 e5d4'],
  ['Sicilian Defense', 'e2e4 c7c5'], ['Sicilian, Open', 'e2e4 c7c5 g1f3 d7d6 d2d4'], ['Sicilian Najdorf', 'e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3 a7a6'],
  ['Sicilian Dragon', 'e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3 g7g6'], ['Sicilian, Closed', 'e2e4 c7c5 b1c3'], ['Sicilian, Alapin', 'e2e4 c7c5 c2c3'],
  ['French Defense', 'e2e4 e7e6'], ['French, Advance', 'e2e4 e7e6 d2d4 d7d5 e4e5'], ['Caro-Kann Defense', 'e2e4 c7c6'], ['Caro-Kann, Advance', 'e2e4 c7c6 d2d4 d7d5 e4e5'],
  ['Scandinavian Defense', 'e2e4 d7d5'], ['Pirc Defense', 'e2e4 d7d6 d2d4 g8f6'], ['Modern Defense', 'e2e4 g7g6'], ['Alekhine Defense', 'e2e4 g8f6'],
  ['Queen’s Gambit', 'd2d4 d7d5 c2c4'], ['Queen’s Gambit Declined', 'd2d4 d7d5 c2c4 e7e6'], ['Queen’s Gambit Accepted', 'd2d4 d7d5 c2c4 d5c4'],
  ['Slav Defense', 'd2d4 d7d5 c2c4 c7c6'], ['London System', 'd2d4 d7d5 c1f4'], ['London System', 'd2d4 g8f6 c1f4'], ['London System', 'd2d4 d7d5 g1f3 g8f6 c1f4'],
  ['Indian Defense', 'd2d4 g8f6'], ['King’s Indian Defense', 'd2d4 g8f6 c2c4 g7g6'], ['Nimzo-Indian Defense', 'd2d4 g8f6 c2c4 e7e6 b1c3 f8b4'],
  ['Queen’s Indian Defense', 'd2d4 g8f6 c2c4 e7e6 g1f3 b7b6'], ['Grünfeld Defense', 'd2d4 g8f6 c2c4 g7g6 b1c3 d7d5'], ['Dutch Defense', 'd2d4 f7f5'],
  ['Benoni Defense', 'd2d4 g8f6 c2c4 c7c5'], ['English, Reversed Sicilian', 'c2c4 e7e5'], ['Bird Opening', 'f2f4'], ['King’s Fianchetto', 'g2g3'],
].map(([name, line]) => ({ name, line: line.split(' ') }));
let lines = OPENINGS, prefixes = null;

// Swaps in a bigger list of [name, 'uci uci …'] rows (Game Review loads data/openings.json from Lichess).
export function useOpenings(rows) {
  lines = rows.map(([name, line]) => ({ name, line: line.split(' ') }));
  prefixes = null;
}

// The longest named opening this game follows, and how many moves were "book": how long it stayed on any known line.
export function opening(moves) {
  let best = null;
  for (const o of lines) {
    if (o.line.length > moves.length) continue;
    if (o.line.every((m, i) => moves[i] === m) && (!best || o.line.length > best.line.length)) best = o;
  }
  if (!best) return null;
  if (!prefixes) { prefixes = new Set(); for (const o of lines) for (let k = 1; k <= o.line.length; k++) prefixes.add(o.line.slice(0, k).join(' ')); }
  let plies = best.line.length;
  while (plies < moves.length && prefixes.has(moves.slice(0, plies + 1).join(' '))) plies++;
  return { name: best.name, plies };
}

// ---------- sacrifices ----------

const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };

function grid(fen) {
  const g = [];
  for (const row of fen.split(' ')[0].split('/')) {
    const r = [];
    for (const c of row) { if (/\d/.test(c)) for (let i = 0; i < +c; i++) r.push(null); else r.push(c); }
    g.push(r);
  }
  return g; // g[0] is rank 8
}
const at = (g, f, r) => (f < 0 || f > 7 || r < 0 || r > 7 ? undefined : g[7 - r][f]);
const isColor = (p, color) => p && (color === 'w' ? p === p.toUpperCase() : p === p.toLowerCase());

// Values of `color`'s pieces attacking square (f, r).
function attackers(g, f, r, color) {
  const out = [];
  const add = p => out.push(VAL[p.toLowerCase()]);
  const dir = color === 'w' ? -1 : 1; // pawns attack from one rank behind
  for (const df of [-1, 1]) { const p = at(g, f + df, r + dir); if (p && isColor(p, color) && p.toLowerCase() === 'p') add(p); }
  for (const [df, dr] of [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]]) { const p = at(g, f + df, r + dr); if (p && isColor(p, color) && p.toLowerCase() === 'n') add(p); }
  for (const [df, dr] of [[1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const diag = df && dr;
    for (let k = 1; k < 8; k++) {
      const p = at(g, f + df * k, r + dr * k);
      if (p === undefined) break;
      if (!p) continue;
      const t = p.toLowerCase();
      if (isColor(p, color) && (t === 'q' || (diag ? t === 'b' : t === 'r') || (k === 1 && t === 'k'))) add(p);
      break;
    }
  }
  return out;
}

// After a move to `to`, is the moved piece (a knight or bigger) left where the opponent can win it?
export function isSacrifice(fenAfter, to, mover, capturedValue = 0) {
  const g = grid(fenAfter);
  const f = to.charCodeAt(0) - 97, r = +to[1] - 1;
  const p = at(g, f, r);
  if (!p) return false;
  const v = VAL[p.toLowerCase()];
  if (v < 3 || v >= 100 || capturedValue >= v) return false;
  const opp = mover === 'w' ? 'b' : 'w';
  const att = attackers(g, f, r, opp);
  if (!att.length) return false;
  const def = attackers(g, f, r, mover);
  return !def.length || Math.min(...att) < v;
}

// ---------- classification ----------

// moves[i]: { uci, color, to, fenAfter, capturedValue }; evals[i]: engine result for the position before move i
// (evals has moves.length + 1 entries). Returns per-move { cls, loss, acc, bestCp, playedCp } from the mover's view.
export function classify(moves, evals, uciList = moves.map(m => m.uci)) {
  const book = opening(uciList);
  const out = [];
  moves.forEach((m, i) => {
    const before = evals[i], after = evals[i + 1];
    const bestCp = toCp(before);
    const playedCp = -toCp(after);
    const isBest = before?.move === m.uci;
    const loss = isBest ? 0 : Math.max(0, winPct(bestCp) - winPct(playedCp));
    const prev = out[i - 1]?.cls;
    let cls, only = false;
    if (book && i < book.plies && loss < 6) cls = 'book';
    else if (isBest || loss < 1) {
      cls = 'best';
      // Only move: the engine's second choice is much worse, and it isn't just taking back a piece.
      const secondCp = before?.second ? toCp(before.second) : null;
      const recapture = i > 0 && m.capturedValue > 0 && uciList[i - 1].slice(2, 4) === m.to;
      only = isBest && secondCp != null && !recapture && after?.mate !== 0 && winPct(bestCp) - winPct(secondCp) >= 20 && winPct(bestCp) >= 30 && winPct(secondCp) < 90;
      if (isSacrifice(m.fenAfter, m.to, m.color, m.capturedValue) && winPct(playedCp) >= 45 && !(after?.mate === 0)) cls = 'brilliant';
      else if (only || ((prev === 'mistake' || prev === 'blunder') && winPct(playedCp) >= 60)) cls = 'great';
    } else if (loss < 2.5) cls = 'excellent';
    else if (loss < 6) cls = 'good';
    // A miss: you didn't punish their mistake but you're still fine. Throwing the game away is a blunder.
    else if ((prev === 'mistake' || prev === 'blunder' || prev === 'miss') && winPct(bestCp) >= 65 && loss >= 10 && winPct(playedCp) >= 40) cls = 'miss';
    else if (loss < 11) cls = 'inaccuracy';
    else if (loss < 22) cls = 'mistake';
    else cls = 'blunder';
    out.push({ cls, only: cls === 'great' && only, loss, acc: moveAccuracy(loss), bestCp, playedCp });
  });
  return out;
}

// How much each move counts: like lichess, the spread of White's winning chances in a few positions
// around it. Moves while the game swings count up to 24 times more than moves in a calm or already
// decided game, so the losing side can't pile up perfect scores once nothing matters any more.
export function moveWeights(results, firstColor = 'w') {
  const white = i => (i % 2 === 0) === (firstColor === 'w');
  const wp = results.map((r, i) => (white(i) ? winPct(r.bestCp) : 100 - winPct(r.bestCp)));
  const last = results.length - 1;
  if (last >= 0) wp.push(white(last) ? winPct(results[last].playedCp) : 100 - winPct(results[last].playedCp));
  const size = Math.max(2, Math.min(8, Math.floor(wp.length / 10)));
  const spread = a => { const m = a.reduce((s, x) => s + x, 0) / a.length; return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / a.length); };
  return results.map((_, i) => {
    const from = Math.max(0, Math.min(i - size + 2, wp.length - size));
    return Math.max(0.5, Math.min(12, spread(wp.slice(from, from + size))));
  });
}

export function summary(results, color, firstColor = 'w') {
  const side = i => (i % 2 === 0 ? firstColor : firstColor === 'w' ? 'b' : 'w');
  const weights = moveWeights(results, firstColor);
  const counts = Object.fromEntries(SUMMARY_ORDER.map(c => [c, 0]));
  let sum = 0, total = 0;
  results.forEach((r, i) => {
    if (side(i) !== color) return;
    counts[r.cls]++;
    sum += r.acc * weights[i];
    total += weights[i];
  });
  // A weighted average only: lichess also mixes in a harmonic mean, but that let one bad move
  // outweigh a whole well-played game (a winner with no blunders scored below a loser with two).
  const acc = total ? sum / total : 0;
  return { acc: Math.round(acc * 10) / 10, counts, rating: gameRating(acc) };
}

// ---------- the coach ----------

const NAMES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const pick = (arr, seed) => arr[Math.abs(seed) % arr.length];

// c: { san, bestSan, cls, only (the only good move), ply, piece, captured, replySan, replyCaptured, replyMate, bestMate, bestCaptured, sacrificed, opening, mated }
export function coachLine(c) {
  const s = c.ply;
  const reason = () => {
    if (c.replyMate != null && c.replyMate > 0) return c.replyMate === 1 ? `The problem is ${c.replySan}, which is just mate.` : `This allows a forced mate in ${c.replyMate}. Check your king’s safety before anything else.`;
    if (c.bestMate != null && c.bestMate > 0) return `You had mate in ${c.bestMate}, starting with ${c.bestSan}. Always look at checks first.`;
    if (c.replyCaptured) return `Now ${c.replySan} wins your ${NAMES[c.replyCaptured]}. Before you move, ask what your opponent can take.`;
    if (c.bestCaptured) return `${c.bestSan} would have won a ${NAMES[c.bestCaptured]}. It was just there to take.`;
    return pick([`${c.bestSan} was more accurate.`, `I’d prefer ${c.bestSan} here.`, `${c.bestSan} keeps things simpler.`], s);
  };
  switch (c.cls) {
    case 'brilliant': return pick([`${c.san}!! You gave up your ${NAMES[c.sacrificed] || 'piece'} and it really works. That’s brilliant.`, `${c.san}!! A real sacrifice, and a correct one. Very nice.`], s);
    case 'great': if (c.only) return pick([`${c.san}. The only move that holds. Great find.`, `Great. Under pressure you found ${c.san}, and nothing else works.`], s);
      return pick([`${c.san}! Your opponent slipped and you noticed straight away. Great.`, `Great. ${c.san} punishes the mistake right away.`], s);
    case 'best':
      if (c.mated) return pick(['Checkmate. Nicely done.', `${c.san}, and that’s mate. Good game.`], s);
      if (c.captured) return pick([`${c.san} takes the ${NAMES[c.captured]}. Best move.`, `${c.san}. You saw it was loose and took it. Best.`], s);
      return pick([`${c.san}. That’s the best move.`, `${c.san}. Exactly what I’d play.`, `${c.san} is best. Good.`, `${c.san}. Best move, keep going like this.`], s);
    case 'excellent': return pick([`${c.san}. Excellent, almost perfect.`, `${c.san} is a strong move.`, `Excellent. ${c.san} keeps your position healthy.`], s);
    case 'good': return pick([`${c.san} is fine, but ${c.bestSan} was a bit stronger.`, `${c.san} is a decent move. ${c.bestSan} was a little more precise.`], s);
    case 'book': return c.opening ? `${c.san} is book in the ${c.opening}. Good to know your openings.` : `${c.san} is a normal opening move.`;
    case 'inaccuracy': return `${c.san} is an inaccuracy. ${reason()}`;
    case 'mistake': return `${c.san} is a mistake. ${reason()}`;
    case 'miss': return `A missed chance. Your opponent slipped, but after ${c.san} they’re back in it. ${c.bestSan} was the move.`;
    case 'blunder': return pick([`${c.san} is a blunder. ${reason()}`, `${c.san}?? That one hurts. ${reason()}`], s);
  }
  return '';
}

export function introLine(sum, myColor, result) {
  if (!myColor) return 'Let’s go through this game move by move. Use the arrows to step through.';
  const acc = sum[myColor].acc;
  const c = sum[myColor].counts, slips = c.mistake + c.blunder + c.miss;
  const won = (result === '1-0' && myColor === 'w') || (result === '0-1' && myColor === 'b');
  const lead = won ? 'Nice win.' : result === '1/2-1/2' ? 'A draw. Not bad.' : 'A loss, but there’s a lot to learn from this one.';
  const note = acc >= 85 && !slips ? 'You played really accurately.' : acc >= 70 && slips <= 1 ? 'Pretty solid, with a slip or two.' : 'A few moments decided this game. Let’s find them.';
  return `${lead} ${note} Press the arrow to step through, or jump to your mistakes.`;
}
