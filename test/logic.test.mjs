// Run: node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
import { tc, category, clocks, clockAfterMove, newRating, canMate, formatClock, label, plyCount } from '../js/logic.js';

test('categories match chess.com buckets', () => {
  assert.equal(category(tc('1+0')), 'bullet');
  assert.equal(category(tc('2+1')), 'bullet');
  assert.equal(category(tc('3+0')), 'blitz');
  assert.equal(category(tc('5+5')), 'blitz');
  assert.equal(category(tc('10+0')), 'rapid');
  assert.equal(category(tc('15+10')), 'rapid');
  assert.equal(category(tc('3d')), 'daily');
  assert.equal(label(tc('15+10')), '15 | 10');
  assert.equal(label(tc('30s')), '30 sec');
});

test('clocks wait for both first moves, then run and add increment', () => {
  const g = { tc: '3+2', status: 'active', clock: { w: 180000, b: 180000 }, moves: '', lastMoveAt: 0 };
  assert.deepEqual(clockAfterMove(g, 5000), { w: 180000, b: 180000 });
  g.moves = 'e2e4 e7e5'; g.lastMoveAt = 10000;
  assert.deepEqual(clocks(g, 15000), { w: 175000, b: 180000 });
  assert.deepEqual(clockAfterMove(g, 15000), { w: 177000, b: 180000 });
  g.moves = 'e2e4 e7e5 g1f3';
  assert.deepEqual(clocks(g, 20000), { w: 180000, b: 170000 });
  assert.equal(clocks(g, 999999).b, 0);
});

test('daily clocks reset each move', () => {
  const day = 86400000;
  const g = { tc: '1d', status: 'active', clock: { w: day, b: day }, moves: 'e2e4 e7e5', lastMoveAt: 0 };
  assert.deepEqual(clockAfterMove(g, day / 2), { w: day, b: day });
});

test('elo moves the right way and is zero-sum for equal K', () => {
  assert.equal(newRating(800, 800, 1, 0), 820);
  assert.equal(newRating(800, 800, 0, 0), 780);
  assert.equal(newRating(800, 800, 0.5, 50), 800);
  assert.ok(newRating(1200, 800, 1, 50) - 1200 < 5);
  assert.equal(newRating(100, 900, 0, 50), 100);
});

test('insufficient mating material', () => {
  assert.equal(canMate('8/8/8/4k3/8/8/8/4K3', 'w'), false);
  assert.equal(canMate('8/8/8/4k3/8/8/8/3NK3', 'w'), false);
  assert.equal(canMate('8/8/8/4k3/8/8/8/3QK3', 'w'), true);
  assert.equal(canMate('8/8/8/4k3/8/8/p7/4K3', 'b'), true);
});

test('clock format', () => {
  assert.equal(formatClock(180000), '3:00');
  assert.equal(formatClock(9500), '0:09.5');
  assert.equal(formatClock(3600000), '1:00:00');
  assert.equal(formatClock(3 * 86400000 + 3600000, true), '3d 1h');
});

test('plyCount and clock skew clamping', () => {
  assert.equal(plyCount(''), 0);
  assert.equal(plyCount('e2e4'), 1);
  assert.equal(plyCount('e2e4 e7e5 g1f3'), 3);
  const g = { tc: '3+0', status: 'active', clock: { w: 100000, b: 100000 }, moves: 'e2e4 e7e5', lastMoveAt: 5000 };
  // Client clock slightly behind server timestamp should not add free time.
  assert.equal(clocks(g, 4800).w, 100000);
  assert.equal(clockAfterMove(g, 4800).w, 100000);
});

test('premoves reach through blockers and onto your own piece, and chain on the guessed board', async () => {
  const { premoveDests, applyPremoves } = await import('../js/logic.js');
  const start = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const tos = sq => premoveDests(start, sq).map(m => m.to);
  assert.ok(tos('a1').includes('a8'), 'rook sees through every blocker');
  assert.ok(tos('a1').includes('a2'), 'can aim at a square holding your own piece (takeback)');
  assert.deepEqual(tos('e2').sort(), ['d3', 'e3', 'e4', 'f3']);
  assert.deepEqual(tos('b1').sort(), ['a3', 'c3', 'd2']);
  const after = applyPremoves(start, [['e2', 'e4'], ['e4', 'e5'], ['e5', 'd6']]);
  assert.equal(after.split(' ')[0], 'rnbqkbnr/pppppppp/3P4/8/8/8/PPPP1PPP/RNBQKBNR');
  assert.equal(applyPremoves(start, [['a1', 'a2']]), start, 'onto your own piece changes nothing');
  assert.equal(applyPremoves('4k3/8/8/8/8/8/8/R3K2R w KQ - 0 1', [['e1', 'g1']]).split(' ')[0], '4k3/8/8/8/8/8/8/R4RK1');
  assert.equal(applyPremoves('4k3/P7/8/8/8/8/8/4K3 w - - 0 1', [['a7', 'a8', 'q']]).split(' ')[0], 'Q3k3/8/8/8/8/8/8/4K3');
});
