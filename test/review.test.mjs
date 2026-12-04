import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toCp, winPct, classify, summary, opening, isSacrifice, gameRating, coachLine } from '../js/review.js';

test('win chance curve', () => {
  assert.equal(Math.round(winPct(0)), 50);
  assert.ok(winPct(300) > 75 && winPct(300) < 80);
  assert.ok(winPct(-10000) < 1);
  assert.equal(toCp({ mate: 0 }), -10000);
  assert.ok(toCp({ mate: 2 }) > 9000);
});

test('openings: longest match wins', () => {
  assert.equal(opening('e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 c2c3'.split(' ')).name, 'Giuoco Piano');
  assert.equal(opening(['e2e4', 'c7c5']).name, 'Sicilian Defense');
  assert.equal(opening(['h2h4']), null);
});

test('sacrifice detection', () => {
  // White bishop lands on f7, defended by the king only -> attacked by king (value 100? no: kings count as attackers)
  assert.equal(isSacrifice('rnbqkbnr/pppp1Bpp/8/4p3/4P3/8/PPPP1PPP/RNBQK1NR b KQkq - 0 3', 'f7', 'w', 1), true);
  // Knight on a safe, defended square is no sacrifice.
  assert.equal(isSacrifice('rnbqkbnr/pppppppp/8/8/8/5N2/PPPPPPPP/RNBQKB1R b KQkq - 1 1', 'f3', 'w'), false);
});

test('classifies a blunder and best moves', () => {
  const moves = [
    { uci: 'e2e4', color: 'w', to: 'e4', fenAfter: '8/8/8/8/8/8/8/8 w - - 0 1' },
    { uci: 'a7a6', color: 'b', to: 'a6', fenAfter: '8/8/8/8/8/8/8/8 w - - 0 1' },
  ];
  const evals = [
    { move: 'e2e4', score: 30 },
    { move: 'e7e5', score: -30 }, // black to move, slightly worse
    { move: 'x', score: 600 },     // after a7a6 white is +6: black blundered
  ];
  const r = classify(moves, evals, ['h2h4', 'a7a6']); // no opening book match
  assert.equal(r[0].cls, 'best');
  assert.equal(r[1].cls, 'blunder');
  const s = summary(r, 'b');
  assert.equal(s.counts.blunder, 1);
  assert.ok(s.acc < 30);
});

test('rating estimate and coach lines', () => {
  assert.ok(gameRating(90) > gameRating(70));
  const line = coachLine({ cls: 'blunder', san: 'Qh5', bestSan: 'Nf3', ply: 3, replySan: 'Nxh5', replyCaptured: 'q' });
  assert.match(line, /wins your queen/);
});
