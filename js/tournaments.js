// Tournament pages: the list, the create form, and the tournament itself (bracket, crosstable,
// Swiss rounds, standings, your match with a ready check, host controls and chat).
import { TIME_CONTROLS, tc, label, category } from './logic.js';
import { esc, avatar, toast, icon, timeAgo, confetti, BANNERS, bannerBg } from './ui.js';
import { FORMATS, standings, currentMatch, roundName, koRounds, matchId, podium } from './tourney.js';
import { mountChat } from './chat.js';
import { clean } from './chat.js';
import { sound } from './sound.js';

const ICONS = ['🏆', '👑', '⚔️', '🔥', '⚡', '🐉', '🦁', '🌲', '🍀', '🎯', '🚀', '💎', '🧠', '🍕', '🌙', '❄️'];
const GROUPS = [['bullet', 'Bullet'], ['blitz', 'Blitz'], ['rapid', 'Rapid'], ['daily', 'Daily']];
const cap = s => s[0].toUpperCase() + s.slice(1);
const players = t => Object.keys(t.players || {});
const half = p => (p % 1 ? `${Math.floor(p) || ''}½` : String(p));

function chips(t) {
  const tcObj = tc(t.tc);
  const out = [
    `<span class="chip-s">${icon(category(tcObj))}${label(tcObj)}</span>`,
    `<span class="chip-s">${formatIcon(t.format)}${FORMATS[t.format].name}</span>`,
  ];
  if (t.format === 'ko' && t.bestOf > 1) out.push(`<span class="chip-s">Best of ${t.bestOf}</span>`);
  if (t.format === 'swiss') out.push(`<span class="chip-s">${t.rounds} rounds</span>`);
  if (t.format === 'rr' && t.double) out.push('<span class="chip-s">Double</span>');
  out.push(`<span class="chip-s">${t.rated ? 'Rated' : 'Casual'}</span>`);
  if (t.private) out.push('<span class="chip-s">Invite only</span>');
  return out.join('');
}

function formatIcon(f) {
  const p = {
    ko: '<path d="M3 5h5v4H3zM3 15h5v4H3zM8 7h3v10H8M11 12h4M15 10h6v4h-6z"/>',
    rr: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18M15 3v18"/>',
    swiss: '<path d="M4 6h7M4 12h7M4 18h7M14 6h6M14 12h6M14 18h6"/>',
  };
  return `<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${p[f]}</svg>`;
}

function statusPill(t) {
  if (t.status === 'open') return t.startAt ? `<span class="pill open">Starts ${startText(t.startAt)}</span>` : '<span class="pill open">Open</span>';
  if (t.status === 'running') return `<span class="pill live"><span class="live-dot"></span>Live${t.format !== 'ko' ? ` · Round ${t.round || 1}` : ''}</span>`;
  if (t.status === 'cancelled') return '<span class="pill">Cancelled</span>';
  return `<span class="pill done">Finished</span>`;
}

function startText(ts) {
  const d = new Date(ts), now = new Date();
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (d.toDateString() === now.toDateString()) return `today ${time}`;
  return `${d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })} ${time}`;
}

// ---------- list ----------

export function tournamentsView(view, { online, cleanups, nav }) {
  let tab = 'live';
  view.innerHTML = `
  <section class="tn-list-page">
    <header class="page-head tn-head">
      <div><h1>${formatIcon('ko')}Tournaments</h1><p class="muted">Run your own bracket, round robin or Swiss. Invite the whole school or just your friends.</p></div>
      <a class="btn btn-primary btn-lg" href="#/tournaments/new">${icon('trophy')}Create tournament</a>
    </header>
    <div class="seg" role="tablist">
      <button data-tab="live" class="on">Open and live</button><button data-tab="mine">Mine</button><button data-tab="done">Finished</button>
    </div>
    <div class="tn-grid"><p class="hint">Loading…</p></div>
  </section>`;
  let rows = [], loaded = false, failed = false;
  const paint = () => {
    const grid = view.querySelector('.tn-grid');
    if (failed) { grid.innerHTML = '<div class="empty tn-empty"><h3>Couldn’t load tournaments</h3><p class="muted">The database refused the request. The site owner needs to publish the latest database rules in Firebase.</p></div>'; return; }
    if (!loaded) { grid.innerHTML = '<p class="hint">Loading…</p>'; return; }
    const me = online.me.uid;
    const list = rows.filter(t => {
      const mine = t.host === me || t.players?.[me];
      if (t.private && !mine) return false;
      if (tab === 'mine') return mine;
      if (tab === 'done') return t.status === 'done';
      return t.status === 'open' || t.status === 'running';
    });
    // Mine: open and live ones first; finished lists put the latest finish first.
    if (tab !== 'live') list.sort((a, b) => (a.status === 'done') - (b.status === 'done') || (b.finishedAt || 0) - (a.finishedAt || 0));
    const empty = {
      live: ['No tournaments running right now', 'Start one and send the link to your friends.'],
      mine: ['You haven’t joined or hosted any tournaments', 'Join one from Open and live, or start your own.'],
      done: ['No finished tournaments yet', 'When a tournament ends, its winner shows up here.'],
    }[tab];
    view.querySelector('.tn-grid').innerHTML = list.length ? list.map(card).join('') : `
      <div class="empty tn-empty">${formatIcon('ko')}<h3>${empty[0]}</h3>
      <p class="muted">${empty[1]}</p><a class="btn btn-primary" href="#/tournaments/new">Create tournament</a></div>`;
  };
  const card = t => {
    const n = players(t).length;
    const winner = t.winner ? t.players?.[t.winner]?.name : null;
    return `<a class="tn-card" href="#/t/${t.id}">
      <div class="tn-card-banner" style="background:${bannerBg(t.banner)}"><span class="tn-icon">${esc(t.icon || '🏆')}</span>${statusPill(t)}</div>
      <div class="tn-card-body">
        <h3>${esc(t.name)}</h3>
        <div class="chips">${chips(t)}</div>
        <div class="tn-card-foot">
          <span class="tn-host">${avatar(t.hostName, 22, t.host)}${esc(t.hostName)}</span>
          ${winner ? `<span class="tn-winner">🏆 ${esc(winner)}</span>` : `<span class="tn-count"><b>${n}</b>/${t.max} players</span>`}
        </div>
      </div></a>`;
  };
  view.querySelector('.seg').onclick = e => {
    const b = e.target.closest('[data-tab]');
    if (!b) return;
    tab = b.dataset.tab;
    view.querySelectorAll('.seg button').forEach(x => x.classList.toggle('on', x === b));
    paint();
  };
  cleanups.push(online.watchQuery('tournaments', 'createdAt', 60, r => { loaded = true; failed = false; rows = r.filter(t => t.status !== 'cancelled'); paint(); }, () => { failed = true; paint(); }));
}

// ---------- create ----------

export function createTournamentView(view, { online, nav }) {
  const o = {
    name: `${online.me.name}’s Tournament`, desc: '', icon: '🏆', banner: 'gold', format: 'ko', tc: '5+0', rated: true,
    bestOf: 1, thirdPlace: true, double: false, rounds: 4, max: 8, seeding: 'rating', noShow: 5,
    private: false, startMode: 'manual', startAt: '', prize: '', hostPlays: true, minRating: '', maxRating: '',
  };
  const MAX = { ko: [4, 8, 16, 32, 64], rr: [3, 4, 5, 6, 8, 10, 12], swiss: [8, 16, 32, 64] };
  view.innerHTML = `
  <section class="tn-create">
    <header class="page-head"><h1>${icon('trophy')}Create a tournament</h1><p class="muted">You’re the organizer. Pick the rules, share the link, and press start when everyone’s in.</p></header>
    <div class="tc-grid">
      <form class="tc-form" novalidate>
        <div class="card cz-section">
          <h2>Basics</h2>
          <label class="field-label" for="tn-name">Name</label>
          <input id="tn-name" name="name" maxlength="40" required>
          <label class="field-label" for="tn-desc">Description <span class="opt">optional</span></label>
          <input id="tn-desc" name="desc" maxlength="160" placeholder="e.g. Lunch blitz showdown. Winner gets bragging rights.">
          <label class="field-label" for="tn-prize">Prize <span class="opt">optional</span></label>
          <input id="tn-prize" name="prize" maxlength="60" placeholder="e.g. Eternal glory + first pick at pizza">
          <h3>Icon</h3>
          <div class="emoji-grid tn-icons">${ICONS.map(e => `<button type="button" data-icon="${e}">${e}</button>`).join('')}</div>
          <h3>Banner</h3>
          <div class="cz-banners">${BANNERS.map(b => `<button type="button" class="banner-sw" data-banner="${b.id}" style="--bn:${b.bg}"><span>${b.name}</span></button>`).join('')}</div>
        </div>
        <div class="card cz-section">
          <h2>Format</h2>
          <div class="fmt-cards">${Object.entries(FORMATS).map(([k, f]) => `<button type="button" class="fmt-card" data-format="${k}"><span class="fmt-art fmt-${k}"></span><b>${f.name}</b><small>${f.blurb}</small></button>`).join('')}</div>
          <div class="fmt-opts"></div>
        </div>
        <div class="card cz-section">
          <h2>Time control</h2>
          <div class="tc-picker tn-tc">${GROUPS.map(([cat, name]) => `<div class="tc-group"><div class="tc-label">${icon(cat)}${name}</div><div class="tc-row">${TIME_CONTROLS.filter(t => category(t) === cat).map(t => `<button type="button" class="tc" data-tc="${t.id}">${label(t)}</button>`).join('')}</div></div>`).join('')}</div>
        </div>
        <div class="card cz-section">
          <h2>Rules</h2>
          <div class="cz-toggles">
            <label class="cz-toggle"><span><b>Rated</b><small>Games count toward everyone’s rating</small></span><input type="checkbox" class="switch" name="rated"></label>
            <label class="cz-toggle"><span><b>I’m playing too</b><small>Join your own tournament as a player</small></span><input type="checkbox" class="switch" name="hostPlays"></label>
          </div>
          <h3>Seeding</h3>
          <div class="seg" data-seg="seeding"><button type="button" data-v="rating">By rating</button><button type="button" data-v="random">Random draw</button></div>
          <h3>No-show forfeit</h3>
          <p class="muted small">If someone doesn’t press Ready in time, their opponent can claim the win.</p>
          <div class="seg" data-seg="noShow"><button type="button" data-v="0">Off</button><button type="button" data-v="2">2 min</button><button type="button" data-v="5">5 min</button><button type="button" data-v="10">10 min</button></div>
          <h3>Rating range <span class="opt">optional</span></h3>
          <div class="range-row"><input name="minRating" type="number" min="100" max="3000" step="50" placeholder="Min"><span>to</span><input name="maxRating" type="number" min="100" max="3000" step="50" placeholder="Max"></div>
        </div>
        <div class="card cz-section">
          <h2>Entry and start</h2>
          <h3>Who can join</h3>
          <div class="seg" data-seg="private"><button type="button" data-v="false">Anyone at TGS</button><button type="button" data-v="true">Invite link only</button></div>
          <h3>Start</h3>
          <div class="seg" data-seg="startMode"><button type="button" data-v="manual">When I press start</button><button type="button" data-v="time">At a set time</button></div>
          <input name="startAt" type="datetime-local" class="start-at" hidden>
        </div>
        <p class="form-error" role="alert"></p>
        <button class="btn btn-primary btn-xl tc-submit" type="submit"><span>Create tournament</span></button>
      </form>
      <aside class="tc-preview">
        <p class="field-label">Preview</p>
        <div class="tn-card preview"></div>
        <div class="card tc-summary"></div>
      </aside>
    </div>
  </section>`;
  const $ = s => view.querySelector(s);
  const form = $('form');
  form.name.value = o.name;

  const fmtOpts = () => {
    const el = $('.fmt-opts');
    if (!MAX[o.format].includes(o.max)) o.max = MAX[o.format][1];
    let html = `<h3>Max players</h3><div class="seg" data-seg="max">${MAX[o.format].map(n => `<button type="button" data-v="${n}">${n}</button>`).join('')}</div>`;
    if (o.format === 'ko') html += `<h3>Match length</h3><div class="seg" data-seg="bestOf"><button type="button" data-v="1">1 game</button><button type="button" data-v="3">Best of 3</button><button type="button" data-v="5">Best of 5</button></div>
      <p class="muted small">Tied matches go to sudden-death games until someone wins.</p>
      <div class="cz-toggles"><label class="cz-toggle"><span><b>Third-place match</b><small>The two semifinal losers play for bronze</small></span><input type="checkbox" class="switch" name="thirdPlace" ${o.thirdPlace ? 'checked' : ''}></label></div>`;
    if (o.format === 'rr') html += `<h3>Games per pairing</h3><div class="seg" data-seg="double"><button type="button" data-v="false">Single (play once)</button><button type="button" data-v="true">Double (once as each color)</button></div>`;
    if (o.format === 'swiss') html += `<h3>Rounds</h3><div class="seg" data-seg="rounds">${[3, 4, 5, 6, 7, 9].map(n => `<button type="button" data-v="${n}">${n}</button>`).join('')}</div>`;
    el.innerHTML = html;
  };

  const paint = () => {
    view.querySelectorAll('[data-format]').forEach(b => b.classList.toggle('on', b.dataset.format === o.format));
    view.querySelectorAll('[data-icon]').forEach(b => b.classList.toggle('on', b.dataset.icon === o.icon));
    view.querySelectorAll('[data-banner]').forEach(b => b.classList.toggle('on', b.dataset.banner === o.banner));
    view.querySelectorAll('[data-tc]').forEach(b => b.classList.toggle('on', b.dataset.tc === o.tc));
    view.querySelectorAll('[data-seg]').forEach(seg => seg.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === String(o[seg.dataset.seg]))));
    form.rated.checked = o.rated; form.hostPlays.checked = o.hostPlays;
    $('.start-at').hidden = o.startMode !== 'time';
    const t = { ...o, id: 'x', hostName: online.me.name, host: online.me.uid, status: 'open', players: o.hostPlays ? { me: 1 } : {}, startAt: o.startMode === 'time' && o.startAt ? new Date(o.startAt).getTime() : null };
    $('.tn-card.preview').innerHTML = `
      <div class="tn-card-banner" style="background:${bannerBg(o.banner)}"><span class="tn-icon">${esc(o.icon)}</span>${statusPill(t)}</div>
      <div class="tn-card-body"><h3>${esc(o.name || 'Untitled')}</h3><div class="chips">${chips(t)}</div>
      ${o.desc ? `<p class="muted small">${esc(o.desc)}</p>` : ''}${o.prize ? `<p class="tn-prize">🎁 ${esc(o.prize)}</p>` : ''}
      <div class="tn-card-foot"><span class="tn-host">${avatar(online.me.name, 22, online.me.uid)}${esc(online.me.name)}</span><span class="tn-count"><b>${o.hostPlays ? 1 : 0}</b>/${o.max} players</span></div></div>`;
    const games = o.format === 'ko' ? `${Math.log2(nextPow(o.max))} rounds of knockout` : o.format === 'rr' ? `up to ${(o.max - 1) * (o.double ? 2 : 1)} games each` : `${o.rounds} rounds`;
    const per = tc(o.tc);
    const mins = per.days ? null : Math.round((per.base * 2 + per.inc * 80) / 60);
    $('.tc-summary').innerHTML = `<h2>At a glance</h2><ul class="glance">
      <li><b>${FORMATS[o.format].name}</b> for up to ${o.max} players: ${games}.</li>
      <li>${label(per)} games${mins ? `, about ${mins} min each` : ''}.</li>
      ${o.format === 'ko' && o.bestOf > 1 ? `<li>Each match is best of ${o.bestOf}.</li>` : ''}
      <li>${o.rated ? 'Rated: ratings go up and down.' : 'Casual: ratings stay the same.'}</li>
      <li>${o.noShow ? `Players get ${o.noShow} minutes to press Ready.` : 'No no-show forfeits.'}</li>
      <li>${o.private ? 'Only people with the invite link can join.' : 'Anyone at TGS can join.'}</li></ul>`;
  };
  const nextPow = n => { let p = 2; while (p < n) p *= 2; return p; };

  view.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b || b.type === 'submit') return;
    const d = b.dataset;
    if (d.format) { o.format = d.format; fmtOpts(); }
    else if (d.icon) o.icon = d.icon;
    else if (d.banner) o.banner = d.banner;
    else if (d.tc) o.tc = d.tc;
    else if (d.v !== undefined) {
      const key = b.closest('[data-seg]').dataset.seg;
      o[key] = d.v === 'true' ? true : d.v === 'false' ? false : /^\d+$/.test(d.v) ? +d.v : d.v;
    } else return;
    sound.play('premove');
    paint();
  });
  form.addEventListener('input', e => {
    const f = e.target;
    if (f.type === 'checkbox') o[f.name] = f.checked;
    else if (f.name) o[f.name] = f.value;
    paint();
  });
  form.onsubmit = async e => {
    e.preventDefault();
    const err = $('.form-error');
    const name = clean(o.name.trim());
    if (name.length < 3) { err.textContent = 'Give your tournament a name (3 or more characters).'; return; }
    let startAt = null;
    if (o.startMode === 'time') {
      startAt = new Date(o.startAt).getTime();
      if (!startAt || startAt < Date.now()) { err.textContent = 'Pick a start time in the future.'; return; }
    }
    const min = +o.minRating || null, max = +o.maxRating || null;
    if (min && max && min > max) { err.textContent = 'The minimum rating is higher than the maximum.'; return; }
    const btn = $('.tc-submit');
    btn.disabled = true; btn.classList.add('loading');
    const data = {
      name, desc: clean(o.desc.trim()), prize: clean(o.prize.trim()), icon: o.icon, banner: o.banner, format: o.format, tc: o.tc, rated: o.rated,
      max: o.max, seeding: o.seeding, noShow: o.noShow, private: o.private, hostPlays: o.hostPlays,
      ...(o.format === 'ko' ? { bestOf: o.bestOf, thirdPlace: o.thirdPlace } : {}),
      ...(o.format === 'rr' ? { double: o.double } : {}),
      ...(o.format === 'swiss' ? { rounds: o.rounds } : {}),
      ...(startAt ? { startAt } : {}), ...(min ? { minRating: min } : {}), ...(max ? { maxRating: max } : {}),
    };
    try {
      const tid = await online.createTournament(data);
      sound.play('start');
      nav(`#/t/${tid}`);
    } catch (ex) {
      console.error(ex);
      err.textContent = 'Could not create the tournament. Have the new database rules been published?';
      btn.disabled = false; btn.classList.remove('loading');
    }
  };
  fmtOpts();
  paint();
}

// ---------- one tournament ----------

export function tournamentView(view, tid, { online, cleanups, nav }) {
  const me = online.me.uid;
  const code = new URLSearchParams(location.hash.split('?')[1]).get('code');
  let t = null, tab = null, chat = null, zoom = +(localStorage.getItem('bracketZoom') || 1);
  const gameWatch = new Map();
  view.innerHTML = '<div class="loading-page"><div class="spinner"></div></div>';

  const isHost = () => t?.host === me;
  const isPlayer = () => !!t?.players?.[me];
  const pname = uid => t.players?.[uid]?.name || '?';

  function render() {
    if (!t) { view.innerHTML = '<div class="empty"><h3>Tournament not found</h3><a class="btn btn-primary" href="#/tournaments">All tournaments</a></div>'; return; }
    const tabs = t.status === 'open' ? ['players', 'chat'] : t.format === 'ko' ? ['bracket', 'standings', 'chat'] : t.format === 'rr' ? ['table', 'standings', 'chat'] : ['rounds', 'standings', 'chat'];
    if (!tabs.includes(tab)) tab = tabs[0];
    const first = !view.querySelector('.tn-page');
    if (first) {
      view.innerHTML = `
      <section class="tn-page">
        <header class="card tn-hero"></header>
        <div class="tn-champ" hidden></div>
        <div class="tn-mymatch" hidden></div>
        <div class="tn-layout">
          <div class="tn-main card">
            <div class="seg tn-tabs" role="tablist"></div>
            <div class="tn-pane"></div>
          </div>
          <aside class="tn-side">
            <div class="card tn-chat-card"><h2>Chat</h2><div class="tn-chat"></div></div>
          </aside>
        </div>
      </section>`;
    }
    paintHero();
    paintChampion();
    paintMyMatch();
    view.querySelector('.tn-tabs').innerHTML = tabs.filter(x => x !== 'chat').map(x => `<button data-tab="${x}" class="${x === tab ? 'on' : ''}">${{ players: 'Players', bracket: 'Bracket', standings: 'Standings', table: 'Crosstable', rounds: 'Rounds' }[x]}</button>`).join('');
    paintPane();
    if (!chat) chat = mountChat(view.querySelector('.tn-chat'), { room: `t_${tid}`, online, canSend: isPlayer() || isHost() });
  }

  function paintHero() {
    const n = players(t).length;
    const canJoin = t.status === 'open' && !isPlayer() && n < t.max;
    const link = `${location.href.split('#')[0]}#/t/${tid}${t.private ? `?code=${t.code}` : ''}`;
    view.querySelector('.tn-hero').innerHTML = `
      <div class="tn-hero-banner" style="background:${bannerBg(t.banner)}"><span class="tn-hero-icon">${esc(t.icon || '🏆')}</span></div>
      <div class="tn-hero-body">
        <div class="tn-hero-top">
          <div class="tn-title">
            <h1>${esc(t.name)}</h1>
            <p class="muted">Hosted by <a href="#/profile/${t.host}">${esc(t.hostName)}</a> · ${n}/${t.max} players${t.status === 'open' && t.startAt ? ` · starts ${startText(t.startAt)}` : ''}</p>
          </div>
          ${statusPill(t)}
        </div>
        <div class="chips">${chips(t)}</div>
        ${t.desc ? `<p class="tn-desc">${esc(t.desc)}</p>` : ''}
        ${t.prize ? `<p class="tn-prize">🎁 <b>Prize:</b> ${esc(t.prize)}</p>` : ''}
        ${t.status === 'open' && t.startAt ? `<div class="countdown" data-at="${t.startAt}"></div>` : ''}
        <div class="tn-actions">
          ${canJoin ? '<button class="btn btn-primary btn-lg" data-act="join">Join tournament</button>' : ''}
          ${t.status === 'open' && isPlayer() ? '<button class="btn" data-act="leave">Leave</button>' : ''}
          ${t.status === 'open' && isHost() ? `<button class="btn btn-primary btn-lg" data-act="start" ${n < 2 ? 'disabled title="Needs at least 2 players"' : ''}>Start now</button>` : ''}
          ${t.status === 'open' ? `<button class="btn" data-act="copy" data-link="${esc(link)}">${t.private ? 'Copy invite link' : 'Copy link'}</button>` : ''}
          ${isHost() && (t.status === 'open' || t.status === 'running') ? '<button class="btn btn-ghost" data-act="cancel">Cancel tournament</button>' : ''}
        </div>
      </div>`;
    tickCountdown();
  }

  function paintChampion() {
    const el = view.querySelector('.tn-champ');
    if (t.status !== 'done') { el.hidden = true; return; }
    const top = podium(t);
    el.hidden = false;
    const step = (uid, place) => uid ? `<div class="pod pod-${place}">${avatar(pname(uid), place === 1 ? 84 : 62, uid)}<b>${esc(pname(uid))}</b><div class="pod-step"><span>${place}</span></div></div>` : '<div class="pod"></div>';
    el.innerHTML = `<div class="card champ-card"><p class="champ-label">🏆 Champion</p><h2>${esc(pname(top[0]))}</h2>
      <div class="podium">${step(top[1], 2)}${step(top[0], 1)}${step(top[2], 3)}</div></div>`;
    if (!el.dataset.shown) { el.dataset.shown = '1'; setTimeout(() => confetti(el.querySelector('.champ-card')), 200); }
    const place = top.indexOf(me) + 1;
    if (place) online.awardTrophy(tid, t, place).then(isNew => { if (isNew) toast(place === 1 ? 'You won the tournament! A trophy and the Champion frame are on your profile.' : `You finished #${place}! A trophy is on your profile.`, { timeout: 6000 }); });
  }

  // Your match: ready check, live game link, no-show claim.
  function paintMyMatch() {
    const el = view.querySelector('.tn-mymatch');
    const cm = isPlayer() ? currentMatch(t, me) : null;
    const out = t.status === 'running' && isPlayer() && !cm && !Object.values(t.matches || {}).some(m => (m.a === me || m.b === me) && m.status === 'wait');
    if (!cm) {
      el.hidden = !(t.status === 'running' && isPlayer());
      if (!el.hidden) el.innerHTML = `<div class="card mm-card mm-wait"><b>${out ? (t.format === 'ko' ? 'You’re out. Thanks for playing!' : 'You’re done for this round.') : 'Waiting for your next opponent…'}</b><span class="muted">${out ? 'Stick around and watch the rest.' : 'You’ll get a notification when your match is ready.'}</span></div>`;
      return;
    }
    const { mid, m } = cm;
    const side = m.a === me ? 'a' : 'b', oside = side === 'a' ? 'b' : 'a', opp = m[oside];
    const iReady = !!m.ready?.[me], theyReady = !!m.ready?.[opp];
    const left = t.noShow ? Math.max(0, (m.readyAt || 0) + t.noShow * 60000 - online.serverNow()) : null;
    let action;
    if (m.status === 'live' && m.gid) action = `<a class="btn btn-primary btn-lg pulse" href="#/game/${m.gid}">Your game is live: play</a>`;
    else if (!iReady) action = '<button class="btn btn-primary btn-lg pulse" data-act="ready">I’m ready</button>';
    else if (!theyReady) action = `<span class="mm-status"><span class="spinner sm"></span>Waiting for ${esc(pname(opp))} to press Ready…</span>${left === 0 ? '<button class="btn" data-act="claim">Claim win (no-show)</button>' : left != null ? `<span class="muted small mm-noshow" data-left="${(m.readyAt || 0) + t.noShow * 60000}"></span>` : ''}`;
    else action = '<span class="mm-status"><span class="spinner sm"></span>Starting your game…</span>';
    const games = t.format === 'ko' && (t.bestOf || 1) > 1 ? `<span class="mm-score">${m.pts.a === undefined ? 0 : m.pts[side]} – ${m.pts[oside] || 0}</span>` : '';
    el.hidden = false;
    el.innerHTML = `<div class="card mm-card ${m.status === 'live' ? 'live' : ''}">
      <span class="mm-round">${m.third ? 'Third-place match' : roundName(t, m.r)}${t.format === 'ko' && t.bestOf > 1 ? ` · game ${m.n + 1}` : ''}</span>
      <div class="mm-vs">
        <div class="mm-p ${iReady ? 'is-ready' : ''}">${avatar(pname(me), 52, me)}<b>You</b>${iReady ? '<small>Ready</small>' : ''}</div>
        <div class="mm-mid"><span>VS</span>${games}</div>
        <div class="mm-p ${theyReady ? 'is-ready' : ''}">${avatar(pname(opp), 52, opp)}<b>${esc(pname(opp))}</b>${theyReady ? '<small>Ready</small>' : ''}</div>
      </div>
      <div class="mm-action">${action}</div>
    </div>`;
    tickNoShow();
    // Both ready: whichever browser gets here first makes the game.
    if (m.status === 'ready' && iReady && theyReady && !m.gid) online.launchMatchGame(tid, mid).catch(e => console.error(e));
    // Game just started: jump in (once).
    if (m.status === 'live' && m.gid && sessionStorage.getItem(`went:${m.gid}`) !== '1') {
      sessionStorage.setItem(`went:${m.gid}`, '1');
      sound.play('start');
      nav(`#/game/${m.gid}`);
    }
  }

  function paintPane() {
    const pane = view.querySelector('.tn-pane');
    if (tab === 'players') pane.innerHTML = playersPane();
    if (tab === 'bracket') { pane.innerHTML = bracketPane(); drawConnectors(); }
    if (tab === 'standings') pane.innerHTML = standingsPane();
    if (tab === 'table') pane.innerHTML = crosstablePane();
    if (tab === 'rounds') pane.innerHTML = roundsPane();
  }

  function playersPane() {
    const list = players(t).sort((a, b) => t.players[b].rating - t.players[a].rating);
    if (!list.length) return '<p class="hint">No one has joined yet. Share the link!</p>';
    return `<ul class="tn-players">${list.map((u, i) => `<li><span class="seed">${i + 1}</span>${avatar(pname(u), 32, u)}<a href="#/profile/${u}"><b>${esc(pname(u))}</b></a><span class="muted">${t.players[u].rating}</span>${u === t.host ? '<span class="tag">Host</span>' : ''}${isHost() && u !== me ? `<button class="btn btn-sm btn-ghost" data-kick="${u}">Remove</button>` : ''}</li>`).join('')}</ul>
      <p class="muted small">${t.seeding === 'random' ? 'Seeds are drawn at random when the tournament starts.' : 'Seeded by rating when the tournament starts.'}</p>`;
  }

  // ---------- bracket ----------
  const W = 216, H = 64, GAP = 60, SLOT = 82, TOP = 34;
  function bracketPane() {
    const R = koRounds(t), size = 2 ** R;
    const seedOf = Object.fromEntries((t.seeds || []).map((u, i) => [u, i + 1]));
    const pos = (r, i) => ({ x: (r - 1) * (W + GAP), y: TOP + ((i + 0.5) * 2 ** (r - 1)) * SLOT - H / 2 });
    let html = '';
    for (let r = 1; r <= R; r++) html += `<div class="bk-head" style="left:${(r - 1) * (W + GAP)}px;width:${W}px">${roundName(t, r)}</div>`;
    for (let r = 1; r <= R; r++) {
      for (let i = 0; i < size / 2 ** r; i++) {
        const mid = matchId(r, i), m = t.matches[mid];
        if (m) html += matchCard(mid, m, pos(r, i), seedOf);
      }
    }
    const fp = pos(R, 0);
    const champ = t.winner;
    html += `<div class="bk-head" style="left:${R * (W + GAP)}px;width:${W - 40}px">Champion</div>
      <div class="bk-champ ${champ ? 'won' : ''}" style="left:${R * (W + GAP)}px;top:${fp.y - 14}px">
        <span class="bk-trophy">🏆</span>${champ ? `${avatar(pname(champ), 30, champ)}<b>${esc(pname(champ))}</b>` : '<span class="muted">To be decided</span>'}</div>`;
    let height = TOP + (size / 2) * SLOT;
    if (t.matches.third) {
      const tp = { x: fp.x, y: fp.y + H + 70 };
      html += `<div class="bk-head third" style="left:${tp.x}px;top:${tp.y - 26}px;width:${W}px">Third place</div>${matchCard('third', t.matches.third, tp, seedOf)}`;
      height = Math.max(height, tp.y + H + 20);
    }
    const width = R * (W + GAP) + W;
    return `<div class="bk-tools"><button class="btn btn-sm btn-icon" data-zoom="-1" aria-label="Zoom out">−</button><button class="btn btn-sm btn-icon" data-zoom="1" aria-label="Zoom in">+</button><span class="muted small">Hover a name to trace their path</span></div>
      <div class="bk-wrap"><div class="bracket" style="width:${width}px;height:${height}px;--z:${zoom}"><svg class="bk-lines" width="${width}" height="${height}"></svg>${html}</div></div>`;
  }

  function matchCard(mid, m, p, seedOf) {
    const row = side => {
      const u = m[side];
      const won = m.winner === side && (m.status === 'done' || m.status === 'bye');
      const lost = m.winner && m.winner !== side && m.status === 'done';
      if (!u) return `<div class="bk-row empty"><span class="bk-seed"></span><span class="bk-name">${m.status === 'bye' ? 'Bye' : '—'}</span></div>`;
      const score = m.status === 'bye' ? '' : t.bestOf > 1 || m.n ? (m.pts?.[side] ?? 0) : '';
      return `<div class="bk-row ${won ? 'won' : ''} ${lost ? 'lost' : ''} ${u === me ? 'me' : ''}" data-uid="${u}"><span class="bk-seed">${seedOf[u] || ''}</span>${avatar(pname(u), 22, u)}<span class="bk-name">${esc(pname(u))}</span><span class="bk-score">${score === '' ? '' : half(score)}</span></div>`;
    };
    const live = m.status === 'live' && m.gid;
    const tag = live ? `<a class="bk-live" href="#/game/${m.gid}"><span class="live-dot"></span>LIVE</a>` : m.forfeit ? '<span class="bk-tag">forfeit</span>' : m.status === 'ready' && m.a && m.b ? '<span class="bk-tag">up next</span>' : '';
    return `<div class="bk-match ${m.status} ${live ? 'is-live' : ''}" data-mid="${mid}" style="left:${p.x}px;top:${p.y}px;width:${W}px;height:${H}px">${row('a')}${row('b')}${tag}</div>`;
  }

  // Elbow lines from each match to the next round; the winner's path lights up.
  function drawConnectors() {
    const svg = view.querySelector('.bk-lines');
    if (!svg) return;
    const R = koRounds(t), size = 2 ** R;
    const cy = (r, i) => TOP + ((i + 0.5) * 2 ** (r - 1)) * SLOT;
    let d = '', lit = '';
    for (let r = 1; r <= R; r++) {
      for (let i = 0; i < size / 2 ** r; i++) {
        const m = t.matches[matchId(r, i)];
        const x1 = (r - 1) * (W + GAP) + W, y1 = cy(r, i);
        const x2 = r * (W + GAP), y2 = r === R ? y1 : cy(r + 1, Math.floor(i / 2));
        const xm = x1 + GAP / 2, rad = Math.min(8, Math.abs(y2 - y1) / 2);
        const dir = Math.sign(y2 - y1);
        const path = dir ? `M${x1} ${y1}H${xm - rad}Q${xm} ${y1} ${xm} ${y1 + dir * rad}V${y2 - dir * rad}Q${xm} ${y2} ${xm + rad} ${y2}H${x2}` : `M${x1} ${y1}H${x2}`;
        const decided = m && m.winner && (m.status === 'done' || m.status === 'bye');
        if (decided) lit += `<path d="${path}" data-uid="${m[m.winner]}"/>`; else d += `<path d="${path}"/>`;
      }
    }
    svg.innerHTML = `<g class="ln">${d}</g><g class="ln lit">${lit}</g>`;
  }

  function standingsPane() {
    const st = standings(t);
    const ko = t.format === 'ko';
    return `<table class="lb tn-stand"><thead><tr><th>#</th><th>Player</th>${ko ? '<th>Wins</th><th class="hide-sm">Losses</th>' : '<th>Points</th><th class="hide-sm">W / D / L</th><th class="hide-sm">Tiebreak</th>'}</tr></thead><tbody>
      ${st.map((s, i) => `<tr class="${s.uid === me ? 'me' : ''} ${t.status === 'done' && i < 3 ? `top top${i + 1}` : ''}"><td class="rank">${t.status === 'done' && i < 3 ? `<span class="medal">${i + 1}</span>` : i + 1}</td>
        <td><a class="person" href="#/profile/${s.uid}">${avatar(s.name, 28, s.uid)}<b>${esc(s.name)}</b></a></td>
        ${ko ? `<td class="num"><b>${s.w}</b></td><td class="num hide-sm">${s.l}</td>` : `<td class="num"><b>${half(s.pts)}</b></td><td class="num hide-sm"><span class="w">${s.w}</span> / <span class="d">${s.d}</span> / <span class="l">${s.l}</span></td><td class="num hide-sm muted">${(t.format === 'swiss' ? s.bh : s.sb).toFixed(1).replace('.0', '')}</td>`}</tr>`).join('')}
    </tbody></table>${ko ? '' : `<p class="muted small tn-note">Ties are split by ${t.format === 'swiss' ? 'Buchholz (your opponents’ total score)' : 'Sonneborn-Berger (points scored against strong players count more)'}.</p>`}`;
  }

  function crosstablePane() {
    const st = standings(t);
    const ids = st.map(s => s.uid);
    const byPair = new Map();
    for (const m of Object.values(t.matches || {})) {
      if (!m.a || !m.b) continue;
      const k = m.a < m.b ? `${m.a}|${m.b}` : `${m.b}|${m.a}`;
      let list = byPair.get(k);
      if (!list) { list = []; byPair.set(k, list); }
      list.push(m);
    }
    const cell = (a, b) => {
      if (a === b) return '<td class="x-self"></td>';
      const ms = byPair.get(a < b ? `${a}|${b}` : `${b}|${a}`) || [];
      return `<td class="x-cell">${ms.map(m => {
        const side = m.a === a ? 'a' : 'b';
        if (m.status === 'live') return `<a class="x-r live" href="#/game/${m.gid}"><span class="live-dot"></span></a>`;
        if (m.status !== 'done') return '<span class="x-r pend">·</span>';
        const s = m.winner === side ? 1 : m.winner === 'd' ? 0.5 : 0;
        return `<span class="x-r ${s === 1 ? 'w' : s === 0 ? 'l' : 'd'}">${s === 0.5 ? '½' : s}</span>`;
      }).join('')}</td>`;
    };
    return `<div class="x-wrap"><table class="xtable"><thead><tr><th></th><th>Player</th>${ids.map((u, i) => `<th class="x-h" title="${esc(pname(u))}">${i + 1}</th>`).join('')}<th>Pts</th></tr></thead><tbody>
      ${st.map((s, i) => `<tr class="${s.uid === me ? 'me' : ''}"><td class="rank">${i + 1}</td><td><span class="person">${avatar(s.name, 24, s.uid)}<b>${esc(s.name)}</b></span></td>${ids.map(u => cell(s.uid, u)).join('')}<td class="num"><b>${half(s.pts)}</b></td></tr>`).join('')}
    </tbody></table></div>`;
  }

  function roundsPane() {
    let html = '';
    for (let r = t.round || 1; r >= 1; r--) {
      const ms = Object.entries(t.matches).filter(([, m]) => m.r === r).sort((a, b) => a[1].i - b[1].i);
      html += `<h3 class="rd-h">Round ${r}${r === t.round && t.status === 'running' ? ' <span class="pill live"><span class="live-dot"></span>Now</span>' : ''}</h3><div class="rd-grid">${ms.map(([mid, m]) => matchCard(mid, m, { x: 0, y: 0 }, {}).replace(/style="[^"]*"/, '')).join('')}</div>`;
    }
    return html;
  }

  // ---------- timers ----------
  let starting = false;
  function tickCountdown() {
    const el = view.querySelector('.countdown');
    if (!el) return;
    const ms = +el.dataset.at - online.serverNow();
    if (ms <= 0) {
      el.textContent = players(t).length >= 2 ? 'Starting…' : 'Waiting for at least 2 players';
      if (players(t).length >= 2 && t.status === 'open' && !starting) {
        starting = true;
        online.startTournament(tid).catch(() => {}).finally(() => { starting = false; });
      }
      return;
    }
    const s = Math.floor(ms / 1000);
    const parts = [[Math.floor(s / 86400), 'd'], [Math.floor(s / 3600) % 24, 'h'], [Math.floor(s / 60) % 60, 'm'], [s % 60, 's']].filter(([v], i, a) => v || i >= 2 || a.slice(0, i).some(([x]) => x));
    el.innerHTML = `Starts in ${parts.map(([v, u]) => `<b>${v}</b>${u}`).join(' ')}`;
  }
  function tickNoShow() {
    const el = view.querySelector('.mm-noshow');
    if (!el) return;
    const left = +el.dataset.left - online.serverNow();
    if (left <= 0) { paintMyMatch(); return; }
    el.textContent = `You can claim the win in ${Math.floor(left / 60000)}:${String(Math.floor(left / 1000) % 60).padStart(2, '0')}`;
  }
  const timer = setInterval(() => {
    if (!t) return;
    if (t.status === 'done' || t.status === 'cancelled') { clearInterval(timer); return; }
    tickCountdown(); tickNoShow();
  }, 1000);
  cleanups.push(() => clearInterval(timer));

  // Watch live games so a finished one is counted even if its players closed the tab.
  function watchLiveGames() {
    const live = new Set(Object.entries(t.matches || {}).filter(([, m]) => m.status === 'live' && m.gid).map(([mid, m]) => `${mid}|${m.gid}`));
    for (const [k, stop] of gameWatch) if (!live.has(k)) { stop(); gameWatch.delete(k); }
    for (const k of live) {
      if (gameWatch.has(k)) continue;
      const [mid, gid] = k.split('|');
      gameWatch.set(k, online.watch(`games/${gid}/status`, s => {
        if (s !== 'over') return;
        online.getOnce(`games/${gid}`).then(g => g && online.reportTournamentGame(tid, mid, gid, g));
      }));
    }
  }
  cleanups.push(() => gameWatch.forEach(s => s()));

  // ---------- events ----------
  view.addEventListener('click', async e => {
    const b = e.target.closest('button, [data-tab]');
    if (!b) return;
    const a = b.dataset.act;
    if (b.dataset.tab) { tab = b.dataset.tab; render(); return; }
    if (b.dataset.zoom) { zoom = Math.max(0.5, Math.min(1.4, zoom + +b.dataset.zoom * 0.15)); localStorage.setItem('bracketZoom', zoom); view.querySelector('.bracket')?.style.setProperty('--z', zoom); return; }
    if (b.dataset.kick) { await online.leaveTournament(tid, b.dataset.kick); return; }
    if (a === 'join') {
      b.disabled = true;
      const why = await online.joinTournament(tid, code).catch(() => 'Could not join. Check your connection.');
      if (why) { toast(why, { timeout: 5000 }); b.disabled = false; } else { sound.play('notify'); chat?.destroy(); chat = null; render(); }
    }
    if (a === 'leave') await online.leaveTournament(tid);
    if (a === 'start') { b.disabled = true; await online.startTournament(tid); sound.play('start'); }
    if (a === 'cancel') {
      if (b.dataset.confirm !== '1') { b.dataset.confirm = '1'; b.textContent = 'Really cancel?'; b.classList.add('btn-danger'); return; }
      await online.cancelTournament(tid); nav('#/tournaments');
    }
    if (a === 'copy') {
      try { await navigator.clipboard.writeText(b.dataset.link); b.textContent = 'Copied!'; } catch { toast(b.dataset.link, { timeout: 8000 }); }
      setTimeout(() => { if (b.isConnected) b.textContent = t.private ? 'Copy invite link' : 'Copy link'; }, 1500);
    }
    if (a === 'ready') { const cm = currentMatch(t, me); if (cm) { await online.setReady(tid, cm.mid); sound.play('premove'); } }
    if (a === 'claim') { const cm = currentMatch(t, me); if (cm) await online.awardMatch(tid, cm.mid, cm.m.a === me ? 'a' : 'b', 'noshow'); }
    const card = e.target.closest('.bk-match');
    if (card && isHost() && t.status === 'running' && !e.target.closest('a')) hostMatchDialog(card.dataset.mid);
  });

  // Hovering a player lights up every match they played in.
  view.addEventListener('mouseover', e => {
    const row = e.target.closest('.bk-row[data-uid]');
    const uid = row?.dataset.uid || null;
    if (uid === view.dataset.hover) return;
    view.dataset.hover = uid || '';
    view.querySelectorAll('.bk-row.trace, .bk-lines path.trace').forEach(x => x.classList.remove('trace'));
    view.querySelector('.bracket')?.classList.toggle('tracing', !!uid);
    if (uid) view.querySelectorAll(`.bk-row[data-uid="${CSS.escape(uid)}"], .bk-lines path[data-uid="${CSS.escape(uid)}"]`).forEach(x => x.classList.add('trace'));
  });

  function hostMatchDialog(mid) {
    const m = t.matches[mid];
    if (!m || !m.a || !m.b || m.status === 'done' || m.status === 'bye') return;
    const dlg = document.getElementById('dialog');
    dlg.innerHTML = `<form method="dialog" class="dlg"><h2>Decide this match</h2>
      <p class="muted">Use this if a player left or there was a problem. It can’t be undone.</p>
      <div class="dlg-actions col">
        <button class="btn" value="a" data-side="a">${esc(pname(m.a))} wins</button>
        <button class="btn" value="b" data-side="b">${esc(pname(m.b))} wins</button>
        ${m.status === 'live' ? '<button class="btn" value="reset" data-reset>Restart the game (it got stuck)</button>' : ''}
        <button class="btn btn-ghost" value="cancel">Never mind</button>
      </div></form>`;
    dlg.querySelectorAll('[data-side]').forEach(x => x.onclick = () => online.awardMatch(tid, mid, x.dataset.side, 'host'));
    dlg.querySelector('[data-reset]')?.addEventListener('click', () => online.resetMatch(tid, mid));
    dlg.showModal();
  }

  online.clearNotify(tid).catch(() => {});
  cleanups.push(() => chat?.destroy());
  cleanups.push(online.watch(`tournaments/${tid}`, data => {
    const was = t;
    t = data;
    if (t) t.id = tid;
    if (was && t && was.status === 'open' && t.status === 'running') { sound.play('start'); toast('The tournament has started!'); }
    render();
    if (t) { watchLiveGames(); online.clearNotify(tid).catch(() => {}); }
  }, () => {
    view.innerHTML = '<div class="empty"><h3>Couldn’t load this tournament</h3><p class="muted">The database refused the request. The site owner needs to publish the latest database rules in Firebase.</p><a class="btn btn-primary" href="#/tournaments">All tournaments</a></div>';
  }));
}
