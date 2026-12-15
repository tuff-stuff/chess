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
    else if ((prev === 'mistake' || prev === 'blunder' || prev === 'miss') && winPct(bestCp) >= 65 && loss >= 10) cls = 'miss';
    else if (loss < 11) cls = 'inaccuracy';
    else if (loss < 22) cls = 'mistake';
    else cls = 'blunder';
    out.push({ cls, only: cls === 'great' && only, loss, acc: moveAccuracy(loss), bestCp, playedCp });
  });
  return out;
}

export function summary(results, color, firstColor = 'w') {
  const mine = results.filter((_, i) => (i % 2 === 0 ? firstColor : firstColor === 'w' ? 'b' : 'w') === color);
  const counts = Object.fromEntries(SUMMARY_ORDER.map(c => [c, 0]));
  for (const r of mine) counts[r.cls]++;
  // Like lichess: average of the plain mean and the harmonic mean, so a few bad moves pull it down properly.
  const mean = mine.length ? mine.reduce((s, r) => s + r.acc, 0) / mine.length : 0;
  const harmonic = mine.length ? mine.length / mine.reduce((s, r) => s + 1 / Math.max(r.acc, 1), 0) : 0;
  const acc = (mean + harmonic) / 2;
  return { acc: Math.round(acc * 10) / 10, counts, rating: gameRating(acc) };
}

// ---------- the coach ----------

const NAMES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const pick = (arr, seed) => arr[Math.abs(seed) % arr.length];

// c: { san, bestSan, cls, only (the only good move), ply, piece, captured, replySan, replyCaptured, replyMate, bestMate, bestCaptured, sacrificed, opening, mated }
export function coachLine(c) {
  const s = c.ply;
  const reason = () => {
    if (c.replyMate != null && c.replyMate > 0) return c.replyMate === 1 ? `That opens the gates: ${c.replySan} is checkmate.` : `That allows a forced mate in ${c.replyMate}. Never leave your king unguarded.`;
    if (c.bestMate != null && c.bestMate > 0) return `You had mate in ${c.bestMate}, starting with ${c.bestSan}. When the enemy king is exposed, strike.`;
    if (c.replyCaptured) return `Now ${c.replySan} wins your ${NAMES[c.replyCaptured]}. Every piece is a soldier. Don’t hand them over.`;
    if (c.bestCaptured) return `${c.bestSan} would have won a ${NAMES[c.bestCaptured]}. Take what the enemy leaves unguarded.`;
    return pick([`${c.bestSan} was the right order.`, `The better plan was ${c.bestSan}.`, `${c.bestSan} holds the line.`], s);
  };
  switch (c.cls) {
    case 'brilliant': return pick([`${c.san}!! A bold sacrifice. You gave up your ${NAMES[c.sacrificed] || 'piece'} and the attack holds. Brilliant.`, `${c.san}!! A sacrifice for victory. That is how battles are won.`], s);
    case 'great': if (c.only) return pick([`${c.san}. The only move that holds the position. Great.`, `Great. Under pressure you found ${c.san}, the one move that works.`], s);
      return pick([`${c.san}! The enemy slipped and you struck at once. Great.`, `Great. ${c.san} punishes the mistake without hesitation.`], s);
    case 'best':
      if (c.mated) return pick(['Checkmate. The battle is won.', `${c.san}, checkmate. Mission complete.`], s);
      if (c.captured) return pick([`${c.san} takes the ${NAMES[c.captured]}. Best move. Good discipline.`, `${c.san}. You saw the target and took it. Best.`], s);
      return pick([`${c.san}. The best move. Exactly as I would command.`, `${c.san}. Precise. Best move.`, `${c.san} is best. Stay on this course.`, `${c.san}. Best move. Keep the pressure on.`], s);
    case 'excellent': return pick([`${c.san}. Excellent, nearly perfect.`, `${c.san} is a strong move. Well done.`, `Excellent. ${c.san} keeps your position solid.`], s);
    case 'good': return pick([`${c.san} is fine, but ${c.bestSan} was a little stronger.`, `${c.san} is a good move. ${c.bestSan} was slightly sharper.`], s);
    case 'book': return c.opening ? `${c.san} is book in the ${c.opening}. Know your openings like your battle plans.` : `${c.san} is a well-known opening move.`;
    case 'inaccuracy': return `${c.san} is an inaccuracy. ${reason()}`;
    case 'mistake': return `${c.san} is a mistake. ${reason()}`;
    case 'miss': return `A missed chance. The enemy slipped, but ${c.san} lets them escape. ${c.bestSan} was the strike.`;
    case 'blunder': return pick([`${c.san} is a blunder. ${reason()}`, `${c.san}?? A costly error. ${reason()}`], s);
  }
  return '';
}

export function introLine(sum, myColor, result) {
  if (!myColor) return 'Let us study this battle move by move. Use the arrows to step through.';
  const acc = sum[myColor].acc;
  const c = sum[myColor].counts, slips = c.mistake + c.blunder + c.miss;
  const won = (result === '1-0' && myColor === 'w') || (result === '0-1' && myColor === 'b');
  const lead = won ? 'A fine victory.' : result === '1/2-1/2' ? 'A hard-fought draw.' : 'A tough loss, but every defeat teaches something.';
  const note = acc >= 85 && !slips ? 'You played with real precision.' : acc >= 70 && slips <= 1 ? 'Solid command overall, with a slip or two.' : 'A few key moments decided this one. Let us find them.';
  return `${lead} ${note} Press the arrow to step through, or jump to your mistakes.`;
}
