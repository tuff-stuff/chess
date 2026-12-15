// Game Review: Grandaddy Netanyahu, the coach, goes through a finished game move by move, with an evaluation bar,
// move classifications, accuracy, an evaluation graph, best-move arrows and "retry" for your mistakes.
import { Chess } from 'https://cdn.jsdelivr.net/npm/chess.js@1.4.0/+esm';
import { Board } from './board.js';
import { Stockfish } from './stockfish.js';
import { sound } from './sound.js';
import { esc, avatar, toast, showCurrent } from './ui.js';
import { CLASSES, SUMMARY_ORDER, BAD, classify, summary, coachLine, introLine, opening, useOpenings, toCp, winPct } from './review.js';
import { REASONS } from './logic.js';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9 };
// Also meant to be the teacher bot later on.
export const COACH = { name: 'Grandaddy Netanyahu', look: { k: 'img', src: 'img/coach/grandaddy.webp', c: 'ink' } };

// Move-class icons drawn by friends of TGS Chess, in img/review/.
const badge = cls => `<img class="cls-ic" src="img/review/${cls}.png" alt="${CLASSES[cls].sym}" title="${CLASSES[cls].name}" draggable="false">`;

// game: { moves: [uci], wName, bName, wSrc, bSrc (uid or look), result, reason, myColor }
export function reviewView(view, game, { cleanups }) {
  const replay = buildMoves(game.moves);
  const n = replay.length;
  let op = opening(game.moves);
  let ply = n ? 1 : 0, evals = null, results = null, sums = null, showBest = false, retry = null, movesBuilt = -1;
  const engine = new Stockfish();
  cleanups.push(() => engine.destroy());

  view.innerHTML = `
  <section class="review">
    <div class="rv-board-col">
      <div class="pbar top"><div class="pb-who"></div></div>
      <div class="rv-board-row">
        <div class="evalbar"><div class="eb-fill"></div><span class="eb-num"></span></div>
        <div class="board-host"></div>
      </div>
      <div class="pbar bottom"><div class="pb-who"></div></div>
    </div>
    <aside class="side rv-side">
      <div class="side-tc"><span class="rv-title">Game Review</span><em class="rv-opening"></em></div>
      <div class="rv-top">
        <div class="coach">
          ${avatar(COACH.name, 52, COACH.look)}
          <div class="bubble"><div class="bubble-head"></div><p class="bubble-text">Let me look over your game…</p></div>
        </div>
        <div class="rv-progress"><div class="rv-bar"><i></i></div><span>Analyzing <b>0%</b></span></div>
      </div>
      <div class="rv-body">
        <div class="rv-summary" hidden></div>
        <svg class="rv-graph" viewBox="0 0 300 70" preserveAspectRatio="none" hidden></svg>
        <ol class="moves rv-moves"></ol>
      </div>
      <div class="rv-actions">
        <button class="btn" data-act="best" disabled>Best move</button>
        <button class="btn" data-act="retry" disabled>Retry</button>
        <button class="btn" data-act="nextbad" disabled>Next mistake</button>
      </div>
      <div class="navbtns">
        <button class="btn btn-icon" data-act="first" aria-label="Start"><svg viewBox="0 0 24 24"><path d="M6 5v14M18 5l-9 7 9 7z"/></svg></button>
        <button class="btn btn-icon" data-act="prev" aria-label="Previous move"><svg viewBox="0 0 24 24"><path d="M16 5l-9 7 9 7z"/></svg></button>
        <button class="btn btn-primary btn-icon rv-next" data-act="next" aria-label="Next move"><svg viewBox="0 0 24 24"><path d="M8 5l9 7-9 7z"/></svg></button>
        <button class="btn btn-icon" data-act="last" aria-label="Last move"><svg viewBox="0 0 24 24"><path d="M18 5v14M6 5l9 7-9 7z"/></svg></button>
        <button class="btn btn-icon" data-act="flip" aria-label="Flip board"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M7 4v16m0 0-3-3m3 3 3-3M17 20V4m0 0-3 3m3-3 3 3"/></svg></button>
      </div>
    </aside>
  </section>`;
  const $ = s => view.querySelector(s);

  const board = new Board($('.board-host'), {
    orientation: game.myColor || 'w',
    movable: () => (retry && !retry.done ? retry.color : null),
    dests: sq => ({ moves: retry ? retry.chess.moves({ square: sq, verbose: true }).map(m => ({ to: m.to, promotion: m.promotion })) : [] }),
    onMove: (f, t, p) => tryRetry(f + t + (p || '')),
  });

  const fenAt = p => (p === 0 ? START : replay[p - 1].fenAfter);

  // ---------- painting ----------
  function paintPlayers() {
    const bottom = board.orientation;
    for (const [pos, color] of [['bottom', bottom], ['top', bottom === 'w' ? 'b' : 'w']]) {
      const name = color === 'w' ? game.wName : game.bName;
      const s = sums?.[color];
      $(`.pbar.${pos} .pb-who`).innerHTML = `${avatar(name, 40, color === 'w' ? game.wSrc : game.bSrc)}<div><div class="pb-name">${esc(name)}</div>${s ? `<div class="pb-acc">${s.acc}% accuracy</div>` : ''}</div>`;
    }
  }

  function paintEval() {
    if (!evals) return;
    const e = evals[ply];
    const stm = ply % 2 ? 'b' : 'w';
    const whiteCp = stm === 'w' ? toCp(e) : -toCp(e);
    const w = winPct(whiteCp);
    const flipped = board.orientation === 'b';
    $('.evalbar').classList.toggle('flipped', flipped);
    $('.eb-fill').style.height = `${w}%`;
    let txt;
    if (e.mate === 0) txt = ply % 2 ? '1-0' : '0-1';
    else if (e.mate != null) txt = `M${Math.abs(e.mate)}`;
    else txt = (Math.abs(whiteCp) / 100).toFixed(1);
    const eb = $('.eb-num');
    eb.textContent = txt;
    eb.classList.toggle('dark', whiteCp < 0);
  }

  function paintBoard(animate = true) {
    const m = replay[ply - 1];
    if (showBest && evals && ply > 0 && evals[ply - 1].move) {
      const b = evals[ply - 1].move;
      board.setPosition(fenAt(ply - 1), { lastMove: null, animate });
      board.setBadge(null);
      board.hint(b.slice(0, 2), b.slice(2, 4));
    } else {
      board.setPosition(fenAt(ply), { lastMove: m ? [m.from, m.to] : null, check: m?.check || null, animate });
      board.arrows.clear();
      board.setBadge(results && m ? m.to : null, results && m ? badge(results[ply - 1].cls) : '');
      board.renderArrows();
    }
  }

  function coachSay(html, cls = null) {
    $('.bubble-head').innerHTML = cls ? `${badge(cls)}<b style="color:${CLASSES[cls].color}">${CLASSES[cls].name}</b>` : '';
    $('.bubble-text').innerHTML = html;
    $('.bubble').classList.remove('pop'); void $('.bubble').offsetWidth; $('.bubble').classList.add('pop');
  }

  function paintCoach() {
    if (!results) return;
    if (retry) return;
    if (ply === 0) { coachSay(esc(introLine(sums, game.myColor, game.result))); return; }
    const i = ply - 1, m = replay[i], r = results[i];
    const before = evals[i], after = evals[i + 1];
    const best = before.move ? sanOf(m.fenBefore, before.move) : null;
    const reply = after.move ? sanOf(m.fenAfter, after.move) : null;
    let text = coachLine({
      cls: r.cls, only: r.only, ply, san: m.san, bestSan: best?.san || '', captured: m.captured,
      replySan: reply?.san, replyCaptured: reply?.captured, replyMate: after.mate, bestMate: before.mate, bestCaptured: best?.captured,
      sacrificed: m.piece, opening: op?.name, mated: after.mate === 0,
    });
    if (ply === n && game.reason && after.mate !== 0) text += ` The game ended by ${REASONS[game.reason] || game.reason}.`;
    coachSay(esc(text), r.cls);
  }

  function paintMoves() {
    const list = $('.rv-moves');
    const stage = results ? 1 : 0;
    if (movesBuilt !== stage) {
      movesBuilt = stage;
      let html = '';
      for (let i = 0; i < n; i += 2) {
        html += `<li><span class="mn">${i / 2 + 1}.</span>${mv(i)}${i + 1 < n ? mv(i + 1) : ''}</li>`;
      }
      list.innerHTML = html;
    }
    list.querySelector('.mv.cur')?.classList.remove('cur');
    list.querySelector(`.mv[data-ply="${ply}"]`)?.classList.add('cur');
    showCurrent(list);
  }
  const mv = i => `<button class="mv" data-ply="${i + 1}">${results ? `<img class="cls-mini" src="img/review/${results[i].cls}.png" alt="" title="${CLASSES[results[i].cls].name}">` : ''}${esc(replay[i].san)}</button>`;

  function paintSummary() {
    const el = $('.rv-summary');
    el.hidden = false;
    const w = sums.w, b = sums.b;
    el.innerHTML = `
      <div class="acc-row">
        <div class="acc-card">${avatar(game.wName, 34, game.wSrc)}<span>${esc(game.wName)}</span><b>${w.acc}</b><small>Accuracy</small></div>
        <div class="acc-card dark">${avatar(game.bName, 34, game.bSrc)}<span>${esc(game.bName)}</span><b>${b.acc}</b><small>Accuracy</small></div>
      </div>
      <table class="cls-table"><tbody>
        ${SUMMARY_ORDER.map(c => `<tr class="${w.counts[c] || b.counts[c] ? '' : 'zero'}"><td class="n" style="color:${CLASSES[c].color}">${w.counts[c]}</td><td>${badge(c)}<span>${CLASSES[c].name}</span></td><td class="n" style="color:${CLASSES[c].color}">${b.counts[c]}</td></tr>`).join('')}
      </tbody></table>
      <div class="game-rating"><span>Game rating</span><b>${w.rating}</b><b>${b.rating}</b></div>`;
  }

  function paintGraph() {
    const svg = $('.rv-graph');
    svg.hidden = false;
    const pts = evals.map((e, p) => {
      const whiteCp = p % 2 ? -toCp(e) : toCp(e);
      return [n ? (p / n) * 300 : 0, 70 - (winPct(whiteCp) / 100) * 70];
    });
    const line = pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
    const dots = results.map((r, i) => (BAD.includes(r.cls) || r.cls === 'brilliant' || r.cls === 'great' ? `<circle cx="${pts[i + 1][0]}" cy="${pts[i + 1][1]}" r="2.6" fill="${CLASSES[r.cls].color}"/>` : '')).join('');
    svg.innerHTML = `<rect width="300" height="70" class="g-bg"/><polygon points="0,70 ${line} 300,70" class="g-white"/><line x1="0" y1="35" x2="300" y2="35" class="g-mid"/>${dots}<line class="g-cur" x1="0" x2="0" y1="0" y2="70"/>`;
    paintGraphCursor();
  }
  const paintGraphCursor = () => { const c = $('.rv-graph .g-cur'); if (c) { const x = n ? (ply / n) * 300 : 0; c.setAttribute('x1', x); c.setAttribute('x2', x); } };

  function paintButtons() {
    const r = results?.[ply - 1];
    $('[data-act=best]').disabled = !results || ply === 0;
    $('[data-act=best]').classList.toggle('on', showBest);
    $('[data-act=retry]').disabled = !r || !BAD.includes(r.cls) || !!retry;
    $('[data-act=nextbad]').disabled = !results || !nextBad();
  }

  const paint = (animate = true) => {
    paintBoard(animate); paintEval(); paintCoach(); paintMoves(); paintButtons(); paintGraphCursor();
  };

  function go(p, animate = true) {
    p = Math.max(0, Math.min(n, p));
    if (p === ply && !retry && !showBest) return;
    retry = null; showBest = false;
    const forward = p === ply + 1;
    ply = p;
    paint(animate);
    const m = replay[ply - 1];
    if (forward && m) sound.play(m.check ? 'check' : m.captured ? 'capture' : m.castle ? 'castle' : 'move');
  }

  const mine = i => !game.myColor || replay[i].color === game.myColor;
  const nextBad = () => { for (let i = ply; i < n; i++) if (BAD.includes(results[i].cls) && mine(i)) return i + 1; return null; };

  // ---------- retry ----------
  function startRetry() {
    const i = ply - 1, m = replay[i];
    retry = { fen: m.fenBefore, chess: new Chess(m.fenBefore), color: m.color, i, done: false, tries: 0 };
    board.setPosition(m.fenBefore, { lastMove: null, animate: true });
    board.setBadge(null);
    board.arrows.clear(); board.renderArrows();
    coachSay(`Back to this position. You played ${esc(m.san)}. Find a better move for ${m.color === 'w' ? 'White' : 'Black'}.`);
    paintButtons();
  }

  async function tryRetry(uci) {
    const r = retry;
    if (!r || r.done) return;
    const c = new Chess(r.fen);
    let m;
    try { m = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }); } catch { return; }
    board.setPosition(c.fen(), { lastMove: [m.from, m.to] });
    sound.play(m.captured ? 'capture' : 'move');
    r.tries++;
    let good = uci === evals[r.i].move;
    if (!good) {
      coachSay('Let me study that…');
      const a = await engine.ask({ analyze: true, fen: START, moves: [...game.moves.slice(0, r.i), uci], timeMs: 500 });
      if (!a || retry !== r) return;
      good = winPct(results[r.i].bestCp) - winPct(-toCp(a)) < 2.5;
    }
    if (good) {
      r.done = true;
      sound.play('win');
      coachSay(`<b>Well done.</b> ${esc(m.san)} ${uci === evals[r.i].move ? 'is the best move.' : 'works just as well.'}`, uci === evals[r.i].move ? 'best' : 'excellent');
    } else {
      sound.play('illegal');
      coachSay(`Not that one. ${esc(m.san)} doesn’t solve the problem. <button class="link" data-act="retry-again">Try again</button> or <button class="link" data-act="answer">show the answer</button>.`);
      r.done = true;
    }
  }

  // ---------- events ----------
  view.querySelector('.review').addEventListener('click', e => {
    const b = e.target.closest('[data-act], .mv');
    if (!b) return;
    if (b.classList.contains('mv')) { go(+b.dataset.ply); return; }
    const a = b.dataset.act;
    if (a === 'first') go(0);
    if (a === 'prev') go(ply - 1);
    if (a === 'next') go(ply + 1);
    if (a === 'last') go(n);
    if (a === 'flip') { board.setOrientation(board.orientation === 'w' ? 'b' : 'w'); paintPlayers(); paintEval(); }
    if (a === 'best') { showBest = !showBest; retry = null; paint(); if (showBest) coachSay(`The best move here was <b>${esc(sanOf(fenAt(ply - 1), evals[ply - 1].move)?.san || '')}</b>.`); }
    if (a === 'retry') startRetry();
    if (a === 'retry-again') startRetry();
    if (a === 'answer') { const i = retry?.i ?? ply - 1; retry = null; showBest = true; paint(); coachSay(`The move was <b>${esc(sanOf(replay[i].fenBefore, evals[i].move)?.san || '')}</b>.`); }
    if (a === 'nextbad') { const p = nextBad(); if (p) go(p); }
  });
  $('.rv-graph').addEventListener('click', e => {
    const r = e.currentTarget.getBoundingClientRect();
    go(Math.round(((e.clientX - r.left) / r.width) * n));
  });
  const keys = e => {
    if (e.target.closest('input, textarea')) return;
    const map = { ArrowLeft: () => go(ply - 1), ArrowRight: () => go(ply + 1), ArrowUp: () => go(0), ArrowDown: () => go(n), f: () => $('[data-act=flip]').click() };
    if (map[e.key]) { e.preventDefault(); map[e.key](); }
  };
  document.addEventListener('keydown', keys);
  cleanups.push(() => document.removeEventListener('keydown', keys));

  // ---------- analysis ----------
  paintPlayers();
  paint(false);
  (async () => {
    // The full Lichess opening list; without it the short built-in list still names the opening.
    await fetch('data/openings.json').then(r => r.json()).then(rows => { useOpenings(rows); op = opening(game.moves); }).catch(() => {});
    const key = `rv2:${game.moves.join('')}`; // rv2: Stockfish results with a second-best move
    let cached = null;
    try { cached = JSON.parse(localStorage.getItem(key)); } catch { /* ignore */ }
    if (cached?.length === n + 1) evals = cached;
    else {
      const out = [];
      // About 30 seconds for a whole game, at most 1 second a position; most positions finish sooner at depth 18.
      const timeMs = Math.max(250, Math.min(1000, 30000 / (n + 1)));
      for (let p = 0; p <= n; p++) {
        const a = await engine.ask({ analyze: true, fen: START, moves: game.moves.slice(0, p), timeMs });
        if (!a) return; // page closed
        out.push({ move: a.move, score: a.score, mate: a.mate, second: a.second && { move: a.second.move, score: a.second.score, mate: a.second.mate } });
        const pct = Math.round(((p + 1) / (n + 1)) * 100);
        $('.rv-bar i').style.width = `${pct}%`;
        $('.rv-progress b').textContent = `${pct}%`;
      }
      evals = out;
      try { saveCache(key, evals); } catch { /* storage full: fine */ }
    }
    results = classify(replay.map(m => ({ uci: m.uci, color: m.color, to: m.to, fenAfter: m.fenAfter, capturedValue: VALUE[m.captured] || 0 })), evals, game.moves);
    sums = { w: summary(results, 'w'), b: summary(results, 'b') };
    $('.rv-progress').hidden = true;
    $('.rv-opening').textContent = op ? op.name : '';
    ply = 0;
    paintSummary(); paintGraph(); paintPlayers();
    paint(false);
    sound.play('notify');
  })().catch(e => { console.error(e); toast('The review could not finish.'); });
}

function saveCache(key, evals) {
  const idx = JSON.parse(localStorage.getItem('rv:index') || '[]').filter(k => k !== key);
  idx.push(key);
  while (idx.length > 12) localStorage.removeItem(idx.shift());
  localStorage.setItem(key, JSON.stringify(evals));
  localStorage.setItem('rv:index', JSON.stringify(idx));
}

function buildMoves(uciList) {
  const c = new Chess();
  return uciList.map(uci => {
    const fenBefore = c.fen();
    const m = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    return {
      uci, san: m.san, color: m.color, from: m.from, to: m.to, piece: m.piece, captured: m.captured,
      castle: m.flags.includes('k') || m.flags.includes('q'), fenBefore, fenAfter: c.fen(), check: c.inCheck() ? kingSq(c) : null,
    };
  });
}

function kingSq(c) {
  for (const row of c.board()) for (const s of row) if (s && s.type === 'k' && s.color === c.turn()) return s.square;
  return null;
}

function sanOf(fen, uci) {
  if (!uci) return null;
  try { const m = new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }); return { san: m.san, captured: m.captured }; } catch { return null; }
}
