// Puzzle practice (#/puzzle/practice): unlimited puzzles at your level with a puzzle rating, themes and missed puzzles.
// Puzzle Rush (#/puzzle/rush): as many as you can in 3 minutes, 3 mistakes and you're out, with a school top 10.
// Puzzles are in data/practice/<band>.json (see tools/puzzles/README.md).
import { esc, avatar, toast, confetti } from './ui.js';
import { sound } from './sound.js';
import { PuzzleBoard } from './puzzleboard.js';
import { puzzleTabs, THEMES } from './puzzlepage.js';
import { BANDS, bandFor, puzzleRatingAfter, pickPuzzle, RUSH_SECONDS, RUSH_LIVES, rushRating } from './puzzle.js';

const bands = new Map();
const loadBand = b => {
  if (!bands.has(b)) bands.set(b, fetch(`data/practice/${b}.json`).then(r => (r.ok ? r.json() : [])).catch(() => { bands.delete(b); return []; }));
  return bands.get(b);
};
const store = (k, fallback) => { try { return JSON.parse(localStorage.getItem(k)) ?? fallback; } catch { return fallback; } };
const keep = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full: fine */ } };

// A puzzle near `rating`: your band first, then the bands either side if it has nothing left.
async function nextPuzzle(rating, opts) {
  const b = bandFor(rating), i = BANDS.indexOf(b);
  for (const group of [[b], [BANDS[i - 1], BANDS[i + 1]], BANDS]) {
    const lists = await Promise.all(group.filter(x => x != null).map(loadBand));
    const p = pickPuzzle(lists.flat(), rating, opts);
    if (p) return p;
  }
  return null;
}

const page = (on, side) => `
  <section class="pz">
    <div class="pz-board-col"><div class="pz-board"></div></div>
    <aside class="card pz-side">${puzzleTabs(on)}${side}</aside>
  </section>`;

// ---------- practice ----------

export function practiceView(view, { online, cleanups }) {
  const signedIn = !!online?.me?.profile;
  const training = () => ({ rating: 800, played: 0, solved: 0, ...(signedIn ? online.me.profile.ptrain : store('ptrain', null)) });
  const seen = new Set(store('ptrain-seen', []));
  let missed = store('ptrain-missed', []); // [{ id, rating, band }] newest first, kept on this device
  let theme = sessionStorage.getItem('ptrain-theme') || '';
  let p = null, counted = false, retrying = false;

  view.innerHTML = page('practice', `
    <header class="pz-head"><h1>Puzzle practice</h1><p class="muted">Puzzles at your level. Solve them first try, with no hints, to raise your puzzle rating.</p></header>
    <div class="pt-rating"></div>
    <label class="field-label" for="pt-theme">Theme</label>
    <select id="pt-theme" class="pt-theme"><option value="">All themes</option>${Object.entries(THEMES).map(([k, v]) => `<option value="${k}" ${k === theme ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>
    <div class="pz-status"></div>
    <div class="pz-actions"></div>
    <div class="pt-missed"></div>`);
  const $ = s => view.querySelector(s);
  const status = (html, cls = '') => { $('.pz-status').className = `pz-status ${cls}`; $('.pz-status').innerHTML = html; };
  const pb = new PuzzleBoard($('.pz-board'), { status, onSolved: r => finish(!r.mistakes && !r.hints), onWrong: () => count(false) });
  cleanups.push(() => pb.destroy());

  const paintRating = (change = null) => {
    const t = training();
    $('.pt-rating').innerHTML = `<div class="pz-stat"><b>${t.rating}</b><span>puzzle rating${change ? ` <i class="${change > 0 ? 'up' : 'down'}">${change > 0 ? '+' : ''}${change}</i>` : ''}</span></div><div class="pz-stat"><b>${t.solved}</b><span>solved</span></div><div class="pz-stat"><b>${t.played}</b><span>tried</span></div>`;
  };
  const paintMissed = () => {
    $('.pt-missed').innerHTML = missed.length ? `<h2>Missed puzzles</h2><div class="pt-chips">${missed.slice(0, 12).map(m => `<button class="chip" data-retry="${m.id}" data-band="${m.band}">${m.rating}</button>`).join('')}</div>` : '';
  };
  const actions = () => {
    $('.pz-actions').innerHTML = pb.locked
      ? '<button class="btn btn-primary" data-act="next">Next puzzle</button>'
      : `<button class="btn" data-act="hint">${pb.hints ? 'Show the move' : 'Hint'}</button><button class="btn btn-ghost" data-act="giveup">Show the solution</button>`;
  };

  // Each puzzle counts once, on the first slip or a clean solve. Retries of missed puzzles don't count.
  async function count(won) {
    if (counted || retrying) return;
    counted = true;
    const t = training();
    const rating = puzzleRatingAfter(t.rating, t.played, p.rating, won);
    const next = { rating, played: t.played + 1, solved: t.solved + (won ? 1 : 0) };
    seen.add(p.id); keep('ptrain-seen', [...seen].slice(-800));
    if (!won && !missed.some(m => m.id === p.id)) { missed.unshift({ id: p.id, rating: p.rating, band: bandFor(p.rating) }); missed = missed.slice(0, 30); keep('ptrain-missed', missed); paintMissed(); }
    if (signedIn) { try { await online.savePuzzleTraining(next); } catch (e) { console.error(e); toast('Couldn’t save your puzzle rating. Check your connection.'); } }
    else keep('ptrain', next);
    paintRating(rating - t.rating);
  }

  function finish(clean) {
    if (clean) count(true);
    if (retrying) { missed = missed.filter(m => m.id !== p.id); keep('ptrain-missed', missed); paintMissed(); }
    status(clean ? '<b>Solved it!</b> First try.' : '<b>Solved!</b> It didn’t count toward your rating this time, but you got there.', 'good');
    sound.play('win');
    if (clean) confetti($('.pz-board-col'));
    actions();
  }

  async function load(puzzle = null) {
    retrying = !!puzzle; counted = false;
    status('Loading a puzzle…');
    p = puzzle || await nextPuzzle(training().rating, { theme: theme || null, seen });
    if (!view.isConnected) return;
    if (!p) { status(`<b>No puzzles left${theme ? ' for this theme' : ''}.</b> Try another theme.`, 'hint'); return; }
    pb.load(p);
    if (retrying) status(`<b>Retry.</b> ${pb.me === 'w' ? 'White' : 'Black'} to move. This one won’t change your rating.`, `turn-${pb.me}`);
    actions();
  }

  view.querySelector('.pz-side').addEventListener('click', async e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.retry) { const list = await loadBand(+b.dataset.band); const q = list.find(x => x.id === b.dataset.retry); if (q) load(q); return; }
    const a = b.dataset.act;
    if (a === 'next') load();
    if (a === 'hint' && pb.hint()) { count(false); actions(); }
    if (a === 'giveup') { count(false); pb.solution(() => { status('<b>That’s the solution.</b> Try the next one.', 'hint'); actions(); }); actions(); }
  });
  $('.pt-theme').onchange = e => { theme = e.target.value; sessionStorage.setItem('ptrain-theme', theme); load(); };

  paintRating(); paintMissed(); load();
}

// ---------- Puzzle Rush ----------

export function rushView(view, { online, cleanups }) {
  const signedIn = !!online?.me?.profile;
  let best = store('rush-best', 0), score = 0, lives = RUSH_LIVES, ends = 0, tick = null, running = false;
  const seen = new Set();

  view.innerHTML = page('rush', `
    <header class="pz-head"><h1>Puzzle Rush</h1><p class="muted">Solve as many puzzles as you can in ${RUSH_SECONDS / 60} minutes. They get harder as you go. ${RUSH_LIVES} mistakes and you’re out.</p></header>
    <div class="rush-hud"><div class="pz-stat"><b class="rush-score">0</b><span>solved</span></div><div class="pz-stat"><b class="rush-time">${RUSH_SECONDS / 60}:00</b><span>left</span></div><div class="pz-stat"><b class="rush-lives">${'❤️'.repeat(RUSH_LIVES)}</b><span>lives</span></div></div>
    <div class="pz-status"></div>
    <div class="pz-actions"><button class="btn btn-primary btn-lg" data-act="start">Start</button></div>
    <div class="rush-best"></div>
    <div class="rush-top"></div>`);
  const $ = s => view.querySelector(s);
  const status = (html, cls = '') => { $('.pz-status').className = `pz-status ${cls}`; $('.pz-status').innerHTML = html; };
  const pb = new PuzzleBoard($('.pz-board'), { status, retry: false, onSolved: () => { score++; hud(); cheer(); pb.later(next, 600); }, onWrong: () => { lives--; hud(); if (lives <= 0) end(); else { status(`<b>Missed!</b> ${lives} ${lives === 1 ? 'life' : 'lives'} left.`, 'bad'); pb.later(next, 900); } } });
  const stop = () => { clearInterval(tick); tick = null; };
  // A quick reward between puzzles: chime, green flash on the board and the score pops (the clock keeps running).
  const replay = (el, cls) => { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); };
  const cheer = () => {
    status(`<b>Correct!</b> +1 · ${score} solved`, 'good');
    sound.play('correct');
    replay($('.pz-board-col'), 'rush-flash');
    replay($('.rush-score').closest('.pz-stat'), 'rush-pop');
  };
  cleanups.push(() => { stop(); pb.destroy(); });
  const paintBest = () => { $('.rush-best').innerHTML = `<p class="muted">Your best: <b>${best}</b></p>`; };
  const hud = () => {
    $('.rush-score').textContent = score;
    $('.rush-lives').textContent = '❤️'.repeat(Math.max(0, lives)) + '🖤'.repeat(RUSH_LIVES - Math.max(0, lives));
    const left = Math.max(0, Math.ceil((ends - Date.now()) / 1000));
    $('.rush-time').textContent = running ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : `${RUSH_SECONDS / 60}:00`;
  };

  async function next() {
    if (!running) return;
    const p = await nextPuzzle(rushRating(score), { seen });
    if (!running || !view.isConnected) return;
    if (!p) { end(); return; }
    seen.add(p.id);
    pb.load(p);
    loadBand(bandFor(rushRating(score + 4))); // fetch the next band before it's needed
  }

  async function start() {
    score = 0; lives = RUSH_LIVES; seen.clear(); running = true;
    ends = Date.now() + RUSH_SECONDS * 1000;
    $('.pz-actions').innerHTML = '';
    status('Get ready…');
    await loadBand(bandFor(rushRating(0)));
    tick = setInterval(() => { hud(); if (Date.now() >= ends) end(); }, 250);
    hud(); next();
  }

  async function end() {
    if (!running) return;
    running = false; stop(); pb.locked = true; pb.timers.forEach(clearTimeout);
    const record = score > best;
    status(`<b>${lives <= 0 ? 'Out of lives!' : 'Time’s up!'}</b> You solved ${score} ${score === 1 ? 'puzzle' : 'puzzles'}.${record ? ' A new personal best!' : ''}`, record ? 'good' : 'hint');
    sound.play(record ? 'win' : 'notify');
    if (record) { best = score; keep('rush-best', best); confetti($('.pz-board-col')); paintBest(); }
    $('.pz-actions').innerHTML = '<button class="btn btn-primary" data-act="start">Play again</button>';
    if (record && signedIn) online.saveRush(Math.min(score, 60)).catch(e => console.error(e));
  }

  $('.pz-actions').onclick = e => { if (e.target.closest('[data-act="start"]')) start(); };
  status('Press Start when you’re ready.');
  paintBest();
  if (signedIn) {
    online.getOnce(`rush/${online.me.uid}/score`).then(s => { if (s > best) { best = s; keep('rush-best', best); paintBest(); } }).catch(() => {});
    cleanups.push(online.watchQuery('rush', 'score', 15, all => {
      const rows = online.notRetired(all).slice(0, 10);
      $('.rush-top').innerHTML = rows.length ? `<h2>School top 10</h2><ol class="rush-list">${rows.map(r => `<li><a class="person" href="#/profile/${r.id}">${avatar(r.name, 26, r.id)}<b>${esc(r.name)}</b></a><span>${r.score}</span></li>`).join('')}</ol>` : '<h2>School top 10</h2><p class="hint">No scores yet. Be the first!</p>';
    }, () => { $('.rush-top').innerHTML = ''; }));
  }
}
