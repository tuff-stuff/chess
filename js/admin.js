// Admin page: bug and idea reports, players (ban, remove photo/banner/bio, give titles), games, uploaded images,
// lobby chat, tournaments and custom titles. Only accounts listed under admins/ in the database can open it,
// and the database rules refuse these actions from anyone else.
import { esc, avatar, toast, timeAgo, bannerBg, confirmClick, titleHtml, getCustomTitles, getCustomFrames } from './ui.js';
import { TITLE_FX } from './achievements.js';
import { START_RATING, CATEGORIES, tc, label, REASONS } from './logic.js';
import { GITHUB_REPO } from './report-config.js';
import { watchList, WATCH } from './watch.js';

const TABS = [['reports', 'Reports'], ['players', 'Players'], ['games', 'Games'], ['cheats', 'Cheat watch'], ['images', 'Photos and banners'], ['chat', 'Lobby chat'], ['tournaments', 'Tournaments'], ['titles', 'Titles & frames']];
const FX_NAMES = { '': 'Plain colour', shimmer: 'Shimmer', fire: 'Fire flicker', glow: 'Glow flicker (your colour)', rainbow: 'Rainbow', colors: 'Custom colours (in order)', gold: 'Gold' };
// How a custom title or frame looks in a list, from its definition.
const showCustom = (kind, d) => (kind === 'titles' ? titleHtml(d) : `${avatar(d.name, 40, { k: 'letter', c: 'forest', f: 'x', fd: d })}<b>${esc(d.name)}</b>`);

export function adminView(view, { online, cleanups, nav }) {
  if (!online.me.admin) {
    view.innerHTML = '<div class="empty"><h3>Admins only</h3><p class="muted">This page is for the site admins.</p><a class="btn btn-primary" href="#/">Back to play</a></div>';
    return;
  }
  const params = new URLSearchParams(location.hash.split('?')[1]);
  let tab = params.get('tab') || (params.get('report') ? 'reports' : 'reports');
  let stop = null;
  view.innerHTML = `
  <section class="admin">
    <header class="page-head"><h1>Admin</h1><p class="muted">Keep TGS Chess friendly. Everything here takes effect straight away.</p></header>
    <div class="seg ad-tabs">${TABS.map(([k, n]) => `<button data-tab="${k}">${n}</button>`).join('')}</div>
    <div class="ad-pane"></div>
  </section>`;
  const pane = view.querySelector('.ad-pane');
  const show = () => {
    stop?.(); stop = null;
    pane.onclick = null;
    view.querySelectorAll('.ad-tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
    pane.innerHTML = '<p class="hint">Loading…</p>';
    stop = { reports, players, games, cheats, images, chat, tournaments, titles }[tab]() || null;
  };
  view.querySelector('.ad-tabs').onclick = e => { const b = e.target.closest('[data-tab]'); if (b) { tab = b.dataset.tab; show(); } };
  cleanups.push(() => stop?.());
  const failed = () => { pane.innerHTML = '<div class="empty"><h3>The database refused</h3><p class="muted">Publish the latest database.rules.json in Firebase, and check your account is listed under <b>admins</b>.</p></div>'; };

  const run = async (p, done) => { try { await p; if (done) toast(done); } catch (e) { console.error(e); toast('That didn’t work. Are the latest database rules published?'); } };

  // ---------- reports ----------
  function reports() {
    let filter = 'new', rows = [];
    const focus = params.get('report');
    const paint = () => {
      const list = rows.filter(r => filter === 'all' || (filter === 'new' ? r.status !== 'done' : r.status === 'done') || r.id === focus);
      const n = rows.filter(r => r.status !== 'done').length;
      pane.innerHTML = `
        <div class="seg ad-filter"><button data-f="new">Open${n ? ` (${n})` : ''}</button><button data-f="done">Done</button><button data-f="all">All</button></div>
        ${list.length ? `<div class="ad-reports">${list.map(r => `
          <article class="card ad-report ${r.id === focus ? 'focus' : ''} ${r.status === 'done' ? 'is-done' : ''}" data-id="${r.id}">
            <header><span class="ad-type ${r.type}">${r.type === 'bug' ? 'Bug' : 'Idea'}</span>
              <a class="person" href="#/profile/${r.uid}">${avatar(r.name, 24, r.uid)}<b>${esc(r.name)}</b></a>
              <span class="muted small">${timeAgo(r.at)}${r.page ? ` · on <code>${esc(r.page)}</code>` : ''}</span></header>
            <p class="ad-text">${esc(r.text)}</p>
            ${r.shot ? `<button class="ad-shot" data-shot="${r.id}" aria-label="Open screenshot"><img src="${r.shot}" alt="Screenshot from ${esc(r.name)}"></button>` : ''}
            <footer>
              ${r.status === 'done' ? '<button class="btn btn-sm" data-reopen>Reopen</button>' : '<button class="btn btn-sm btn-primary" data-done>Mark done</button>'}
              <a class="btn btn-sm" href="${claudeIssueUrl(r)}" target="_blank" rel="noopener" title="Opens a GitHub issue that asks Claude to work on this">Send to Claude</a>
              <button class="btn btn-sm btn-ghost" data-del>Delete</button>
              <span class="muted small ad-ua" title="${esc(r.ua || '')}">${esc(device(r.ua))}</span>
            </footer>
          </article>`).join('')}</div>` : `<p class="hint">${filter === 'new' ? 'No open reports. Nice!' : 'Nothing here.'}</p>`}`;
      pane.querySelectorAll('.ad-filter button').forEach(b => b.classList.toggle('on', b.dataset.f === filter));
      if (focus) pane.querySelector('.ad-report.focus')?.scrollIntoView({ block: 'center' });
    };
    pane.onclick = async e => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.f) { filter = b.dataset.f; paint(); return; }
      const id = b.closest('[data-id]')?.dataset.id;
      if (b.dataset.shot) { const r = rows.find(x => x.id === b.dataset.shot); if (r) showImage(r.shot); }
      if ('done' in b.dataset) run(online.setReportStatus(id, 'done'));
      if ('reopen' in b.dataset) run(online.setReportStatus(id, 'new'));
      if ('del' in b.dataset && confirmClick(b, 'Delete?')) run(online.deleteReport(id));
    };
    return online.watchQuery('reports', 'at', 200, r => { rows = r; paint(); }, failed);
  }

  // ---------- players ----------
  function players() {
    let bans = {}, retiredNow = {};
    pane.innerHTML = `
      <div class="card ad-find"><form class="fr-row" novalidate><input name="q" aria-label="Find a player by username" placeholder="Find a player by username" autocomplete="off" spellcheck="false" autocapitalize="off"><button class="btn btn-primary">Find</button></form></div>
      <div class="ad-player"></div>
      <div class="card"><h2>Banned players</h2><ul class="people ad-bans"><li class="hint">Loading…</li></ul></div>
      <div class="card"><h2>Retired accounts</h2><ul class="people ad-retired"><li class="hint">Loading…</li></ul></div>`;
    const box = pane.querySelector('.ad-player');
    let unsubUser = null, unsubGrants = [], grantsNow = { titles: {}, frames: {} };
    // Custom titles and frames on the open player's card: give or take back each one.
    const paintTitles = () => {
      for (const kind of ['titles', 'frames']) {
        const el = box.querySelector(`.ad-p${kind}`);
        if (!el) continue;
        const all = Object.entries(kind === 'titles' ? getCustomTitles() : getCustomFrames());
        el.innerHTML = all.length ? all.map(([id, d]) => `<li>${showCustom(kind, d)}${grantsNow[kind][id] ? `<button class="btn btn-sm" data-take="${id}" data-kind="${kind}">Take away</button>` : `<button class="btn btn-sm btn-primary" data-give="${id}" data-kind="${kind}">Give</button>`}</li>`).join('')
          : `<li class="hint">No custom ${kind} yet. Make one on the Titles & frames tab.</li>`;
      }
    };
    const open = (uid) => {
      unsubUser?.();
      unsubGrants.forEach(f => f());
      grantsNow = { titles: {}, frames: {} };
      unsubGrants = ['titles', 'frames'].map(kind => online.watch(`${kind === 'titles' ? 'titleGrants' : 'frameGrants'}/${uid}`, v => { grantsNow[kind] = v || {}; paintTitles(); }, failed));
      unsubUser = online.watch(`users/${uid}`, async u => {
        if (!u) { box.innerHTML = '<p class="hint">Player not found.</p>'; return; }
        const [photo, banner] = await Promise.all([online.getOnce(`photos/${uid}`).catch(() => null), online.getOnce(`banners/${uid}`).catch(() => null)]);
        const ban = bans[uid], ret = retiredNow[uid];
        box.innerHTML = `<div class="card ad-pcard" data-uid="${uid}" data-name="${esc(u.name)}">
          <div class="ad-pbanner" style="background:${banner?.d ? `url('${banner.d}') center/cover` : bannerBg(u.custom?.banner === 'photo' ? null : u.custom?.banner)}"></div>
          <div class="ad-phead">${avatar(u.name, 64, uid)}<div><h2><a href="#/profile/${uid}">${esc(u.name)}</a>${ban ? '<span class="ad-banned">Banned</span>' : ''}${ret ? '<span class="ad-banned">Retired</span>' : ''}</h2>
            <p class="muted small">Joined ${u.createdAt ? new Date(u.createdAt).toLocaleDateString() : '?'} · ${u.stats?.played || 0} games · ${CATEGORIES.map(c => `${c} ${u.ratings?.[c] ?? START_RATING}`).join(' · ')}</p>
            <p class="ad-bio">${u.custom?.bio ? `“${esc(u.custom.bio)}”` : '<span class="muted">No bio</span>'}</p></div></div>
          <div class="ad-imgs">
            <figure>${photo?.d ? `<img src="${photo.d}" alt="Profile photo">` : '<div class="ad-noimg">No photo</div>'}<figcaption>Photo</figcaption></figure>
            <figure class="wide">${banner?.d ? `<img src="${banner.d}" alt="Banner image">` : '<div class="ad-noimg">No banner image</div>'}<figcaption>Banner</figcaption></figure>
          </div>
          <div class="ad-actions">
            <button class="btn" data-rm-photo ${photo?.d ? '' : 'disabled'}>Remove photo</button>
            <button class="btn" data-rm-banner ${banner?.d ? '' : 'disabled'}>Remove banner</button>
            <button class="btn" data-rm-bio ${u.custom?.bio ? '' : 'disabled'}>Clear bio</button>
            ${uid === online.me.uid ? '' : ban ? '<button class="btn btn-primary" data-unban>Unban</button>' : '<input class="ad-reason" aria-label="Ban reason" placeholder="Reason (they will see it)" maxlength="120"><button class="btn btn-danger" data-ban>Ban</button>'}
          </div>
          ${ban ? `<p class="muted small">Banned ${timeAgo(ban.at)} by ${esc(ban.by)}${ban.reason ? `: “${esc(ban.reason)}”` : ''}</p>` : ''}
          <h3>Account</h3>
          <form class="fr-row ad-rename" novalidate><input name="name" aria-label="New username" placeholder="New username" maxlength="16" autocomplete="off" spellcheck="false" autocapitalize="off" value="${esc(u.name)}"><button class="btn">Change username</button></form>
          <p class="muted small">They sign in with the new name from then on. Their old games keep the old name.</p>
          <div class="ad-actions">
            <button class="btn" data-name-wait ${u.nameChangedAt ? '' : 'disabled'}>Let them rename now</button>
            ${uid === online.me.uid ? '' : ret ? '<button class="btn btn-primary" data-unretire>Bring back account</button>' : '<button class="btn btn-danger" data-retire>Retire account</button>'}
          </div>
          ${ret ? `<p class="muted small">Retired ${timeAgo(ret.at)}${ret.by === ret.name ? ' by themselves' : ` by ${esc(ret.by)}`}. It’s hidden from search, leaderboards and friends lists, and they can’t sign in.</p>` : ''}
          <h3>Custom titles</h3>
          <p class="muted small">Titles and frames you give show up on their Settings page for them to wear.</p>
          <ul class="people ad-titles ad-ptitles"></ul>
          <h3>Custom frames</h3>
          <ul class="people ad-titles ad-pframes"></ul>
        </div>`;
        paintTitles();
      }, failed);
    };
    pane.onsubmit = async e => {
      if (!e.target.matches('.ad-rename')) return;
      e.preventDefault();
      const card = e.target.closest('.ad-pcard'), btn = e.target.querySelector('button');
      btn.disabled = true;
      try {
        const why = await online.adminRename(card.dataset.uid, e.target.name.value);
        toast(why || `Renamed to ${e.target.name.value.trim()}.`);
      } catch (ex) { console.error(ex); toast('That didn’t work. Are the latest database rules published?'); }
      btn.disabled = false;
    };
    pane.querySelector('.ad-find form').onsubmit = async e => {
      e.stopPropagation();
      e.preventDefault();
      const q = e.target.q.value.trim();
      if (!q) return;
      const u = await online.findUser(q, { all: true }).catch(() => null);
      if (!u) { box.innerHTML = `<p class="hint">No player called “${esc(q)}”.</p>`; return; }
      open(u.uid);
    };
    pane.onclick = async e => {
      const b = e.target.closest('button');
      const pick = e.target.closest('[data-open]');
      if (pick) { e.preventDefault(); open(pick.dataset.open); box.scrollIntoView({ block: 'start' }); return; }
      if (!b) return;
      const card = b.closest('.ad-pcard');
      if (!card) return;
      const uid = card.dataset.uid, name = card.dataset.name;
      if ('rmPhoto' in b.dataset && confirmClick(b)) run(online.adminRemovePhoto(uid), 'Photo removed.');
      if ('rmBanner' in b.dataset && confirmClick(b)) run(online.adminRemoveBanner(uid), 'Banner removed.');
      if ('rmBio' in b.dataset && confirmClick(b)) run(online.adminClearBio(uid), 'Bio cleared.');
      if ('ban' in b.dataset && confirmClick(b, `Ban ${name}?`)) run(online.banUser(uid, name, card.querySelector('.ad-reason')?.value.trim()), `${name} is banned.`);
      if ('unban' in b.dataset) run(online.unbanUser(uid), `${name} is unbanned.`);
      if ('retire' in b.dataset && confirmClick(b, `Retire ${name}?`)) run(online.adminRetire(uid, name), `${name}’s account is retired.`);
      if ('unretire' in b.dataset) run(online.adminUnretire(uid), `${name}’s account is back.`);
      if ('nameWait' in b.dataset) run(online.adminResetNameWait(uid), `${name} can change their username now.`);
      const thing = b.dataset.kind === 'frames' ? 'Frame' : 'Title';
      if (b.dataset.give) run(online.adminGiveCustom(b.dataset.kind, uid, b.dataset.give), `${thing} given to ${name}.`);
      if (b.dataset.take && confirmClick(b)) run(online.adminTakeCustom(b.dataset.kind, uid, b.dataset.take), `${thing} taken back from ${name}.`);
    };
    const stopBans = online.watch('bans', v => {
      bans = v || {};
      const list = Object.entries(bans);
      pane.querySelector('.ad-bans').innerHTML = list.length ? list.map(([uid, b]) => `<li>${avatar(b.name, 32, uid)}<a class="person" href="#" data-open="${uid}"><b>${esc(b.name)}</b><span>${timeAgo(b.at)}${b.reason ? ` · ${esc(b.reason)}` : ''}</span></a></li>`).join('') : '<li class="hint">No one is banned.</li>';
      const open1 = box.querySelector('.ad-pcard');
      if (open1) open(open1.dataset.uid);
    }, failed);
    const stopRetired = online.watch('retired', v => {
      retiredNow = v || {};
      const list = Object.entries(retiredNow);
      pane.querySelector('.ad-retired').innerHTML = list.length ? list.map(([uid, r]) => `<li>${avatar(r.name, 32, uid)}<a class="person" href="#" data-open="${uid}"><b>${esc(r.name)}</b><span>${timeAgo(r.at)}${r.by === r.name ? ' · by themselves' : ` · by ${esc(r.by)}`}</span></a></li>`).join('') : '<li class="hint">No retired accounts.</li>';
      const open1 = box.querySelector('.ad-pcard');
      if (open1) open(open1.dataset.uid);
    }, failed);
    return () => { stopBans(); stopRetired(); unsubUser?.(); unsubGrants.forEach(f => f()); };
  }

  // ---------- games ----------
  function games() {
    let rows = [];
    const res = g => g.status !== 'over' ? `<span class="tag">${g.status === 'active' ? 'Playing' : esc(g.status || '?')}</span>`
      : g.result === '1-0' ? `${esc(g.wName)} won` : g.result === '0-1' ? `${esc(g.bName)} won` : 'Draw';
    const paint = () => {
      pane.innerHTML = `<p class="muted small">The last 200 games, newest first. Deleting a game also takes back the rating points and the win, loss or draw it gave both players.</p>
        ${rows.length ? `<table class="lb ad-games"><thead><tr><th>Players</th><th>Result</th><th class="hide-sm">Time</th><th class="hide-sm">When</th><th></th></tr></thead><tbody>
        ${rows.map(g => `<tr data-gid="${g.id}"><td><a href="#/game/${g.id}">${esc(g.wName || '?')} vs ${esc(g.bName || '?')}</a></td>
          <td>${res(g)}${g.status === 'over' && g.reason ? ` <span class="muted small">by ${esc(REASONS[g.reason] || g.reason)}</span>` : ''}</td>
          <td class="hide-sm">${g.tc ? esc(label(tc(g.tc))) : ''}${g.unrated ? ' <span class="muted small">unrated</span>' : ''}</td>
          <td class="hide-sm muted">${timeAgo(g.endedAt || g.createdAt)}</td>
          <td class="ad-row-btns"><button class="btn btn-sm btn-ghost" data-del>Delete</button></td></tr>`).join('')}
        </tbody></table>` : '<p class="hint">No games.</p>'}`;
    };
    pane.onclick = e => {
      const b = e.target.closest('[data-del]');
      if (b && confirmClick(b, 'Delete?')) { b.disabled = true; run(online.adminDeleteGame(b.closest('[data-gid]').dataset.gid), 'Game deleted.'); }
    };
    return online.watchQuery('games', 'endedAt', 200, r => { rows = r; paint(); }, failed);
  }

  // ---------- cheat watch ----------
  function cheats() {
    let flags = [];
    const KIND = { pair: 'Same opponent', quick: 'Quick losses', jump: 'Rating jump' };
    const paint = () => {
      pane.innerHTML = `<p class="muted small">Patterns in the last ${WATCH.days} days of rated games that can mean someone is boosting a rating, for example by playing a second account. They aren't proof: look at the games first. Deleting the games takes back the rating points and results they gave.</p>
        ${flags.length ? `<div class="ad-reports">${flags.map((f, i) => `
          <article class="card ad-report" data-i="${i}">
            <header><span class="ad-type ${f.kind === 'jump' ? 'idea' : 'bug'}">${KIND[f.kind]}</span>
              ${f.uids.map(u => `<a class="person" href="#/profile/${u}">${avatar(names[u], 24, u)}<b>${esc(names[u])}</b></a>`).join('')}</header>
            <p class="ad-text">${esc(f.text)}</p>
            <p class="small">${f.gids.slice(0, 12).map((g, j) => `<a href="#/game/${g}">Game ${j + 1}</a>`).join(' · ')}${f.gids.length > 12 ? ` · and ${f.gids.length - 12} more` : ''}</p>
            <footer><button class="btn btn-sm btn-ghost" data-del>Delete these ${f.gids.length} games</button></footer>
          </article>`).join('')}</div>` : '<p class="hint">Nothing looks odd this week.</p>'}`;
    };
    const names = {};
    pane.onclick = async e => {
      const b = e.target.closest('[data-del]');
      if (!b || !confirmClick(b, 'Delete them all?')) return;
      b.disabled = true;
      const f = flags[b.closest('[data-i]').dataset.i];
      run((async () => { for (const gid of f.gids) await online.adminDeleteGame(gid); })(), 'Games deleted.');
    };
    return online.watchQuery('games', 'endedAt', 500, rows => {
      for (const g of rows) { names[g.white] = g.wName; names[g.black] = g.bName; }
      flags = watchList(rows, Date.now());
      paint();
    }, failed);
  }

  // ---------- photos and banners ----------
  function images() {
    let photos = {}, banners = {};
    const names = new Map();
    const paint = async () => {
      const ids = new Set([...Object.keys(photos), ...Object.keys(banners)]);
      await Promise.all([...ids].filter(u => !names.has(u)).map(async u => names.set(u, (await online.getOnce(`users/${u}/name`).catch(() => null)) || '?')));
      const tile = (uid, d, kind) => `<figure class="ad-tile ${kind}" data-uid="${uid}" data-kind="${kind}"><button class="ad-shot" data-img="${uid}|${kind}"><img src="${d}" alt="${kind} of ${esc(names.get(uid))}" loading="lazy"></button>
        <figcaption><a href="#/profile/${uid}">${esc(names.get(uid))}</a><button class="btn btn-sm btn-ghost" data-rm>Remove</button></figcaption></figure>`;
      const ph = Object.entries(photos).filter(([, p]) => p?.d).sort((a, b) => b[1].v - a[1].v);
      const bn = Object.entries(banners).filter(([, p]) => p?.d).sort((a, b) => b[1].v - a[1].v);
      pane.innerHTML = `<h2 class="ad-h">Profile photos <span class="count">${ph.length}</span></h2>
        ${ph.length ? `<div class="ad-grid">${ph.map(([u, p]) => tile(u, p.d, 'photo')).join('')}</div>` : '<p class="hint">No uploaded photos.</p>'}
        <h2 class="ad-h">Banner images <span class="count">${bn.length}</span></h2>
        ${bn.length ? `<div class="ad-grid wide">${bn.map(([u, p]) => tile(u, p.d, 'banner')).join('')}</div>` : '<p class="hint">No uploaded banners.</p>'}`;
    };
    pane.onclick = e => {
      const b = e.target.closest('button');
      if (!b) return;
      const fig = b.closest('.ad-tile');
      if (b.dataset.img) { showImage(fig.querySelector('img').src); return; }
      if ('rm' in b.dataset && confirmClick(b)) run(fig.dataset.kind === 'photo' ? online.adminRemovePhoto(fig.dataset.uid) : online.adminRemoveBanner(fig.dataset.uid), 'Removed.');
    };
    const a = online.watch('photos', v => { photos = v || {}; paint(); }, failed);
    const b = online.watch('banners', v => { banners = v || {}; paint(); }, failed);
    return () => { a(); b(); };
  }

  // ---------- lobby chat ----------
  function chat() {
    return online.watchChat('lobby', 100, msgs => {
      pane.innerHTML = msgs.length ? `<p class="muted small">The last 100 lobby messages, newest first. Game chats can be deleted from inside the game.</p>
        <ul class="ad-chat">${msgs.slice().reverse().map(m => `<li data-id="${m.id}">${avatar(m.name, 28, m.uid)}<div><span class="chat-meta"><a href="#/profile/${m.uid}"><b>${esc(m.name)}</b></a> ${timeAgo(m.at)}</span><p>${esc(m.text)}</p></div><button class="btn btn-sm btn-ghost" data-del>Delete</button></li>`).join('')}</ul>`
        : '<p class="hint">No lobby messages.</p>';
    });
    // (delete handler below)
  }
  pane.addEventListener('click', e => {
    if (tab !== 'chat') return;
    const b = e.target.closest('[data-del]');
    if (b && confirmClick(b, 'Delete?')) run(online.deleteChat('lobby', b.closest('[data-id]').dataset.id));
  });

  // ---------- tournaments ----------
  function tournaments() {
    let rows = [];
    const paint = () => {
      pane.innerHTML = rows.length ? `<table class="lb ad-tn"><thead><tr><th>Tournament</th><th>Host</th><th>Status</th><th class="hide-sm">Players</th><th></th></tr></thead><tbody>
        ${rows.map(t => `<tr data-tid="${t.id}"><td><a href="#/t/${t.id}">${esc(t.icon || '🏆')} ${esc(t.name)}</a>${t.private ? ' <span class="tag">Invite only</span>' : ''}</td><td><a href="#/profile/${t.host}">${esc(t.hostName)}</a></td>
          <td>${esc(t.status)}</td><td class="hide-sm">${Object.keys(t.players || {}).length}/${t.max}</td>
          <td class="ad-row-btns">${t.status === 'open' || t.status === 'running' ? '<button class="btn btn-sm" data-cancel>Cancel</button>' : ''}<button class="btn btn-sm btn-ghost" data-del>Delete</button></td></tr>`).join('')}
        </tbody></table>` : '<p class="hint">No tournaments.</p>';
    };
    pane.onclick = e => {
      const b = e.target.closest('button');
      if (!b) return;
      const tid = b.closest('[data-tid]').dataset.tid;
      if ('cancel' in b.dataset && confirmClick(b)) run(online.adminCancelTournament(tid), 'Tournament cancelled.');
      if ('del' in b.dataset && confirmClick(b, 'Delete?')) run(online.adminDeleteTournament(tid), 'Tournament deleted.');
    };
    return online.watchQuery('tournaments', 'createdAt', 200, r => { rows = r; paint(); }, failed);
  }

  // ---------- custom titles and frames ----------
  function titles() {
    let kind = 'titles', colors = ['#ff5f6d', '#ffc371', '#3ec9ff'];
    pane.innerHTML = `
      <div class="card"><h2>Make a title or frame</h2>
        <div class="seg ad-kind">${[['titles', 'Title'], ['frames', 'Frame']].map(([k, n]) => `<button type="button" data-kind="${k}">${n}</button>`).join('')}</div>
        <form class="ad-title-form" novalidate>
          <input name="name" maxlength="20" aria-label="Name" autocomplete="off" required>
          <input type="color" name="color" value="#d4a017" aria-label="Colour">
          <select name="fx" aria-label="Effect">${TITLE_FX.map(f => `<option value="${f}">${FX_NAMES[f]}</option>`).join('')}</select>
          <span class="ad-title-prev"></span>
          <button class="btn btn-primary ad-make"></button>
        </form>
        <div class="ad-colors" hidden>
          <p class="muted small">The colours it cycles through, in order (2 to 6). Use the arrows to change the order.</p>
          <div class="ad-color-row"></div>
        </div>
        <p class="muted small">Then give it to players from their card on the Players tab. They wear it from their Settings page.</p>
      </div>
      <div class="card"><h2>Custom titles</h2><ul class="people ad-titles ad-list-titles"><li class="hint">Loading…</li></ul></div>
      <div class="card"><h2>Custom frames</h2><ul class="people ad-titles ad-list-frames"><li class="hint">Loading…</li></ul></div>`;
    const form = pane.querySelector('form'), $ = q => pane.querySelector(q);
    const read = () => ({ name: form.name.value.trim().slice(0, 20), color: form.color.value, fx: form.fx.value, ...(form.fx.value === 'colors' ? { colors } : {}) });
    const paintColors = () => {
      $('.ad-colors').hidden = form.fx.value !== 'colors';
      $('.ad-color-row').innerHTML = colors.map((c, i) => `<span class="ad-color">
        <button type="button" class="btn btn-sm btn-ghost" data-move="${i}" data-by="-1" ${i ? '' : 'disabled'} aria-label="Move earlier">‹</button>
        <input type="color" value="${c}" data-ci="${i}" aria-label="Colour ${i + 1}">
        <button type="button" class="btn btn-sm btn-ghost" data-move="${i}" data-by="1" ${i < colors.length - 1 ? '' : 'disabled'} aria-label="Move later">›</button>
        <button type="button" class="btn btn-sm btn-ghost" data-drop="${i}" ${colors.length > 2 ? '' : 'disabled'} aria-label="Remove colour ${i + 1}">×</button></span>`).join('')
        + (colors.length < 6 ? '<button type="button" class="btn btn-sm" data-add-color>+ Add colour</button>' : '');
    };
    const preview = () => {
      const d = { ...read(), name: read().name || (kind === 'titles' ? 'Preview' : 'P') };
      $('.ad-title-prev').innerHTML = kind === 'titles' ? titleHtml(d) : avatar(d.name, 48, { k: 'letter', c: 'forest', f: 'x', fd: d });
      $('.ad-colors').hidden = form.fx.value !== 'colors';
    };
    const paintKind = () => {
      pane.querySelectorAll('.ad-kind button').forEach(b => b.classList.toggle('on', b.dataset.kind === kind));
      form.name.placeholder = kind === 'titles' ? 'Title name, e.g. Club captain' : 'Frame name, e.g. Club colours';
      $('.ad-make').textContent = kind === 'titles' ? 'Create title' : 'Create frame';
      preview();
    };
    form.oninput = e => {
      if (e.target.dataset.ci != null) colors[+e.target.dataset.ci] = e.target.value;
      if (e.target.name === 'fx') paintColors();
      preview();
    };
    form.onchange = form.oninput;
    $('.ad-colors').oninput = form.oninput;
    paintColors();
    paintKind();
    form.onsubmit = async e => {
      e.preventDefault();
      const d = read();
      if (!d.name) { toast(`Give the ${kind === 'titles' ? 'title' : 'frame'} a name.`); return; }
      await run(online.adminCreateCustom(kind, d), `Made the ${kind === 'titles' ? 'title' : 'frame'} “${d.name}”.`);
      form.name.value = '';
      preview();
    };
    pane.onclick = e => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.parentElement.classList.contains('ad-kind')) { kind = b.dataset.kind; paintKind(); }
      if (b.dataset.move != null) { const i = +b.dataset.move, j = i + +b.dataset.by; [colors[i], colors[j]] = [colors[j], colors[i]]; paintColors(); preview(); }
      if (b.dataset.drop != null) { colors.splice(+b.dataset.drop, 1); paintColors(); preview(); }
      if ('addColor' in b.dataset) { colors.push('#ffffff'); paintColors(); preview(); }
      if (b.dataset.del && confirmClick(b, 'Delete it for everyone?')) run(online.adminDeleteCustom(b.dataset.list, b.dataset.del), 'Deleted.');
    };
    const list = k => v => {
      const rows = Object.entries(v || {}).sort((a, b) => (b[1].at || 0) - (a[1].at || 0));
      $(`.ad-list-${k}`).innerHTML = rows.length ? rows.map(([id, d]) => `<li>${showCustom(k, d)}<span class="muted small">${FX_NAMES[d.fx] || ''} · made by ${esc(d.by || '?')} ${timeAgo(d.at)}</span><button class="btn btn-sm btn-ghost" data-del="${id}" data-list="${k}">Delete</button></li>`).join('')
        : `<li class="hint">No custom ${k} yet.</li>`;
    };
    const stops = [online.watch('titles', list('titles'), failed), online.watch('customFrames', list('frames'), failed)];
    return () => stops.forEach(f => f());
  }

  function showImage(src) {
    const dlg = document.getElementById('dialog');
    dlg.innerHTML = `<form method="dialog" class="dlg ad-imgdlg"><img src="${src}" alt="Full size image"><div class="dlg-actions"><button class="btn" value="close">Close</button></div></form>`;
    dlg.showModal();
  }

  show();
}

// A pre-filled GitHub issue that asks Claude to work on a report. The repo is public,
// so the player's name is left out.
function claudeIssueUrl(r) {
  const first = r.text.split('\n')[0].slice(0, 70);
  const body = [
    `@claude ${r.type === 'bug' ? 'please fix this bug a player reported.' : 'please build this idea a player suggested, if it fits the site.'}`,
    '',
    r.text.split('\n').map(line => `> ${line}`).join('\n'),
    '',
    `Page: ${r.page || '#/'}`,
    `Device: ${device(r.ua) || 'unknown'}`,
    r.shot ? 'The player attached a screenshot (it is on the admin page; drag it in here if it helps).' : '',
    '',
    'Open a pull request with the change. Do not push to main.',
  ].join('\n');
  const title = `${r.type === 'bug' ? 'Bug' : 'Idea'}: ${first}`;
  return `https://github.com/${GITHUB_REPO}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
}

function device(ua = '') {
  const os = /iPhone|iPad/.test(ua) ? 'iPhone/iPad' : /Android/.test(ua) ? 'Android' : /CrOS/.test(ua) ? 'Chromebook' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : '';
  const br = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : '';
  return [br, os].filter(Boolean).join(' on ');
}
