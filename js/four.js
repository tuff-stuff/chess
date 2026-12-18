// 4-player chess, free-for-all: the rules, the clocks, a simple bot and the shared game record. No DOM, no Firebase.
// A 14x14 board with the 3x3 corners cut off. Red sits at the bottom, then Blue (left), Yellow (top), Green (right),
// and turns go round in that order. A player is out when checkmated, stalemated, out of time or resigned; their
// pieces turn grey, stay on the board as blockers and can be captured. The last player left wins.
// Moves are stored like 2-player games, one string with spaces: 'h2-h4' (a pawn that reaches the middle becomes a
// queen), plus 'r:b' (Blue resigned) and 't:b' (Blue ran out of time).
// shortcut: no en passant and no points scoring (chess.com counts points); add them if players ask.

export const SEATS = ['r', 'b', 'y', 'g'];
export const SEAT_NAMES = { r: 'Red', b: 'Blue', y: 'Yellow', g: 'Green' };
export const N = 14;
const VALUE = { P: 1, N: 3, B: 3, R: 5, Q: 9, K: 0 };
const HOME = 'RNBQKBNR'; // Red's back rank from file d to file k

export const onBoard = (x, y) => x >= 0 && y >= 0 && x < N && y < N && !((x < 3 || x > 10) && (y < 3 || y > 10));
export const sqName = i => 'abcdefghijklmn'[i % N] + (Math.floor(i / N) + 1);
export const sqIndex = s => (+s.slice(1) - 1) * N + (s.charCodeAt(0) - 97);

// Each seat's view turned so it sits where Red does: rot(seat) maps board squares to that seat's own frame.
const turnOnce = ([x, y]) => [N - 1 - y, x];
const back = ([x, y]) => [y, N - 1 - x];
export function toFrame(seat, x, y) { let p = [x, y]; for (let k = SEATS.indexOf(seat); k > 0; k--) p = turnOnce(p); return p; }
export function fromFrame(seat, x, y) { let p = [x, y]; for (let k = SEATS.indexOf(seat); k > 0; k--) p = back(p); return p; }
const dirOf = (seat, dx, dy) => { const [x0, y0] = fromFrame(seat, 0, 0), [x1, y1] = fromFrame(seat, dx, dy); return [x1 - x0, y1 - y0]; };
const FWD = Object.fromEntries(SEATS.map(s => [s, dirOf(s, 0, 1)]));

export function newState() {
  const board = Array(N * N).fill(null);
  for (const s of SEATS) {
    for (let i = 0; i < 8; i++) {
      const [bx, by] = fromFrame(s, 3 + i, 0), [px, py] = fromFrame(s, 3 + i, 1);
      board[by * N + bx] = s + HOME[i];
      board[py * N + px] = `${s}P`;
    }
  }
  // moved: squares a piece has left or been captured on, so castling knows the king and rook are unmoved.
  return { board, turn: 'r', out: {}, order: [], moved: new Set(), over: false, winner: null, last: null, ply: 0 };
}

export const active = st => SEATS.filter(s => !st.out[s]);
const nextSeat = (st, s) => { for (let k = 1; k <= 4; k++) { const n = SEATS[(SEATS.indexOf(s) + k) % 4]; if (!st.out[n]) return n; } return null; };
const kingOf = (board, s) => board.indexOf(`${s}K`);

// Is square i attacked by any of `by` (seats)? Grey pieces never attack.
export function attacked(board, i, by) {
  const x = i % N, y = Math.floor(i / N);
  const at = (dx, dy) => (onBoard(x + dx, y + dy) ? board[(y + dy) * N + x + dx] : undefined);
  const mine = p => p && by.includes(p[0]);
  for (const [dx, dy] of [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]]) { const p = at(dx, dy); if (mine(p) && p[1] === 'N') return true; }
  for (const [dx, dy, kinds] of [[1, 0, 'RQ'], [-1, 0, 'RQ'], [0, 1, 'RQ'], [0, -1, 'RQ'], [1, 1, 'BQ'], [1, -1, 'BQ'], [-1, 1, 'BQ'], [-1, -1, 'BQ']]) {
    for (let k = 1; ; k++) {
      const p = at(dx * k, dy * k);
      if (p === undefined) break;
      if (!p) continue;
      if (mine(p) && (kinds.includes(p[1]) || (k === 1 && p[1] === 'K'))) return true;
      break;
    }
  }
  for (const s of by) {
    const [fx, fy] = FWD[s];
    // A pawn of s attacks i from one step behind i (in s's direction), one step to either side.
    for (const side of [-1, 1]) { const p = at(-fx + side * (fy ? 1 : 0), -fy + side * (fx ? 1 : 0)); if (p === `${s}P`) return true; }
  }
  return false;
}

// Moves ignoring check: [{ from, to, castle?: [rookFrom, rookTo], promo? }].
function pseudo(st, s) {
  const { board } = st, out = [];
  for (let i = 0; i < board.length; i++) {
    const p = board[i];
    if (!p || p[0] !== s) continue;
    const x = i % N, y = Math.floor(i / N);
    const add = (tx, ty, extra) => out.push({ from: i, to: ty * N + tx, ...extra });
    const free = (tx, ty) => onBoard(tx, ty) && !board[ty * N + tx];
    const enemy = (tx, ty) => onBoard(tx, ty) && board[ty * N + tx] && board[ty * N + tx][0] !== s;
    const t = p[1];
    if (t === 'P') {
      const [fx, fy] = FWD[s], promo = (tx, ty) => toFrame(s, tx, ty)[1] === 7;
      if (free(x + fx, y + fy)) {
        add(x + fx, y + fy, promo(x + fx, y + fy) ? { promo: true } : {});
        if (toFrame(s, x, y)[1] === 1 && free(x + 2 * fx, y + 2 * fy)) add(x + 2 * fx, y + 2 * fy);
      }
      for (const side of [-1, 1]) {
        const tx = x + fx + side * (fy ? 1 : 0), ty = y + fy + side * (fx ? 1 : 0);
        if (enemy(tx, ty)) add(tx, ty, promo(tx, ty) ? { promo: true } : {});
      }
    } else if (t === 'N' || t === 'K') {
      const steps = t === 'N' ? [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]] : [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
      for (const [dx, dy] of steps) if (free(x + dx, y + dy) || enemy(x + dx, y + dy)) add(x + dx, y + dy);
    } else {
      const dirs = { R: [[1, 0], [-1, 0], [0, 1], [0, -1]], B: [[1, 1], [1, -1], [-1, 1], [-1, -1]] };
      for (const [dx, dy] of t === 'Q' ? [...dirs.R, ...dirs.B] : dirs[t]) {
        for (let k = 1; ; k++) {
          const tx = x + dx * k, ty = y + dy * k;
          if (free(tx, ty)) { add(tx, ty); continue; }
          if (enemy(tx, ty)) add(tx, ty);
          break;
        }
      }
    }
  }
  // Castling, worked out in the seat's own frame: king from file h, rooks on d and k of its first rank.
  const at = (fx, fy) => { const [x, y] = fromFrame(s, fx, fy); return y * N + x; };
  const k = at(7, 0), them = active(st).filter(o => o !== s);
  if (board[k] === `${s}K` && !st.moved.has(k) && !attacked(board, k, them)) {
    for (const [rook, kingTo, rookTo, between] of [[10, 9, 8, [8, 9]], [3, 5, 6, [4, 5, 6]]]) {
      const r = at(rook, 0);
      if (board[r] !== `${s}R` || st.moved.has(r) || between.some(f => board[at(f, 0)])) continue;
      if (attacked(board, at(rookTo, 0), them)) continue; // the square the king crosses
      out.push({ from: k, to: at(kingTo, 0), castle: [r, at(rookTo, 0)] });
    }
  }
  return out;
}

function apply(board, m) {
  const b = board.slice(), p = b[m.from];
  b[m.to] = m.promo ? `${p[0]}Q` : p;
  b[m.from] = null;
  if (m.castle) { b[m.castle[1]] = b[m.castle[0]]; b[m.castle[0]] = null; }
  return b;
}

// Legal moves for seat s (default: the player to move).
export function legalMoves(st, s = st.turn) {
  if (st.over || st.out[s]) return [];
  const them = active(st).filter(o => o !== s);
  return pseudo(st, s).filter(m => { const b = apply(st.board, m); return !attacked(b, kingOf(b, s), them); });
}

export const inCheck = (st, s) => !st.out[s] && kingOf(st.board, s) >= 0 && attacked(st.board, kingOf(st.board, s), active(st).filter(o => o !== s));

function eliminate(st, s, why) {
  st.out[s] = why;
  st.order.push(s);
  st.board = st.board.map(p => (p && p[0] === s ? (p[1] === 'K' ? null : `d${p[1]}`) : p));
}

// After a move or a player leaving: pass the turn on, knocking out anyone left with no legal move.
function settle(st) {
  for (;;) {
    const left = active(st);
    if (left.length <= 1) { st.over = true; st.winner = left[0] || null; return; }
    // Only kings left among the players still in: nobody can win, so it's a draw between them.
    if (st.board.every(p => !p || p[0] === 'd' || p[1] === 'K')) { st.over = true; st.winner = null; return; }
    if (legalMoves(st).length) return;
    const who = st.turn;
    eliminate(st, who, inCheck(st, who) ? 'mate' : 'stalemate');
    st.turn = nextSeat(st, who);
  }
}

// Plays one token on st (changed in place). Returns false if it isn't legal now.
export function play(st, token) {
  if (st.over) return false;
  const ev = token.match(/^([rt]):([rbyg])$/);
  if (ev) {
    const s = ev[2];
    if (st.out[s]) return false;
    eliminate(st, s, ev[1] === 'r' ? 'resign' : 'time');
    if (st.turn === s) st.turn = nextSeat(st, s);
  } else {
    const [a, b] = token.split('-');
    if (!a || !b) return false;
    const from = sqIndex(a), to = sqIndex(b);
    const m = legalMoves(st).find(x => x.from === from && x.to === to);
    if (!m) return false;
    st.captured = st.board[to];
    st.board = apply(st.board, m);
    st.moved.add(from); st.moved.add(to);
    st.last = [from, to];
    // A king left in check by someone who doesn't move next can be taken before its turn comes (as on chess.com).
    if (st.captured?.[1] === 'K') eliminate(st, st.captured[0], 'king');
    st.turn = nextSeat(st, st.turn);
  }
  st.ply++;
  settle(st);
  return true;
}

export function replay(moves) {
  const st = newState();
  for (const t of moves ? moves.split(' ') : []) if (!play(st, t)) break;
  return st;
}

export const tokenOf = m => `${sqName(m.from)}-${sqName(m.to)}`;

// A quick bot: grabs material, avoids leaving the piece it moves where it can be taken, and saves pieces under attack.
export function botMove(st, rnd = Math.random) {
  const s = st.turn, moves = legalMoves(st);
  if (!moves.length) return null;
  const them = active(st).filter(o => o !== s);
  let best = null, bestScore = -Infinity;
  for (const m of moves) {
    const p = st.board[m.from], victim = st.board[m.to], b = apply(st.board, m);
    const v = VALUE[m.promo ? 'Q' : p[1]];
    let score = (victim ? (victim[0] === 'd' ? 0.5 : VALUE[victim[1]]) : 0) * 10 + (m.promo ? 80 : 0) + (m.castle ? 3 : 0) + rnd() * 3;
    if (attacked(b, m.to, them)) score -= v * 9;
    else if (attacked(st.board, m.from, them)) score += VALUE[p[1]] * 6;
    for (const o of them) if (attacked(b, kingOf(b, o), [s])) score += 2;
    if (score > bestScore) { bestScore = score; best = m; }
  }
  return tokenOf(best);
}

// ---------- clocks and the game record (games4/{gid}: { tc, seats, moves, clock: {r,b,y,g}, lastMoveAt, status }) ----------

// Remaining ms per seat at `now`; only the player to move is ticking.
export function clocks4(g, st, now) {
  const c = { ...g.clock };
  if (g.status === 'active' && !st.over) c[st.turn] = Math.max(0, c[st.turn] - Math.max(0, now - g.lastMoveAt));
  return c;
}

// Who may play for a seat: its player, or for a bot seat any player in the game (so bots keep going if someone leaves).
export const controls = (g, seat, uid) => !!g.seats?.[seat] && (g.seats[seat].uid === uid || (!!g.seats[seat].bot && Object.values(g.seats).some(x => x.uid === uid)));

// The game record after `uid` plays `token` at `now`, or null if that isn't allowed. inc in seconds.
// ply: the move number the token was meant for, so two browsers moving the same bot can't both count.
export function applyToken(g, token, now, uid, inc = 0, ply = null) {
  if (!g || g.status !== 'active') return null;
  const st = replay(g.moves);
  if (st.over || (ply != null && st.ply !== ply)) return null;
  const ev = token.match(/^([rt]):([rbyg])$/);
  const left = clocks4(g, st, now);
  if (ev?.[1] === 'r' && !controls(g, ev[2], uid)) return null;
  if (ev?.[1] === 't' && (ev[2] !== st.turn || left[ev[2]] > 0 || !Object.values(g.seats).some(x => x.uid === uid))) return null;
  if (!ev && (!controls(g, st.turn, uid) || left[st.turn] <= 0)) return null;
  const mover = st.turn;
  if (!play(st, token)) return null;
  const clock = { ...g.clock, [mover]: left[mover] + (ev ? 0 : inc * 1000) };
  const next = { ...g, moves: g.moves ? `${g.moves} ${token}` : token, clock, lastMoveAt: now };
  if (st.over) Object.assign(next, { status: 'over', endedAt: now, winner: st.winner, order: st.order });
  return next;
}

// The other players, for a player's list of games: 'Bob, Cara and 1 bot'.
export function othersLabel(seats, uid) {
  const names = SEATS.map(s => seats[s]).filter(x => x.uid && x.uid !== uid).map(x => x.name);
  const bots = SEATS.filter(s => seats[s].bot).length;
  const parts = bots ? [...names, `${bots} bot${bots > 1 ? 's' : ''}`] : names;
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0] || '';
}

// Finishing place of each seat: the winner first, then whoever went out last. Draws share first place.
export function places(st) {
  const out = {};
  const left = active(st);
  left.forEach(s => { out[s] = 1; });
  [...st.order].reverse().forEach((s, i) => { out[s] = left.length + i + 1; });
  return out;
}
