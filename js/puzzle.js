// Daily puzzle rules: which puzzle is today's, checking a move against the solution, and streaks.
// The puzzles themselves are in data/puzzles.json (from the Lichess puzzle database, which is public domain).

// Today's date as YYYY-MM-DD on this device's clock, so the puzzle changes at local midnight.
export function dayKey(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Whole days between 1 Jan 2026 and the given day key. Same day key, same number, on every device.
export function dayNumber(key) {
  const [y, m, d] = key.split('-').map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(2026, 0, 1)) / 86400000);
}

// Everyone gets the same puzzle on the same day; the list repeats once it runs out.
export function puzzleFor(key, list) {
  if (!list.length) return null;
  const n = dayNumber(key);
  return list[((n % list.length) + list.length) % list.length];
}

// A move is right if it is the solution's move, or if it gives checkmate (puzzles can have more than one mate).
export function isRight(uci, expected, givesMate) {
  return uci === expected || (uci.slice(0, 4) === expected.slice(0, 4) && !expected[4]) || !!givesMate;
}

// The streak after solving the puzzle for `key`. Solving yesterday's streak day + 1 keeps it going.
export function afterSolve(prev, key, clean) {
  const p = { streak: 0, best: 0, solved: 0, ...(prev || {}) };
  if (p.last === key) return p; // already counted today
  const continues = p.last && dayNumber(key) - dayNumber(p.last) === 1;
  const streak = continues ? p.streak + 1 : 1;
  // day: the security rules allow one solve per day number, close to today.
  return { ...p, streak, best: Math.max(p.best, streak), solved: p.solved + 1, clean: (p.clean || 0) + (clean ? 1 : 0), last: key, day: dayNumber(key) };
}

// The streak to show today: it only counts if the last solve was today or yesterday.
export function liveStreak(p, key) {
  if (!p?.last) return 0;
  return dayNumber(key) - dayNumber(p.last) <= 1 ? p.streak || 0 : 0;
}

// ---------- practice and Puzzle Rush ----------

export const BANDS = [400, 800, 1200, 1600, 2000, 2400]; // data/practice/<band>.json holds ratings band..band+400
export const bandFor = r => BANDS.reduce((b, x) => (r >= x ? x : b), BANDS[0]);

// Your puzzle rating after a puzzle: Elo against the puzzle's rating, bigger steps for your first 20.
export function puzzleRatingAfter(rating, played, puzzleRating, won) {
  const k = played < 20 ? 40 : 20;
  const expected = 1 / (1 + 10 ** ((puzzleRating - rating) / 400));
  return Math.max(100, Math.min(3200, Math.round(rating + k * ((won ? 1 : 0) - expected))));
}

// A puzzle near `rating` you haven't seen, optionally of one theme. rand is for tests.
export function pickPuzzle(list, rating, { theme = null, seen = new Set(), rand = Math.random } = {}) {
  const pool = list.filter(p => !seen.has(p.id) && (!theme || p.themes.includes(theme)));
  if (!pool.length) return null;
  for (const spread of [100, 200, 400, 5000]) {
    const near = pool.filter(p => Math.abs(p.rating - rating) <= spread);
    if (near.length) return near[Math.floor(rand() * near.length)];
  }
  return null;
}

// Puzzle Rush: puzzles get harder as you go, starting easy.
export const RUSH_SECONDS = 180, RUSH_LIVES = 3;
export const rushRating = solved => 500 + solved * 60;
