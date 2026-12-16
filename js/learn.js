// The Learn tab: step-by-step opening lessons, then Gotham Chess videos with a practice board beside them.
import { Chess } from 'https://cdn.jsdelivr.net/npm/chess.js@1.4.0/+esm';
import { Board } from './board.js';
import { sound } from './sound.js';
import { esc, confetti } from './ui.js';
import { OPENINGS, VIDEOS, LEVELS, opening, video, sameMove, isYourMove, variations, iconFor, title } from './openings.js';
import { PAGES, pageBody, moreLessonView } from './learnmore.js';

const DONE = 'learn-done'; // finished lessons on this device; signed-in players also keep them at users/{uid}/learn
let online = null;
const local = () => { try { return JSON.parse(localStorage.getItem(DONE)) || []; } catch { return []; } };
const done = () => [...new Set([...local(), ...Object.keys(online?.me?.profile?.learn || {})])];
const markDone = id => {
  const d = local();
  if (!d.includes(id)) localStorage.setItem(DONE, JSON.stringify([...d, id]));
  if (online?.me?.profile && !online.me.profile.learn?.[id]) online.saveLearn(id).catch(e => console.error(e));
};

const kingSquare = chess => chess.board().flat().find(x => x && x.type === 'k' && x.color === chess.turn())?.square || null;
const sideName = c => (c === 'w' ? 'White' : 'Black');

export function learnView(view, route, { cleanups, online: o }) {
  online = o;
  const [kind, id] = route.split('/');
  if (kind === 'l' && moreLessonView(view, id, { cleanups, markDone })) return;
  if (kind === 'o' && opening(id)) return lessonView(view, opening(id), cleanups);
  if (kind === 'v' && video(id)) return videoView(view, video(id));
  listView(view, kind);
}

// Three separate pages: #/learn (White openings), #/learn/black, #/learn/videos.
function listView(view, page) {
  const finished = done();
  const icon = o => { const i = iconFor(o); return `<span class="learn-icon" style="background:${i.bg}" aria-hidden="true">${i.emoji || ''}</span>`; };
  const card = o => `<a class="card learn-card" href="#/learn/o/${o.id}">${icon(o)}
      <span class="learn-card-text"><b>${esc(title(o))}</b><span class="muted small">${esc(o.blurb)}</span>
      <span class="small">${o.moves.length} moves${variations(o.id).length ? ` · ${variations(o.id).length} variation${variations(o.id).length > 1 ? 's' : ''}` : ''}${finished.includes(o.id) ? ' · <b class="learn-done">✓ Done</b>' : ''}</span></span></a>`;
  const tabs = [['basics', 'Basics', '♟'], ['', 'White openings', 'p-wK'], ['black', 'Black openings', 'p-bK'], ['tactics', 'Tactics', '⚔️'], ['mates', 'Checkmates', '👑'], ['endgames', 'Endgames', '🏁'], ['videos', 'Videos', '🎬']];
  let body;
  if (PAGES[page]) body = pageBody(page, finished);
  else if (page === 'videos') {
    body = `<p class="muted small">Watch on the left and practice on the board beside it.</p>
    <div class="learn-grid">${VIDEOS.map(v => `<a class="card learn-card learn-video" href="#/learn/v/${v.id}">
      <img src="https://i.ytimg.com/vi/${v.id}/mqdefault.jpg" alt="" loading="lazy" width="160" height="90">
      <span class="learn-card-text"><b>${esc(v.title)}</b><span class="muted small">${esc(v.note)}</span></span></a>`).join('')}</div>`;
  } else {
    const side = page === 'black' ? 'b' : 'w';
    const mine = OPENINGS.filter(o => o.side === side);
    body = `<p class="muted">First we walk you through it, then you play it yourself. ${finished.filter(id => opening(id)?.side === side).length} of ${mine.length} done.</p>
    ${LEVELS.map((name, lv) => `<h2>${name}</h2><div class="learn-grid">${mine.filter(o => o.level === lv).sort((a, b) => !!a.group - !!b.group).map(card).join('')}</div>`).join('')}`; // main openings first, then variations
  }
  view.innerHTML = `
  <section class="learn">
    <header class="learn-head"><h1><span aria-hidden="true">🎓</span> Learn</h1>
      <nav class="learn-tabs" aria-label="Learn pages">${tabs.map(([p, t, e]) => `<a class="learn-tile ${p === (page || '') ? 'on' : ''}" href="#/learn${p ? `/${p}` : ''}" ${p === (page || '') ? 'aria-current="page"' : ''}><span aria-hidden="true">${e.startsWith('p-') ? `<i class="learn-piece ${e}"></i>` : e}</span>${t}</a>`).join('')}</nav></header>
    <div class="learn-body"><div class="learn-main">${body}</div>${rankCard(finished)}</div>
  </section>`;
}

// Learning rank: a chess piece for how many lessons you've finished, like a belt in martial arts.
const ALL_IDS = [...OPENINGS.map(o => o.id), ...Object.values(PAGES).flatMap(([, list]) => list.map(l => l.id))];
const RANKS = [['Pawn', '♟', 0], ['Knight', '♞', 5], ['Bishop', '♝', 12], ['Rook', '♜', 20], ['Queen', '♛', 30], ['King', '♚', ALL_IDS.length]];
function rankCard(finished) {
  const n = ALL_IDS.filter(id => finished.includes(id)).length;
  const at = RANKS.findLastIndex(([, , need]) => n >= need), next = RANKS[at + 1];
  return `<aside class="card learn-rank"><h2>Learning rank</h2>
    <ol>${RANKS.map(([name, glyph, need], i) => `<li class="${i < at ? 'got' : i === at ? 'now' : ''}"><span aria-hidden="true">${glyph}</span><b>${name}</b><small>${need ? `${need} lessons` : 'Start'}</small></li>`).reverse().join('')}</ol>
    <p class="small"><b>${n}</b> of ${ALL_IDS.length} lessons done.${next ? ` ${next[2] - n} more to reach ${next[0]}.` : ' You finished everything!'}</p>
    ${next ? `<div class="learn-bar"><i style="width:${Math.round(((n - RANKS[at][2]) / (next[2] - RANKS[at][2])) * 100)}%"></i></div>` : ''}
  </aside>`;
}

function lessonView(view, o, cleanups) {
  const mine = o.side;
  const chess = new Chess();
  let n = 0, practice = false, busy = false, wrong = 0;
  const timers = new Set();
  const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); if (view.isConnected) fn(); }, ms); timers.add(t); };
  cleanups.push(() => { timers.forEach(clearTimeout); timers.clear(); });

  view.innerHTML = `
  <section class="pz learn-lesson">
    <div class="pz-board-col"><div class="pz-board"></div></div>
    <aside class="card pz-side">
      <header class="pz-head"><a class="muted small" href="#/learn${mine === 'b' ? '/black' : ''}">← All lessons</a>
        <h1>${esc(title(o))}</h1><p class="muted">You play ${sideName(mine)}. ${esc(o.blurb)}</p>
        ${o.group ? `<p class="small">A variation of the <a href="#/learn/o/${o.group}">${esc(opening(o.group).name)}</a>.</p>` : ''}
        ${variations(o.id).length ? `<p class="small">Variations: ${variations(o.id).map(v => `<a href="#/learn/o/${v.id}">${esc(v.name)}</a>`).join(' · ')}</p>` : ''}</header>
      <div class="learn-dots" aria-hidden="true"></div>
      <div class="pz-status" aria-live="polite"></div>
      <div class="pz-actions"></div>
    </aside>
  </section>`;
  const $ = s => view.querySelector(s);
  const status = (html, cls = '') => { $('.pz-status').className = `pz-status ${cls}`; $('.pz-status').innerHTML = html; };
  const fullName = i => `${i % 2 ? `${Math.ceil(i / 2)}...` : `${i / 2 + 1}.`} ${o.moves[i][0]}`;

  const board = new Board($('.pz-board'), {
    orientation: mine,
    movable: () => (practice && !busy && n < o.moves.length && isYourMove(o, n) ? mine : null),
    dests: sq => ({ moves: chess.moves({ square: sq, verbose: true }).map(m => ({ to: m.to, promotion: m.promotion })) }),
    onMove: (from, to, promo) => tryMove(from, to, promo),
  });
  const show = (animate = true) => {
    const h = chess.history({ verbose: true }).at(-1);
    board.setPosition(chess.fen(), { lastMove: h ? [h.from, h.to] : null, check: chess.inCheck() ? kingSquare(chess) : null, animate });
  };
  const dots = () => { $('.learn-dots').innerHTML = o.moves.map((_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join(''); };
  const play = i => { const mv = chess.move(o.moves[i][0]); sound.play(mv.captured ? 'capture' : 'move'); n = i + 1; show(); dots(); };

  function learnStep() {
    practice = false;
    const last = n ? `<b>${fullName(n - 1)}</b> ${esc(o.moves[n - 1][1])}` : 'Press <b>Next</b> to see the first move.';
    status(n >= o.moves.length ? `${last}<br><br><b>That’s the opening!</b> Now try it yourself.` : last, n && isYourMove(o, n - 1) ? `turn-${mine}` : '');
    $('.pz-actions').innerHTML = `<button class="btn" data-act="back" ${n ? '' : 'disabled'}>Back</button>
      ${n >= o.moves.length ? '<button class="btn btn-primary" data-act="practice">Practice it</button>' : '<button class="btn btn-primary" data-act="next">Next</button>'}`;
  }

  function startPractice() {
    chess.reset(); n = 0; wrong = 0; practice = true; busy = false;
    show(false); dots();
    $('.pz-actions').innerHTML = '<button class="btn" data-act="restart">Watch again</button>';
    advance();
  }

  // Plays the other side's moves, then waits for the player.
  function advance() {
    if (n >= o.moves.length) { finish(); return; }
    if (isYourMove(o, n)) {
      busy = false;
      status(`<b>Your move.</b> What does ${sideName(mine)} play here?`, `turn-${mine}`);
      return;
    }
    busy = true;
    later(() => { play(n); advance(); }, n ? 650 : 250);
  }

  function tryMove(from, to, promo) {
    let mv;
    try { mv = chess.move({ from, to, promotion: promo }); } catch { return; }
    if (!mv) return;
    if (sameMove(mv.san, o.moves[n][0])) {
      sound.play(mv.captured ? 'capture' : 'move');
      const i = n; n++; show(); dots();
      status(`<b>Good move!</b> ${esc(o.moves[i][1])}`, 'good');
      busy = true;
      later(advance, 900);
      return;
    }
    chess.undo(); wrong++;
    sound.play('illegal');
    show();
    status(wrong >= 2 ? `<b>Not this one.</b> The move here is <b>${esc(o.moves[n][0])}</b>. ${esc(o.moves[n][1])}` : '<b>Not quite.</b> That isn’t the move from this opening. Try again.', 'bad');
  }

  function finish() {
    markDone(o.id);
    status(`<b>You know the ${esc(title(o))}!</b> Try it in a real game, or watch a video on it.`, 'good');
    const v = VIDEOS.find(x => x.opening === o.id);
    $('.pz-actions').innerHTML = `<button class="btn" data-act="restart">Watch again</button><button class="btn" data-act="practice">Practice again</button>
      ${v ? `<a class="btn" href="#/learn/v/${v.id}">Watch the video</a>` : ''}<a class="btn btn-primary" href="#/bots">Play a bot</a>`;
    confetti($('.pz-board-col'));
  }

  view.addEventListener('click', e => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'next' && n < o.moves.length) { play(n); learnStep(); }
    else if (act === 'back' && n) { chess.undo(); n--; show(); dots(); learnStep(); }
    else if (act === 'practice') startPractice();
    else if (act === 'restart') { timers.forEach(clearTimeout); timers.clear(); chess.reset(); n = 0; show(false); dots(); learnStep(); }
  });

  show(false); dots(); learnStep();
}

function videoView(view, v) {
  const chess = new Chess();
  const o = v.opening && opening(v.opening);
  view.innerHTML = `
  <section class="learn-watch">
    <div class="learn-watch-video">
      <a class="muted small" href="#/learn/videos">← All videos</a>
      <div class="learn-frame"><iframe src="https://www.youtube-nocookie.com/embed/${v.id}?rel=0" title="${esc(v.title)}" loading="lazy" allow="accelerometer; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div>
      <h1>${esc(v.title)}</h1>
      <p class="muted small">By <a href="https://www.youtube.com/@GothamChess" target="_blank" rel="noopener">GothamChess</a> on YouTube. ${o ? `<a href="#/learn/o/${o.id}">Step-by-step ${esc(o.name)} lesson</a>` : ''}</p>
    </div>
    <aside class="card learn-practice">
      <h2>Practice board</h2>
      <p class="muted small">Try the moves from the video. Move for both sides.</p>
      <div class="pz-board"></div>
      <div class="pz-actions"><button class="btn" data-act="undo">Undo</button><button class="btn" data-act="flip">Flip</button><button class="btn" data-act="reset">Reset</button></div>
    </aside>
  </section>`;
  const board = new Board(view.querySelector('.pz-board'), {
    orientation: 'w',
    movable: () => (chess.isGameOver() ? null : chess.turn()),
    dests: sq => ({ moves: chess.moves({ square: sq, verbose: true }).map(m => ({ to: m.to, promotion: m.promotion })) }),
    onMove: (from, to, promo) => {
      let mv;
      try { mv = chess.move({ from, to, promotion: promo }); } catch { return; }
      if (mv) { sound.play(mv.captured ? 'capture' : 'move'); show(); }
    },
  });
  const show = (animate = true) => {
    const h = chess.history({ verbose: true }).at(-1);
    board.setPosition(chess.fen(), { lastMove: h ? [h.from, h.to] : null, check: chess.inCheck() ? kingSquare(chess) : null, animate });
  };
  view.addEventListener('click', e => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'undo') { chess.undo(); show(); }
    else if (act === 'reset') { chess.reset(); show(false); }
    else if (act === 'flip') board.setOrientation(board.orientation === 'w' ? 'b' : 'w');
  });
  show(false);
}
