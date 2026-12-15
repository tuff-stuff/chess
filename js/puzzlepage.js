// The daily puzzle page, and the small puzzle card on the home page.
import { Board } from './board.js';
import { sound } from './sound.js';
import { esc, avatar, toast, confetti } from './ui.js';
import { dayKey, puzzleFor, afterSolve, liveStreak } from './puzzle.js';
import { PuzzleBoard, sideName } from './puzzleboard.js';

let listPromise = null;
// Tabs shared by the daily puzzle, practice and Puzzle Rush pages.
export const puzzleTabs = on => `<nav class="pz-tabs">${[['daily', '#/puzzle', 'Daily'], ['practice', '#/puzzle/practice', 'Practice'], ['rush', '#/puzzle/rush', 'Rush']].map(([k, h, t]) => `<a href="${h}" class="${k === on ? 'on' : ''}">${t}</a>`).join('')}</nav>`;
export const loadPuzzles = () => (listPromise ||= fetch('data/puzzles.json').then(r => (r.ok ? r.json() : [])).catch(() => { listPromise = null; return []; }));

const LOCAL = 'puzzle-progress'; // progress for players who aren't signed in
const localProgress = () => { try { return JSON.parse(localStorage.getItem(LOCAL) || 'null'); } catch { return null; } };
export const THEMES = { mateIn1: 'Mate in 1', mateIn2: 'Mate in 2', mateIn3: 'Mate in 3', fork: 'Fork', pin: 'Pin', skewer: 'Skewer', hangingPiece: 'Free piece', discoveredAttack: 'Discovered attack', promotion: 'Promotion', backRankMate: 'Back-rank mate', smotheredMate: 'Smothered mate', attraction: 'Attraction', capturingDefender: 'Remove the defender', intermezzo: 'In-between move', quietMove: 'Quiet move', defensiveMove: 'Defence', deflection: 'Deflection', sacrifice: 'Sacrifice', trappedPiece: 'Trapped piece', doubleCheck: 'Double check', endgame: 'Endgame', opening: 'Opening', middlegame: 'Middlegame' };

export async function puzzleView(view, { online, cleanups }) {
  view.innerHTML = '<div class="loading-page"><div class="spinner"></div></div>';
  const list = await loadPuzzles();
  if (!view.isConnected) return;
  const key = dayKey();
  const p = puzzleFor(key, list);
  if (!p) { view.innerHTML = '<div class="empty"><h3>Couldn’t load today’s puzzle</h3><p class="muted">Check your connection and try again.</p><a class="btn btn-primary" href="#/">Back to play</a></div>'; return; }
  const signedIn = !!online?.me?.profile;
  const progress = () => (signedIn ? online.me.profile.puzzle : localProgress());
  const solvedToday = () => progress()?.last === key;
  const gaveUpKey = `puzzle-gaveup:${key}`;
  let done = solvedToday(), gaveUp = !!localStorage.getItem(gaveUpKey), replaying = false;
  const themes = p.themes.map(t => THEMES[t]).filter(Boolean).slice(0, 3);

  view.innerHTML = `
  <section class="pz">
    <div class="pz-board-col"><div class="pz-board"></div></div>
    <aside class="card pz-side">
      ${puzzleTabs('daily')}
      <header class="pz-head">
        <p class="kicker">${new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</p>
        <h1>Daily puzzle</h1>
        <p class="muted">Rated ${p.rating}${themes.length && done ? ` · ${themes.join(' · ')}` : ''}</p>
      </header>
      <div class="pz-status"></div>
      <div class="pz-actions"></div>
      <div class="pz-streak"></div>
      <div class="pz-solvers"></div>
      <p class="muted small pz-credit">Puzzles from the <a href="https://database.lichess.org/#puzzles" target="_blank" rel="noopener">Lichess puzzle database</a>. A new one every day.</p>
    </aside>
  </section>`;
  const $ = s => view.querySelector(s);
  const status = (html, cls = '') => { $('.pz-status').className = `pz-status ${cls}`; $('.pz-status').innerHTML = html; };
  const pb = new PuzzleBoard($('.pz-board'), { status, onSolved: r => solved(r) });
  cleanups.push(() => pb.destroy());

  const actions = () => {
    $('.pz-actions').innerHTML = (done || gaveUp) && !replaying
      ? `<button class="btn" data-act="again">Try it again</button><a class="btn btn-primary" href="#/puzzle/practice">More puzzles</a>`
      : `<button class="btn" data-act="hint">${pb.hints ? 'Show the move' : 'Hint'}</button><button class="btn btn-ghost" data-act="giveup">Show the solution</button>`;
  };
  const paintStreak = () => {
    const pr = progress();
    const streak = liveStreak(pr, key);
    $('.pz-streak').innerHTML = `<div class="pz-stat"><b>${streak}</b><span>day streak</span></div><div class="pz-stat"><b>${pr?.best || 0}</b><span>best</span></div><div class="pz-stat"><b>${pr?.solved || 0}</b><span>solved</span></div>`;
  };
  const start = () => { pb.load(p); actions(); };

  async function solved({ mistakes, hints }) {
    const first = !done && !gaveUp;
    done = true; replaying = false;
    const clean = !mistakes && !hints;
    status(`<b>${clean ? 'Solved it!' : 'Solved!'}</b> ${clean ? 'First try, no hints. Brilliant.' : `${mistakes ? `${mistakes} ${mistakes === 1 ? 'wrong try' : 'wrong tries'}` : ''}${mistakes && hints ? ' and ' : ''}${hints ? `${hints} ${hints === 1 ? 'hint' : 'hints'}` : ''}, but you got there.`}${first ? '' : ' (This one was already counted.)'}`, 'good');
    sound.play('win');
    confetti($('.pz-board-col'));
    actions();
    if (!first) return;
    if (signedIn) {
      try { await online.savePuzzle(key, clean); } catch (e) { console.error(e); toast('Couldn’t save your streak. Check your connection.'); }
    } else {
      localStorage.setItem(LOCAL, JSON.stringify(afterSolve(localProgress(), key, clean)));
      paintStreak();
    }
  }

  $('.pz-actions').onclick = e => {
    const a = e.target.closest('[data-act]')?.dataset.act;
    if (!a) return;
    if (a === 'again') { replaying = true; start(); }
    if (a === 'hint' && pb.hint()) actions();
    if (a === 'giveup') {
      if (!done) { gaveUp = true; localStorage.setItem(gaveUpKey, '1'); }
      pb.solution(() => { replaying = false; status(`<b>That’s the solution.</b> ${done ? '' : 'Come back tomorrow for a new puzzle and to start a streak.'}`, 'hint'); actions(); });
    }
  };

  if (signedIn) {
    cleanups.push(online.watch(`puzzleSolves/${key}`, all => {
      const rows = Object.entries(all || {}).sort((a, b) => (a[1].at || 0) - (b[1].at || 0));
      $('.pz-solvers').innerHTML = rows.length
        ? `<h2>Solved today <span class="count">${rows.length}</span></h2><div class="pz-faces">${rows.slice(0, 18).map(([uid, r]) => `<a href="#/profile/${uid}" title="${esc(r.name)}${r.clean ? ' (first try)' : ''}">${avatar(r.name, 34, uid)}</a>`).join('')}${rows.length > 18 ? `<span class="muted">+${rows.length - 18}</span>` : ''}</div>`
        : '<h2>Solved today</h2><p class="hint">No one yet. Be the first!</p>';
    }, () => { $('.pz-solvers').innerHTML = ''; }));
    cleanups.push(online.watch(`users/${online.me.uid}/puzzle`, () => paintStreak()));
  }
  paintStreak();

  if (done) {
    pb.load(p, { atEnd: true });
    status('<b>You solved today’s puzzle.</b> Come back tomorrow for a new one.', 'good');
    actions();
  } else if (gaveUp) {
    start();
    status('<b>You looked at the solution today</b>, so this one won’t count toward your streak. Try it again anyway, or come back tomorrow.', 'hint');
    actions();
  } else start();
}

// Small card for the home page: today's position, your streak, and a button.
export async function puzzleCard(el, { online }) {
  const list = await loadPuzzles();
  const key = dayKey();
  const p = puzzleFor(key, list);
  if (!p || !el.isConnected) { el.hidden = true; return; }
  const pr = online?.me?.profile ? online.me.profile.puzzle : localProgress();
  const solved = pr?.last === key;
  const streak = liveStreak(pr, key);
  const side = p.fen.split(' ')[1];
  el.innerHTML = `
    <a class="pzc-board" href="#/puzzle" aria-label="Open the daily puzzle"></a>
    <div class="pzc-text">
      <h2>Daily puzzle ${solved ? '<span class="tag">Solved ✓</span>' : ''}</h2>
      <p class="muted">${sideName(side)} to move · rated ${p.rating}</p>
      ${streak ? `<p class="pzc-streak">🔥 <b>${streak}</b> day streak${solved ? '' : '. Keep it going!'}</p>` : '<p class="pzc-streak muted">Solve one a day to build a streak.</p>'}
      <a class="btn ${solved ? '' : 'btn-primary'}" href="#/puzzle">${solved ? 'See it again' : 'Solve it'}</a>
    </div>`;
  const b = new Board(el.querySelector('.pzc-board'), { orientation: side, movable: () => null, dests: () => ({ moves: [] }), onMove: () => {} });
  b.setPosition(p.fen, { lastMove: p.last ? [p.last.slice(0, 2), p.last.slice(2, 4)] : null, animate: false });
}
