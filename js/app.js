// App shell: routing, sign-in, home/lobby, leaderboard, profiles.
import { TIME_CONTROLS, CATEGORIES, tc, label, category, START_RATING, REASONS, plyCount } from './logic.js';
import { sound } from './sound.js';
import { esc, avatar, toast, icon, timeAgo, SITE, setAvatarSource, primeLook, setCustomTitles, setCustomFrames, titleTag, bannerBg, bannerStyle, gameHref, playedAs, fourResult } from './ui.js';
import { BOTS, BOT_TCS, BEATABLE, bot as botById } from './bots.js';
import { syncPrefs, stopSync } from './prefs.js';
import { GameView, canMateAfter, savedBotGame } from './game.js';
import { mountChat, clean } from './chat.js';
import { Board } from './board.js';
import { Chess } from 'https://cdn.jsdelivr.net/npm/chess.js@1.4.0/+esm';
import { achievements } from './achievements.js';
import { puzzleView, puzzleCard } from './puzzlepage.js';
import { random960 } from './chess960.js';
import { replay as replay4 } from './four.js';

let view = document.getElementById('view');
let online = null;      // ./online.js, loaded with Firebase
let fb = null;          // ./fb.js
let user = null;
let authReady = false;
let cleanups = [];
let stopSession = null;
let stopSeek = null;

const cleanup = () => { cleanups.forEach(f => f()); cleanups = []; };

// ---------- theme + sound toggles ----------

const root = document.documentElement;
function setTheme(t) {
  root.dataset.theme = t;
  localStorage.setItem('theme', t);
  document.querySelector('meta[name=theme-color]').content = t === 'dark' ? '#151a16' : '#eef2ec';
}
setTheme(localStorage.getItem('theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
document.getElementById('theme-btn').onclick = () => setTheme(root.dataset.theme === 'dark' ? 'light' : 'dark');
const soundBtn = document.getElementById('sound-btn');
const paintSound = () => { soundBtn.classList.toggle('off', !sound.on); soundBtn.setAttribute('aria-pressed', String(sound.on)); soundBtn.title = sound.on ? 'Sound on' : 'Sound off'; };
soundBtn.onclick = () => { sound.toggle(); paintSound(); if (sound.on) sound.play('move'); };
paintSound();
const showReport = () => {
  if (!online || !user) return;
  freshImport('./report.js').then(m => m.openReport({ online })).catch(e => { console.error(e); toast('Could not open feedback form.'); });
};
document.getElementById('feedback-btn').onclick = showReport;
document.getElementById('signout-btn').onclick = async () => { const s = stopSession; stopSession = null; await s?.(); fb.signOut(fb.auth); location.hash = '#/'; };

// ---------- boot ----------

async function boot() {
  navigator.serviceWorker?.register('sw.js').catch(e => console.error(e));
  try {
    fb = await import('./fb.js');
    online = await import('./online.js');
    online.setCanMate(canMateAfter);
    // Bosses an admin has hidden. Checked one boss at a time (signed out too): only admins may read the whole list.
    for (const b of BOTS.filter(x => x.boss)) online.watch(`hiddenBots/${b.id}`, v => { hiddenBots = { ...hiddenBots, [b.id]: v === true }; onHiddenBots?.(); }, () => {});
    setAvatarSource({ look: uid => online.getOnce(`users/${uid}/look`), photo: uid => online.getOnce(`photos/${uid}`) });
  } catch (e) {
    console.error(e);
    toast('Could not reach the game server. Pass and play still works.', { timeout: 6000 });
    authReady = true;
    route();
    return;
  }
  fb.onAuthStateChanged(fb.auth, async u => {
    stopSession?.();
    stopSession = null;
    stopSync();
    user = u;
    authReady = true;
    document.body.classList.toggle('signed-in', !!u);
    if (u) {
      let first = true;
      try {
        stopSession = await online.startSession(u, p => {
          if (p) primeLook(online.me.uid, p.look);
          paintUser(p);
          checkNewBadges(p);
          if (first && p) syncPrefs(p.prefs, online.savePrefs);
          if (first) { first = false; route(); }
        });
      } catch (e) {
        console.error(e);
        toast('Signed in, but the database is not reachable. Is the Realtime Database created?', { timeout: 8000 });
        route();
      }
      listenChallenges();
      listenLobbyInvites();
      listenTitles();
      listenTournaments();
      listenFriendRequests();
      listenMessages();
      listenMyTurns();
      document.body.classList.toggle('is-admin', !!online.me.admin);
      watchBan();
    } else route();
  });
}

let lastUserChip = '';
function paintUser(p) {
  const chip = document.getElementById('user-chip');
  if (!p) { lastUserChip = ''; chip.innerHTML = ''; return; }
  // Show your best rating (the first category wins a tie).
  const best = CATEGORIES.reduce((a, c) => ((p.ratings?.[c] ?? START_RATING) > (p.ratings?.[a] ?? START_RATING) ? c : a), CATEGORIES[0]);
  const rating = p.ratings?.[best] ?? START_RATING;
  const key = `${online.me.uid}|${p.name}|${rating}|${best}`;
  if (key === lastUserChip) return;
  lastUserChip = key;
  chip.innerHTML = `${avatar(p.name, 32, online.me.uid)}<div><b>${esc(p.name)}</b><span>${rating} ${best}</span></div>`;
  chip.href = `#/profile/${encodeURIComponent(p.name)}`;
}

// The site version this tab started with: GitHub Pages stamps every file with the deploy time.
const siteVersion = () => fetch(new URL('app.js', import.meta.url), { method: 'HEAD', cache: 'no-cache' }).then(r => r.headers.get('last-modified')).catch(() => null);
const bootVersion = siteVersion();

// Imports a page's code, but if the site was updated since this tab opened, reloads instead:
// new page code on top of the old code already running here could break the page.
async function freshImport(path) {
  const [then, now] = await Promise.all([bootVersion, siteVersion()]);
  const last = +sessionStorage.getItem('reloaded-for-update') || 0;
  if (then && now && then !== now && Date.now() - last > 60000) {
    sessionStorage.setItem('reloaded-for-update', Date.now());
    location.reload();
    return new Promise(() => {}); // the page is reloading
  }
  return import(path);
}

// Loads a page module on demand so startup doesn't download unused pages.
function lazyView(path, run) {
  const target = view;
  const pageCleanups = cleanups;
  target.innerHTML = '<div class="loading-page"><div class="spinner"></div></div>';
  freshImport(path).then(m => {
    if (!target.isConnected) return;
    run(m, target, pageCleanups);
  }).catch(e => {
    console.error(e);
    if (target.isConnected) target.innerHTML = '<div class="empty"><h3>Could not load this page</h3><p class="muted">Check your connection and try again.</p><a class="btn btn-primary" href="#/">Back to play</a></div>';
  });
}

// ---------- routing ----------

const routes = [
  [/^#\/local\/([^?]+)/, m => localGame(decodeURIComponent(m[1]))],
  [/^#\/review\/g\/([\w-]+)/, m => needAuth(() => reviewOnline(m[1]))],
  [/^#\/review\/local/, () => reviewLocal()],
  [/^#\/puzzle\/practice/, () => lazyView('./puzzletrain.js', (m, v, c) => m.practiceView(v, { online: user ? online : null, cleanups: c }))],
  [/^#\/puzzle\/rush/, () => lazyView('./puzzletrain.js', (m, v, c) => m.rushView(v, { online: user ? online : null, cleanups: c }))],
  [/^#\/puzzle/, () => puzzleView(view, { online: user ? online : null, cleanups })],
  [/^#\/learn\/?(.*)/, m => lazyView('./learn.js', (mod, v, c) => mod.learnView(v, m[1], { cleanups: c, online: user ? online : null }))],
  [/^#\/bots/, () => botsView()],
  [/^#\/bot\/(\w+)/, m => botGame(m[1])],
  [/^#\/customize/, () => needAuth(() => lazyView('./customize.js', (m, v, c) => m.customizeView(v, { online, cleanups: c })))],
  [/^#\/tournaments\/new/, () => needAuth(() => lazyView('./tournaments.js', (m, v, c) => m.createTournamentView(v, { online, cleanups: c, nav })))],
  [/^#\/tournaments/, () => needAuth(() => lazyView('./tournaments.js', (m, v, c) => m.tournamentsView(v, { online, cleanups: c, nav })))],
  [/^#\/t\/([\w-]+)/, m => needAuth(() => lazyView('./tournaments.js', (mod, v, c) => mod.tournamentView(v, m[1], { online, cleanups: c, nav })))],
  [/^#\/game\/([\w-]+)/, m => needAuth(() => gameView(m[1]))],
  [/^#\/games\/?([\w-]*)/, m => needAuth(() => lazyView('./archive.js', (mod, v, c) => mod.archiveView(v, m[1], { online, cleanups: c })))],
  [/^#\/admin/, () => needAuth(() => lazyView('./admin.js', (m, v, c) => m.adminView(v, { online, cleanups: c, nav })))],
  [/^#\/friends/, () => needAuth(() => lazyView('./friends.js', (m, v, c) => m.friendsView(v, { online, cleanups: c, challenge: t => challengeDialog(localStorage.getItem('tc') || '10+0', t) })))],
  [/^#\/messages\/?([\w-]*)/, m => needAuth(() => lazyView('./messages.js', (mod, v, c) => mod.messagesView(v, m[1], { online, cleanups: c, nav })))],
  [/^#\/modes/, () => lazyView('./modes.js', (m, v) => m.modesView(v))],
  [/^#\/960/, () => lazyView('./lobby.js', (m, v) => m.hubView(v, '960', { online: user ? online : null, nav }))],
  [/^#\/four\/local/, () => lazyView('./fourgame.js', (m, v, c) => fourGame(m, v, c, null))],
  [/^#\/four\/g\/([\w-]+)/, m => needAuth(() => lazyView('./fourgame.js', (mod, v, c) => fourGame(mod, v, c, m[1])))],
  [/^#\/four/, () => lazyView('./lobby.js', (m, v) => m.hubView(v, 'four', { online: user ? online : null, nav }))],
  [/^#\/lobby\/([\w-]+)/, m => needAuth(() => lazyView('./lobby.js', (mod, v, c) => mod.lobbyView(v, m[1], { online, cleanups: c, nav })))],
  [/^#\/leaderboard/, () => needAuth(leaderboard)],
  [/^#\/profile\/?([\w-]*)/, m => needAuth(() => profileByIdOrName(m[1]))],
  [/^#\/(play)?(\?.*)?$/, () => (user ? home() : authView())],
];

// Phone menu: More opens the rest of the pages; any page change, outside tap or Escape closes it.
const navEl = document.querySelector('.nav'), moreBtn = navEl.querySelector('.nav-more-btn');
function setNavMore(open) { navEl.classList.toggle('open', open); moreBtn.setAttribute('aria-expanded', String(open)); }
moreBtn.addEventListener('click', () => setNavMore(!navEl.classList.contains('open')));
navEl.querySelector('.nav-more').addEventListener('click', e => { if (e.target.closest('a, #feedback-btn')) setNavMore(false); });
document.addEventListener('pointerdown', e => { if (navEl.classList.contains('open') && !navEl.contains(e.target)) setNavMore(false); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') setNavMore(false); });

function route() {
  if (!authReady) return;
  cleanup();
  // A fresh page area each time, so click listeners a page left on it can't fire on the next page.
  const fresh = view.cloneNode(false);
  delete fresh.dataset.hover;
  view.replaceWith(fresh);
  view = fresh;
  if (user && online?.me.banned) { bannedView(); return; }
  if (user && online?.isRetired(online.me.uid)) { retiredView(); return; }
  stopSeek?.(); stopSeek = null;
  const h = location.hash || '#/';
  document.querySelectorAll('.nav a[data-route]').forEach(a => a.classList.toggle('active', h.startsWith(a.dataset.route) && (a.dataset.route !== '#/' || h === '#/' || h.startsWith('#/play'))));
  setNavMore(false);
  for (const [re, fn] of routes) {
    const m = h.match(re);
    if (m) { fn(m); window.scrollTo(0, 0); return; }
  }
  location.hash = '#/';
}
window.addEventListener('hashchange', route);
const nav = h => { if (location.hash === h) route(); else location.hash = h; };

function needAuth(fn) {
  if (user && online?.me.profile) return fn();
  if (user) return; // profile still loading; route() runs again once it arrives
  authView();
}

// ---------- sign in / sign up ----------

function authView() {
  document.body.classList.add('auth-mode');
  cleanups.push(() => document.body.classList.remove('auth-mode'));
  view.innerHTML = `
  <section class="auth">
    <div class="auth-hero">
      <div class="brand-lg">${knightLogo()}<span>${SITE}</span></div>
      <h1>Play chess with anyone at TGS.</h1>
      <div class="demo-board" aria-hidden="true"></div>
    </div>
    <div class="auth-card card">
      <div class="tabs" role="tablist">
        <button role="tab" class="tab active" data-mode="in" aria-selected="true">Sign in</button>
        <button role="tab" class="tab" data-mode="up" aria-selected="false">Create account</button>
      </div>
      <form class="auth-form" novalidate>
        <label>Username<input name="name" autocomplete="username" required maxlength="16" spellcheck="false" autocapitalize="off" placeholder="e.g. knight_rider"></label>
        <p class="field-hint" hidden>3 to 16 letters, numbers or underscores. Everyone sees this name.</p>
        <label>Password<input name="pw" type="password" autocomplete="current-password" required placeholder="Your password"></label>
        <label class="confirm-pw" hidden>Confirm password<input name="pw2" type="password" autocomplete="new-password" placeholder="Type it again"></label>
        <p class="form-error" role="alert"></p>
        <button class="btn btn-primary btn-lg" type="submit">Sign in</button>
      </form>
      <div class="or"><span>or</span></div>
      <div class="auth-alt"><a class="btn" href="#/bots">${icon('bot')}Play the bots</a><a class="btn btn-ghost" href="#/local/10+0">Pass and play</a></div>
    </div>
  </section>`;
  let mode = 'in';
  const form = view.querySelector('form');
  const err = view.querySelector('.form-error');
  view.querySelectorAll('.tab').forEach(t => t.onclick = () => {
    mode = t.dataset.mode;
    view.querySelectorAll('.tab').forEach(x => { x.classList.toggle('active', x === t); x.setAttribute('aria-selected', String(x === t)); });
    form.querySelector('[type=submit]').textContent = mode === 'in' ? 'Sign in' : 'Create account';
    form.pw.autocomplete = mode === 'in' ? 'current-password' : 'new-password';
    form.pw.placeholder = mode === 'in' ? 'Your password' : 'Pick a password';
    view.querySelector('.field-hint').hidden = mode === 'in';
    view.querySelector('.confirm-pw').hidden = mode === 'in';
    form.pw2.value = '';
    err.textContent = '';
  });
  form.onsubmit = async e => {
    e.preventDefault();
    const name = form.name.value.trim(), pw = form.pw.value;
    if (!fb) { err.textContent = 'The game server is not reachable right now.'; return; }
    if (!fb.USERNAME_RE.test(name)) { err.textContent = 'Usernames are 3 to 16 letters, numbers or underscores.'; return; }
    if (!pw) { err.textContent = 'Type a password.'; return; }
    if (mode === 'up' && pw !== form.pw2.value) { err.textContent = form.pw2.value ? 'The passwords don’t match.' : 'Type your password again to confirm it.'; form.pw2.focus(); return; }
    const btn = form.querySelector('[type=submit]');
    btn.disabled = true; btn.classList.add('loading'); err.textContent = '';
    try {
      if (mode === 'in') await fb.signIn(name, pw);
      else await fb.signUp(name, pw);
    } catch (ex) {
      err.textContent = fb.authMessage(ex);
      btn.disabled = false; btn.classList.remove('loading');
    }
  };
  demoBoard(view.querySelector('.demo-board'));
}

// Morphy's Opera Game (1858) plays on a loop beside the sign-in form.
const OPERA = 'e4 e5 Nf3 d6 d4 Bg4 dxe5 Bxf3 Qxf3 dxe5 Bc4 Nf6 Qb3 Qe7 Nc3 c6 Bg5 b5 Nxb5 cxb5 Bxb5+ Nbd7 O-O-O Rd8 Rxd7 Rxd7 Rd1 Qe6 Bxd7+ Nxd7 Qb8+ Nxb8 Rd8#'.split(' ');
function demoBoard(el) {
  const b = new Board(el, { movable: () => null, dests: () => ({ moves: [] }), onMove() {} });
  let c = new Chess(), i = 0;
  b.setPosition(c.fen(), { animate: false });
  const step = () => {
    if (i >= OPERA.length) { c = new Chess(); i = 0; b.setPosition(c.fen()); return; }
    const m = c.move(OPERA[i++]);
    b.setPosition(c.fen(), { lastMove: [m.from, m.to], check: c.inCheck() ? findKing(c) : null });
  };
  const t = setInterval(step, 1400);
  cleanups.push(() => clearInterval(t));
}
const findKing = c => c.board().flat().find(s => s && s.type === 'k' && s.color === c.turn())?.square;

// ---------- home / lobby ----------

const cap = s => s[0].toUpperCase() + s.slice(1);

const GROUPS = [
  ['bullet', 'Bullet'], ['blitz', 'Blitz'], ['rapid', 'Rapid'], ['daily', 'Daily'],
];

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

// The admin's banner at the top of the play page. Admins can post, edit or take it down right there.
function announcement(box) {
  let text = '', editing = false;
  const paint = () => {
    const admin = online.me.admin;
    box.hidden = !text && !admin;
    box.classList.toggle('is-empty', !text && !editing);
    if (editing) {
      box.innerHTML = `<form class="ann-form">
        <textarea maxlength="300" rows="2" aria-label="Announcement for every player" placeholder="Lunch tournament today! Join before lunch starts." required>${esc(text)}</textarea>
        <div class="ann-btns"><button class="btn btn-primary btn-sm">${text ? 'Save' : 'Post'}</button><button class="btn btn-sm" type="button" data-ann="cancel">Cancel</button>${text ? '<button class="btn btn-sm" type="button" data-ann="remove">Take down</button>' : ''}</div>
      </form>`;
      const ta = box.querySelector('textarea');
      ta.focus();
      box.querySelector('form').onsubmit = e => { e.preventDefault(); save(ta.value.trim()); };
    } else if (text) {
      box.innerHTML = `<span class="ann-ic">${icon('megaphone')}</span><p>${esc(text)}</p>${admin ? '<button class="btn btn-sm btn-ghost" type="button" data-ann="edit">Edit</button>' : ''}`;
    } else box.innerHTML = `<button class="link" type="button" data-ann="edit">${icon('megaphone')}Post an announcement for every player</button>`;
  };
  const save = async t => {
    try { await online.setAnnouncement(t); editing = false; toast(t ? 'Announcement posted.' : 'Announcement taken down.'); }
    catch (e) { console.error(e); toast('Could not save the announcement.'); }
    paint();
  };
  box.onclick = e => {
    const a = e.target.closest('[data-ann]')?.dataset.ann;
    if (a === 'edit') { editing = true; paint(); }
    if (a === 'cancel') { editing = false; paint(); }
    if (a === 'remove') save('');
  };
  cleanups.push(online.watch('announcement', v => { text = v?.text || ''; if (!editing) paint(); }, () => {}));
}

function home() {
  const p = online.me.profile;
  let selected = localStorage.getItem('tc') || '10+0';
  let showMore = false;
  const streak = p.stats?.streak || 0;
  view.innerHTML = `
  <section class="home">
    <div class="home-main">
      <div class="card announce" role="status" hidden></div>
      <header class="hello">
        <div class="hello-text">
          <p class="kicker">${greeting()}</p>
          <h1>${esc(p.name)}<span class="hello-dot">.</span></h1>
          <p class="hello-sub">${p.stats?.played ? `<b>${p.stats.wins}</b> ${p.stats.wins === 1 ? 'win' : 'wins'} from <b>${p.stats.played}</b> ${p.stats.played === 1 ? 'game' : 'games'}. ${streak >= 2 ? 'You’re on a roll.' : 'Up for another?'}` : 'Pick a time control and play your first game.'}</p>
        </div>
        ${streak >= 2 ? `<div class="streak" title="Win streak">${icon('flame')}<b>${streak}</b><span>in a row</span></div>` : ''}
      </header>
      <div class="ratings">
        ${CATEGORIES.map(c => `<a class="rating-chip rc-${c}" href="#/leaderboard?cat=${c}"><span class="rc-badge">${icon(c)}</span><span class="rc-text"><b>${p.ratings?.[c] ?? START_RATING}</b><span>${c}</span></span></a>`).join('')}
      </div>
      <div class="card play-card">
        <div class="play-actions">
          <div class="play-main">
            <div class="tc-drop">
              <button class="tc-select" type="button" aria-expanded="false" aria-haspopup="true" aria-label="Time control"></button>
              <div class="tc-pop" hidden>
                <div class="tc-picker"></div>
                <button class="more-btn" type="button" aria-expanded="false">More time controls</button>
              </div>
            </div>
            <button class="btn btn-primary btn-xl" data-act="seek"><span>Play</span><small class="tc-now"></small></button>
          </div>
          <label class="cz-toggle practice-toggle"><span><b>Practice match</b><small>No rating change, your win streak won’t be lost, and wins don’t count on the leaderboard</small></span><input type="checkbox" class="switch" name="practice" ${localStorage.getItem('practice') === '1' ? 'checked' : ''}></label>
          <div class="play-secondary">
            <button class="btn" data-act="friend">${svgUsers()}Challenge a friend</button>
            <button class="btn" data-act="bots">${icon('bot')}Play a bot</button>
            <button class="btn" data-act="local">${svgDevice()}Pass and play</button>
          </div>
          <p class="feedback-hint">Found a bug or have an idea? <button class="link" type="button" data-act="feedback">Send feedback</button></p>
        </div>
        <div class="seeking" hidden>
          <div class="seek-pulse">${knightLogo()}</div>
          <h3>Finding an opponent</h3>
          <p class="muted"><span class="seek-tc"></span> · <span class="seek-time">0:00</span></p>
          <button class="btn" data-act="cancel-seek">Cancel</button>
        </div>
      </div>
      <div class="card pz-card"></div>
      <div class="card list-card" id="my-games-card" hidden><h2>Your games</h2><ul class="games-list" id="my-games"></ul></div>
      <div class="card list-card"><h2>Latest results</h2><ul class="feed" id="feed"><li class="hint">Loading…</li></ul><a class="see-all" href="#/leaderboard">Leaderboard</a></div>
    </div>
    <aside class="home-side">
      <div class="card list-card"><h2>Online now <span class="count" id="online-count"></span></h2><ul class="people" id="online-list"><li class="hint">Loading…</li></ul></div>
      <div class="card list-card"><h2>Friends <span class="count" id="friend-count"></span></h2><ul class="people" id="friend-list"><li class="hint">Loading…</li></ul><a class="see-all" href="#/friends">Add friends</a></div>
      <div class="card list-card lobby-card"><h2>Lobby chat</h2><div id="lobby-chat"></div></div>
    </aside>
  </section>`;

  const picker = view.querySelector('.tc-picker');
  const paintPicker = () => {
    picker.innerHTML = GROUPS.map(([cat, name]) => {
      const items = TIME_CONTROLS.filter(t => category(t) === cat && (showMore || !t.more));
      return `<div class="tc-group"><div class="tc-label">${icon(cat)}${name}</div><div class="tc-row">${items.map(t => `<button class="tc ${t.id === selected ? 'on' : ''}" data-tc="${t.id}" aria-pressed="${t.id === selected}">${label(t)}</button>`).join('')}</div></div>`;
    }).join('');
    const cat = category(tc(selected));
    view.querySelector('.tc-now').textContent = `${label(tc(selected))} · ${cap(cat)}`;
    view.querySelector('.tc-select').innerHTML = `<span class="tc-sel-ic tc-c-${cat}">${icon(cat)}</span><span class="tc-sel-text"><small>Time control</small><b>${label(tc(selected))}</b><em>${cap(cat)}</em></span><svg class="tc-caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>`;
  };
  paintPicker();
  // The time controls open as a drop-down under the picker button, so Play stays near the top.
  const drop = view.querySelector('.tc-drop'), pop = view.querySelector('.tc-pop'), sel = view.querySelector('.tc-select');
  const openPop = open => { pop.hidden = !open; sel.setAttribute('aria-expanded', String(open)); drop.classList.toggle('open', open); };
  sel.onclick = () => openPop(pop.hidden);
  const outside = e => { if (!pop.hidden && !drop.contains(e.target)) openPop(false); };
  const onKey = e => { if (e.key === 'Escape' && !pop.hidden) { openPop(false); sel.focus(); } };
  document.addEventListener('pointerdown', outside);
  document.addEventListener('keydown', onKey);
  cleanups.push(() => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', onKey); });
  picker.onclick = e => {
    const b = e.target.closest('.tc');
    if (!b) return;
    selected = b.dataset.tc;
    localStorage.setItem('tc', selected);
    paintPicker();
    sound.play('premove');
    openPop(false);
    sel.focus();
  };
  const more = view.querySelector('.more-btn');
  more.onclick = () => { showMore = !showMore; more.setAttribute('aria-expanded', String(showMore)); more.textContent = showMore ? 'Fewer time controls' : 'More time controls'; paintPicker(); };

  const card = view.querySelector('.play-card');
  const practiceBox = view.querySelector('.play-card [name=practice]');
  practiceBox.onchange = () => localStorage.setItem('practice', practiceBox.checked ? '1' : '');
  const startSeek = async tcId => {
    selected = tcId; paintPicker();
    card.classList.add('is-seeking');
    view.querySelector('.seeking').hidden = false;
    view.querySelector('.seek-tc').textContent = `${label(tc(tcId))} ${category(tc(tcId))}${practiceBox.checked ? ' · Practice' : ''}`;
    const t0 = Date.now();
    const timer = setInterval(() => {
      const s = Math.floor((Date.now() - t0) / 1000);
      view.querySelector('.seek-time').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    }, 500);
    const done = () => { clearInterval(timer); card.classList.remove('is-seeking'); view.querySelector('.seeking').hidden = true; };
    cleanups.push(() => clearInterval(timer));
    try {
      stopSeek = await online.seek(tcId, gid => { done(); stopSeek = null; sound.play('start'); nav(`#/game/${gid}`); }, practiceBox.checked);
    } catch (e) {
      console.error(e); done(); toast('Could not start matchmaking. Check your connection.');
    }
    view.querySelector('[data-act=cancel-seek]').onclick = () => { stopSeek?.(); stopSeek = null; done(); };
  };

  view.querySelector('.play-actions').onclick = e => {
    const a = e.target.closest('[data-act]')?.dataset.act;
    if (a === 'seek') startSeek(selected);
    if (a === 'friend') challengeDialog(selected);
    if (a === 'local') nav(`#/local/${selected}`);
    if (a === 'bots') nav('#/bots');
    if (a === 'feedback') showReport();
  };

  const seekParam = new URLSearchParams(location.hash.split('?')[1]).get('seek');
  if (seekParam) { history.replaceState(null, '', '#/play'); startSeek(seekParam); }

  // Online players and friends share one status subscription.
  let friends = {}, status = {};
  const paintOnline = () => {
    const list = view.querySelector('#online-list');
    const rows = Object.entries(status).filter(([uid]) => uid !== online.me.uid).sort((a, b) => (b[1].rating || 0) - (a[1].rating || 0));
    view.querySelector('#online-count').textContent = rows.length + 1;
    list.innerHTML = rows.length
      ? rows.map(([uid, r]) => `<li>${avatar(r.name, 32, uid)}<a class="person" href="#/profile/${uid}"><b>${esc(r.name)}</b><span>${r.rating ?? START_RATING}${r.idle && !r.playing ? ' · AFK' : ''}</span></a>
          ${r.playing ? `<a class="btn btn-sm btn-ghost" href="#/game/${r.playing}"><span class="live-dot"></span>Watch</a>` : `<button class="btn btn-sm" data-challenge="${uid}" data-name="${esc(r.name)}">Challenge</button>`}</li>`).join('')
      : '<li class="hint">No one else is online right now. Send a friend a challenge link.</li>';
  };
  const paintFriends = () => {
    const rows = Object.entries(friends).sort(([a, x], [b, y]) => (!!status[b] - !!status[a]) || x.name.localeCompare(y.name));
    const on = rows.filter(([uid]) => status[uid]).length;
    view.querySelector('#friend-count').textContent = rows.length ? `${on} online` : '';
    view.querySelector('#friend-list').innerHTML = rows.length
      ? rows.slice(0, 8).map(([uid, f]) => {
        const st = status[uid];
        return `<li class="${st ? '' : 'offline'}">${avatar(f.name, 32, uid)}<a class="person" href="#/profile/${uid}"><b>${esc(f.name)}</b><span>${st?.playing ? 'Playing now' : st?.idle ? 'AFK' : st ? 'Online' : 'Offline'}</span></a>
          ${st?.playing ? `<a class="btn btn-sm btn-ghost" href="#/game/${st.playing}"><span class="live-dot"></span>Watch</a>` : `<button class="btn btn-sm" data-challenge="${uid}" data-name="${esc(f.name)}">Challenge</button>`}</li>`;
      }).join('')
      : '<li class="hint">Add friends by username to challenge them in one click.</li>';
  };
  cleanups.push(online.watch(`friends/${online.me.uid}`, v => { friends = online.withoutRetired(v); paintFriends(); }));
  cleanups.push(online.watch('status', v => { status = v || {}; paintOnline(); paintFriends(); }));
  view.querySelector('#friend-list').onclick = e => {
    const b = e.target.closest('[data-challenge]');
    if (b) challengeDialog(selected, { uid: b.dataset.challenge, name: b.dataset.name });
  };
  view.querySelector('#online-list').onclick = e => {
    const b = e.target.closest('[data-challenge]');
    if (b) challengeDialog(selected, { uid: b.dataset.challenge, name: b.dataset.name });
  };

  // My active games (reuses the session-wide userGames subscription from listenMyTurns).
  const paintGames = () => {
    const active = Object.entries(myActiveGames).sort((a, b) => (myTurns.get(b[0]) ? 1 : 0) - (myTurns.get(a[0]) ? 1 : 0) || b[1].at - a[1].at);
    view.querySelector('#my-games-card').hidden = !active.length;
    const turnOf = gid => (myTurns.get(gid) ? '<em class="turn-mine">Your move</em>' : myTurns.has(gid) ? '<em class="turn-theirs">Their move</em>' : '<em>Open</em>');
    view.querySelector('#my-games').innerHTML = active
      .map(([gid, e]) => `<li><a href="${gameHref(gid, e)}">${avatar(e.oppName, 28, e.four ? { k: 'emoji', e: '♟', c: 'forest' } : e.opp)}<span><b>vs ${esc(e.oppName)}</b><small>${label(tc(e.tc))} · you play ${playedAs(e)}</small></span>${turnOf(gid)}</a></li>`).join('');
  };
  paintGames();
  window.addEventListener('myturns', paintGames);
  cleanups.push(() => window.removeEventListener('myturns', paintGames));

  announcement(view.querySelector('.announce'));
  puzzleCard(view.querySelector('.pz-card'), { online });
  feed(view.querySelector('#feed'), 8);
  const lobby = mountChat(view.querySelector('#lobby-chat'), { room: 'lobby', online, canSend: true });
  cleanups.push(() => lobby.destroy());
}

function feed(el, n) {
  cleanups.push(online.watchQuery('games', 'endedAt', n * 2, rows => {
    const done = rows.filter(g => g.status === 'over' && g.reason !== 'abort').slice(0, n);
    el.innerHTML = done.length ? done.map(resultLine).join('') : '<li class="hint">No finished games yet. Be the first.</li>';
  }));
}

function resultLine(g) {
  const t = tc(g.tc);
  const draw = g.result === '1/2-1/2';
  const [w, l] = g.result === '0-1' ? [[g.bName, g.black], [g.wName, g.white]] : [[g.wName, g.white], [g.bName, g.black]];
  const link = ([n, uid]) => `<a href="#/profile/${uid}">${esc(n)}</a>`;
  const verb = draw ? (g.reason === 'stalemate' ? 'stalemated' : 'drew with') : 'beat';
  return `<li class="${draw ? 'draw' : ''}"><span class="feed-ic">${icon(category(t))}</span><span class="feed-txt">${link(w)} ${verb} ${link(l)}<small>${draw ? 'draw · ' : ''}${esc((REASON_SHORT[g.reason] || g.reason))} · ${label(t)} · ${timeAgo(g.endedAt)}</small></span><a class="feed-go" href="#/game/${g.id}" aria-label="Review game">›</a></li>`;
}

const REASON_SHORT = { checkmate: 'checkmate', resign: 'resigned', timeout: 'on time', stalemate: 'stalemate', agreement: 'agreed', repetition: 'repetition', insufficient: 'insufficient material', fifty: '50-move rule', timeoutvsinsufficient: 'time vs material' };

// ---------- challenge dialog ----------

function challengeDialog(tcId, target = null) {
  const dlg = document.getElementById('dialog');
  let color = 'random';
  dlg.innerHTML = `
    <form method="dialog" class="dlg">
      <h2>${target ? `Challenge ${esc(target.name)}` : 'Challenge a friend'}</h2>
      <p class="muted dlg-sub">${target ? 'They get a pop-up to accept.' : 'Type a username to send them a challenge, or leave it empty to get a link anyone can open.'}</p>
      ${target ? '' : `<label class="field-label" for="ch-name">Opponent <span class="opt">optional</span></label>
      <input id="ch-name" name="opp" list="ch-friends" maxlength="17" autocomplete="off" spellcheck="false" autocapitalize="off" placeholder="Username">
      <datalist id="ch-friends"></datalist>
      <div class="ch-friends"></div>
      <p class="form-error ch-err" role="alert"></p>`}
      <label class="field-label">Time control</label>
      <select name="tc">${GROUPS.map(([cat, name]) => `<optgroup label="${name}">${TIME_CONTROLS.filter(t => category(t) === cat).map(t => `<option value="${t.id}" ${t.id === tcId ? 'selected' : ''}>${label(t)}</option>`).join('')}</optgroup>`).join('')}</select>
      <label class="field-label">I play</label>
      <div class="color-pick" role="radiogroup">
        <button type="button" data-c="w" role="radio" aria-label="White"><i class="p-wK"></i></button>
        <button type="button" data-c="random" class="on" role="radio" aria-label="Random"><i class="half-king"></i></button>
        <button type="button" data-c="b" role="radio" aria-label="Black"><i class="p-bK"></i></button>
      </div>
      <label class="cz-toggle practice-toggle"><span><b>Practice match</b><small>No rating change, your win streak won’t be lost, and wins don’t count on the leaderboard</small></span><input type="checkbox" class="switch" name="practice" ${localStorage.getItem('practice') === '1' ? 'checked' : ''}></label>
      <div class="dlg-actions"><button class="btn" value="cancel">Cancel</button><button class="btn btn-primary" value="ok" data-go>${target ? 'Send challenge' : 'Create link'}</button></div>
    </form>`;
  const nameIn = dlg.querySelector('#ch-name');
  if (nameIn) {
    const goBtn = dlg.querySelector('[data-go]');
    const sync = () => { goBtn.textContent = nameIn.value.trim() ? 'Send challenge' : 'Create link'; dlg.querySelectorAll('.ch-friends button').forEach(b => b.classList.toggle('on', b.dataset.name.toLowerCase() === nameIn.value.trim().toLowerCase())); };
    nameIn.oninput = () => { dlg.querySelector('.ch-err').textContent = ''; sync(); };
    online.getOnce(`friends/${online.me.uid}`).then(fr => {
      const list = Object.entries(fr || {}).sort((a, b) => a[1].name.localeCompare(b[1].name));
      dlg.querySelector('#ch-friends').innerHTML = list.map(([, f]) => `<option value="${esc(f.name)}">`).join('');
      dlg.querySelector('.ch-friends').innerHTML = list.slice(0, 12).map(([uid, f]) => `<button type="button" class="ch-friend" data-name="${esc(f.name)}">${avatar(f.name, 22, uid)}${esc(f.name)}</button>`).join('');
    }).catch(() => {});
    dlg.querySelector('.ch-friends').onclick = e => {
      const b = e.target.closest('[data-name]');
      if (!b) return;
      nameIn.value = nameIn.value.trim().toLowerCase() === b.dataset.name.toLowerCase() ? '' : b.dataset.name;
      sync();
    };
  }
  dlg.querySelector('.color-pick').onclick = e => {
    const b = e.target.closest('[data-c]');
    if (!b) return;
    color = b.dataset.c;
    dlg.querySelectorAll('.color-pick button').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', String(x === b)); });
  };
  dlg.querySelector('[data-go]').onclick = async e => {
    e.preventDefault();
    const t = dlg.querySelector('select').value, practice = dlg.querySelector('[name=practice]').checked;
    e.target.disabled = true;
    try {
      let to = target;
      const typed = nameIn?.value.trim();
      if (!to && typed) {
        to = await online.findUser(typed);
        const err = !to ? `No player called "${typed}". Check the spelling.` : to.uid === online.me.uid ? 'You can’t challenge yourself.' : '';
        if (err) { dlg.querySelector('.ch-err').textContent = err; e.target.disabled = false; return; }
      }
      const gid = to ? await online.challenge(to.uid, t, color, practice) : await online.createOpenGame(t, color, null, practice);
      if (to && !target) toast(`Challenge sent to ${to.name}.`);
      dlg.close();
      nav(`#/game/${gid}`);
    } catch (ex) { console.error(ex); toast('Could not create the challenge.'); e.target.disabled = false; }
  };
  dlg.showModal();
}

// A rematch offer from someone you just played. On that game's page the Rematch button already pulses.
function rematchToast(from, c) {
  if (location.hash.startsWith(`#/game/${c.rematchOf}`)) return () => {};
  sound.play('notify');
  return toast(`${avatar(c.name, 36, from)}<div><b>${esc(c.name)}</b> wants a rematch<small>${label(tc(c.tc))} · ${category(tc(c.tc))}${c.practice ? ' · Practice' : ''}</small></div>`, {
    html: true, timeout: 0, cls: 'challenge',
    actions: [
      { label: 'No thanks', onClick: () => online.clearChallenge(from) },
      { label: 'Play again', primary: true, onClick: async () => {
        const g = await online.getOnce(`games/${c.rematchOf}`).catch(() => null);
        const next = g && (await online.rematch(c.rematchOf, g).catch(() => null));
        online.clearChallenge(from);
        if (next) nav(`#/game/${next}`); else toast('That rematch is no longer available.');
      } },
    ],
  });
}

function listenChallenges() {
  const shown = new Map();
  const unsub = online.watch(`challenges/${online.me.uid}`, all => {
    all = all || {};
    for (const [from, close] of shown) if (!all[from]) { close(); shown.delete(from); }
    for (const [from, c] of Object.entries(all)) {
      if (shown.has(from)) continue;
      if (Date.now() - (c.at || 0) > 10 * 60000) { online.clearChallenge(from); continue; }
      if (c.started) { online.clearChallenge(from); if (!location.hash.startsWith(`#/game/${c.started}`)) { toast(`${c.name} accepted your rematch!`); nav(`#/game/${c.started}`); } continue; }
      if (c.rematchOf) { shown.set(from, rematchToast(from, c)); continue; }
      sound.play('notify');
      shown.set(from, toast(`${avatar(c.name, 36, from)}<div><b>${esc(c.name)}</b> (${c.rating}) challenges you<small>${label(tc(c.tc))} · ${category(tc(c.tc))}${c.practice ? ' · Practice' : ''}</small></div>`, {
        html: true, timeout: 0, cls: 'challenge',
        actions: [
          { label: 'Decline', onClick: () => online.declineChallenge(from, c.gid) },
          { label: 'Accept', primary: true, onClick: async () => { await online.clearChallenge(from); if (await online.joinGame(c.gid)) nav(`#/game/${c.gid}`); else toast('That challenge is no longer open.'); } },
        ],
      }));
    }
  });
  const prev = stopSession;
  stopSession = () => { unsub(); prev?.(); shown.forEach(c => c()); };
}

// Admin-made titles and frames, so anyone wearing one shows it.
function listenTitles() {
  const stops = [online.watch('titles', setCustomTitles, () => {}), online.watch('customFrames', setCustomFrames, () => {})];
  const prev = stopSession;
  stopSession = () => { stops.forEach(f => f()); prev?.(); };
}

// An invite to a Chess960 or 4-player lobby.
function listenLobbyInvites() {
  const shown = new Map();
  const unsub = online.watch(`lobbyInvites/${online.me.uid}`, all => {
    all = all || {};
    for (const [lid, close] of shown) if (!all[lid]) { close(); shown.delete(lid); }
    for (const [lid, inv] of Object.entries(all)) {
      if (shown.has(lid)) continue;
      if (Date.now() - (inv.at || 0) > 30 * 60000 || location.hash.startsWith(`#/lobby/${lid}`)) { online.clearLobbyInvite(lid); continue; }
      sound.play('notify');
      shown.set(lid, toast(`${avatar(inv.name, 36, inv.from)}<div><b>${esc(inv.name)}</b> invites you to play<small>${inv.mode === 'four' ? '4-player chess' : 'Chess960'} · ${label(tc(inv.tc))}</small></div>`, {
        html: true, timeout: 0, cls: 'challenge',
        actions: [
          { label: 'Decline', onClick: () => online.clearLobbyInvite(lid) },
          { label: 'Join', primary: true, onClick: () => nav(`#/lobby/${lid}?join=1`) },
        ],
      }));
    }
  });
  const prev = stopSession;
  stopSession = () => { unsub(); prev?.(); shown.forEach(c => c()); };
}

// A match in one of your tournaments is ready: offer to go there.
function listenTournaments() {
  const shown = new Map();
  const unsub = online.watch(`tnotify/${online.me.uid}`, all => {
    all = all || {};
    for (const [tid, close] of shown) if (!all[tid]) { close(); shown.delete(tid); }
    for (const [tid, n] of Object.entries(all)) {
      if (shown.has(tid) || location.hash.startsWith(`#/t/${tid}`)) continue;
      if (Date.now() - (n.at || 0) > 30 * 60000) { online.clearNotify(tid); continue; }
      sound.play('notify');
      shown.set(tid, toast(`<span class="toast-ic">🏆</span><div><b>Your tournament match is ready</b><small>${esc(n.name)}</small></div>`, {
        html: true, timeout: 0, cls: 'challenge',
        actions: [
          { label: 'Later', onClick: () => online.clearNotify(tid) },
          { label: 'Go', primary: true, onClick: () => { online.clearNotify(tid); nav(`#/t/${tid}`); } },
        ],
      }));
    }
  });
  const prev = stopSession;
  stopSession = () => { unsub(); prev?.(); shown.forEach(c => c()); };
}

// A banned account sees only the ban notice (the database rules block the rest anyway).
function watchBan() {
  const unsub = online.watch(`bans/${online.me.uid}`, b => {
    const was = !!online.me.banned;
    online.me.banned = b || null;
    if (was !== !!b) route();
  });
  let wasRetired = online.isRetired(online.me.uid);
  online.onRetiredChange(() => { const r = online.isRetired(online.me.uid); if (r !== wasRetired) { wasRetired = r; route(); } });
  const prev = stopSession;
  stopSession = () => { unsub(); online.onRetiredChange(null); prev?.(); online.me.banned = null; };
}

function retiredView() {
  view.innerHTML = `<div class="empty banned"><h2>This account is retired</h2>
    <p class="muted">It’s hidden from the site, and its games are kept. Only a site admin can bring it back.</p>
    <button class="btn" type="button" onclick="document.getElementById('signout-btn').click()">Sign out</button></div>`;
}

function bannedView() {
  const b = online.me.banned;
  view.innerHTML = `<div class="empty banned"><h2>Your account is suspended</h2>
    <p class="muted">${b.reason ? `Reason: “${esc(b.reason)}”` : 'A site admin suspended this account.'}</p>
    <p class="muted">If you think this is a mistake, talk to the person who runs TGS Chess.</p>
    <a class="btn" href="#/bots">Play the bots</a></div>`;
}

// Someone sent you a friend request.
// ---------- whose move ----------
// Watches your active games and keeps track of the ones waiting for your move: a count on the
// Play link and the tab title, and a pop-up when an opponent moves in a daily game.
const myTurns = new Map(); // gid -> true when it's your move
let myActiveGames = {};
function listenMyTurns() {
  const subs = new Map();
  let ready = false;
  const paint = () => {
    const n = [...myTurns.values()].filter(Boolean).length;
    const link = document.querySelector('.nav a[data-route="#/"]');
    let b = link.querySelector('.turn-badge');
    if (n && !b) { b = document.createElement('span'); b.className = 'badge turn-badge'; link.append(b); }
    if (b) { if (n) { b.textContent = n; b.title = `${n} ${n === 1 ? 'game is' : 'games are'} waiting for your move`; } else b.remove(); }
    document.title = (n ? `(${n}) ` : '') + document.title.replace(/^\(\d+\) /, '');
    window.dispatchEvent(new Event('myturns'));
  };
  const unsub = online.watch(`userGames/${online.me.uid}`, list => {
    const active = Object.fromEntries(Object.entries(list || {}).filter(([, e]) => e.active));
    myActiveGames = active;
    for (const [gid, stop] of subs) if (!active[gid]) { stop(); subs.delete(gid); myTurns.delete(gid); }
    for (const [gid, e] of Object.entries(active)) {
      if (subs.has(gid)) continue;
      subs.set(gid, online.watch(`${e.four ? 'games4' : 'games'}/${gid}`, g => {
        const mine = !!g && g.status === 'active' && (e.four ? replay4(g.moves).turn : plyCount(g.moves) % 2 ? 'b' : 'w') === e.color;
        const was = myTurns.get(gid);
        myTurns.set(gid, mine);
        if (mine && was === false && ready && category(tc(e.tc)) === 'daily' && !location.hash.startsWith(`#/game/${gid}`)) {
          sound.play('notify');
          toast(`${avatar(e.oppName, 36, e.opp)}<div><b>${esc(e.oppName)}</b> moved. It’s your turn!<small>Daily game</small></div>`, {
            html: true, timeout: 8000, cls: 'challenge',
            actions: [{ label: 'Open game', primary: true, onClick: () => nav(`#/game/${gid}`) }],
          });
        }
        paint();
      }));
    }
    paint();
    setTimeout(() => { ready = true; }, 3000);
  });
  const prev = stopSession;
  stopSession = () => { unsub(); subs.forEach(s => s()); subs.clear(); myTurns.clear(); myActiveGames = {}; paint(); prev?.(); };
}

// New direct messages: a count on the Messages link, and a pop-up unless that conversation is open.
function listenMessages() {
  const seen = new Map(); // uid -> time of the newest message already noticed
  let first = true;
  const unsub = online.watch(`inbox/${online.me.uid}`, all => {
    const rows = Object.entries(all || {});
    const n = rows.filter(([, c]) => c.unread).length;
    const link = document.querySelector('.nav a[data-route="#/messages"]');
    let b = link.querySelector('.badge');
    if (n && !b) { b = document.createElement('span'); b.className = 'badge turn-badge'; link.append(b); }
    if (b) { if (n) { b.textContent = n; b.title = `${n} unread ${n === 1 ? 'conversation' : 'conversations'}`; } else b.remove(); }
    for (const [uid, c] of rows) {
      const fresh = c.unread && c.from === uid && c.at > (seen.get(uid) || 0);
      seen.set(uid, c.at);
      if (first || !fresh || location.hash.startsWith(`#/messages/${uid}`)) continue;
      sound.play('chat');
      toast(`${avatar(c.name, 36, uid)}<div><b>${esc(c.name)}</b><small>${esc(clean(c.text || ''))}</small></div>`, {
        html: true, timeout: 6000, cls: 'challenge',
        actions: [{ label: 'Reply', primary: true, onClick: () => nav(`#/messages/${uid}`) }],
      });
    }
    first = false;
  });
  const prev = stopSession;
  stopSession = () => { unsub(); document.querySelector('.nav a[data-route="#/messages"] .badge')?.remove(); prev?.(); };
}

function listenFriendRequests() {
  const shown = new Map();
  const unsub = online.watch(`friendReqs/${online.me.uid}`, all => {
    all = all || {};
    for (const [uid, close] of shown) if (!all[uid]) { close(); shown.delete(uid); }
    for (const [uid, r] of Object.entries(all)) {
      if (shown.has(uid) || location.hash.startsWith('#/friends')) continue;
      sound.play('notify');
      shown.set(uid, toast(`${avatar(r.name, 36, uid)}<div><b>${esc(r.name)}</b> wants to be friends</div>`, {
        html: true, timeout: 0, cls: 'challenge',
        actions: [
          { label: 'Decline', onClick: () => online.declineFriend(uid) },
          { label: 'Accept', primary: true, onClick: async () => { await online.acceptFriend(uid, r.name); toast(`You and ${r.name} are now friends!`); } },
        ],
      }));
    }
  });
  const prev = stopSession;
  stopSession = () => { unsub(); prev?.(); shown.forEach(c => c()); };
}

// ---------- game screens ----------

function gameView(gid) {
  const g = new GameView(view, { mode: 'online', gid, online, nav });
  cleanups.push(() => g.destroy());
}

// ?v=960 in a local or bot game's link starts it from a random Chess960 position.
const pick960 = () => (new URLSearchParams(location.hash.split('?')[1]).get('v') === '960' ? random960() : null);

// A 4-player game: online (gid) or in this tab, against bots or pass and play (?tc=&bots=).
function fourGame(m, v, pageCleanups, gid) {
  const q = new URLSearchParams(location.hash.split('?')[1]);
  const tcId = TIME_CONTROLS.some(t => t.id === q.get('tc') && !t.days) ? q.get('tc') : '10+0';
  const g = new m.FourView(v, { gid, online: user ? online : null, nav, local: gid ? null : { tcId, bots: q.get('bots') === '3' ? 3 : 0 } });
  pageCleanups.push(() => g.destroy());
}

function localGame(tcId) {
  const g = new GameView(view, { mode: 'local', tcId, nav, start960: pick960() });
  cleanups.push(() => g.destroy());
}

// ---------- game review ----------

async function reviewOnline(gid) {
  const target = view, pageCleanups = cleanups;
  target.innerHTML = '<div class="loading-page"><div class="spinner"></div></div>';
  const [g, { reviewView }] = await Promise.all([online.getOnce(`games/${gid}`), freshImport('./reviewpage.js')]);
  if (!target.isConnected) return;
  if (!g || g.status !== 'over' || !g.moves) { toast('That game can’t be reviewed yet.'); nav(`#/game/${gid}`); return; }
  if (g.start960 != null) { toast('Game Review doesn’t work for Chess960 games yet.'); nav(`#/game/${gid}`); return; }
  const me = online.me.uid;
  reviewView(target, {
    moves: g.moves.split(' '), wName: g.wName, bName: g.bName, wSrc: g.white, bSrc: g.black,
    result: g.result, reason: g.reason, myColor: g.white === me ? 'w' : g.black === me ? 'b' : null,
  }, { cleanups: pageCleanups });
}

function reviewLocal() {
  let game = null;
  try { game = JSON.parse(sessionStorage.getItem('review')); } catch { /* ignore */ }
  if (!game?.moves?.length) { nav('#/'); return; }
  lazyView('./reviewpage.js', (m, v, c) => m.reviewView(v, game, { cleanups: c }));
}

// ---------- bots ----------

const botUid = () => (online?.me.profile ? online.me.uid : 'you');
let hiddenBots = {}, onHiddenBots = null;
const isAdmin = () => !!online?.me.admin;
const botShown = b => !hiddenBots[b.id] || isAdmin();

function botsView() {
  const rec = () => online?.me.profile?.bots || {};
  let sel = botById(localStorage.getItem('bot') || 'clover').id;
  const keepSel = () => { if (!botShown(botById(sel))) sel = BOTS[0].id; };
  keepSel();
  let color = localStorage.getItem('botColor') || 'w';
  let tcSel = localStorage.getItem('botTc') || 'none';
  const signedIn = !!online?.me.profile;
  view.innerHTML = `
  <section class="bots-page">
    <header class="page-head"><h1>${icon('bot')}Play a bot</h1><p class="muted">Practice any time, even offline. Bot games never touch your rating${signedIn ? ', but every bot you beat goes on your profile' : ''}.</p></header>
    <div class="bots-layout">
      <div class="bot-list"></div>
      <aside class="card bot-setup"></aside>
      ${signedIn ? '<section class="boss-ideas"></section>' : ''}
    </div>
  </section>`;
  const list = view.querySelector('.bot-list'), setup = view.querySelector('.bot-setup');
  const paintList = () => {
    list.innerHTML = BOTS.filter(botShown).map(b => {
      const r = rec()[b.id];
      return `<button class="bot-card ${b.id === sel ? 'on' : ''}" data-bot="${b.id}">
        ${avatar(b.name, 52, b.look)}
        <span class="bc-main"><b>${esc(b.name)}</b><small>${b.rating}</small></span>
        ${r?.w ? '<span class="beaten" title="Beaten">✓</span>' : ''}
        ${hiddenBots[b.id] ? '<span class="bot-hidden">Hidden</span>' : ''}
      </button>`;
    }).join('');
  };
  const paintSetup = () => {
    const b = botById(sel), r = rec()[b.id];
    setup.innerHTML = `
      ${b.tag ? `<span class="bs-tag">★ ${esc(b.tag)}</span>` : ''}
      <div class="bs-head">${avatar(b.name, 84, b.look)}<div><h2>${esc(b.name)}</h2><span class="bs-rating">${b.rating}</span></div></div>
      ${b.blurb ? `<p class="bs-blurb">${esc(b.blurb)}</p>` : ''}
      ${r ? `<p class="bs-rec">You: <span class="w">${r.w || 0}W</span> <span class="l">${r.l || 0}L</span> <span class="d">${r.d || 0}D</span></p>` : ''}
      <label class="field-label">I play</label>
      <div class="color-pick" role="radiogroup">
        <button type="button" data-c="w" role="radio" aria-label="White" class="${color === 'w' ? 'on' : ''}"><i class="p-wK"></i></button>
        <button type="button" data-c="random" role="radio" aria-label="Random" class="${color === 'random' ? 'on' : ''}"><i class="half-king"></i></button>
        <button type="button" data-c="b" role="radio" aria-label="Black" class="${color === 'b' ? 'on' : ''}"><i class="p-bK"></i></button>
      </div>
      <label class="field-label">Clock</label>
      <div class="bs-tcs">${BOT_TCS.map(t => `<button class="tc ${t === tcSel ? 'on' : ''}" data-tc="${t}">${t === 'none' ? 'No clock' : label(tc(t))}</button>`).join('')}</div>
      <button class="btn btn-primary btn-xl" data-act="play"><span>Play ${esc(b.name)}</span></button>
      ${isAdmin() && b.boss ? `<div class="bs-admin"><p class="muted small">${hiddenBots[b.id] ? 'Hidden from players. Only admins can see this boss.' : 'Admin: hide this boss from every player.'}</p><button class="btn btn-sm" data-act="hide">${hiddenBots[b.id] ? 'Bring back for players' : 'Hide from players'}</button></div>` : ''}`;
    const left = savedBotGame(botUid());
    if (left) {
      const lb = botById(left.bot);
      setup.insertAdjacentHTML('afterbegin', `<div class="bs-unfinished">${avatar(lb.name, 32, lb.look)}<p>You have an unfinished game against <b>${esc(lb.name)}</b>. Finish it or resign before starting a new one.</p></div>`);
      setup.querySelector('[data-act=play]').innerHTML = `<span>Continue vs ${esc(lb.name)}</span>`;
    }
  };
  paintList(); paintSetup();
  onHiddenBots = () => { keepSel(); paintList(); paintSetup(); };
  cleanups.push(() => { onHiddenBots = null; });
  if (signedIn) import('./bossideas.js').then(m => { if (view.querySelector('.boss-ideas')) m.bossIdeas(view.querySelector('.boss-ideas'), { online, cleanups }); });
  view.querySelector('.bots-layout').onclick = e => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.bot) { sel = t.dataset.bot; localStorage.setItem('bot', sel); sound.play('premove'); paintList(); paintSetup(); }
    else if (t.dataset.c) { color = t.dataset.c; localStorage.setItem('botColor', color); paintSetup(); }
    else if (t.dataset.tc) { tcSel = t.dataset.tc; localStorage.setItem('botTc', tcSel); paintSetup(); }
    else if (t.dataset.act === 'hide') {
      const on = !hiddenBots[sel];
      t.disabled = true;
      online.setBotHidden(sel, on).then(() => toast(on ? `${botById(sel).name} is hidden from players.` : `${botById(sel).name} is back for players.`), () => { t.disabled = false; toast('Couldn’t change that. Try again.'); });
    } else if (t.dataset.act === 'play') {
      if (savedBotGame(botUid())) { nav('#/bot/resume'); return; }
      const c = color === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : color;
      nav(`#/bot/${sel}?c=${c}&tc=${encodeURIComponent(tcSel)}`);
    }
  };
}

function botGame(id) {
  const q = new URLSearchParams(location.hash.split('?')[1]);
  // An unfinished bot game comes back until it's finished or resigned.
  const resume = savedBotGame(botUid());
  const b = BOTS.find(x => x.id === (resume?.bot || id));
  // A hidden boss can't be started from a link; an unfinished game against it can still be finished.
  if (!b || (!resume && !botShown(b))) { nav('#/bots'); return; }
  if (resume && resume.bot !== id) history.replaceState(null, '', `#/bot/${b.id}`);
  const tcId = resume ? resume.g.tc : BOT_TCS.includes(q.get('tc')) ? q.get('tc') : 'none';
  if (!resume) sound.play('start');
  const g = new GameView(view, { mode: 'bot', bot: b, color: resume ? resume.color : q.get('c') === 'b' ? 'b' : 'w', tcId, resume, online: online?.me.profile ? online : null, nav, start960: pick960() });
  cleanups.push(() => g.destroy());
}

// ---------- leaderboard ----------

function leaderboard() {
  const params = new URLSearchParams(location.hash.split('?')[1]);
  let cat = params.get('cat') || 'blitz';
  view.innerHTML = `
  <section class="board-page">
    <div class="lb-main">
      <header class="page-head"><h1>${icon('trophy')}Leaderboard</h1><p class="muted">Ratings start at ${START_RATING}. Beat stronger players to climb faster.</p></header>
      <div class="seg" role="tablist">
        ${[...CATEGORIES, 'wins'].map(c => `<button role="tab" data-cat="${c}">${c === 'wins' ? icon('trophy') : icon(c)}${c === 'wins' ? 'Most wins' : c}</button>`).join('')}
      </div>
      <div class="card table-card"><table class="lb"><thead></thead><tbody><tr><td class="hint">Loading…</td></tr></tbody></table></div>
    </div>
    <aside class="card list-card lb-feed"><h2>Who beat who</h2><ul class="feed" id="feed"></ul></aside>
  </section>`;
  let unsub = null;
  const load = () => {
    view.querySelectorAll('.seg button').forEach(b => { b.classList.toggle('on', b.dataset.cat === cat); b.setAttribute('aria-selected', String(b.dataset.cat === cat)); });
    unsub?.();
    const field = cat === 'wins' ? 'stats/wins' : `ratings/${cat}`;
    view.querySelector('thead').innerHTML = `<tr><th>#</th><th>Player</th><th>${cat === 'wins' ? 'Wins' : 'Rating'}</th><th class="hide-sm">W / L / D</th><th class="hide-sm">${cat === 'wins' ? 'Best streak' : 'Games'}</th></tr>`;
    unsub = online.watchQuery('users', field, 100, rows => {
      rows.forEach(u => primeLook(u.id, u.look));
      const list = online.notRetired(rows).filter(u => (cat === 'wins' ? (u.stats?.wins || 0) > 0 : (u.games?.[cat] || 0) > 0));
      const me = online.me.uid;
      view.querySelector('tbody').innerHTML = list.length ? list.map((u, i) => {
        const s = u.stats || {};
        return `<tr class="${u.id === me ? 'me' : ''} ${i < 3 ? `top top${i + 1}` : ''}">
          <td class="rank">${i < 3 ? `<span class="medal">${i + 1}</span>` : i + 1}</td>
          <td><a class="person" href="#/profile/${u.id}">${avatar(u.name, 32, u.id)}<b>${esc(u.name)}</b>${(s.streak || 0) >= 3 ? `<span class="flame" title="${s.streak} win streak">${icon('flame')}${s.streak}</span>` : ''}</a></td>
          <td class="num"><b>${cat === 'wins' ? s.wins || 0 : u.ratings[cat]}</b></td>
          <td class="num hide-sm"><span class="w">${s.wins || 0}</span> / <span class="l">${s.losses || 0}</span> / <span class="d">${s.draws || 0}</span></td>
          <td class="num hide-sm">${cat === 'wins' ? s.bestStreak || 0 : u.games[cat]}</td></tr>`;
      }).join('') : `<tr><td colspan="5" class="hint">No one has played ${cat === 'wins' ? 'a game' : `a ${cat} game`} yet. Your name could be first.</td></tr>`;
    });
  };
  view.querySelector('.seg').onclick = e => { const b = e.target.closest('[data-cat]'); if (b) { cat = b.dataset.cat; load(); } };
  load();
  cleanups.push(() => unsub?.());
  feed(view.querySelector('#feed'), 25);
}

// ---------- profile ----------

// Profiles open by username (#/profile/Maya) or by account id; the address bar always shows the username.
// ---------- achievements ----------
const BOT_IDS = BEATABLE;
function badgesCard(u, mine) {
  const list = achievements(u, BOT_IDS);
  const got = list.filter(a => a.got).length;
  return `<div class="card">
    <h2>Achievements <span class="count">${got} / ${list.length}</span></h2>
    <div class="badges-grid">${list.sort((a, b) => b.got - a.got).map(a => `
      <div class="ach ${a.got ? 'got' : ''} ach-${a.color}" title="${esc(a.how)}">
        <span class="ach-ic">${a.emoji}</span><b>${esc(a.name)}</b>
        <small>${a.got ? esc(a.how) : `${mine && a.need > 1 ? `${a.have} / ${a.need} · ` : ''}${esc(a.how)}`}</small>
      </div>`).join('')}</div>
  </div>`;
}

// Pops up "New badge" when your own profile earns one. The first look only remembers what you have.
function checkNewBadges(p) {
  if (!p) return;
  const key = `badges:${online.me.uid}`;
  const earned = achievements(p, BOT_IDS).filter(a => a.got);
  const now = earned.map(a => a.id);
  let before = null;
  try { before = JSON.parse(localStorage.getItem(key) || 'null'); } catch { before = null; }
  localStorage.setItem(key, JSON.stringify(now));
  if (!before) return;
  for (const a of earned) {
    if (before.includes(a.id)) continue;
    sound.play('notify');
    toast(`<span class="ach-toast">${a.emoji}</span><div><b>New badge: ${esc(a.name)}</b><small>${esc(a.how)}</small></div>`, { html: true, timeout: 6000, cls: 'challenge' });
  }
}

async function profileByIdOrName(x) {
  if (!x) return profile(online.me.uid);
  if (x.length > 16) return profile(x); // account ids are 28 characters; usernames at most 16
  const target = view;
  target.innerHTML = '<div class="loading-page"><div class="spinner"></div></div>';
  const u = await online.findUser(x, { all: online.me.admin }).catch(() => null);
  if (!target.isConnected) return;
  if (!u) { target.innerHTML = '<div class="empty"><h3>Player not found</h3><a class="btn btn-primary" href="#/">Back to play</a></div>'; return; }
  return profile(u.uid);
}

async function profile(uid) {
  const target = view;
  target.innerHTML = '<div class="loading-page"><div class="spinner"></div></div>';
  const mine = uid === online.me.uid;
  cleanups.push(online.watch(`users/${uid}`, async u => {
    if (!target.isConnected) return;
    if (u?.name && location.hash.startsWith('#/profile') && !location.hash.startsWith(`#/profile/${u.name}`)) history.replaceState(null, '', `#/profile/${encodeURIComponent(u.name)}`);
    if (!u) { target.innerHTML = '<div class="empty"><h3>Player not found</h3><a class="btn btn-primary" href="#/">Back to play</a></div>'; return; }
    if (online.isRetired(uid) && !online.me.admin) { target.innerHTML = '<div class="empty"><h3>This account is retired</h3><a class="btn btn-primary" href="#/">Back to play</a></div>'; return; }
    primeLook(uid, u.look);
    const [h2h, games] = await Promise.all([online.getOnce(`h2h/${uid}`), online.getOnce(`userGames/${uid}`)]);
    if (!target.isConnected) return;
    const s = u.stats || {};
    const rivals = Object.entries(h2h || {}).map(([id, r]) => ({ id, ...r, n: r.w + r.l + r.d })).sort((a, b) => b.n - a.n);
    const rival = rivals[0];
    const recent = Object.entries(games || {}).filter(([, e]) => e.result && e.result !== 'aborted').sort((a, b) => (b[1].endedAt || 0) - (a[1].endedAt || 0)).slice(0, 20);
    const total = Math.max(1, s.played || 0);
    view.innerHTML = `
    <section class="profile">
      <header class="card prof-head">
        <div class="prof-banner" style="background:${bannerBg(u.custom?.banner === 'photo' ? null : u.custom?.banner)}"></div>
        <div class="prof-row">
          ${avatar(u.name, 104, uid)}
          <div class="prof-id">
            <h1>${esc(u.name)}${titleTag(uid)}${mine ? '<span class="tag">You</span>' : ''}</h1>
            ${u.custom?.bio ? `<p class="prof-bio">${esc(u.custom.bio)}</p>` : ''}
            <p class="muted">Joined ${u.createdAt ? new Date(u.createdAt).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) : 'recently'} · ${s.played || 0} games</p>
          </div>
          <div class="prof-streak">${icon('flame')}<b>${s.streak || 0}</b><span>streak<br>best ${s.bestStreak || 0}</span></div>
          ${mine ? `<a class="btn" href="#/customize">${icon('gear')}Settings</a>` : `<span class="prof-btns"><span class="fr-slot"></span><a class="btn" href="#/messages/${uid}">Message</a><button class="btn btn-primary" data-challenge>Challenge</button></span>`}
        </div>
      </header>
      <div class="rating-cards">
        ${CATEGORIES.map(c => `<div class="card rc">${icon(c)}<span>${c}</span><b>${u.ratings?.[c] ?? START_RATING}</b><small>${u.games?.[c] || 0} games</small></div>`).join('')}
      </div>
      <div class="prof-grid">
        <div class="card">
          <h2>Results</h2>
          <div class="wld"><div><b class="w">${s.wins || 0}</b><span>Wins</span></div><div><b class="l">${s.losses || 0}</b><span>Losses</span></div><div><b class="d">${s.draws || 0}</b><span>Draws</span></div></div>
          <div class="wld-bar"><i class="w" style="width:${((s.wins || 0) / total) * 100}%"></i><i class="d" style="width:${((s.draws || 0) / total) * 100}%"></i><i class="l" style="width:${((s.losses || 0) / total) * 100}%"></i></div>
          ${rival && rival.n >= 2 ? `<div class="rival"><span class="muted">Biggest rival</span><a href="#/profile/${rival.id}">${avatar(rival.name, 28, rival.id)}<b>${esc(rival.name)}</b></a><span>${rival.w > rival.l ? `${mine ? 'You lead' : 'Leads'} ${rival.w}–${rival.l}` : rival.w < rival.l ? `${mine ? 'You trail' : 'Trails'} ${rival.w}–${rival.l}` : `Tied ${rival.w}–${rival.l}`}${rival.d ? `, ${rival.d} drawn` : ''}</span></div>` : ''}
        </div>
        <div class="card">
          <h2>Head to head</h2>
          ${rivals.length ? `<div class="h2h-scroll" tabindex="0" aria-label="Head to head, scrollable"><table class="h2h"><thead><tr><th>Opponent</th><th>W</th><th>L</th><th>D</th><th class="hide-sm">Last game</th></tr></thead><tbody>
            ${rivals.map(r => `<tr><td><a class="person" href="#/profile/${r.id}">${avatar(r.name, 26, r.id)}<b>${esc(r.name)}</b></a></td><td class="w">${r.w}</td><td class="l">${r.l}</td><td class="d">${r.d}</td><td class="hide-sm muted">${r.last ? `${r.last.result === 'win' ? 'Won' : r.last.result === 'loss' ? 'Lost' : 'Drew'} by ${esc(REASONS[r.last.reason] || r.last.reason)} · ${timeAgo(r.last.at)}` : ''}</td></tr>`).join('')}
          </tbody></table></div>` : '<p class="hint">No games against anyone yet.</p>'}
        </div>
      </div>
      ${badgesCard(u, mine)}
      <div class="card">
        <h2>Bots beaten <span class="count">${BOTS.filter(b => u.bots?.[b.id]?.w).length} / ${BOTS.length}</span></h2>
        <div class="bot-trophies">${BOTS.map(b => {
          const r = u.bots?.[b.id];
          return `<a class="trophy ${r?.w ? 'won' : ''}" href="#/bots" title="${r ? `${r.w || 0} wins, ${r.l || 0} losses, ${r.d || 0} draws` : 'Not played yet'}">${avatar(b.name, 44, b.look)}<b>${esc(b.name)}</b><small>${r?.w ? `Beaten${r.w > 1 ? ` ×${r.w}` : ''}` : r ? 'Not yet' : b.rating}</small></a>`;
        }).join('')}</div>
      </div>
      ${u.trophies ? `<div class="card">
        <h2>Tournament trophies <span class="count">${Object.keys(u.trophies).length}</span></h2>
        <div class="tn-trophies">${Object.entries(u.trophies).sort((a, b) => a[1].place - b[1].place || b[1].at - a[1].at).map(([tid, x]) => `<a class="tn-trophy p${x.place}" href="#/t/${tid}"><span class="tt-icon">${esc(x.icon || '🏆')}</span><span class="tt-medal">${['', '1st', '2nd', '3rd'][x.place] || x.place}</span><b>${esc(x.name)}</b><small>${timeAgo(x.at)}</small></a>`).join('')}</div>
      </div>` : ''}
      <div class="card">
        <h2 class="h2-link">Recent games<a class="see-all" href="#/games/${encodeURIComponent(u.name)}">All games${s.played ? ` (${s.played})` : ''} ›</a></h2>
        ${recent.length ? `<ul class="recent">${recent.map(([gid, e]) => `<li><a href="${gameHref(gid, e)}">
          <span class="res ${e.result}">${e.result === 'win' ? 'W' : e.result === 'loss' ? 'L' : 'D'}</span>
          <span class="rg-main"><b>vs ${esc(e.oppName)}</b><small>${e.four ? fourResult(e) : `${e.result === 'win' ? 'Won' : e.result === 'loss' ? 'Lost' : 'Drew'} by ${esc(REASONS[e.reason] || e.reason)}`} · played ${playedAs(e)}</small></span>
          <span class="rg-tc">${icon(category(tc(e.tc)))}${label(tc(e.tc))}</span>
          <span class="rg-delta ${e.delta >= 0 ? 'up' : 'down'}">${e.four ? '' : `${e.delta >= 0 ? '+' : ''}${e.delta ?? 0}`}</span>
          <span class="rg-when muted hide-sm">${timeAgo(e.endedAt)}</span></a></li>`).join('')}</ul>` : '<p class="hint">No finished games yet.</p>'}
      </div>
    </section>`;
    if (u.custom?.banner === 'photo') online.getOnce(`banners/${uid}`).then(b => { const el = view.querySelector('.prof-banner'); if (b?.d && el && /^data:image\//.test(b.d)) el.style.background = bannerStyle('photo', b.d); }).catch(() => {});
    const slot = view.querySelector('.fr-slot');
    if (slot) {
      const paintSlot = async () => {
        const [f, sent, req] = await Promise.all([online.getOnce(`friends/${online.me.uid}/${uid}`), online.getOnce(`friendSent/${online.me.uid}/${uid}`), online.getOnce(`friendReqs/${online.me.uid}/${uid}`)]);
        if (!slot.isConnected) return;
        slot.innerHTML = f ? '<span class="tag fr-tag">✓ Friends</span>' : sent ? '<button class="btn" disabled>Request sent</button>' : `<button class="btn" data-addfriend>${req ? 'Accept friend request' : 'Add friend'}</button>`;
      };
      paintSlot().catch(() => {});
      slot.onclick = async e => {
        if (!e.target.closest('[data-addfriend]')) return;
        e.target.disabled = true;
        const r = await online.addFriend(u.name).catch(() => ({ msg: 'Could not send the request.' }));
        toast(r.msg);
        paintSlot().catch(() => {});
      };
    }
    view.querySelector('[data-challenge]')?.addEventListener('click', () => challengeDialog(localStorage.getItem('tc') || '10+0', { uid, name: u.name }));
  }));
}

// ---------- icons ----------

function knightLogo() {
  return '<img class="logo" src="img/logo.png" alt="" width="44" height="44">';
}
function svgUsers() {
  return '<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.5 3.4-5.5 6.5-5.5s5.7 2 6.5 5.5M16 4.5a3.5 3.5 0 0 1 0 7m2.5 3c1.7.8 2.7 2.6 3 5.5"/></svg>';
}
function svgDevice() {
  return '<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg>';
}

document.querySelector('.brand').insertAdjacentHTML('afterbegin', knightLogo());
boot();

// ---------- new version ----------
// GitHub Pages stamps every file with the time of the last publish, so a changed Last-Modified on
// index.html means a new version is out. Checked every 5 minutes and whenever the tab comes back.
const published = () => fetch('index.html', { method: 'HEAD', cache: 'no-store' }).then(r => r.headers.get('last-modified')).catch(() => null);
let loadedVersion = null, updateToast = null;

// Re-download every file this page loaded before reloading, so the browser can't mix old and new files.
async function freshReload() {
  const files = performance.getEntriesByType('resource').map(e => e.name).filter(u => u.startsWith(location.origin) && /\.(js|css|json)(\?|$)/.test(u));
  await Promise.all([location.pathname, ...files].map(u => fetch(u, { cache: 'reload' }).catch(() => {})));
  location.reload();
}

// Safe to reload without asking: not in a game, not looking for one, no dialog (like a half-written report) open.
const busy = () => /^#\/(game|bot|local|t|four|lobby)\//.test(location.hash) || !!stopSeek || !!document.querySelector('dialog[open]');

async function checkForUpdate() {
  const v = await published();
  if (!v) return;
  if (!loadedVersion) { loadedVersion = v; return; }
  if (v === loadedVersion) return;
  if (document.hidden && !busy()) { freshReload(); return; }
  updateToast ||= toast('A new version of TGS Chess is out.', {
    timeout: 0, cls: 'update',
    actions: [{ label: 'Later', onClick: () => {} }, { label: 'Refresh', primary: true, onClick: freshReload }],
  });
}
checkForUpdate();
setInterval(checkForUpdate, 5 * 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkForUpdate(); else if (updateToast && !busy()) freshReload(); });

// Local design previews only: on localhost, window.__dev can show signed-in pages with sample data.
if (['localhost', '127.0.0.1'].includes(location.hostname)) {
  window.__dev = {
    // Signs in a fake session (any missing method resolves to null) and shows the current route.
    show(fakeOnline) {
      online = new Proxy(fakeOnline, { get: (o, k) => (k in o ? o[k] : (k === 'then' ? undefined : (...a) => { const cb = a.find(x => typeof x === 'function'); if (!cb) return Promise.resolve(null); setTimeout(() => cb(null)); return () => {}; })) });
      user = { uid: fakeOnline.me.uid }; authReady = true;
      document.body.classList.add('signed-in'); document.body.classList.remove('auth-mode');
      paintUser(fakeOnline.me.profile);
      if (!this.listening) { this.listening = true; listenMyTurns(); }
      route();
    },
  };
}
