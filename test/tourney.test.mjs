import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bracketOrder, start, recordGame, award, standings, currentMatch, whiteSide, matchId, roundName, podium } from '../js/tourney.js';

const players = n => Object.fromEntries(Array.from({ length: n }, (_, i) => [`p${i + 1}`, { name: `P${i + 1}`, rating: 2000 - i * 100, at: i }]));
const tour = (format, n, extra = {}) => ({ format, players: players(n), seeding: 'rating', status: 'open', ...extra });
let gid = 0;
// Plays the next game of a match with `winner` ('a'|'b'|'d') winning.
function play(t, mid, winner) {
  const m = t.matches[mid];
  const w = whiteSide(m);
  const white = m[w];
  const result = winner === 'd' ? '1/2-1/2' : (winner === w ? '1-0' : '0-1');
  return recordGame(t, mid, `g${++gid}`, { white, result, reason: 'checkmate' });
}

test('bracket order keeps top seeds apart', () => {
  assert.deepEqual(bracketOrder(8), [1, 8, 4, 5, 2, 7, 3, 6]);
  assert.equal(bracketOrder(16).length, 16);
});

test('knockout with byes runs to a champion and third place', () => {
  const t = start(tour('ko', 6, { thirdPlace: true, bestOf: 1 }));
  assert.equal(roundName(t, 3), 'Final');
  // 6 players in an 8 bracket: seeds 1 and 2 get byes into round 2.
  assert.equal(t.matches.r1m0.status, 'bye');
  assert.equal(t.matches.r2m0.a, 'p1');
  for (const mid of ['r1m1', 'r1m2', 'r1m3']) if (t.matches[mid].status === 'ready') play(t, mid, 'a');
  assert.equal(t.matches.r2m0.status, 'ready');
  play(t, 'r2m0', 'a');
  play(t, 'r2m1', 'b');
  assert.ok(t.matches.third.a && t.matches.third.b);
  play(t, 'r3m0', 'a');
  assert.equal(t.status, 'running'); // third place still to play
  play(t, 'third', 'b');
  assert.equal(t.status, 'done');
  assert.equal(t.winner, 'p1');
  assert.equal(podium(t)[0], 'p1');
});

test('best of 3 with draws and sudden death', () => {
  const t = start(tour('ko', 2, { bestOf: 3 }));
  const mid = matchId(1, 0);
  play(t, mid, 'd'); play(t, mid, 'a'); play(t, mid, 'b');
  assert.equal(t.matches[mid].status, 'ready'); // 1.5-1.5 after three games
  play(t, mid, 'b');
  assert.equal(t.matches[mid].status, 'done');
  assert.equal(t.winner, 'p2');
});

test('aborted games are replayed and repeats are ignored', () => {
  const t = start(tour('ko', 2, { bestOf: 1 }));
  const mid = matchId(1, 0);
  assert.equal(recordGame(t, mid, 'x1', { white: 'p1', result: '*', reason: 'abort' }), true);
  assert.equal(t.matches[mid].status, 'ready');
  assert.equal(recordGame(t, mid, 'x1', { white: 'p1', result: '1-0', reason: 'checkmate' }), false);
});

test('round robin: everyone plays everyone once', () => {
  const t = start(tour('rr', 5));
  const ms = Object.keys(t.matches);
  assert.equal(ms.length, 10);
  const pairs = new Set(Object.values(t.matches).map(m => [m.a, m.b].sort().join()));
  assert.equal(pairs.size, 10);
  for (const mid of ms) play(t, mid, 'a');
  assert.equal(t.status, 'done');
  assert.ok(standings(t)[0].pts >= standings(t)[4].pts);
});

test('swiss: rounds pair without repeats and give one bye per round', () => {
  const t = start(tour('swiss', 5, { rounds: 3 }));
  for (let r = 1; r <= 3; r++) {
    const ms = Object.entries(t.matches).filter(([, m]) => m.r === r);
    assert.equal(ms.filter(([, m]) => m.status === 'bye').length, 1);
    for (const [mid, m] of ms) if (m.status === 'ready') play(t, mid, 'a');
  }
  assert.equal(t.status, 'done');
  const met = new Set();
  for (const m of Object.values(t.matches)) if (m.a && m.b) { const k = [m.a, m.b].sort().join(); assert.ok(!met.has(k), `rematch ${k}`); met.add(k); }
});

test('forfeits and current match', () => {
  const t = start(tour('ko', 4));
  const cm = currentMatch(t, 'p1');
  assert.ok(cm);
  award(t, cm.mid, cm.m.a === 'p1' ? 'a' : 'b', 'noshow');
  assert.equal(t.matches.r2m0.a, 'p1');
});
