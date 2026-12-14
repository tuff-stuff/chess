// Pure game logic shared by the UI: time controls, clocks, ratings. No DOM, no Firebase.

export const START_RATING = 800;

// Same time controls chess.com offers. base/inc in seconds; daily = days per move.
export const TIME_CONTROLS = [
  { id: '1+0', base: 60, inc: 0 },
  { id: '1+1', base: 60, inc: 1 },
  { id: '2+1', base: 120, inc: 1 },
  { id: '3+0', base: 180, inc: 0 },
  { id: '3+2', base: 180, inc: 2 },
  { id: '5+0', base: 300, inc: 0 },
  { id: '10+0', base: 600, inc: 0 },
  { id: '15+10', base: 900, inc: 10 },
  { id: '30+0', base: 1800, inc: 0 },
  { id: '30s', base: 30, inc: 0, more: true },
  { id: '5+5', base: 300, inc: 5, more: true },
  { id: '10+5', base: 600, inc: 5, more: true },
  { id: '20+0', base: 1200, inc: 0, more: true },
  { id: '60+0', base: 3600, inc: 0, more: true },
  { id: '1d', days: 1 },
  { id: '3d', days: 3 },
  { id: '7d', days: 7 },
];

export const CATEGORIES = ['bullet', 'blitz', 'rapid', 'daily'];

export function tc(id) {
  return TIME_CONTROLS.find(t => t.id === id) || TIME_CONTROLS[5];
}

// chess.com buckets by estimated game length: base + 40 * increment.
export function category(t) {
  if (t.days) return 'daily';
  const est = t.base + 40 * t.inc;
  return est < 180 ? 'bullet' : est < 600 ? 'blitz' : 'rapid';
}

export function label(t) {
  if (t.days) return t.days === 1 ? '1 day' : `${t.days} days`;
  if (t.base < 60) return `${t.base} sec`;
  return t.inc ? `${t.base / 60} | ${t.inc}` : `${t.base / 60} min`;
}

// Starting time on each clock, in ms.
export function baseMs(t) {
  return t.days ? t.days * 86400000 : t.base * 1000;
}

// Clocks only run once both sides have made their first move (ply >= 2).
// Returns the remaining ms for each side at time `now`.
export function clocks(g, now) {
  const ply = plyCount(g.moves);
  const out = { w: g.clock.w, b: g.clock.b };
  if (g.status === 'active' && ply >= 2) {
    const turn = ply % 2 ? 'b' : 'w';
    out[turn] = Math.max(0, out[turn] - Math.max(0, now - g.lastMoveAt));
  }
  return out;
}

// Clock after the side to move plays at time `now`.
export function clockAfterMove(g, now) {
  const t = tc(g.tc);
  const ply = plyCount(g.moves);
  const mover = ply % 2 ? 'b' : 'w';
  const clock = { ...g.clock };
  if (ply >= 2) {
    clock[mover] = t.days ? baseMs(t) : Math.max(0, clock[mover] - Math.max(0, now - g.lastMoveAt)) + t.inc * 1000;
  }
  if (t.days) clock[mover === 'w' ? 'b' : 'w'] = baseMs(t); // daily: the next mover gets a fresh N days
  return clock;
}

export function plyCount(moves) {
  if (!moves) return 0;
  let n = 1;
  for (let i = 0; i < moves.length; i++) if (moves.charCodeAt(i) === 32) n++;
  return n;
}

// Seconds a player has to make their first move before the game is aborted.
export const FIRST_MOVE_MS = 30000;

export function expected(a, b) {
  return 1 / (1 + 10 ** ((b - a) / 400));
}

// score: 1 win, 0.5 draw, 0 loss. Faster movement while a player's rating is new.
export function newRating(mine, theirs, score, gamesPlayed) {
  const k = gamesPlayed < 20 ? 40 : 24;
  return Math.max(100, Math.round(mine + k * (score - expected(mine, theirs))));
}

// Can this side still deliver mate with what it has? (FEN piece placement field.)
export function canMate(fenBoard, color) {
  const pieces = [...fenBoard].filter(c => /[a-z]/i.test(c) && (color === 'w' ? c === c.toUpperCase() : c === c.toLowerCase()));
  const others = pieces.map(c => c.toLowerCase()).filter(c => c !== 'k');
  if (others.length === 0) return false;
  if (others.length === 1 && (others[0] === 'n' || others[0] === 'b')) return false;
  return true;
}

export function formatClock(ms, isDaily) {
  if (isDaily) {
    const h = Math.floor(ms / 3600000);
    if (h >= 24) return `${Math.floor(h / 24)}d ${h % 24}h`;
    const m = Math.floor((ms % 3600000) / 60000);
    return h ? `${h}h ${m}m` : `${m}m`;
  }
  const s = Math.max(0, ms) / 1000;
  if (s < 20) return `0:${Math.floor(s).toString().padStart(2, '0')}.${Math.floor((s * 10) % 10)}`;
  const total = Math.ceil(s);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = (total % 60).toString().padStart(2, '0');
  return h ? `${h}:${m.toString().padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

export const REASONS = {
  checkmate: 'checkmate',
  resign: 'resignation',
  timeout: 'timeout',
  stalemate: 'stalemate',
  agreement: 'agreement',
  repetition: 'repetition',
  insufficient: 'insufficient material',
  fifty: '50-move rule',
  timeoutvsinsufficient: 'timeout vs insufficient material',
  abort: 'aborted',
};

// ---------- premoves ----------

const sqName = (f, r) => 'abcdefgh'[f] + (r + 1);

function pieceMap(fen) {
  const b = new Map();
  fen.split(' ')[0].split('/').forEach((row, i) => {
    let f = 0;
    for (const c of row) {
      if (/\d/.test(c)) f += +c;
      else { b.set(sqName(f, 7 - i), (c === c.toUpperCase() ? 'w' : 'b') + c.toUpperCase()); f++; }
    }
  });
  return b;
}

function placement(b) {
  let out = '';
  for (let r = 7; r >= 0; r--) {
    let empty = 0;
    for (let f = 0; f < 8; f++) {
      const p = b.get(sqName(f, r));
      if (!p) { empty++; continue; }
      if (empty) out += empty;
      empty = 0;
      out += p[0] === 'w' ? p[1] : p[1].toLowerCase();
    }
    out += (empty || '') + (r ? '/' : '');
  }
  return out;
}

// Where the piece on sq could go if every other piece moved out of the way. That lets a premove
// capture through a blocker, and recapture on a square that holds your own piece right now.
// shortcut: no en passant and no castling-through-check rules here, the real move is checked when it plays.
export function premoveDests(fen, sq) {
  const p = pieceMap(fen).get(sq);
  if (!p) return [];
  const f = sq.charCodeAt(0) - 97, r = +sq[1] - 1, out = [];
  const add = (df, dr) => {
    const nf = f + df, nr = r + dr;
    if (nf >= 0 && nf < 8 && nr >= 0 && nr < 8) out.push({ to: sqName(nf, nr), promotion: p[1] === 'P' && (nr === 0 || nr === 7) ? 'q' : undefined });
  };
  const ray = dirs => { for (const [a, b] of dirs) for (let i = 1; i < 8; i++) add(a * i, b * i); };
  const diag = [[1, 1], [1, -1], [-1, 1], [-1, -1]], line = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  if (p[1] === 'N') for (const [a, b] of [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]]) add(a, b);
  else if (p[1] === 'K') {
    for (const [a, b] of [...diag, ...line]) add(a, b);
    if (sq === (p[0] === 'w' ? 'e1' : 'e8')) { add(2, 0); add(-2, 0); }
  } else if (p[1] === 'B') ray(diag);
  else if (p[1] === 'R') ray(line);
  else if (p[1] === 'Q') ray([...diag, ...line]);
  else {
    const d = p[0] === 'w' ? 1 : -1;
    add(0, d); add(-1, d); add(1, d);
    if (r === (p[0] === 'w' ? 1 : 6)) add(0, 2 * d);
  }
  return out;
}

// The board as it will look once the queued premoves [from, to, promo] all play (they are guesses, not checked).
export function applyPremoves(fen, list) {
  const b = pieceMap(fen);
  for (const [from, to, promo] of list) {
    const p = b.get(from);
    if (!p || b.get(to)?.[0] === p[0]) continue;
    b.delete(from);
    b.set(to, promo && p[1] === 'P' ? p[0] + promo.toUpperCase() : p);
    if (p[1] === 'K' && Math.abs(to.charCodeAt(0) - from.charCodeAt(0)) === 2) {
      const short = to[0] === 'g', rank = from[1], rook = b.get((short ? 'h' : 'a') + rank);
      if (rook === p[0] + 'R') { b.delete((short ? 'h' : 'a') + rank); b.set((short ? 'f' : 'd') + rank, rook); }
    }
  }
  return [placement(b), ...fen.split(' ').slice(1)].join(' ');
}
