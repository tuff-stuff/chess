// Game archive: every finished online game of a player, with filters and one-click Game Review.
// Reads userGames/{uid}, the list each player's browser keeps of their own games.
import { CATEGORIES, tc, label, category, REASONS } from './logic.js';
import { esc, avatar, icon, timeAgo, gameHref, playedAs, fourResult } from './ui.js';

const PAGE = 40;

export async function archiveView(view, who, { online, cleanups }) {
  view.innerHTML = '<div class="loading-page"><div class="spinner"></div></div>';
  let uid = who || online.me.uid;
  if (who && who.length <= 16) uid = (await online.findUser(who).catch(() => null))?.uid;
  if (!view.isConnected) return;
  if (!uid) { view.innerHTML = '<div class="empty"><h3>Player not found</h3><a class="btn btn-primary" href="#/">Back to play</a></div>'; return; }
  const name = uid === online.me.uid ? online.me.name : (await online.getOnce(`users/${uid}/name`).catch(() => null)) || '?';
  if (!view.isConnected) return;
  const mine = uid === online.me.uid;
  const f = { cat: 'all', result: 'all', color: 'all', q: '' };
  let rows = [], shown = PAGE;

  view.innerHTML = `
  <section class="archive">
    <header class="page-head ar-head">
      <div><h1>${mine ? 'Your games' : `${esc(name)}’s games`}</h1><p class="muted">Every finished online game. Click one to watch it again or open Game Review.</p></div>
      <a class="btn" href="#/profile/${encodeURIComponent(name)}">${avatar(name, 24, uid)}Profile</a>
    </header>
    <div class="card ar-filters">
      <div class="seg" data-f="cat"><button data-v="all">All</button>${CATEGORIES.map(c => `<button data-v="${c}">${icon(c)}${c}</button>`).join('')}</div>
      <div class="ar-row">
        <div class="seg" data-f="result"><button data-v="all">Any result</button><button data-v="win">Wins</button><button data-v="draw">Draws</button><button data-v="loss">Losses</button></div>
        <div class="seg" data-f="color"><button data-v="all">Both colors</button><button data-v="w">White</button><button data-v="b">Black</button></div>
        <input class="ar-q" type="search" placeholder="Opponent" aria-label="Filter by opponent" autocomplete="off" spellcheck="false">
      </div>
    </div>
    <div class="ar-stats"></div>
    <div class="card ar-list-card"><ul class="recent ar-list"><li class="hint">Loading…</li></ul><button class="btn ar-more" hidden>Show more</button></div>
  </section>`;
  const $ = s => view.querySelector(s);

  const filtered = () => rows.filter(([, e]) =>
    (f.cat === 'all' || category(tc(e.tc)) === f.cat)
    && (f.result === 'all' || e.result === f.result)
    && (f.color === 'all' || e.color === f.color)
    && (!f.q || (e.oppName || '').toLowerCase().includes(f.q)));

  const paint = () => {
    view.querySelectorAll('[data-f]').forEach(seg => seg.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === f[seg.dataset.f])));
    const list = filtered();
    const w = list.filter(([, e]) => e.result === 'win').length, d = list.filter(([, e]) => e.result === 'draw').length, l = list.length - w - d;
    const pct = list.length ? Math.round(((w + d / 2) / list.length) * 100) : 0;
    $('.ar-stats').innerHTML = list.length ? `
      <div class="card ar-stat"><b>${list.length}</b><span>games</span></div>
      <div class="card ar-stat"><b class="w">${w}</b><span>wins</span></div>
      <div class="card ar-stat"><b class="d">${d}</b><span>draws</span></div>
      <div class="card ar-stat"><b class="l">${l}</b><span>losses</span></div>
      <div class="card ar-stat"><b>${pct}%</b><span>score</span><i class="ar-bar"><i class="w" style="width:${(w / list.length) * 100}%"></i><i class="d" style="width:${(d / list.length) * 100}%"></i><i class="l" style="width:${(l / list.length) * 100}%"></i></i></div>` : '';
    $('.ar-list').innerHTML = list.length ? list.slice(0, shown).map(([gid, e]) => `<li>
      <a href="${gameHref(gid, e)}" class="ar-game">
        <span class="res ${e.result}">${e.result === 'win' ? 'W' : e.result === 'loss' ? 'L' : 'D'}</span>
        ${avatar(e.oppName, 32, e.opp)}
        <span class="rg-main"><b>vs ${esc(e.oppName)}</b><small>${e.four ? fourResult(e) : `${e.result === 'win' ? 'Won' : e.result === 'loss' ? 'Lost' : 'Drew'} by ${esc(REASONS[e.reason] || e.reason)}`} · played ${playedAs(e)}</small></span>
        <span class="rg-tc">${icon(category(tc(e.tc)))}${label(tc(e.tc))}</span>
        <span class="rg-delta ${e.delta >= 0 ? 'up' : 'down'}">${e.four ? '' : e.delta ? `${e.delta > 0 ? '+' : ''}${e.delta}` : '±0'}</span>
        <span class="rg-when muted hide-sm" title="${e.endedAt ? new Date(e.endedAt).toLocaleString() : ''}">${timeAgo(e.endedAt)}</span>
      </a>
      ${e.four ? '' : `<a class="btn btn-sm btn-review ar-rv" href="#/review/g/${gid}" title="Game Review">Review</a>`}</li>`).join('')
      : `<li class="hint">${rows.length ? 'No games match these filters.' : `${mine ? 'You haven’t' : `${esc(name)} hasn’t`} finished an online game yet.`}</li>`;
    $('.ar-more').hidden = list.length <= shown;
    $('.ar-more').textContent = `Show more (${list.length - shown} left)`;
  };

  view.addEventListener('click', e => {
    const b = e.target.closest('[data-v]');
    if (b) { f[b.closest('[data-f]').dataset.f] = b.dataset.v; shown = PAGE; paint(); }
    if (e.target.closest('.ar-more')) { shown += PAGE; paint(); }
  });
  $('.ar-q').oninput = e => { f.q = e.target.value.trim().toLowerCase(); shown = PAGE; paint(); };

  cleanups.push(online.watch(`userGames/${uid}`, all => {
    rows = Object.entries(all || {}).filter(([, e]) => e.result && e.result !== 'aborted').sort((a, b) => (b[1].endedAt || 0) - (a[1].endedAt || 0));
    paint();
  }, () => { $('.ar-list').innerHTML = '<li class="hint">Couldn’t load the games.</li>'; }));
}
