// The daily puzzle page, and the small puzzle card on the home page.
import { Chess } from 'https://cdn.jsdelivr.net/npm/chess.js@1.4.0/+esm';
import { Board } from './board.js';
import { sound } from './sound.js';
import { esc, avatar, toast, confetti } from './ui.js';
import { dayKey, puzzleFor, isRight, afterSolve, liveStreak } from './puzzle.js';

let listPromise = null;
export const loadPuzzles = () => (listPromise ||= fetch('data/puzzles.json').then(r => (r.ok ? r.json() : [])).catch(() => { listPromise = null; return []; }));

const LOCAL = 'puzzle-progress'; // progress for players who aren't signed in
const localProgress = () => { try { return JSON.parse(localStorage.getItem(LOCAL) || 'null'); } catch { return null; } };
const ok = '<img class="cls-ic" src="img/review/best.png" alt="Right">';
const no = '<img class="cls-ic" src="img/review/mistake.png" alt="Wrong">';
const sideName = c => (c === 'w' ? 'White' : 'Black');
const THEMES = { mateIn1: 'Mate in 1', mateIn2: 'Mate in 2', mateIn3: 'Mate in 3', fork: 'Fork', pin: 'Pin', skewer: 'Skewer', hangingPiece: 'Free piece', discoveredAttack: 'Discovered attack', promotion: 'Promotion', backRankMate: 'Back-rank mate', deflection: 'Deflection', sacrifice: 'Sacrifice', trappedPiece: 'Trapped piece', doubleCheck: 'Double check', endgame: 'Endgame', opening: 'Opening', middlegame: 'Middlegame' };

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
  const timers = new Set();
  const later = (fn, ms) => {
    const id = setTimeout(() => { timers.delete(id); if (view.isConnected) fn(); }, ms);
    timers.add(id);
  };
  cleanups.push(() => { timers.forEach(clearTimeout); timers.clear(); });

  const chess = new Chess(p.fen);
  const me = chess.turn();
  let step = 0, mistakes = 0, hints = 0, busy = false, done = solvedToday(), gaveUp = !!localStorage.getItem(gaveUpKey), replaying = false;
  const themes = p.themes.map(t => THEMES[t]).filter(Boolean).slice(0, 3);

  view.innerHTML = `
  <section class="pz">
    <div class="pz-board-col"><div class="pz-board"></div></div>
    <aside class="card pz-side">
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

  const board = new Board($('.pz-board'), {
    orientation: me,
    movable: () => (busy || (done && !replaying) || chess.turn() !== me ? null : me),
    dests: sq => ({ moves: chess.moves({ square: sq, verbose: true }).map(m => ({ to: m.to, promotion: m.promotion })) }),
    onMove: (f, t, promo) => play(f + t + (promo || '')),
  });
  const show = (lastMove, animate = true) => board.setPosition(chess.fen(), { lastMove, check: chess.inCheck() ? kingSquare() : null, animate });
  const kingSquare = () => chess.board().flat().find(x => x && x.type === 'k' && x.color === chess.turn())?.square || null;
  const uciMove = u => chess.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
  const last = p.last ? [p.last.slice(0, 2), p.last.slice(2, 4)] : null;

  const status = (html, cls = '') => { $('.pz-status').className = `pz-status ${cls}`; $('.pz-status').innerHTML = html; };
  const actions = () => {
    $('.pz-actions').innerHTML = (done || gaveUp) && !replaying
      ? `<button class="btn" data-act="again">Try it again</button><a class="btn btn-primary" href="#/">Play a game</a>`
      : `<button class="btn" data-act="hint">${hints ? 'Show the move' : 'Hint'}</button><button class="btn btn-ghost" data-act="giveup">Show the solution</button>`;
  };
  const paintStreak = () => {
    const pr = progress();
    const streak = liveStreak(pr, key);
    $('.pz-streak').innerHTML = `<div class="pz-stat"><b>${streak}</b><span>day streak</span></div><div class="pz-stat"><b>${pr?.best || 0}</b><span>best</span></div><div class="pz-stat"><b>${pr?.solved || 0}</b><span>solved</span></div>`;
  };

  const start = () => {
    chess.load(p.fen); step = 0; busy = false; mistakes = 0; hints = 0;
    board.setBadge(null);
    show(last, false);
    status(`<b>${sideName(me)} to move.</b> Find the best move${p.moves.length > 2 ? ', then keep going' : ''}.`, `turn-${me}`);
    actions();
  };

  async function play(uci) {
    const expected = p.moves[step];
    let mv;
    try { mv = uciMove(uci); } catch { return; }
    if (!mv) return;
    const right = isRight(uci, expected, chess.isCheckmate());
    if (!right) {
      mistakes++;
      sound.play('illegal');
      show([mv.from, mv.to]);
      board.setBadge(mv.to, no);
      status('<b>Not quite.</b> That isn’t the best move here. Try again.', 'bad');
      busy = true;
      later(() => { chess.undo(); board.setBadge(null); show(step ? [p.moves[step - 1].slice(0, 2), p.moves[step - 1].slice(2, 4)] : last); busy = false; }, 900);
      return;
    }
    sound.play(mv.captured ? 'capture' : 'move');
    show([mv.from, mv.to]);
    board.setBadge(mv.to, ok);
    step++;
    if (step >= p.moves.length || chess.isCheckmate()) { solved(); return; }
    status('<b>Good move!</b> Keep going…', 'good');
    busy = true;
    later(() => {
      const reply = uciMove(p.moves[step]);
      step++;
      board.setBadge(null);
      sound.play(reply.captured ? 'capture' : 'move');
      show([reply.from, reply.to]);
      busy = false;
      status(`<b>Your move again.</b> ${chess.inCheck() ? 'You’re in check!' : 'What’s next?'}`, `turn-${me}`);
    }, 550);
  }

  async function solved() {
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
    if (a === 'hint' && !busy && chess.turn() === me) {
      const u = p.moves[step];
      hints++;
      if (hints === 1) { board.hintSq = u.slice(0, 2); board.renderHighlights(); status('<b>Hint:</b> the piece to move has a blue glow. Where can it go?', 'hint'); }
      else { board.hint(u.slice(0, 2), u.slice(2, 4)); status('<b>Hint:</b> follow the green arrow.', 'hint'); }
      actions();
    }
    if (a === 'giveup' && !busy) {
      if (!done) { gaveUp = true; localStorage.setItem(gaveUpKey, '1'); }
      busy = true;
      chess.load(p.fen); show(last, false);
      let i = 0;
      const next = () => {
        if (i >= p.moves.length) { busy = false; replaying = false; status(`<b>That’s the solution.</b> ${done ? '' : 'Come back tomorrow for a new puzzle and to start a streak.'}`, 'hint'); actions(); return; }
        const m = uciMove(p.moves[i++]); sound.play(m.captured ? 'capture' : 'move'); show([m.from, m.to]); later(next, 800);
      };
      later(next, 500);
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
    for (const u of p.moves) uciMove(u);
    const lm = p.moves.at(-1);
    show([lm.slice(0, 2), lm.slice(2, 4)], false);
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
