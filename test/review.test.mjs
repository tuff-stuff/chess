import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toCp, winPct, classify, summary, opening, useOpenings, isSacrifice, gameRating, coachLine } from '../js/review.js';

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

test('great: the only good move, but not a plain recapture', () => {
  const blank = '8/8/8/8/8/8/8/8 w - - 0 1';
  const moves = [{ uci: 'g1f3', color: 'w', to: 'f3', fenAfter: blank }, { uci: 'b8c6', color: 'b', to: 'c6', fenAfter: blank }];
  const only = [{ move: 'g1f3', score: 50, second: { move: 'a2a3', score: -300 } }, { move: 'b8c6', score: -50 }, { move: 'x', score: 50 }];
  assert.equal(classify(moves, only, ['h2h4', 'h7h5'])[0].cls, 'great');
  assert.equal(classify(moves, only, ['h2h4', 'h7h5'])[0].only, true);
  const easy = [{ move: 'g1f3', score: 50, second: { move: 'a2a3', score: 30 } }, { move: 'b8c6', score: -50 }, { move: 'x', score: 50 }];
  assert.equal(classify(moves, easy, ['h2h4', 'h7h5'])[0].cls, 'best');
  const retake = [{ uci: 'e2e4', color: 'w', to: 'd5', fenAfter: blank }, { uci: 'f3d5', color: 'b', to: 'd5', fenAfter: blank, capturedValue: 3 }];
  const ev = [{ move: 'e2e4', score: 0 }, { move: 'f3d5', score: 0, second: { move: 'a7a6', score: -400 } }, { move: 'x', score: 0 }];
  assert.equal(classify(retake, ev, ['c4d5', 'f3d5'])[1].cls, 'best');
});

test('openings: a bigger list names deeper lines and counts book moves along any known line', () => {
  useOpenings([['Italian Game', 'e2e4 e7e5 g1f3 b8c6 f1c4'], ['Italian Game: Giuoco Piano', 'e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 c2c3 g8f6 d2d4']]);
  const o = opening('e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 c2c3 a7a6'.split(' '));
  assert.equal(o.name, 'Italian Game');
  assert.equal(o.plies, 7); // still on the Giuoco Piano line through c2c3
  useOpenings([]);
  assert.equal(opening(['e2e4']), null);
});
