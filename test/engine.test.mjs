// Engine checks: move generation counts (perft) against known values, plus a couple of tactics.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const code = readFileSync(new URL('../js/engine.js', import.meta.url), 'utf8');
const ctx = vm.createContext({ self: {}, console, Date, Math });
const { Pos, think, analyze } = vm.runInContext(`${code}\n;({ Pos, think, analyze })`, ctx);

function perft(pos, d) {
  if (d === 0) return 1;
  let n = 0;
  for (const m of pos.gen(false)) {
    if (!pos.make(m)) continue;
    n += perft(pos, d - 1);
    pos.unmake();
  }
  return n;
}

const cases = [
  ['rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 4, 197281],
  ['r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', 3, 97862],
  ['8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', 4, 43238],
  ['r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', 3, 9467],
  ['rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', 3, 62379],
];

for (const [fen, d, want] of cases) {
  test(`perft ${d}: ${fen}`, () => {
    const pos = new Pos(fen);
    const lo = pos.lo, hi = pos.hi;
    assert.equal(perft(pos, d), want);
    assert.equal(pos.lo, lo, 'hash restored after unmake');
    assert.equal(pos.hi, hi);
  });
}

test('finds mate in one', () => {
  assert.equal(think({ fen: '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1', timeMs: 500 }), 'a1a8');
});

test('takes a free queen', () => {
  assert.equal(think({ fen: 'rnb1kbnr/pppp1ppp/8/4p1q1/3P4/2N5/PPP1PPPP/R1BQKBNR w KQkq - 0 1', timeMs: 500 }), 'c1g5');
});

test('book moves stay legal and plays on from the start position', () => {
  const m = think({ fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', moves: ['e2e4'], timeMs: 200, book: true });
  assert.match(m, /^[a-h][1-8][a-h][1-8]$/);
});

test('analysis reports mate and material', () => {
  const m = analyze({ fen: '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1', timeMs: 300 });
  assert.equal(m.move, 'a1a8');
  assert.equal(m.mate, 1);
  const q = analyze({ fen: 'rnb1kbnr/pppp1ppp/8/4p1q1/3P4/2N5/PPP1PPPP/R1BQKBNR w KQkq - 0 1', timeMs: 300 });
  assert.ok(q.score > 600, `free queen should score high, got ${q.score}`);
  const mated = analyze({ fen: 'R5k1/5ppp/8/8/8/8/5PPP/6K1 b - - 0 1' });
  assert.equal(mated.mate, 0);
});

test('parse handles promotions, castling, en passant and illegal moves', () => {
  const promo = new Pos('4k3/P7/8/8/8/8/8/4K3 w - - 0 1');
  const q = promo.parse('a7a8q');
  assert.ok(q && promo.uci(q) === 'a7a8q');
  const n = promo.parse('a7a8n');
  assert.ok(n && promo.uci(n) === 'a7a8n');
  assert.equal(promo.parse('a7a8'), undefined);

  const ep = new Pos('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1');
  const cap = ep.parse('e5d6');
  assert.ok(cap && ep.make(cap));
  ep.unmake();

  const castle = new Pos('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
  assert.ok(castle.parse('e1g1'));
  assert.ok(castle.parse('e1c1'));

  // Pinned rook cannot move off the file exposing the king.
  const pinned = new Pos('4k3/8/8/8/8/4r3/4R3/4K3 w - - 0 1');
  assert.equal(pinned.parse('e2a2'), undefined);
  assert.ok(pinned.parse('e2e3'));
});
