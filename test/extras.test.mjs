// Run: node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
import { achievements, earnedIds, BADGES, BADGE_TITLES, TITLE_FX, titleChoices, cleanLook } from '../js/achievements.js';
import { dayKey, dayNumber, puzzleFor, isRight, afterSolve, liveStreak } from '../js/puzzle.js';

const BOT_IDS = ['a', 'b', 'c'];

test('a brand-new player has no badges', () => {
  assert.deepEqual(earnedIds({}, BOT_IDS), []);
  assert.equal(achievements(undefined, BOT_IDS).length, BADGES.length);
});

test('badges come from stats, ratings, bots, trophies and puzzles', () => {
  const u = {
    stats: { wins: 12, played: 30, bestStreak: 5 },
    ratings: { bullet: 800, blitz: 1010, rapid: 900, daily: 800 },
    games: { bullet: 1, blitz: 20, rapid: 9, daily: 0 },
    bots: { a: { w: 1 }, b: { l: 2 } },
    trophies: { t1: { place: 2 } },
    puzzle: { solved: 3, best: 2 },
  };
  const got = earnedIds(u, BOT_IDS);
  for (const id of ['first-win', 'wins-10', 'streak-5', 'rating-1000', 'bot-first', 'podium', 'puzzle-first']) assert.ok(got.includes(id), id);
  for (const id of ['wins-50', 'all-rounder', 'bot-all', 'champion', 'rating-1200', 'puzzle-7']) assert.ok(!got.includes(id), id);
  const allRounder = achievements(u, BOT_IDS).find(a => a.id === 'all-rounder');
  assert.deepEqual([allRounder.have, allRounder.need], [3, 4]);
  const wins = achievements(u, BOT_IDS).find(a => a.id === 'wins-10');
  assert.deepEqual([wins.have, wins.need], [10, 10]);
});

test('day keys and numbers', () => {
  assert.equal(dayKey(new Date(2026, 11, 5, 23, 59)), '2026-12-05');
  assert.equal(dayNumber('2026-01-01'), 0);
  assert.equal(dayNumber('2026-01-02') - dayNumber('2026-01-01'), 1);
  assert.equal(dayNumber('2027-03-01') - dayNumber('2027-02-28'), 1);
});

test('everyone gets the same puzzle each day, and it changes daily', () => {
  const list = ['p0', 'p1', 'p2'];
  assert.equal(puzzleFor('2026-01-01', list), 'p0');
  assert.equal(puzzleFor('2026-01-02', list), 'p1');
  assert.equal(puzzleFor('2026-01-04', list), 'p0');
  assert.equal(puzzleFor('2025-12-31', list), 'p2');
  assert.equal(puzzleFor('2026-01-01', []), null);
});

test('a move is right if it matches the solution or gives mate', () => {
  assert.ok(isRight('e2e4', 'e2e4', false));
  assert.ok(!isRight('e2e3', 'e2e4', false));
  assert.ok(isRight('h5f7', 'd1d8', true));
  assert.ok(isRight('e7e8q', 'e7e8q', false));
  assert.ok(!isRight('e7e8n', 'e7e8q', false));
});

test('puzzle streaks', () => {
  let p = afterSolve(null, '2026-12-01', true);
  assert.deepEqual([p.streak, p.best, p.solved, p.clean, p.day], [1, 1, 1, 1, dayNumber('2026-12-01')]);
  p = afterSolve(p, '2026-12-01', true);
  assert.equal(p.solved, 1, 'solving twice in a day counts once');
  p = afterSolve(p, '2026-12-02', false);
  assert.deepEqual([p.streak, p.best, p.solved, p.clean], [2, 2, 2, 1]);
  assert.equal(liveStreak(p, '2026-12-03'), 2, 'still alive the next day');
  assert.equal(liveStreak(p, '2026-12-04'), 0, 'a missed day ends it');
  p = afterSolve(p, '2026-12-05', true);
  assert.deepEqual([p.streak, p.best], [1, 2]);
});

import { OPENINGS, VIDEOS, ICONS, sameMove, isYourMove, opening } from '../js/openings.js';

test('learn: lessons and videos are well formed', () => {
  assert.equal(new Set(OPENINGS.map(o => o.id)).size, OPENINGS.length);
  assert.equal(new Set(VIDEOS.map(v => v.id)).size, VIDEOS.length);
  for (const o of OPENINGS) {
    assert.ok(o.moves.length >= 6 && o.moves.every(([san, why]) => san && why), o.id);
    assert.ok(o.moves.some((_, i) => isYourMove(o, i)), o.id);
    assert.ok((ICONS[o.id] || ICONS[o.group])?.bg, `${o.id} needs an icon`);
  }
  for (const v of VIDEOS) {
    assert.match(v.id, /^[\w-]{11}$/);
    if (v.opening) assert.ok(opening(v.opening), v.id);
  }
});

test('learn: check marks do not matter and the player moves on their own plies', () => {
  assert.ok(sameMove('Nf3+', 'Nf3'));
  assert.ok(!sameMove('Nf3', 'Nc3'));
  assert.ok(isYourMove({ side: 'w' }, 0) && !isYourMove({ side: 'w' }, 1));
  assert.ok(!isYourMove({ side: 'b' }, 0) && isYourMove({ side: 'b' }, 1));
});

test('titles: one per badge, open once earned, plus custom titles an admin gave', () => {
  const choices = titleChoices({ stats: { wins: 1 } }, BOT_IDS, { x1: { name: 'Club captain', color: '#ff0000', fx: 'rainbow' }, x2: { name: 'Not given', color: '#000', fx: '' } }, { x1: true, gone: true });
  assert.equal(choices.length, BADGES.length + 1, 'only given titles that still exist');
  assert.deepEqual(choices[0], { id: 'x1', name: 'Club captain', color: '#ff0000', fx: 'rainbow', how: 'Given by an admin', got: true });
  assert.equal(choices.find(c => c.id === 'first-win').got, true);
  assert.equal(choices.find(c => c.id === 'bot-first').name, 'Bot buster');
  assert.equal(choices.find(c => c.id === 'champion').fx, 'gold');
  assert.equal(choices.find(c => c.id === 'champion').got, false);
  for (const t of Object.values(BADGE_TITLES)) assert.ok(TITLE_FX.includes(t.fx) && /^#[0-9a-f]{6}$/.test(t.color), t.name);
});

test('custom title and frame looks are cleaned before they reach the page', () => {
  assert.deepEqual(cleanLook({ color: '#AA3300', fx: 'glow' }), { fx: 'glow', color: '#AA3300', colors: [] });
  assert.deepEqual(cleanLook({ color: '#000000', fx: 'colors', colors: ['#ff0000', 'red;}', '#00ff00', '#0000ff'] }), { fx: 'colors', color: '#000000', colors: ['#ff0000', '#00ff00', '#0000ff'] });
  assert.deepEqual(cleanLook({ color: '#000000', fx: 'colors', colors: { 0: '#ff0000' } }), { fx: '', color: '#000000', colors: [] }, 'one colour is not enough to cycle');
  assert.equal(cleanLook({ color: 'url(x)', fx: 'sparkles' }).fx, '');
  assert.equal(cleanLook({ color: 'url(x)' }).color, '#5b7a5b');
  assert.equal(cleanLook({ fx: 'colors', colors: Array(9).fill('#123456') }).colors.length, 6);
});
