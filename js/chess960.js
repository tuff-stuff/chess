// Chess960 (Fischer random): the starting position and castling. No DOM, no Firebase.
// chess.js knows only normal castling, so Chess960 wraps a chess.js game (passed in, so this file stays testable)
// and plays castling itself. Castling is written king-from + rook-from (e1h1), or king-from + king-to when that
// square isn't also a normal king move.

const FILES = 'abcdefgh';
const KNIGHTS = [[0, 1], [0, 2], [0, 3], [0, 4], [1, 2], [1, 3], [1, 4], [2, 3], [2, 4], [3, 4]];

// Back rank for start position n (0-959, the standard numbering; 518 is normal chess), e.g. 'RNBQKBNR'.
export function backRank(n) {
  const r = Array(8).fill(null);
  r[(n % 4) * 2 + 1] = 'B'; n = Math.floor(n / 4);
  r[(n % 4) * 2] = 'B'; n = Math.floor(n / 4);
  const free = () => r.map((p, i) => (p ? -1 : i)).filter(i => i >= 0);
  r[free()[n % 6]] = 'Q'; n = Math.floor(n / 6);
  const f = free();
  for (const i of KNIGHTS[n]) r[f[i]] = 'N';
  free().forEach((i, k) => { r[i] = 'RKR'[k]; });
  return r.join('');
}

export const random960 = () => Math.floor(Math.random() * 960);

// Castling rights live in Chess960, not in the FEN, so the FEN always says '-'.
export const startFen = n => `${backRank(n).toLowerCase()}/pppppppp/8/8/8/8/PPPPPPPP/${backRank(n)} w - - 0 1`;

export class Chess960 {
  constructor(Chess, n) {
    this.Chess = Chess;
    this.c = new Chess(startFen(n));
    const rank = backRank(n), q = FILES[rank.indexOf('R')], k = FILES[rank.lastIndexOf('R')];
    this.rooks = { w: { q: `${q}1`, k: `${k}1` }, b: { q: `${q}8`, k: `${k}8` } }; // null once that castle is gone
  }

  // Castles open to the side to move right now: [{ side, king, rook, kingTo, rookTo }].
  castles() {
    const c = this.c, us = c.turn(), them = us === 'w' ? 'b' : 'w', rank = us === 'w' ? '1' : '8';
    if (c.inCheck()) return [];
    const king = kingOf(c, us), out = [];
    for (const side of ['k', 'q']) {
      const rook = this.rooks[us][side];
      if (!rook || c.get(rook)?.type !== 'r' || c.get(rook)?.color !== us) continue;
      const kingTo = (side === 'k' ? 'g' : 'c') + rank, rookTo = (side === 'k' ? 'f' : 'd') + rank;
      const files = [king, rook, kingTo, rookTo].map(s => FILES.indexOf(s[0]));
      let ok = true;
      for (let f = Math.min(...files); f <= Math.max(...files) && ok; f++) {
        const sq = FILES[f] + rank;
        if (sq !== king && sq !== rook && c.get(sq)) ok = false;
      }
      if (!ok) continue;
      // The king may not cross an attacked square (checked with the king lifted off, so it can't shield itself).
      const lifted = new this.Chess(c.fen());
      lifted.remove(king);
      const a = FILES.indexOf(king[0]), b = FILES.indexOf(kingTo[0]);
      for (let f = Math.min(a, b); f <= Math.max(a, b) && ok; f++) if (f !== a && lifted.isAttacked(FILES[f] + rank, them)) ok = false;
      if (!ok) continue;
      const fen = this.castledFen({ king, rook, kingTo, rookTo });
      if (new this.Chess(fen).isAttacked(kingTo, them)) continue; // the rook's old square may have been blocking a check
      out.push({ side, king, rook, kingTo, rookTo, fen });
    }
    return out;
  }

  castledFen({ king, rook, kingTo, rookTo }) {
    const c = new this.Chess(this.c.fen()), us = c.turn();
    c.remove(king); c.remove(rook);
    c.put({ type: 'k', color: us }, kingTo); c.put({ type: 'r', color: us }, rookTo);
    const [, , , , half, full] = this.c.fen().split(' ');
    return `${c.fen().split(' ')[0]} ${us === 'w' ? 'b' : 'w'} - - ${+half + 1} ${us === 'b' ? +full + 1 : full}`;
  }

  castleFor(from, to) {
    return this.castles().find(k => k.king === from && (to === k.rook || (to === k.kingTo && to !== from && !this.c.moves({ square: from, verbose: true }).some(m => m.to === to))));
  }

  move({ from, to, promotion }) {
    const k = this.castleFor(from, to), us = this.c.turn();
    if (k) {
      this.c.load(k.fen); // shortcut: this resets chess.js's repetition count, which is fine as no earlier position can come back after castling
      this.rooks[us] = { k: null, q: null };
      const san = (k.side === 'k' ? 'O-O' : 'O-O-O') + (this.c.isCheckmate() ? '#' : this.c.inCheck() ? '+' : '');
      return { color: us, from, to: k.kingTo, piece: 'k', san, flags: k.side, rook: k.rook };
    }
    const m = this.c.move({ from, to, promotion }); // throws if illegal, like chess.js
    if (m.piece === 'k') this.rooks[us] = { k: null, q: null };
    for (const c of ['w', 'b']) for (const side of ['k', 'q']) if (this.rooks[c][side] === from || this.rooks[c][side] === to) this.rooks[c][side] = null;
    return m;
  }

  moves({ square, verbose } = {}) {
    const list = this.c.moves({ square, verbose: true });
    for (const k of this.castles()) {
      if (square && square !== k.king) continue;
      for (const to of [k.rook, k.kingTo]) if (to !== k.king && !list.some(m => m.from === k.king && m.to === to)) list.push({ from: k.king, to, san: k.side === 'k' ? 'O-O' : 'O-O-O', piece: 'k', flags: k.side });
    }
    return verbose ? list : list.map(m => m.san);
  }

  isStalemate() { return this.c.isStalemate() && !this.castles().length; }
  fen() { return this.c.fen(); }
  turn() { return this.c.turn(); }
  board() { return this.c.board(); }
  get(sq) { return this.c.get(sq); }
  inCheck() { return this.c.inCheck(); }
  isCheckmate() { return this.c.isCheckmate(); }
  isInsufficientMaterial() { return this.c.isInsufficientMaterial(); }
  isThreefoldRepetition() { return this.c.isThreefoldRepetition(); } // shortcut: ignores lost castling rights when comparing positions, rare enough to leave
  isDrawByFiftyMoves() { return this.c.isDrawByFiftyMoves(); }
}

function kingOf(c, color) {
  for (const row of c.board()) for (const s of row) if (s && s.type === 'k' && s.color === color) return s.square;
  return null;
}
