import test from 'node:test';
import assert from 'node:assert/strict';
import { watchList } from '../js/watch.js';

const now = Date.UTC(2026, 11, 5);
let n = 0;
const game = (white, black, result, extra = {}) => ({
  id: `g${n++}`, white, black, wName: white.toUpperCase(), bName: black.toUpperCase(), result, reason: 'checkmate',
  endedAt: now - 3600000, cat: 'blitz', wRating: 800, bRating: 800, moves: 'e2e4 e7e5 '.repeat(15).trim(), status: 'over', ...extra,
});

test('a quiet week flags no one', () => {
  const games = [game('a', 'b', '1-0'), game('b', 'a', '1-0'), game('a', 'c', '1/2-1/2'), game('c', 'b', '0-1')];
  assert.deepEqual(watchList(games, now), []);
});

test('one player beating the same friend again and again', () => {
  const games = [...Array(5)].map((_, i) => game(i % 2 ? 'a' : 'b', i % 2 ? 'b' : 'a', i % 2 ? '1-0' : '0-1'));
  const f = watchList(games, now);
  assert.equal(f.length, 1);
  assert.equal(f[0].kind, 'pair');
  assert.deepEqual(f[0].uids, ['a', 'b']);
  assert.match(f[0].text, /A beat B in 5 of their 5/);
});

test('an even rivalry is fine, and so are old, unrated or aborted games', () => {
  const even = [...Array(6)].map((_, i) => game('a', 'b', i % 2 ? '1-0' : '0-1'));
  const old = [...Array(6)].map(() => game('a', 'c', '1-0', { endedAt: now - 8 * 86400000 }));
  const unrated = [...Array(6)].map(() => game('a', 'd', '1-0', { unrated: true }));
  const aborted = [...Array(6)].map(() => game('a', 'e', '1-0', { reason: 'abort' }));
  assert.deepEqual(watchList([...even, ...old, ...unrated, ...aborted], now), []);
});

test('quick resignations to the same player', () => {
  const games = [...Array(3)].map(() => game('a', 'b', '1-0', { reason: 'resign', moves: 'e2e4 e7e5' }));
  const quick = watchList(games, now).find(f => f.kind === 'quick');
  assert.deepEqual(quick.uids, ['a', 'b']);
  assert.match(quick.text, /B lost to A 3 times/);
  assert.ok(!watchList(games.slice(0, 2), now).some(f => f.kind === 'quick'), 'two is not a pattern');
});

test('a big rating climb in a week', () => {
  const games = [800, 870, 960].map((r, i) => game('a', `x${i}`, '1-0', { wRating: r }));
  const jump = watchList(games, now).find(f => f.kind === 'jump');
  assert.deepEqual(jump.uids, ['a']);
  assert.match(jump.text, /blitz rating went up 160 points/);
});
