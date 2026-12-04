// Chess engine for the bots. Runs as a Web Worker so the page never freezes while a bot thinks.
// 0x88 board, alpha-beta with iterative deepening, transposition table, quiescence and null-move pruning.
// Message in:  { id, fen, moves: [uci...], depth, timeMs, noise, blunder, book }  -> { id, move: uci }
//              { id, analyze: true, fen, moves, depth, timeMs }                 -> { id, move, score, mate }
// Scores are centipawns from the side to move's point of view; mate is moves to mate (negative: getting mated).
'use strict';

const P = 1, N = 2, B = 3, R = 4, Q = 5, K = 6;
const VAL = [0, 100, 320, 330, 500, 900, 0];
const MATE = 100000, INF = 1000000;
const NDIR = [33, 31, 18, 14, -33, -31, -18, -14];
const BDIR = [17, 15, -17, -15];
const RDIR = [16, 1, -16, -1];
const KDIR = [17, 15, -17, -15, 16, 1, -16, -1];

// Piece-square tables, a8..h8 first, from White's side (Tomasz Michniewski's "simplified evaluation function").
const PST = [[],
  [0, 0, 0, 0, 0, 0, 0, 0, 50, 50, 50, 50, 50, 50, 50, 50, 10, 10, 20, 30, 30, 20, 10, 10, 5, 5, 10, 25, 25, 10, 5, 5, 0, 0, 0, 20, 20, 0, 0, 0, 5, -5, -10, 0, 0, -10, -5, 5, 5, 10, 10, -20, -20, 10, 10, 5, 0, 0, 0, 0, 0, 0, 0, 0],
  [-50, -40, -30, -30, -30, -30, -40, -50, -40, -20, 0, 0, 0, 0, -20, -40, -30, 0, 10, 15, 15, 10, 0, -30, -30, 5, 15, 20, 20, 15, 5, -30, -30, 0, 15, 20, 20, 15, 0, -30, -30, 5, 10, 15, 15, 10, 5, -30, -40, -20, 0, 5, 5, 0, -20, -40, -50, -40, -30, -30, -30, -30, -40, -50],
  [-20, -10, -10, -10, -10, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 10, 10, 5, 0, -10, -10, 5, 5, 10, 10, 5, 5, -10, -10, 0, 10, 10, 10, 10, 0, -10, -10, 10, 10, 10, 10, 10, 10, -10, -10, 5, 0, 0, 0, 0, 5, -10, -20, -10, -10, -10, -10, -10, -10, -20],
  [0, 0, 0, 0, 0, 0, 0, 0, 5, 10, 10, 10, 10, 10, 10, 5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, 0, 0, 0, 5, 5, 0, 0, 0],
  [-20, -10, -10, -5, -5, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 5, 5, 5, 0, -10, -5, 0, 5, 5, 5, 5, 0, -5, 0, 0, 5, 5, 5, 5, 0, -5, -10, 5, 5, 5, 5, 5, 0, -10, -10, 0, 5, 0, 0, 0, 0, -10, -20, -10, -10, -5, -5, -10, -10, -20],
  [-30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -20, -30, -30, -40, -40, -30, -30, -20, -10, -20, -20, -20, -20, -20, -20, -10, 20, 20, 0, 0, 0, 0, 20, 20, 20, 30, 10, 0, 0, 10, 30, 20],
];
const KING_END = [-50, -40, -30, -20, -20, -30, -40, -50, -30, -20, -10, 0, 0, -10, -20, -30, -30, -10, 20, 30, 30, 20, -10, -30, -30, -10, 30, 40, 40, 30, -10, -30, -30, -10, 30, 40, 40, 30, -10, -30, -30, -10, 20, 30, 30, 20, -10, -30, -30, -30, 0, 0, 0, 0, -30, -30, -50, -30, -30, -30, -30, -30, -30, -50];
const PASSED = [0, 5, 10, 20, 35, 60, 100, 0];
const PHASE = [0, 0, 1, 1, 2, 4, 0];

// Table index for a piece of `side` on 0x88 square `sq`.
const pstIndex = (sq, side) => (side === 1 ? (7 - (sq >> 4)) * 8 + (sq & 7) : (sq >> 4) * 8 + (sq & 7));

const SQUARES = [];
for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) SQUARES.push(r * 16 + f);

// Castling rights: 1 = White short, 2 = White long, 4 = Black short, 8 = Black long.
const CASTLE_MASK = new Int8Array(128).fill(15);
CASTLE_MASK[0] = 13; CASTLE_MASK[7] = 14; CASTLE_MASK[4] = 12;
CASTLE_MASK[112] = 7; CASTLE_MASK[119] = 11; CASTLE_MASK[116] = 3;

// Zobrist keys, two 32-bit halves (lo indexes the table, hi verifies).
let seed = 0x2545f491;
const rnd = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return seed | 0; };
const ZLO = [], ZHI = [];
for (let i = 0; i < 13 * 128; i++) { ZLO.push(rnd()); ZHI.push(rnd()); }
const ZC_LO = Array.from({ length: 16 }, rnd), ZC_HI = Array.from({ length: 16 }, rnd);
const ZE_LO = Array.from({ length: 128 }, rnd), ZE_HI = Array.from({ length: 128 }, rnd);
const ZS_LO = rnd(), ZS_HI = rnd();
const zi = (pc, sq) => (pc + 6) * 128 + sq;

const sqName = sq => 'abcdefgh'[sq & 7] + ((sq >> 4) + 1);
const nameSq = s => (s.charCodeAt(1) - 49) * 16 + (s.charCodeAt(0) - 97);

// Move = from | to << 7 | promo << 14 | flag << 17   (flag: 1 en passant, 2 castle, 3 double push)
const mFrom = m => m & 127, mTo = m => (m >> 7) & 127, mPromo = m => (m >> 14) & 7, mFlag = m => m >> 17;

class Pos {
  constructor(fen) {
    const [board, side, castle, ep, half] = fen.split(' ');
    this.b = new Int8Array(128);
    const map = { p: P, n: N, b: B, r: R, q: Q, k: K };
    let r = 7, f = 0;
    for (const c of board) {
      if (c === '/') { r--; f = 0; } else if (/\d/.test(c)) f += +c;
      else { const t = map[c.toLowerCase()]; this.b[r * 16 + f] = c === c.toLowerCase() ? -t : t; f++; }
    }
    this.side = side === 'w' ? 1 : -1;
    this.castle = (castle.includes('K') ? 1 : 0) | (castle.includes('Q') ? 2 : 0) | (castle.includes('k') ? 4 : 0) | (castle.includes('q') ? 8 : 0);
    this.ep = ep && ep !== '-' ? nameSq(ep) : -1;
    this.half = +half || 0;
    this.king = [0, 0];
    for (const s of SQUARES) { if (this.b[s] === K) this.king[0] = s; if (this.b[s] === -K) this.king[1] = s; }
    this.stack = [];
    this.hist = [];
    this.lo = 0; this.hi = 0;
    for (const s of SQUARES) if (this.b[s]) { this.lo ^= ZLO[zi(this.b[s], s)]; this.hi ^= ZHI[zi(this.b[s], s)]; }
    this.lo ^= ZC_LO[this.castle]; this.hi ^= ZC_HI[this.castle];
    if (this.ep >= 0) { this.lo ^= ZE_LO[this.ep]; this.hi ^= ZE_HI[this.ep]; }
    if (this.side === -1) { this.lo ^= ZS_LO; this.hi ^= ZS_HI; }
  }

  kingSq(side) { return this.king[side === 1 ? 0 : 1]; }

  attacked(sq, by) {
    const b = this.b;
    if (by === 1) { if (!((sq - 15) & 0x88) && b[sq - 15] === P) return true; if (!((sq - 17) & 0x88) && b[sq - 17] === P) return true; }
    else { if (!((sq + 15) & 0x88) && b[sq + 15] === -P) return true; if (!((sq + 17) & 0x88) && b[sq + 17] === -P) return true; }
    for (const d of NDIR) { const t = sq + d; if (!(t & 0x88) && b[t] === N * by) return true; }
    for (const d of KDIR) { const t = sq + d; if (!(t & 0x88) && b[t] === K * by) return true; }
    for (const d of BDIR) {
      let t = sq + d;
      while (!(t & 0x88)) { const p = b[t]; if (p) { if (p === B * by || p === Q * by) return true; break; } t += d; }
    }
    for (const d of RDIR) {
      let t = sq + d;
      while (!(t & 0x88)) { const p = b[t]; if (p) { if (p === R * by || p === Q * by) return true; break; } t += d; }
    }
    return false;
  }

  inCheck() { return this.attacked(this.kingSq(this.side), -this.side); }

  // Pseudo-legal moves (captures and promotions only when `noisy`).
  gen(noisy) {
    const b = this.b, us = this.side, out = [];
    for (const s of SQUARES) {
      const p = b[s] * us;
      if (p <= 0) continue;
      if (p === P) {
        const fwd = 16 * us, rank = s >> 4, last = us === 1 ? 6 : 1, start = us === 1 ? 1 : 6;
        const t = s + fwd;
        if (!(t & 0x88) && !b[t]) {
          if (rank === last) for (const pr of [Q, N, R, B]) out.push(s | t << 7 | pr << 14);
          else if (!noisy) {
            out.push(s | t << 7);
            if (rank === start && !b[t + fwd]) out.push(s | (t + fwd) << 7 | 3 << 17);
          }
        }
        for (const c of [t - 1, t + 1]) {
          if (c & 0x88) continue;
          if (b[c] * us < 0) {
            if (rank === last) for (const pr of [Q, N, R, B]) out.push(s | c << 7 | pr << 14);
            else out.push(s | c << 7);
          } else if (c === this.ep) out.push(s | c << 7 | 1 << 17);
        }
      } else if (p === N || p === K) {
        for (const d of p === N ? NDIR : KDIR) {
          const t = s + d;
          if (t & 0x88) continue;
          const q = b[t] * us;
          if (q > 0 || (noisy && !q)) continue;
          out.push(s | t << 7);
        }
        if (p === K && !noisy) {
          const base = us === 1 ? 0 : 112, them = -us;
          if (this.castle & (us === 1 ? 1 : 4) && !b[base + 5] && !b[base + 6] && b[base + 7] === R * us
            && !this.attacked(base + 4, them) && !this.attacked(base + 5, them)) out.push((base + 4) | (base + 6) << 7 | 2 << 17);
          if (this.castle & (us === 1 ? 2 : 8) && !b[base + 3] && !b[base + 2] && !b[base + 1] && b[base] === R * us
            && !this.attacked(base + 4, them) && !this.attacked(base + 3, them)) out.push((base + 4) | (base + 2) << 7 | 2 << 17);
        }
      } else {
        const dirs = p === B ? BDIR : p === R ? RDIR : KDIR;
        for (const d of dirs) {
          let t = s + d;
          while (!(t & 0x88)) {
            const q = b[t] * us;
            if (q > 0) break;
            if (q < 0) { out.push(s | t << 7); break; }
            if (!noisy) out.push(s | t << 7);
            t += d;
          }
        }
      }
    }
    return out;
  }

  put(sq, pc) { this.b[sq] = pc; this.lo ^= ZLO[zi(pc, sq)]; this.hi ^= ZHI[zi(pc, sq)]; }
  take(sq) { const pc = this.b[sq]; this.lo ^= ZLO[zi(pc, sq)]; this.hi ^= ZHI[zi(pc, sq)]; this.b[sq] = 0; return pc; }

  // Plays m; returns false (and takes it back) if it leaves our king in check.
  make(m) {
    const from = mFrom(m), to = mTo(m), pr = mPromo(m), fl = mFlag(m), us = this.side;
    this.hist.push(this.lo, this.hi);
    const st = { m, cap: 0, castle: this.castle, ep: this.ep, half: this.half, lo: this.lo, hi: this.hi };
    this.stack.push(st);
    if (this.ep >= 0) { this.lo ^= ZE_LO[this.ep]; this.hi ^= ZE_HI[this.ep]; }
    this.ep = -1;
    const pc = this.take(from);
    if (fl === 1) st.cap = this.take(to - 16 * us);
    else if (this.b[to]) st.cap = this.take(to);
    this.put(to, pr ? pr * us : pc);
    if (fl === 2) {
      const base = us === 1 ? 0 : 112;
      if (to === base + 6) this.put(base + 5, this.take(base + 7)); else this.put(base + 3, this.take(base));
    }
    if (fl === 3) { this.ep = from + 16 * us; this.lo ^= ZE_LO[this.ep]; this.hi ^= ZE_HI[this.ep]; }
    if (pc * us === K) this.king[us === 1 ? 0 : 1] = to;
    this.lo ^= ZC_LO[this.castle]; this.hi ^= ZC_HI[this.castle];
    this.castle &= CASTLE_MASK[from] & CASTLE_MASK[to];
    this.lo ^= ZC_LO[this.castle]; this.hi ^= ZC_HI[this.castle];
    this.half = pc * us === P || st.cap ? 0 : this.half + 1;
    this.side = -us;
    this.lo ^= ZS_LO; this.hi ^= ZS_HI;
    if (this.attacked(this.kingSq(us), -us)) { this.unmake(); return false; }
    return true;
  }

  unmake() {
    const st = this.stack.pop();
    this.hist.length -= 2;
    const m = st.m, from = mFrom(m), to = mTo(m), pr = mPromo(m), fl = mFlag(m);
    this.side = -this.side;
    const us = this.side, b = this.b;
    const pc = pr ? P * us : b[to];
    b[to] = 0;
    b[from] = pc;
    if (fl === 1) b[to - 16 * us] = st.cap; else if (st.cap) b[to] = st.cap;
    if (fl === 2) {
      const base = us === 1 ? 0 : 112;
      if (to === base + 6) { b[base + 7] = b[base + 5]; b[base + 5] = 0; } else { b[base] = b[base + 3]; b[base + 3] = 0; }
    }
    if (pc * us === K) this.king[us === 1 ? 0 : 1] = from;
    this.castle = st.castle; this.ep = st.ep; this.half = st.half; this.lo = st.lo; this.hi = st.hi;
  }

  makeNull() {
    this.hist.push(this.lo, this.hi);
    this.stack.push({ m: 0, ep: this.ep, half: this.half, lo: this.lo, hi: this.hi, castle: this.castle });
    if (this.ep >= 0) { this.lo ^= ZE_LO[this.ep]; this.hi ^= ZE_HI[this.ep]; }
    this.ep = -1;
    this.side = -this.side;
    this.lo ^= ZS_LO; this.hi ^= ZS_HI;
  }

  unmakeNull() {
    const st = this.stack.pop();
    this.hist.length -= 2;
    this.side = -this.side;
    this.ep = st.ep; this.half = st.half; this.lo = st.lo; this.hi = st.hi;
  }

  repeated() {
    const h = this.hist, n = h.length;
    for (let i = n - 4, k = 2; i >= 0 && k <= this.half; i -= 4, k += 2) if (h[i] === this.lo && h[i + 1] === this.hi) return true;
    return false;
  }

  legalMoves() {
    const out = [];
    for (const m of this.gen(false)) if (this.make(m)) { this.unmake(); out.push(m); }
    return out;
  }

  // Static evaluation from the side to move's point of view.
  evaluate() {
    const b = this.b;
    let mg = 0, eg = 0, phase = 0, wb = 0, bb = 0;
    const pawnsW = new Int8Array(8), pawnsB = new Int8Array(8);
    for (const s of SQUARES) { if (b[s] === P) pawnsW[s & 7]++; else if (b[s] === -P) pawnsB[s & 7]++; }
    for (const s of SQUARES) {
      const pc = b[s];
      if (!pc) continue;
      const side = pc > 0 ? 1 : -1, t = pc * side, idx = pstIndex(s, side), f = s & 7, rank = s >> 4;
      phase += PHASE[t];
      let v = VAL[t];
      if (t === K) { mg += side * PST[K][idx]; eg += side * KING_END[idx]; continue; }
      v += PST[t][idx];
      if (t === B) side === 1 ? wb++ : bb++;
      if (t === P) {
        const own = side === 1 ? pawnsW : pawnsB, opp = side === 1 ? pawnsB : pawnsW;
        if (own[f] > 1) v -= 12;
        if ((f === 0 || !own[f - 1]) && (f === 7 || !own[f + 1])) v -= 12;
        // Passed pawn: no enemy pawn ahead on this or neighbouring files.
        let passed = true;
        for (let df = -1; df <= 1 && passed; df++) {
          const ff = f + df;
          if (ff < 0 || ff > 7 || !opp[ff]) continue;
          for (let r = rank + side; r >= 0 && r <= 7; r += side) if (b[r * 16 + ff] === -P * side) { passed = false; break; }
        }
        if (passed) { const adv = side === 1 ? rank : 7 - rank; mg += side * PASSED[adv] / 2; eg += side * PASSED[adv]; }
      }
      if (t === R) {
        const own = side === 1 ? pawnsW : pawnsB, opp = side === 1 ? pawnsB : pawnsW;
        if (!own[f]) v += opp[f] ? 8 : 16;
      }
      mg += side * v; eg += side * v;
    }
    if (wb >= 2) { mg += 30; eg += 40; }
    if (bb >= 2) { mg -= 30; eg -= 40; }
    phase = Math.min(24, phase);
    const score = (mg * phase + eg * (24 - phase)) / 24;
    return Math.round(score) * this.side + 10; // small bonus for having the move
  }

  hasPieces(side) {
    for (const s of SQUARES) { const p = this.b[s] * side; if (p > 1 && p < 6) return true; }
    return false;
  }

  uci(m) { return sqName(mFrom(m)) + sqName(mTo(m)) + (mPromo(m) ? ' pnbrq'[mPromo(m)] : ''); }

  parse(u) { return this.legalMoves().find(m => this.uci(m) === u); }
}

// ---------- search ----------

const TT_BITS = 19, TT_SIZE = 1 << TT_BITS, TT_MASK = TT_SIZE - 1;
const ttHi = new Int32Array(TT_SIZE), ttMove = new Int32Array(TT_SIZE), ttScore = new Int32Array(TT_SIZE);
const ttDepth = new Int8Array(TT_SIZE), ttFlag = new Int8Array(TT_SIZE); // flag 1 exact, 2 lower, 3 upper

let pos, nodes, deadline, stopped, killers, history;

function score(m, ttm, ply) {
  if (m === ttm) return 1e7;
  const b = pos.b, victim = Math.abs(b[mTo(m)]) || (mFlag(m) === 1 ? P : 0);
  if (victim) return 1e6 + VAL[victim] * 10 - Math.abs(b[mFrom(m)]);
  if (mPromo(m)) return 9e5 + VAL[mPromo(m)];
  if (killers[ply * 2] === m) return 8e5;
  if (killers[ply * 2 + 1] === m) return 7e5;
  return history[(pos.b[mFrom(m)] + 6) * 128 + mTo(m)];
}

function order(moves, ttm, ply) {
  const s = moves.map(m => score(m, ttm, ply));
  const idx = moves.map((_, i) => i).sort((a, b) => s[b] - s[a]);
  return idx.map(i => moves[i]);
}

function timeUp() {
  if ((++nodes & 2047) === 0 && Date.now() > deadline) stopped = true;
  return stopped;
}

function quiesce(alpha, beta, ply) {
  if (timeUp()) return 0;
  const stand = pos.evaluate();
  if (stand >= beta) return stand;
  if (stand > alpha) alpha = stand;
  for (const m of order(pos.gen(true), 0, ply)) {
    const victim = Math.abs(pos.b[mTo(m)]);
    if (!mPromo(m) && stand + VAL[victim] + 200 < alpha) continue; // delta pruning
    if (!pos.make(m)) continue;
    const s = -quiesce(-beta, -alpha, ply + 1);
    pos.unmake();
    if (stopped) return 0;
    if (s >= beta) return s;
    if (s > alpha) alpha = s;
  }
  return alpha;
}

function search(depth, alpha, beta, ply, allowNull) {
  if (timeUp()) return 0;
  if (ply && (pos.half >= 100 || pos.repeated())) return 0;
  const check = pos.inCheck();
  if (check) depth++;
  if (depth <= 0) return quiesce(alpha, beta, ply);

  const i = pos.lo & TT_MASK;
  let ttm = 0;
  if (ttHi[i] === pos.hi) {
    ttm = ttMove[i];
    if (ply && ttDepth[i] >= depth) {
      let s = ttScore[i];
      if (s > MATE - 1000) s -= ply; else if (s < -MATE + 1000) s += ply;
      const f = ttFlag[i];
      if (f === 1 || (f === 2 && s >= beta) || (f === 3 && s <= alpha)) return s;
    }
  }

  if (allowNull && !check && depth >= 3 && ply && beta < MATE - 1000 && pos.hasPieces(pos.side) && pos.evaluate() >= beta) {
    pos.makeNull();
    const s = -search(depth - 3, -beta, -beta + 1, ply + 1, false);
    pos.unmakeNull();
    if (stopped) return 0;
    if (s >= beta) return beta;
  }

  const a0 = alpha;
  let best = -INF, bestMove = 0, legal = 0;
  for (const m of order(pos.gen(false), ttm, ply)) {
    if (!pos.make(m)) continue;
    legal++;
    const quiet = !pos.stack[pos.stack.length - 1].cap && !mPromo(m);
    let s;
    if (legal > 4 && depth >= 3 && quiet && !check && !pos.inCheck()) {
      s = -search(depth - 2, -alpha - 1, -alpha, ply + 1, true); // late move reduction
      if (s > alpha) s = -search(depth - 1, -beta, -alpha, ply + 1, true);
    } else s = -search(depth - 1, -beta, -alpha, ply + 1, true);
    pos.unmake();
    if (stopped) return 0;
    if (s > best) { best = s; bestMove = m; }
    if (s > alpha) alpha = s;
    if (alpha >= beta) {
      if (quiet) {
        if (killers[ply * 2] !== m) { killers[ply * 2 + 1] = killers[ply * 2]; killers[ply * 2] = m; }
        history[(pos.b[mFrom(m)] + 6) * 128 + mTo(m)] += depth * depth;
      }
      break;
    }
  }
  if (!legal) return check ? -MATE + ply : 0;

  let st = best;
  if (st > MATE - 1000) st += ply; else if (st < -MATE + 1000) st -= ply;
  ttHi[i] = pos.hi; ttMove[i] = bestMove; ttScore[i] = st; ttDepth[i] = depth;
  ttFlag[i] = best >= beta ? 2 : best <= a0 ? 3 : 1;
  return best;
}

// Picks a move. `noise` (centipawns) and `blunder` (chance of a careless move) make weaker bots human-ish.
function think({ fen, moves = [], depth = 64, timeMs = 1000, noise = 0, blunder = 0, book = false }) {
  pos = new Pos(fen);
  for (const u of moves) { const m = pos.parse(u); if (m === undefined) break; pos.make(m); }
  pos.stack.length = 0; // keep hist for repetition checks, but the game moves are never unmade
  const legal = pos.legalMoves();
  if (!legal.length) return null;
  if (legal.length === 1) return pos.uci(legal[0]);
  if (book && fen.startsWith('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w')) {
    const next = bookMove(moves);
    if (next && legal.some(m => pos.uci(m) === next)) return next;
  }
  if (Math.random() < blunder) {
    // A careless move: random, but not one that loses straight to a mate in one.
    const ok = legal.filter(m => { pos.make(m); const mated = pos.legalMoves().some(r => { pos.make(r); const lost = !pos.legalMoves().length && pos.inCheck(); pos.unmake(); return lost; }); pos.unmake(); return !mated; });
    const pool = ok.length ? ok : legal;
    return pos.uci(pool[(Math.random() * pool.length) | 0]);
  }

  nodes = 0; stopped = false; deadline = Date.now() + timeMs;
  killers = new Int32Array(256); history = new Int32Array(13 * 128);
  const jitter = new Map(legal.map(m => [m, noise ? (Math.random() * 2 - 1) * noise : 0]));
  let bestMove = legal[0], rootMoves = legal;

  for (let d = 1; d <= depth; d++) {
    let alpha = -INF, iterBest = 0, iterScore = -INF;
    const scores = new Map();
    for (const m of rootMoves) {
      pos.make(m);
      // With noise every root move needs an exact score, so search it with a full window.
      const s = -search(d - 1, -INF, noise ? INF : -alpha, 1, true);
      pos.unmake();
      if (stopped) break;
      const sj = s + jitter.get(m);
      scores.set(m, sj);
      if (sj > iterScore) { iterScore = sj; iterBest = m; }
      if (!noise && s > alpha) alpha = s;
    }
    if (iterBest && (!stopped || iterBest === rootMoves[0] || scores.size > 1)) bestMove = iterBest;
    if (stopped) break;
    rootMoves = [bestMove, ...rootMoves.filter(m => m !== bestMove)];
    if (Math.abs(iterScore) > MATE - 1000 && !noise) break; // found a forced mate
    if (Date.now() > deadline - timeMs * 0.4 && d >= 1) break; // the next depth won't finish in time
  }
  return pos.uci(bestMove);
}

// Full-strength search that also reports how good the position is, for the game review.
function analyze({ fen, moves = [], depth = 64, timeMs = 300 }) {
  pos = new Pos(fen);
  for (const u of moves) { const m = pos.parse(u); if (m === undefined) break; pos.make(m); }
  pos.stack.length = 0;
  const legal = pos.legalMoves();
  if (!legal.length) return pos.inCheck() ? { move: null, score: -MATE, mate: 0 } : { move: null, score: 0, mate: null };
  nodes = 0; stopped = false; deadline = Date.now() + timeMs;
  killers = new Int32Array(256); history = new Int32Array(13 * 128);
  let bestMove = legal[0], bestScore = 0, rootMoves = legal;
  for (let d = 1; d <= depth; d++) {
    let alpha = -INF, iterBest = 0, iterScore = -INF;
    for (const m of rootMoves) {
      pos.make(m);
      const s = -search(d - 1, -INF, -alpha, 1, true);
      pos.unmake();
      if (stopped) break;
      if (s > iterScore) { iterScore = s; iterBest = m; }
      if (s > alpha) alpha = s;
    }
    if (iterBest && (!stopped || d === 1)) { bestMove = iterBest; bestScore = iterScore; }
    if (stopped) break;
    rootMoves = [bestMove, ...rootMoves.filter(m => m !== bestMove)];
    if (Math.abs(iterScore) > MATE - 1000) break;
    if (Date.now() > deadline - timeMs * 0.4) break;
  }
  const mate = Math.abs(bestScore) > MATE - 1000 ? Math.sign(bestScore) * Math.ceil((MATE - Math.abs(bestScore)) / 2) : null;
  return { move: pos.uci(bestMove), score: bestScore, mate };
}

// A few mainstream openings so stronger bots don't play the same first moves every game.
const BOOK = [
  'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1',
  'e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 c2c3 g8f6 d2d3',
  'e2e4 e7e5 g1f3 b8c6 d2d4 e5d4 f3d4 g8f6 b1c3',
  'e2e4 e7e5 g1f3 g8f6 f3e5 d7d6 e5f3 f6e4 d2d4',
  'e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3 a7a6',
  'e2e4 c7c5 g1f3 b8c6 d2d4 c5d4 f3d4 g8f6 b1c3 e7e5',
  'e2e4 c7c5 b1c3 b8c6 g2g3 g7g6 f1g2 f8g7',
  'e2e4 e7e6 d2d4 d7d5 b1c3 g8f6 c1g5 f8e7',
  'e2e4 c7c6 d2d4 d7d5 e4e5 c8f5 g1f3 e7e6',
  'e2e4 d7d5 e4d5 d8d5 b1c3 d5a5 d2d4 g8f6',
  'd2d4 d7d5 c2c4 e7e6 b1c3 g8f6 c1g5 f8e7',
  'd2d4 d7d5 c2c4 c7c6 g1f3 g8f6 b1c3 d5c4',
  'd2d4 g8f6 c2c4 e7e6 b1c3 f8b4 e2e3 e8g8',
  'd2d4 g8f6 c2c4 g7g6 b1c3 f8g7 e2e4 d7d6 g1f3 e8g8',
  'd2d4 d7d5 g1f3 g8f6 c1f4 e7e6 e2e3 c7c5',
  'c2c4 e7e5 b1c3 g8f6 g1f3 b8c6 g2g3',
  'g1f3 d7d5 g2g3 g8f6 f1g2 c7c6 e1g1',
];

function bookMove(moves) {
  const played = moves.join(' ');
  const options = BOOK.map(l => l.split(' ')).filter(l => l.length > moves.length && l.slice(0, moves.length).join(' ') === played).map(l => l[moves.length]);
  return options.length ? options[(Math.random() * options.length) | 0] : null;
}

self.onmessage = e => {
  const { id } = e.data;
  if (e.data.analyze) {
    let r = { move: null, score: 0, mate: null };
    try { r = analyze(e.data); } catch (err) { console.error(err); }
    self.postMessage({ id, ...r });
    return;
  }
  let move = null;
  try { move = think(e.data); } catch (err) { console.error(err); }
  self.postMessage({ id, move });
};
