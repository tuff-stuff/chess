// Chess engine for the bots. Runs as a Web Worker so the page never freezes while a bot thinks.
// 0x88 board, alpha-beta (PVS) with iterative deepening, transposition table, quiescence and null-move pruning.
// Message in:  { id, fen, moves: [uci...], depth, timeMs, noise, blunder, book }  -> { id, move: uci }
//              { id, analyze: true, fen, moves, depth, timeMs }                 -> { id, move, score, mate }
// Scores are centipawns from the side to move's point of view; mate is moves to mate (negative: getting mated).
'use strict';

const P = 1, N = 2, B = 3, R = 4, Q = 5, K = 6;
const VAL = new Int16Array([0, 100, 320, 330, 500, 900, 0]);
const MATE = 100000, INF = 1000000, MAX_PLY = 128;
const NDIR = new Int8Array([33, 31, 18, 14, -33, -31, -18, -14]);
const BDIR = new Int8Array([17, 15, -17, -15]);
const RDIR = new Int8Array([16, 1, -16, -1]);
const KDIR = new Int8Array([17, 15, -17, -15, 16, 1, -16, -1]);
const PROMOS = new Int8Array([Q, N, R, B]);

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
const PASSED = new Int16Array([0, 5, 10, 20, 35, 60, 100, 0]);
const PHASE = new Int8Array([0, 0, 1, 1, 2, 4, 0]);

const SQUARES = new Uint8Array(64);
for (let r = 0, i = 0; r < 8; r++) for (let f = 0; f < 8; f++) SQUARES[i++] = r * 16 + f;

// Precomputed signed material + PST values indexed by (pc + 6) * 128 + sq so evaluate() does one lookup.
const PST_MG = new Int16Array(13 * 128);
const PST_EG = new Int16Array(13 * 128);
for (let i = 0; i < 64; i++) {
  const sq = SQUARES[i];
  const wIdx = (7 - (sq >> 4)) * 8 + (sq & 7);
  const bIdx = (sq >> 4) * 8 + (sq & 7);
  for (let t = 1; t <= 6; t++) {
    const wk = (t + 6) * 128 + sq, bk = (-t + 6) * 128 + sq;
    if (t === K) {
      PST_MG[wk] = PST[K][wIdx]; PST_EG[wk] = KING_END[wIdx];
      PST_MG[bk] = -PST[K][bIdx]; PST_EG[bk] = -KING_END[bIdx];
    } else {
      PST_MG[wk] = PST_EG[wk] = VAL[t] + PST[t][wIdx];
      PST_MG[bk] = PST_EG[bk] = -(VAL[t] + PST[t][bIdx]);
    }
  }
}

// Reusable per-file pawn counts for evaluate() to avoid allocating on every leaf node.
const pawnsW = new Int8Array(8), pawnsB = new Int8Array(8);

// Castling rights: 1 = White short, 2 = White long, 4 = Black short, 8 = Black long.
const CASTLE_MASK = new Int8Array(128).fill(15);
CASTLE_MASK[0] = 13; CASTLE_MASK[7] = 14; CASTLE_MASK[4] = 12;
CASTLE_MASK[112] = 7; CASTLE_MASK[119] = 11; CASTLE_MASK[116] = 3;

// Zobrist keys, two 32-bit halves (lo indexes the table, hi verifies).
let seed = 0x2545f491;
const rnd = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return seed | 0; };
const ZLO = new Int32Array(13 * 128), ZHI = new Int32Array(13 * 128);
for (let i = 0; i < 13 * 128; i++) { ZLO[i] = rnd(); ZHI[i] = rnd(); }
const ZC_LO = new Int32Array(16), ZC_HI = new Int32Array(16);
for (let i = 0; i < 16; i++) { ZC_LO[i] = rnd(); ZC_HI[i] = rnd(); }
const ZE_LO = new Int32Array(128), ZE_HI = new Int32Array(128);
for (let i = 0; i < 128; i++) { ZE_LO[i] = rnd(); ZE_HI[i] = rnd(); }
const ZS_LO = rnd(), ZS_HI = rnd();

const sqName = sq => 'abcdefgh'[sq & 7] + ((sq >> 4) + 1);
const nameSq = s => (s.charCodeAt(1) - 49) * 16 + (s.charCodeAt(0) - 97);

// Move = from | to << 7 | promo << 14 | flag << 17   (flag: 1 en passant, 2 castle, 3 double push)
const mFrom = m => m & 127, mTo = m => (m >> 7) & 127, mPromo = m => (m >> 14) & 7, mFlag = m => m >> 17;

const PROMO_CHAR = { n: N, b: B, r: R, q: Q };

class Pos {
  constructor(fen) {
    const [board, side, castle, ep, half] = fen.split(' ');
    this.b = new Int8Array(128);
    const map = { p: P, n: N, b: B, r: R, q: Q, k: K };
    let r = 7, f = 0;
    for (const c of board) {
      if (c === '/') { r--; f = 0; } else if (c >= '0' && c <= '9') f += +c;
      else { const t = map[c.toLowerCase()]; this.b[r * 16 + f] = c === c.toLowerCase() ? -t : t; f++; }
    }
    this.side = side === 'w' ? 1 : -1;
    this.castle = (castle.includes('K') ? 1 : 0) | (castle.includes('Q') ? 2 : 0) | (castle.includes('k') ? 4 : 0) | (castle.includes('q') ? 8 : 0);
    this.ep = ep && ep !== '-' ? nameSq(ep) : -1;
    this.half = +half || 0;
    this.kingW = 0; this.kingB = 0;
    this.lo = 0; this.hi = 0;
    for (let i = 0; i < 64; i++) {
      const s = SQUARES[i], pc = this.b[s];
      if (!pc) continue;
      if (pc === K) this.kingW = s; else if (pc === -K) this.kingB = s;
      const z = (pc + 6) * 128 + s;
      this.lo ^= ZLO[z]; this.hi ^= ZHI[z];
    }
    this.lo ^= ZC_LO[this.castle]; this.hi ^= ZC_HI[this.castle];
    if (this.ep >= 0) { this.lo ^= ZE_LO[this.ep]; this.hi ^= ZE_HI[this.ep]; }
    if (this.side === -1) { this.lo ^= ZS_LO; this.hi ^= ZS_HI; }
    // Flat undo stack and repetition history (avoids allocating objects on every make/unmake).
    const cap = 256;
    this.stM = new Int32Array(cap);
    this.stCap = new Int8Array(cap);
    this.stCastle = new Int8Array(cap);
    this.stEp = new Int16Array(cap);
    this.stHalf = new Int16Array(cap);
    this.stLo = new Int32Array(cap);
    this.stHi = new Int32Array(cap);
    this.sp = 0;
    this.histLo = new Int32Array(cap);
    this.histHi = new Int32Array(cap);
    this.hp = 0;
  }

  growHist() {
    const n = this.histLo.length * 2;
    const lo = new Int32Array(n), hi = new Int32Array(n);
    lo.set(this.histLo); hi.set(this.histHi);
    this.histLo = lo; this.histHi = hi;
  }

  kingSq(side) { return side === 1 ? this.kingW : this.kingB; }

  attacked(sq, by) {
    const b = this.b;
    if (by === 1) {
      if (!((sq - 15) & 0x88) && b[sq - 15] === P) return true;
      if (!((sq - 17) & 0x88) && b[sq - 17] === P) return true;
    } else {
      if (!((sq + 15) & 0x88) && b[sq + 15] === -P) return true;
      if (!((sq + 17) & 0x88) && b[sq + 17] === -P) return true;
    }
    const nb = N * by, kb = K * by, bb = B * by, rb = R * by, qb = Q * by;
    for (let i = 0; i < 8; i++) { const t = sq + NDIR[i]; if (!(t & 0x88) && b[t] === nb) return true; }
    for (let i = 0; i < 8; i++) { const t = sq + KDIR[i]; if (!(t & 0x88) && b[t] === kb) return true; }
    for (let i = 0; i < 4; i++) {
      const d = BDIR[i];
      for (let t = sq + d; !(t & 0x88); t += d) { const p = b[t]; if (p) { if (p === bb || p === qb) return true; break; } }
    }
    for (let i = 0; i < 4; i++) {
      const d = RDIR[i];
      for (let t = sq + d; !(t & 0x88); t += d) { const p = b[t]; if (p) { if (p === rb || p === qb) return true; break; } }
    }
    return false;
  }

  inCheck() { return this.attacked(this.side === 1 ? this.kingW : this.kingB, -this.side); }

  // Writes pseudo-legal moves into `out` starting at `n` and returns the new end index.
  genInto(noisy, out, n) {
    const b = this.b, us = this.side, ep = this.ep;
    for (let s = 0; s < 128; s++) {
      if (s & 0x88) { s += 7; continue; }
      const p = b[s] * us;
      if (p <= 0) continue;
      if (p === P) {
        const fwd = 16 * us, rank = s >> 4, last = us === 1 ? 6 : 1, start = us === 1 ? 1 : 6;
        const t = s + fwd;
        if (!(t & 0x88) && !b[t]) {
          if (rank === last) {
            for (let i = 0; i < 4; i++) out[n++] = s | t << 7 | PROMOS[i] << 14;
          } else if (!noisy) {
            out[n++] = s | t << 7;
            if (rank === start && !b[t + fwd]) out[n++] = s | (t + fwd) << 7 | 3 << 17;
          }
        }
        for (let ci = -1; ci <= 1; ci += 2) {
          const c = t + ci;
          if (c & 0x88) continue;
          if (b[c] * us < 0) {
            if (rank === last) for (let i = 0; i < 4; i++) out[n++] = s | c << 7 | PROMOS[i] << 14;
            else out[n++] = s | c << 7;
          } else if (c === ep) out[n++] = s | c << 7 | 1 << 17;
        }
      } else if (p === N || p === K) {
        const dirs = p === N ? NDIR : KDIR;
        for (let i = 0; i < 8; i++) {
          const t = s + dirs[i];
          if (t & 0x88) continue;
          const q = b[t] * us;
          if (q > 0 || (noisy && !q)) continue;
          out[n++] = s | t << 7;
        }
        if (p === K && !noisy) {
          const base = us === 1 ? 0 : 112, them = -us;
          if ((this.castle & (us === 1 ? 1 : 4)) && !b[base + 5] && !b[base + 6] && b[base + 7] === R * us
            && !this.attacked(base + 4, them) && !this.attacked(base + 5, them)) out[n++] = (base + 4) | (base + 6) << 7 | 2 << 17;
          if ((this.castle & (us === 1 ? 2 : 8)) && !b[base + 3] && !b[base + 2] && !b[base + 1] && b[base] === R * us
            && !this.attacked(base + 4, them) && !this.attacked(base + 3, them)) out[n++] = (base + 4) | (base + 2) << 7 | 2 << 17;
        }
      } else {
        const dirs = p === B ? BDIR : p === R ? RDIR : KDIR;
        const len = dirs.length;
        for (let i = 0; i < len; i++) {
          const d = dirs[i];
          for (let t = s + d; !(t & 0x88); t += d) {
            const q = b[t] * us;
            if (q > 0) break;
            if (q < 0) { out[n++] = s | t << 7; break; }
            if (!noisy) out[n++] = s | t << 7;
          }
        }
      }
    }
    return n;
  }

  // Pseudo-legal moves as an array (used by perft and root move setup).
  gen(noisy) {
    const tmp = new Int32Array(256);
    const n = this.genInto(noisy, tmp, 0);
    return Array.from(tmp.subarray(0, n));
  }

  // Plays m; returns false (and takes it back) if it leaves our king in check.
  make(m) {
    const from = m & 127, to = (m >> 7) & 127, pr = (m >> 14) & 7, fl = m >> 17, us = this.side, b = this.b;
    if (this.hp >= this.histLo.length) this.growHist();
    this.histLo[this.hp] = this.lo;
    this.histHi[this.hp++] = this.hi;
    const sp = this.sp++;
    this.stM[sp] = m;
    this.stCastle[sp] = this.castle;
    this.stEp[sp] = this.ep;
    this.stHalf[sp] = this.half;
    this.stLo[sp] = this.lo;
    this.stHi[sp] = this.hi;

    let lo = this.lo, hi = this.hi;
    if (this.ep >= 0) { lo ^= ZE_LO[this.ep]; hi ^= ZE_HI[this.ep]; this.ep = -1; }
    const pc = b[from];
    let z = (pc + 6) * 128 + from;
    lo ^= ZLO[z]; hi ^= ZHI[z]; b[from] = 0;

    let cap = 0;
    if (fl === 1) {
      const csq = to - 16 * us;
      cap = b[csq];
      z = (cap + 6) * 128 + csq;
      lo ^= ZLO[z]; hi ^= ZHI[z]; b[csq] = 0;
    } else if (b[to]) {
      cap = b[to];
      z = (cap + 6) * 128 + to;
      lo ^= ZLO[z]; hi ^= ZHI[z];
    }
    this.stCap[sp] = cap;

    const placed = pr ? pr * us : pc;
    b[to] = placed;
    z = (placed + 6) * 128 + to;
    lo ^= ZLO[z]; hi ^= ZHI[z];

    if (fl === 2) {
      const base = us === 1 ? 0 : 112;
      const rf = to === base + 6 ? base + 7 : base;
      const rt = to === base + 6 ? base + 5 : base + 3;
      const rook = b[rf];
      b[rf] = 0; b[rt] = rook;
      z = (rook + 6) * 128 + rf; lo ^= ZLO[z]; hi ^= ZHI[z];
      z = (rook + 6) * 128 + rt; lo ^= ZLO[z]; hi ^= ZHI[z];
    } else if (fl === 3) {
      this.ep = from + 16 * us;
      lo ^= ZE_LO[this.ep]; hi ^= ZE_HI[this.ep];
    }

    if (pc === K) this.kingW = to; else if (pc === -K) this.kingB = to;
    const nc = this.castle & CASTLE_MASK[from] & CASTLE_MASK[to];
    if (nc !== this.castle) {
      lo ^= ZC_LO[this.castle] ^ ZC_LO[nc];
      hi ^= ZC_HI[this.castle] ^ ZC_HI[nc];
      this.castle = nc;
    }
    this.half = pc * us === P || cap ? 0 : this.half + 1;
    this.side = -us;
    this.lo = lo ^ ZS_LO; this.hi = hi ^ ZS_HI;
    if (this.attacked(us === 1 ? this.kingW : this.kingB, -us)) { this.unmake(); return false; }
    return true;
  }

  unmake() {
    const sp = --this.sp;
    this.hp--;
    const m = this.stM[sp], cap = this.stCap[sp];
    const from = m & 127, to = (m >> 7) & 127, pr = (m >> 14) & 7, fl = m >> 17;
    this.side = -this.side;
    const us = this.side, b = this.b;
    const pc = pr ? P * us : b[to];
    b[to] = 0;
    b[from] = pc;
    if (fl === 1) b[to - 16 * us] = cap; else if (cap) b[to] = cap;
    if (fl === 2) {
      const base = us === 1 ? 0 : 112;
      if (to === base + 6) { b[base + 7] = b[base + 5]; b[base + 5] = 0; }
      else { b[base] = b[base + 3]; b[base + 3] = 0; }
    }
    if (pc === K) this.kingW = from; else if (pc === -K) this.kingB = from;
    this.castle = this.stCastle[sp];
    this.ep = this.stEp[sp];
    this.half = this.stHalf[sp];
    this.lo = this.stLo[sp];
    this.hi = this.stHi[sp];
  }

  makeNull() {
    if (this.hp >= this.histLo.length) this.growHist();
    this.histLo[this.hp] = this.lo;
    this.histHi[this.hp++] = this.hi;
    const sp = this.sp++;
    this.stM[sp] = 0;
    this.stCap[sp] = 0;
    this.stCastle[sp] = this.castle;
    this.stEp[sp] = this.ep;
    this.stHalf[sp] = this.half;
    this.stLo[sp] = this.lo;
    this.stHi[sp] = this.hi;
    if (this.ep >= 0) { this.lo ^= ZE_LO[this.ep]; this.hi ^= ZE_HI[this.ep]; this.ep = -1; }
    this.side = -this.side;
    this.lo ^= ZS_LO; this.hi ^= ZS_HI;
  }

  unmakeNull() {
    const sp = --this.sp;
    this.hp--;
    this.side = -this.side;
    this.ep = this.stEp[sp];
    this.half = this.stHalf[sp];
    this.lo = this.stLo[sp];
    this.hi = this.stHi[sp];
  }

  repeated() {
    const lo = this.lo, hi = this.hi, hLo = this.histLo, hHi = this.histHi;
    for (let i = this.hp - 2, k = 2; i >= 0 && k <= this.half; i -= 2, k += 2) {
      if (hLo[i] === lo && hHi[i] === hi) return true;
    }
    return false;
  }

  legalMoves() {
    const out = [];
    const n = this.genInto(false, TMP_MOVES, 0);
    for (let i = 0; i < n; i++) {
      const m = TMP_MOVES[i];
      if (this.make(m)) { this.unmake(); out.push(m); }
    }
    return out;
  }

  // Static evaluation from the side to move's point of view.
  evaluate() {
    const b = this.b;
    let mg = 0, eg = 0, phase = 0, wb = 0, bb = 0;
    pawnsW.fill(0); pawnsB.fill(0);
    for (let s = 0; s < 128; s++) {
      if (s & 0x88) { s += 7; continue; }
      const pc = b[s];
      if (pc === P) pawnsW[s & 7]++; else if (pc === -P) pawnsB[s & 7]++;
    }
    for (let s = 0; s < 128; s++) {
      if (s & 0x88) { s += 7; continue; }
      const pc = b[s];
      if (!pc) continue;
      const k = (pc + 6) * 128 + s;
      mg += PST_MG[k]; eg += PST_EG[k];
      const side = pc > 0 ? 1 : -1, t = pc * side;
      phase += PHASE[t];
      if (t === B) { if (side === 1) wb++; else bb++; }
      else if (t === P) {
        const f = s & 7, rank = s >> 4;
        const own = side === 1 ? pawnsW : pawnsB, opp = side === 1 ? pawnsB : pawnsW;
        let bonus = 0;
        if (own[f] > 1) bonus -= 12;
        if ((f === 0 || !own[f - 1]) && (f === 7 || !own[f + 1])) bonus -= 12;
        if (bonus) { mg += side * bonus; eg += side * bonus; }
        // Passed pawn: no enemy pawn ahead on this or neighbouring files.
        let passed = true;
        const oppP = -P * side;
        for (let df = -1; df <= 1 && passed; df++) {
          const ff = f + df;
          if (ff < 0 || ff > 7 || !opp[ff]) continue;
          for (let r = rank + side; r >= 0 && r <= 7; r += side) {
            if (b[(r << 4) | ff] === oppP) { passed = false; break; }
          }
        }
        if (passed) { const pVal = PASSED[side === 1 ? rank : 7 - rank]; mg += side * (pVal >> 1); eg += side * pVal; }
      } else if (t === R) {
        const f = s & 7;
        const own = side === 1 ? pawnsW : pawnsB, opp = side === 1 ? pawnsB : pawnsW;
        if (!own[f]) { const rb = opp[f] ? 8 : 16; mg += side * rb; eg += side * rb; }
      }
    }
    if (wb >= 2) { mg += 30; eg += 40; }
    if (bb >= 2) { mg -= 30; eg -= 40; }
    if (phase > 24) phase = 24;
    const score = (mg * phase + eg * (24 - phase)) / 24;
    return Math.round(score) * this.side + 10; // small bonus for having the move
  }

  hasPieces(side) {
    const b = this.b;
    for (let s = 0; s < 128; s++) {
      if (s & 0x88) { s += 7; continue; }
      const p = b[s] * side;
      if (p > 1 && p < 6) return true;
    }
    return false;
  }

  uci(m) { return sqName(mFrom(m)) + sqName(mTo(m)) + (mPromo(m) ? ' pnbrq'[mPromo(m)] : ''); }

  // Matches a UCI move directly without validating every other move on the board.
  parse(u) {
    if (!u || u.length < 4) return undefined;
    const from = nameSq(u), to = nameSq(u.slice(2)), pr = u[4] ? PROMO_CHAR[u[4]] || 0 : 0;
    const target = from | to << 7 | pr << 14;
    const n = this.genInto(false, TMP_MOVES, 0);
    for (let i = 0; i < n; i++) {
      const m = TMP_MOVES[i];
      if ((m & 0x1ffff) === target && this.make(m)) { this.unmake(); return m; }
    }
    return undefined;
  }
}

// ---------- search ----------

const TT_BITS = 19, TT_SIZE = 1 << TT_BITS, TT_MASK = TT_SIZE - 1;
const ttHi = new Int32Array(TT_SIZE), ttMove = new Int32Array(TT_SIZE), ttScore = new Int32Array(TT_SIZE);
const ttDepth = new Int8Array(TT_SIZE), ttFlag = new Int8Array(TT_SIZE); // flag 1 exact, 2 lower, 3 upper

// Per-ply move and score buffers avoid all array allocations during search.
const TMP_MOVES = new Int32Array(256);
const MOVES = new Int32Array(MAX_PLY * 256);
const SCORES = new Int32Array(MAX_PLY * 256);

let pos, nodes, deadline, stopped, killers, history;

function scoreMoves(base, end, ttm, ply) {
  const b = pos.b, k0 = killers[ply * 2], k1 = killers[ply * 2 + 1];
  for (let i = base; i < end; i++) {
    const m = MOVES[i];
    if (m === ttm) { SCORES[i] = 10000000; continue; }
    const from = m & 127, to = (m >> 7) & 127;
    const v = b[to];
    const victim = v < 0 ? -v : v || ((m >> 17) === 1 ? P : 0);
    if (victim) {
      const att = b[from];
      SCORES[i] = 1000000 + VAL[victim] * 10 - (att < 0 ? -att : att);
    } else if ((m >> 14) & 7) {
      SCORES[i] = 900000 + VAL[(m >> 14) & 7];
    } else if (m === k0) SCORES[i] = 800000;
    else if (m === k1) SCORES[i] = 700000;
    else SCORES[i] = history[(b[from] + 6) * 128 + to];
  }
}

// Selection pick: moves the highest-scoring remaining move to index `i` (avoids sorting moves after a cutoff).
function pickMove(i, end) {
  let best = i, bestS = SCORES[i];
  for (let j = i + 1; j < end; j++) {
    if (SCORES[j] > bestS) { bestS = SCORES[j]; best = j; }
  }
  if (best !== i) {
    const tm = MOVES[i]; MOVES[i] = MOVES[best]; MOVES[best] = tm;
    SCORES[best] = SCORES[i]; SCORES[i] = bestS;
  }
  return MOVES[i];
}

function timeUp() {
  if ((++nodes & 2047) === 0 && Date.now() > deadline) stopped = true;
  return stopped;
}

function quiesce(alpha, beta, ply) {
  if (timeUp()) return 0;
  const stand = pos.evaluate();
  if (stand >= beta || ply >= MAX_PLY - 1) return stand;
  if (stand > alpha) alpha = stand;
  const base = ply << 8;
  const end = pos.genInto(true, MOVES, base);
  scoreMoves(base, end, 0, ply);
  for (let i = base; i < end; i++) {
    const m = pickMove(i, end);
    const v = pos.b[(m >> 7) & 127];
    const victim = v < 0 ? -v : v || ((m >> 17) === 1 ? P : 0);
    if (!((m >> 14) & 7) && stand + VAL[victim] + 200 < alpha) continue; // delta pruning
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
  if (ply >= MAX_PLY - 1) return pos.evaluate();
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
  const base = ply << 8;
  const end = pos.genInto(false, MOVES, base);
  scoreMoves(base, end, ttm, ply);

  let best = -INF, bestMove = 0, legal = 0;
  for (let idx = base; idx < end; idx++) {
    const m = pickMove(idx, end);
    if (!pos.make(m)) continue;
    legal++;
    const quiet = !pos.stCap[pos.sp - 1] && !((m >> 14) & 7);
    let s;
    if (legal === 1) {
      s = -search(depth - 1, -beta, -alpha, ply + 1, true);
    } else {
      const reduced = legal > 4 && depth >= 3 && quiet && !check && !pos.inCheck();
      s = -search(depth - (reduced ? 2 : 1), -alpha - 1, -alpha, ply + 1, true);
      if (s > alpha && (reduced || s < beta)) s = -search(depth - 1, -beta, -alpha, ply + 1, true);
    }
    pos.unmake();
    if (stopped) return 0;
    if (s > best) { best = s; bestMove = m; }
    if (s > alpha) alpha = s;
    if (alpha >= beta) {
      if (quiet) {
        if (killers[ply * 2] !== m) { killers[ply * 2 + 1] = killers[ply * 2]; killers[ply * 2] = m; }
        history[(pos.b[m & 127] + 6) * 128 + ((m >> 7) & 127)] += depth * depth;
      }
      break;
    }
  }
  if (!legal) return check ? -MATE + ply : 0;

  // Keep deeper entries on hash collision; always update the same position.
  if (ttHi[i] !== pos.hi || depth >= ttDepth[i] || ttFlag[i] === 0) {
    let st = best;
    if (st > MATE - 1000) st += ply; else if (st < -MATE + 1000) st -= ply;
    ttHi[i] = pos.hi; ttMove[i] = bestMove; ttScore[i] = st; ttDepth[i] = depth;
    ttFlag[i] = best >= beta ? 2 : best <= a0 ? 3 : 1;
  }
  return best;
}

// Picks a move. `noise` (centipawns) and `blunder` (chance of a careless move) make weaker bots human-ish.
function think({ fen, moves = [], depth = 64, timeMs = 1000, noise = 0, blunder = 0, book = false }) {
  pos = new Pos(fen);
  for (const u of moves) { const m = pos.parse(u); if (m === undefined) break; pos.make(m); pos.sp = 0; }
  const legal = pos.legalMoves();
  if (!legal.length) return null;
  if (legal.length === 1) return pos.uci(legal[0]);
  if (book && fen.startsWith('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w')) {
    const next = bookMove(moves);
    if (next && legal.some(m => pos.uci(m) === next)) return next;
  }
  if (Math.random() < blunder) {
    // A careless move: random, but not one that loses straight to a mate in one.
    const ok = legal.filter(m => { pos.make(m); const mated = pos.legalMoves().some(r => { pos.make(r); const lost = pos.inCheck() && !pos.legalMoves().length; pos.unmake(); return lost; }); pos.unmake(); return !mated; });
    const pool = ok.length ? ok : legal;
    return pos.uci(pool[(Math.random() * pool.length) | 0]);
  }

  nodes = 0; stopped = false; deadline = Date.now() + timeMs;
  killers = new Int32Array(MAX_PLY * 2); history = new Int32Array(13 * 128);
  const jitter = new Map(legal.map(m => [m, noise ? (Math.random() * 2 - 1) * noise : 0]));
  let bestMove = legal[0], rootMoves = legal;

  for (let d = 1; d <= depth; d++) {
    let alpha = -INF, iterBest = 0, iterScore = -INF;
    const scores = new Map();
    for (let r = 0; r < rootMoves.length; r++) {
      const m = rootMoves[r];
      pos.make(m);
      // With noise every root move needs an exact score, so search it with a full window.
      let s;
      if (noise || r === 0) s = -search(d - 1, -INF, noise ? INF : -alpha, 1, true);
      else {
        s = -search(d - 1, -alpha - 1, -alpha, 1, true);
        if (!stopped && s > alpha) s = -search(d - 1, -INF, -alpha, 1, true);
      }
      pos.unmake();
      if (stopped) break;
      const sj = s + jitter.get(m);
      scores.set(m, sj);
      if (sj > iterScore) { iterScore = sj; iterBest = m; }
      if (!noise && s > alpha) alpha = s;
    }
    if (iterBest && (!stopped || iterBest === rootMoves[0] || scores.size > 1)) bestMove = iterBest;
    if (stopped) break;
    rootMoves = [...rootMoves].sort((a, b) => (scores.get(b) ?? -INF) - (scores.get(a) ?? -INF));
    if (Math.abs(iterScore) > MATE - 1000 && !noise) break; // found a forced mate
    if (Date.now() > deadline - timeMs * 0.4 && d >= 1) break; // the next depth won't finish in time
  }
  return pos.uci(bestMove);
}

// Full-strength search that also reports how good the position is, for the game review.
function analyze({ fen, moves = [], depth = 64, timeMs = 300 }) {
  pos = new Pos(fen);
  for (const u of moves) { const m = pos.parse(u); if (m === undefined) break; pos.make(m); pos.sp = 0; }
  const legal = pos.legalMoves();
  if (!legal.length) return pos.inCheck() ? { move: null, score: -MATE, mate: 0 } : { move: null, score: 0, mate: null };
  nodes = 0; stopped = false; deadline = Date.now() + timeMs;
  killers = new Int32Array(MAX_PLY * 2); history = new Int32Array(13 * 128);
  let bestMove = legal[0], bestScore = 0, rootMoves = legal;
  for (let d = 1; d <= depth; d++) {
    let alpha = -INF, iterBest = 0, iterScore = -INF;
    const scores = new Map();
    for (let r = 0; r < rootMoves.length; r++) {
      const m = rootMoves[r];
      pos.make(m);
      let s;
      if (r === 0) s = -search(d - 1, -INF, -alpha, 1, true);
      else {
        s = -search(d - 1, -alpha - 1, -alpha, 1, true);
        if (!stopped && s > alpha) s = -search(d - 1, -INF, -alpha, 1, true);
      }
      pos.unmake();
      if (stopped) break;
      scores.set(m, s);
      if (s > iterScore) { iterScore = s; iterBest = m; }
      if (s > alpha) alpha = s;
    }
    if (iterBest && (!stopped || d === 1)) { bestMove = iterBest; bestScore = iterScore; }
    if (stopped) break;
    rootMoves = [...rootMoves].sort((a, b) => (scores.get(b) ?? -INF) - (scores.get(a) ?? -INF));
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

const BOOK_LINES = BOOK.map(l => l.split(' '));

function bookMove(moves) {
  const n = moves.length;
  const options = [];
  for (let i = 0; i < BOOK_LINES.length; i++) {
    const l = BOOK_LINES[i];
    if (l.length <= n) continue;
    let ok = true;
    for (let j = 0; j < n; j++) if (l[j] !== moves[j]) { ok = false; break; }
    if (ok) options.push(l[n]);
  }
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
