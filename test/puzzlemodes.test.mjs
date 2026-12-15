import test from 'node:test';
import assert from 'node:assert/strict';
import { bandFor, puzzleRatingAfter, pickPuzzle, rushRating } from '../js/puzzle.js';

test('puzzle bands', () => {
  assert.equal(bandFor(300), 400);
  assert.equal(bandFor(1250), 1200);
  assert.equal(bandFor(2900), 2400);
});

test('puzzle rating goes up on a win and down on a loss, more for new players', () => {
  assert.ok(puzzleRatingAfter(800, 0, 800, true) > 800);
  assert.ok(puzzleRatingAfter(800, 0, 800, false) < 800);
  assert.ok(puzzleRatingAfter(800, 0, 800, true) - 800 > puzzleRatingAfter(800, 50, 800, true) - 800);
  assert.ok(puzzleRatingAfter(800, 50, 1400, true) - 800 > puzzleRatingAfter(800, 50, 600, true) - 800); // beating a hard one counts more
  assert.equal(puzzleRatingAfter(100, 50, 2000, false), 100);
});

test('picks an unseen puzzle near your rating, of a theme if asked', () => {
  const list = [{ id: 'a', rating: 800, themes: ['fork'] }, { id: 'b', rating: 820, themes: ['pin'] }, { id: 'c', rating: 1500, themes: ['fork'] }];
  assert.equal(pickPuzzle(list, 810, { rand: () => 0 }).id, 'a');
  assert.equal(pickPuzzle(list, 810, { seen: new Set(['a']), rand: () => 0 }).id, 'b');
  assert.equal(pickPuzzle(list, 810, { theme: 'fork', seen: new Set(['a']) }).id, 'c'); // nearest fork left
  assert.equal(pickPuzzle(list, 810, { theme: 'skewer' }), null);
  assert.ok(rushRating(10) > rushRating(0));
});

test('lesson puzzles: one theme, spread from easy to hard', async () => {
  const { lessonPuzzles } = await import('../js/lessons.js');
  const list = Array.from({ length: 20 }, (_, i) => ({ id: `p${i}`, rating: 500 + i * 50, themes: i % 2 ? ['fork'] : ['pin'] }));
  const got = lessonPuzzles([list], 'fork');
  assert.equal(got.length, 5);
  assert.ok(got.every(p => p.themes.includes('fork')));
  assert.equal(got[0].rating, 550);
  assert.equal(got[4].rating, 1450);
  assert.equal(lessonPuzzles([list], 'skewer').length, 0);
});
