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
