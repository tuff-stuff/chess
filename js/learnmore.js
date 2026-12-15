// Learn tab pages beyond openings: Basics (move the pieces), Tactics and Checkmates (5 themed puzzles each)
// and Endgames (win a set position against the engine). Lessons are in js/lessons.js.
import { Chess } from 'https://cdn.jsdelivr.net/npm/chess.js@1.4.0/+esm';
import { Board } from './board.js';
import { Engine } from './bots.js';
import { sound } from './sound.js';
import { esc, confetti } from './ui.js';
import { PuzzleBoard, sideName } from './puzzleboard.js';
import { BASICS, TACTICS, MATES, ENDGAMES, lessonPuzzles } from './lessons.js';

export const PAGES = { basics: ['Basics', BASICS], tactics: ['Tactics', TACTICS], mates: ['Checkmates', MATES], endgames: ['Endgames', ENDGAMES] };
const INTRO = {
  basics: 'How every piece moves, plus the special rules. Start here if you’re new to chess.',
  tactics: 'The tricks that win material. Each lesson explains one idea, then gives you 5 puzzles.',
  mates: 'Checkmate patterns that come up again and again. Learn the pattern, then find it in 5 puzzles.',
  endgames: 'Win these positions against the computer. It defends as well as it can.',
};
export const findLesson = id => Object.entries(PAGES).map(([page, [, list]]) => ({ page, l: list.find(x => x.id === id) })).find(x => x.l);

// The cards for one of these pages; `finished` is the list of done lesson ids.
export function pageBody(page, finished) {
  const [, list] = PAGES[page];
  return `<p class="muted">${INTRO[page]} ${list.filter(l => finished.includes(l.id)).length} of ${list.length} done.</p>
    <div class="learn-grid">${list.map(l => `<a class="card learn-card" href="#/learn/l/${l.id}"><span class="learn-icon" aria-hidden="true">${l.emoji}</span>
      <span class="learn-card-text"><b>${esc(l.name)}</b><span class="muted small">${esc(l.text.split('. ')[0])}.</span>
      <span class="small">${l.theme ? '5 puzzles' : l.goal && l.moves ? `${l.moves} moves to win` : 'Try it on the board'}${finished.includes(l.id) ? ' · <b class="learn-done">✓ Done</b>' : ''}</span></span></a>`).join('')}</div>`;
}

const shell = (page, l) => `
  <section class="pz learn-lesson">
    <div class="pz-board-col"><div class="pz-board"></div></div>
    <aside class="card pz-side">
      <header class="pz-head"><a class="muted small" href="#/learn/${page}">← All ${esc(PAGES[page][0].toLowerCase())}</a>
        <h1>${l.emoji} ${esc(l.name)}</h1><p>${esc(l.text)}</p></header>
      <div class="learn-dots" aria-hidden="true"></div>
      <div class="pz-status" aria-live="polite"></div>
      <div class="pz-actions"></div>
    </aside>
  </section>`;

export function moreLessonView(view, id, { cleanups, markDone }) {
  const found = findLesson(id);
  if (!found) return false;
  const { page, l } = found;
  view.innerHTML = shell(page, l);
  const $ = s => view.querySelector(s);
  const status = (html, cls = '') => { $('.pz-status').className = `pz-status ${cls}`; $('.pz-status').innerHTML = html; };
  const win = msg => { markDone(l.id); sound.play('win'); confetti($('.pz-board-col')); status(msg, 'good'); };
  if (page === 'tactics' || page === 'mates') puzzleLesson(l, { $, status, win, cleanups });
  else playLesson(l, page === 'endgames', { $, status, win, cleanups });
  return true;
}

// Five puzzles of the lesson's theme, easiest first.
async function puzzleLesson(l, { $, status, win, cleanups }) {
  status('Loading puzzles…');
  const lists = await Promise.all([400, 800, 1200, 1600].map(b => fetch(`data/practice/${b}.json`).then(r => (r.ok ? r.json() : [])).catch(() => [])));
  const list = lessonPuzzles(lists, l.theme);
  if (!list.length) { status('Couldn’t load the puzzles. Check your connection and try again.', 'bad'); return; }
  let i = 0;
  const dots = () => { $('.learn-dots').innerHTML = list.map((_, k) => `<i class="${k < i ? 'on' : ''}"></i>`).join(''); };
  const actions = solved => {
    $('.pz-actions').innerHTML = solved
      ? (i < list.length ? '<button class="btn btn-primary" data-act="next">Next puzzle</button>' : '<a class="btn btn-primary" href="#/puzzle/practice">More puzzles</a>')
      : '<button class="btn" data-act="hint">Hint</button><button class="btn btn-ghost" data-act="show">Show the solution</button>';
  };
  const pb = new PuzzleBoard($('.pz-board'), {
    status,
    onSolved: () => {
      i++; dots(); actions(true);
      if (i >= list.length) win(`<b>Lesson complete!</b> You solved all ${list.length}. Now spot this idea in your own games.`);
      else { sound.play('win'); status(`<b>Solved!</b> ${list.length - i} to go.`, 'good'); }
    },
  });
  cleanups.push(() => pb.destroy());
  const load = () => { pb.load(list[i]); status(`<b>Puzzle ${i + 1} of ${list.length}.</b> ${sideName(pb.me)} to move.`, `turn-${pb.me}`); actions(false); };
  $('.pz-actions').onclick = e => {
    const a = e.target.closest('[data-act]')?.dataset.act;
    if (a === 'next') load();
    if (a === 'hint') pb.hint();
    if (a === 'show') pb.solution(() => { pb.load(list[i]); status('<b>Now you try.</b> Play the moves you just saw.', `turn-${pb.me}`); });
  };
  dots(); load();
}

// Basics: move freely against random replies until the goal. Endgames: reach the goal against the engine in time.
function playLesson(l, vsEngine, { $, status, win, cleanups }) {
  const chess = new Chess();
  const engine = vsEngine ? new Engine() : null;
  cleanups.push(() => engine?.destroy());
  let moves = 0, busy = false, over = false, done = false;
  const king = () => chess.board().flat().find(x => x && x.type === 'k' && x.color === chess.turn())?.square || null;
  const show = (animate = true) => {
    const h = chess.history({ verbose: true }).at(-1);
    board.setPosition(chess.fen(), { lastMove: h ? [h.from, h.to] : null, check: chess.inCheck() ? king() : null, animate });
  };
  const board = new Board($('.pz-board'), {
    orientation: 'w',
    movable: () => (busy || over || chess.turn() !== 'w' ? null : 'w'),
    dests: sq => ({ moves: chess.moves({ square: sq, verbose: true }).map(m => ({ to: m.to, promotion: m.promotion })) }),
    onMove: (from, to, promo) => mine(from, to, promo),
  });
  const left = () => (vsEngine ? ` <span class="muted">${l.moves - moves} ${l.moves - moves === 1 ? 'move' : 'moves'} left.</span>` : '');
  const fail = msg => { over = true; sound.play('illegal'); status(`${msg} <button class="link" data-act="again">Try again</button>`, 'bad'); };

  function start() {
    chess.load(l.fen); moves = 0; busy = false; over = false; done = false;
    show(false);
    status(`<b>Your move.</b> ${vsEngine ? `Goal: ${l.goal === 'mate' ? 'checkmate' : 'promote your pawn'}.` : 'You play White.'}${left()}`, 'turn-w');
    $('.pz-actions').innerHTML = '<button class="btn" data-act="again">Start over</button>';
  }

  // Did this move finish the lesson? Returns true when it did.
  function reached(mv) {
    const g = l.goal;
    if (g === 'mate' && chess.isCheckmate()) { win('<b>Checkmate!</b> Lesson complete.'); return true; }
    if (g === 'promote' && mv.promotion) { win('<b>Promoted!</b> Lesson complete. A new queen.'); return true; }
    if (g === 'castle' && /[kq]/.test(mv.flags)) { win('<b>You castled!</b> Your king is safer and your rook joins the game.'); return true; }
    if (g === 'enpassant' && mv.flags.includes('e')) { win('<b>En passant!</b> Now you know the strangest rule in chess.'); return true; }
    if (!g && moves >= 3 && !done) { done = true; win('<b>Lesson complete.</b> Keep moving if you like.'); return true; }
    return false;
  }

  function mine(from, to, promo) {
    let mv;
    try { mv = chess.move({ from, to, promotion: promo }); } catch { return; }
    if (!mv) return;
    moves++;
    sound.play(mv.captured ? 'capture' : 'move');
    show();
    if (reached(mv) && l.goal) { over = true; return; }
    if (chess.isStalemate()) { fail('<b>Stalemate!</b> Black has no legal move but isn’t in check, so it’s a draw. Always leave the king a square.'); return; }
    if (chess.isGameOver() && (vsEngine || chess.isCheckmate())) { fail('<b>That’s a draw.</b>'); return; } // basics ignore "not enough pieces to mate"
    if (vsEngine && moves >= l.moves) { fail(`<b>Out of moves.</b> You had ${l.moves} to do it.`); return; }
    busy = true;
    const reply = vsEngine
      ? engine.ask({ fen: l.fen, moves: chess.history({ verbose: true }).map(m => m.from + m.to + (m.promotion || '')), timeMs: 400 })
      : new Promise(r => setTimeout(() => { const all = chess.moves({ verbose: true }); const m = all[Math.floor(Math.random() * all.length)]; r(m && m.from + m.to + (m.promotion || '')); }, 450));
    reply.then(u => {
      if (!u || over || !$('.pz-board')) return;
      const m = chess.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
      sound.play(m.captured ? 'capture' : 'move');
      show(); busy = false;
      if (vsEngine && l.goal === 'promote' && m.captured === 'p') { fail('<b>Your pawn was captured.</b>'); return; }
      if (vsEngine && m.captured) { fail(`<b>Black took your ${m.captured === 'q' ? 'queen' : m.captured === 'r' ? 'rook' : 'piece'}.</b> Keep your pieces protected.`); return; }
      if (done) status('<b>Lesson complete.</b> Keep moving if you like.', 'good');
      else status(`<b>Your move.</b>${chess.inCheck() ? ' You’re in check!' : ''}${left()}`, 'turn-w');
    });
  }

  $('.pz-actions').onclick = e => { if (e.target.closest('[data-act="again"]')) start(); };
  $('.pz-status').onclick = e => { if (e.target.closest('[data-act="again"]')) start(); };
  start();
}
