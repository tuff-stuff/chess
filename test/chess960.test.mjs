// Chess960 start positions, and castling played on top of chess.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { backRank, startFen, Chess960 } from '../js/chess960.js';

test('position 518 is normal chess', () => {
  assert.equal(backRank(518), 'RNBQKBNR');
  assert.equal(backRank(0), 'BBQNNRKR');
  assert.match(startFen(518), /^rnbqkbnr\/pppppppp\/8\/8\/8\/8\/PPPPPPPP\/RNBQKBNR w - - 0 1$/);
});

test('all 960 positions are different and follow the rules', () => {
  const seen = new Set();
  for (let n = 0; n < 960; n++) {
    const r = backRank(n);
    seen.add(r);
    assert.equal([...r].sort().join(''), 'BBKNNQRR', r);
    assert.notEqual(r.indexOf('B') % 2, r.lastIndexOf('B') % 2, `bishops on opposite colors: ${r}`);
    assert.ok(r.indexOf('R') < r.indexOf('K') && r.indexOf('K') < r.lastIndexOf('R'), `king between rooks: ${r}`);
  }
  assert.equal(seen.size, 960);
});

// chess.js comes from a CDN in the browser; these run only where it is installed (npm i --no-save chess.js@1.4.0).
const Chess = await import('chess.js').then(m => m.Chess).catch(() => null);
const skip = !Chess && 'chess.js not installed';
const play = (g, line) => { for (const u of line.split(' ')) g.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); };
const can = (g, from, to) => g.moves({ square: from, verbose: true }).some(m => m.to === to);

test('castling by moving the king onto its rook or to its castled square', { skip }, () => {
  const g = new Chess960(Chess, 518);
  play(g, 'e2e4 e7e5 g1f3 b8c6 f1c4 g8f6');
  assert.ok(can(g, 'e1', 'h1') && can(g, 'e1', 'g1'));
  assert.equal(g.move({ from: 'e1', to: 'h1' }).san, 'O-O');
  assert.equal(g.get('g1').type, 'k');
  assert.equal(g.get('f1').type, 'r');
  assert.equal(g.turn(), 'b');
  play(g, 'f8c5 d2d3 d7d6 c1g5 c8g4 b1c3 d8d7 d1d2');
  assert.equal(g.move({ from: 'e8', to: 'c8' }).san, 'O-O-O');
  assert.equal(g.get('d8').type, 'r');
  assert.deepEqual(g.rooks.w, { k: null, q: null }, 'white has castled already');
});

test('a king step onto the castled square stays a normal move', { skip }, () => {
  const n = [...Array(960).keys()].find(i => backRank(i) === 'RNBBQKNR');
  const g = new Chess960(Chess, n);
  play(g, 'g1f3 g8f6');
  assert.equal(g.move({ from: 'f1', to: 'g1' }).san, 'Kg1');
  const h = new Chess960(Chess, n);
  play(h, 'g1f3 g8f6');
  assert.equal(h.move({ from: 'f1', to: 'h1' }).san, 'O-O');
  assert.equal(h.get('g1').type, 'k');
  assert.equal(h.get('f1').type, 'r');
});

test('no castling after the rook moved, or through an attacked square', { skip }, () => {
  const g = new Chess960(Chess, 518);
  play(g, 'e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 h1g1 g8f6 g1h1 d7d6');
  assert.ok(!can(g, 'e1', 'h1') && !can(g, 'e1', 'g1'), 'the rook went away and came back');
  const safe = new Chess960(Chess, 518);
  play(safe, 'e2e3 d7d6 f1e2 c8h3 g1f3 a7a6');
  assert.ok(can(safe, 'e1', 'h1'), 'the g2 pawn blocks the bishop');
  const hit = new Chess960(Chess, 518);
  play(hit, 'e2e3 d7d6 f1e2 c8h3 g1f3 a7a6 g2g4 a6a5');
  assert.ok(!can(hit, 'e1', 'h1'), 'f1 is attacked by the bishop on h3');
  assert.throws(() => hit.move({ from: 'e1', to: 'h1' }));
});
