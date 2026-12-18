// Chess960 and 4-player chess: each mode's menu page (#/960, #/four) and the lobby page (#/lobby/<id>), where the
// host invites players from the online and friends lists and starts the game. Firebase access is in online.js.
import { esc, avatar, toast } from './ui.js';
import { sound } from './sound.js';
import { TIME_CONTROLS, CATEGORIES, tc, label, category } from './logic.js';
import { Board } from './board.js';
import { BOTS } from './bots.js';
import { backRank, random960, startFen } from './chess960.js';
import { Board4 } from './fourgame.js';
import { newState, SEATS, SEAT_NAMES } from './four.js';

const INFO = {
  960: {
    name: 'Chess960', size: 2,
    blurb: 'Normal chess, but the pieces on the back row start in one of 960 random orders (the same for both sides). Opening memory doesn’t help, so it’s all about thinking for yourself.',
    rules: [
      'Bishops start on opposite colors and the king always starts between the two rooks.',
      'Castle by moving your king onto the rook you want to castle with. You end up where normal castling puts you: king on g and rook on f, or king on c and rook on d.',
      'The squares between the king, the rook and where they end up must be empty, and the king can’t be in check or cross an attacked square.',
      'Everything else is normal chess. Chess960 games don’t change your rating, but wins and losses still count.',
    ],
  },
  four: {
    name: '4-player chess', size: 4,
    blurb: 'Red, Blue, Yellow and Green on one big board, everyone for themselves. Turns go round the table, and the last king standing wins.',
    rules: [
      'You’re out if you’re checkmated, stalemated, run out of time or resign. Your pieces turn grey and stay as blockers that anyone can capture.',
      'A king left in check by a player who isn’t next to move can be captured before its turn comes, so watch every side.',
      'Pawns become queens when they reach the middle of the board (the 8th row from your side). There’s no en passant.',
      'In a lobby, empty seats are played by bots. 4-player games don’t change your rating.',
    ],
  },
};

const tcOptions = (mode, sel) => CATEGORIES.filter(c => mode !== 'four' || c !== 'daily')
  .map(c => `<optgroup label="${c[0].toUpperCase()}${c.slice(1)}">${TIME_CONTROLS.filter(t => category(t) === c).map(t => `<option value="${t.id}" ${t.id === sel ? 'selected' : ''}>${label(t)}</option>`).join('')}</optgroup>`).join('');

// ---------- the mode's menu page ----------

export function hubView(view, mode, { online, nav }) {
  const info = INFO[mode], signedIn = !!online?.me.profile;
  let tcSel = localStorage.getItem(`tc-${mode}`) || '10+0';
  if (mode === 'four' && tc(tcSel).days) tcSel = '10+0';
  view.innerHTML = `
  <section class="variant-page">
    <header class="page-head"><h1>${info.name}</h1><p class="muted">${info.blurb}</p></header>
    <div class="variant-grid">
      <div class="variant-preview">
        <div class="vp-board"></div>
        ${mode === '960' ? '<p class="muted vp-cap"><span class="vp-num"></span> <button class="link" data-act="shuffle">Show another</button></p>' : ''}
      </div>
      <div class="variant-side">
        <div class="card">
          <h2>Play</h2>
          <label class="field-label" for="v-tc">Time control</label>
          <select id="v-tc">${tcOptions(mode, tcSel)}</select>
          <div class="variant-actions">
            ${signedIn ? '<button class="btn btn-primary btn-xl" data-act="lobby">Create a lobby<small>Invite players from your friends or who’s online</small></button>' : '<a class="btn btn-primary" href="#/">Sign in to play online</a>'}
            ${mode === '960' ? `<button class="btn" data-act="local">Pass and play</button>
              <div class="v-bot"><select id="v-bot" aria-label="Bot">${BOTS.filter(b => !b.boss).map(b => `<option value="${b.id}">${esc(b.name)} (${b.rating})</option>`).join('')}</select><button class="btn" data-act="bot">Play the bot</button></div>`
            : '<button class="btn" data-act="bots">Play against 3 bots</button><button class="btn" data-act="local">Pass and play (4 on one device)</button>'}
          </div>
        </div>
        <div class="card"><h2>How it works</h2><ul class="v-rules">${info.rules.map(r => `<li>${r}</li>`).join('')}</ul></div>
      </div>
    </div>
  </section>`;
  const $ = s => view.querySelector(s);
  $('#v-tc').onchange = e => { tcSel = e.target.value; localStorage.setItem(`tc-${mode}`, tcSel); };
  if (mode === '960') {
    const board = new Board($('.vp-board'), { movable: () => null, dests: () => ({ moves: [] }), onMove: () => {} });
    const show = () => { const n = random960(); board.setPosition(startFen(n)); $('.vp-num').textContent = `Start position #${n} (${backRank(n)})`; };
    show();
    $('[data-act=shuffle]').onclick = show;
  } else new Board4($('.vp-board')).set(newState());
  view.querySelector('.variant-actions').onclick = async e => {
    const a = e.target.closest('[data-act]')?.dataset.act;
    if (a === 'local') nav(mode === '960' ? `#/local/${tcSel}?v=960` : `#/four/local?tc=${encodeURIComponent(tcSel)}&bots=0`);
    if (a === 'bots') nav(`#/four/local?tc=${encodeURIComponent(tcSel)}&bots=3`);
    if (a === 'bot') nav(`#/bot/${$('#v-bot').value}?v=960&c=${Math.random() < 0.5 ? 'w' : 'b'}`);
    if (a === 'lobby') {
      e.target.closest('button').disabled = true;
      try { nav(`#/lobby/${await online.createLobby(mode, tcSel)}`); } catch (err) { console.error(err); toast('Could not create the lobby.'); e.target.closest('button').disabled = false; }
    }
  };
}

// ---------- the lobby ----------

export function lobbyView(view, lid, { online, cleanups, nav }) {
  const me = online.me.uid;
  let l = null, friends = {}, status = {}, joining = false, leaving = false;
  const invited = new Set();
  const autoJoin = new URLSearchParams(location.hash.split('?')[1]).get('join') === '1';
  view.innerHTML = '<section class="lobby-page"><div class="loading-page"><div class="spinner"></div></div></section>';
  const page = view.firstElementChild;

  // Players in the order they joined; only the first `size` play.
  const players = () => Object.entries(l.players || {}).sort((a, b) => (a[1].at || 0) - (b[1].at || 0));
  const gamePath = () => (l.mode === '960' ? `#/game/${l.gid}` : `#/four/g/${l.gid}`);

  const paint = () => {
    if (!l) { page.innerHTML = '<div class="empty"><h3>Lobby not found</h3><p>The link may be wrong.</p><a class="btn btn-primary" href="#/modes">More games</a></div>'; return; }
    const info = INFO[l.mode], list = players(), mine = !!l.players?.[me], host = l.host === me;
    if (l.status === 'started' && l.gid) {
      if (mine && list.slice(0, info.size).some(([u]) => u === me)) { nav(gamePath()); return; }
      page.innerHTML = `<div class="empty"><h3>This game has started</h3><p>The lobby was full when it began.</p><a class="btn btn-primary" href="${gamePath()}">Watch it</a></div>`;
      return;
    }
    if (l.status !== 'open') { page.innerHTML = `<div class="empty"><h3>This lobby was closed</h3><a class="btn btn-primary" href="#/${l.mode}">${info.name}</a></div>`; return; }
    const seats = Array.from({ length: info.size }, (_, i) => list[i]);
    const url = `${location.href.split('#')[0]}#/lobby/${lid}`;
    const needed = 2; // 4-player games can start with 2 people: bots take the empty seats
    page.innerHTML = `
      <header class="page-head"><h1>${info.name} lobby</h1><p class="muted">${host ? 'Invite players, then press Start.' : `${esc(l.hostName)} is the host and starts the game.`}</p></header>
      <div class="lobby-grid">
        <div class="card lobby-main">
          <div class="lobby-tc"><span class="field-label">Time control</span>${host ? `<select data-act="tc">${tcOptions(l.mode, l.tc)}</select>` : `<b>${label(tc(l.tc))}</b>`}</div>
          <h2>Players <span class="count">${Math.min(list.length, info.size)}/${info.size}</span></h2>
          <ul class="people lobby-seats">${seats.map((p, i) => p
            ? `<li>${avatar(p[1].name, 32, p[0])}<a class="person" href="#/profile/${p[0]}"><b>${esc(p[1].name)}</b><span>${p[0] === l.host ? 'Host' : 'Joined'}${p[0] === me ? ' · you' : ''}</span></a>${host && p[0] !== me ? `<button class="btn btn-sm btn-ghost" data-kick="${p[0]}">Remove</button>` : ''}</li>`
            : `<li class="lobby-empty">${avatar(l.mode === 'four' ? '🤖' : '?', 32, l.mode === 'four' ? { k: 'emoji', e: '🤖', c: 'forest' } : null)}<span class="person"><b>Empty seat</b><span>${l.mode === 'four' ? 'A bot plays here if no one joins' : `Seat ${i + 1}`}</span></span></li>`).join('')}</ul>
          ${list.length > info.size ? `<p class="muted">${list.length - info.size} more waiting: the lobby is full, so only the first ${info.size} will play.</p>` : ''}
          ${l.mode === 'four' ? `<p class="muted small">Seats and colors (${SEATS.map(s => SEAT_NAMES[s]).join(', ')}) are drawn at random when the game starts.</p>` : '<p class="muted small">Colors and the start position are picked at random when the game starts.</p>'}
          <div class="lobby-actions">
            ${host ? `<button class="btn btn-primary" data-act="start" ${list.length >= needed ? '' : 'disabled'}>Start game</button><button class="btn" data-act="close">Close lobby</button>`
              : mine ? '<div class="note"><span class="live-dot"></span>Waiting for the host to start</div><button class="btn" data-act="leave">Leave lobby</button>'
              : `<button class="btn btn-primary" data-act="join" ${list.length >= info.size ? 'disabled' : ''}>${list.length >= info.size ? 'Lobby full' : 'Join lobby'}</button>`}
          </div>
          ${host && list.length < needed ? `<p class="muted small">You need at least ${needed} players to start${l.mode === 'four' ? '; bots fill the other seats' : ''}.</p>` : ''}
        </div>
        ${mine ? `<div class="card lobby-invite">
          <h2>Invite players</h2>
          <div class="copy"><input readonly value="${url}" aria-label="Lobby link"><button class="btn" data-act="copy">Copy link</button></div>
          <h3>Friends</h3><ul class="people" id="lb-friends"></ul>
          <h3>Online now</h3><ul class="people" id="lb-online"></ul>
        </div>` : ''}
      </div>`;
    paintInvites();
  };

  // One row per player you could invite: in the lobby already, invited, or an Invite button.
  const row = (uid, name, sub) => {
    const inLobby = !!l.players?.[uid];
    const btn = inLobby ? '<span class="tag">In lobby</span>' : invited.has(uid) ? '<span class="muted small">Invited</span>' : `<button class="btn btn-sm" data-invite="${uid}" data-name="${esc(name)}">Invite</button>`;
    return `<li class="${status[uid] ? '' : 'offline'}">${avatar(name, 32, uid)}<a class="person" href="#/profile/${uid}"><b>${esc(name)}</b><span>${sub}</span></a>${btn}</li>`;
  };
  const paintInvites = () => {
    const fl = page.querySelector('#lb-friends'), ol = page.querySelector('#lb-online');
    if (!fl || !l) return;
    const fr = Object.entries(friends).sort(([a, x], [b, y]) => (!!status[b] - !!status[a]) || x.name.localeCompare(y.name));
    fl.innerHTML = fr.length ? fr.map(([uid, f]) => row(uid, f.name, status[uid]?.playing ? 'Playing now' : status[uid] ? 'Online' : 'Offline')).join('') : '<li class="hint">No friends yet. <a href="#/friends">Add some</a>.</li>';
    const on = Object.entries(status).filter(([uid]) => uid !== me && !friends[uid]);
    ol.innerHTML = on.length ? on.map(([uid, r]) => row(uid, r.name, r.playing ? 'Playing now' : r.idle ? 'AFK' : 'Online')).join('') : '<li class="hint">No one else is online right now. Send the link instead.</li>';
  };

  page.onclick = async e => {
    const inv = e.target.closest('[data-invite]'), kick = e.target.closest('[data-kick]'), a = e.target.closest('[data-act]')?.dataset.act;
    if (inv) {
      invited.add(inv.dataset.invite);
      paintInvites();
      online.inviteToLobby(lid, l, inv.dataset.invite).then(() => toast(`Invite sent to ${inv.dataset.name}.`)).catch(() => { invited.delete(inv.dataset.invite); paintInvites(); toast('Could not send the invite.'); });
    }
    if (kick) online.leaveLobby(lid, kick.dataset.kick).catch(() => toast('Could not remove that player.'));
    if (a === 'join') join();
    if (a === 'leave') { leaving = true; await online.leaveLobby(lid).catch(() => {}); nav(`#/${l.mode}`); }
    if (a === 'close') { await online.closeLobby(lid).catch(() => {}); nav(`#/${l.mode}`); }
    if (a === 'copy') {
      const input = page.querySelector('.copy input'), b = e.target.closest('button');
      try { await navigator.clipboard.writeText(input.value); } catch { input.select(); document.execCommand('copy'); }
      b.textContent = 'Copied'; setTimeout(() => { b.textContent = 'Copy link'; }, 1500);
    }
    if (a === 'start') {
      const b = e.target.closest('button');
      b.disabled = true;
      try {
        const gid = await online.startLobby(lid);
        if (!gid) { toast('Could not start: check that enough players have joined.'); b.disabled = false; return; }
        sound.play('start');
      } catch (err) { console.error(err); toast('Could not start the game.'); b.disabled = false; }
    }
  };
  page.onchange = e => { if (e.target.dataset.act === 'tc') online.setLobbyTc(lid, e.target.value).catch(() => toast('Could not change the time control.')); };

  const join = () => {
    if (joining || !l || l.status !== 'open' || l.players?.[me]) return;
    joining = true;
    online.joinLobby(lid).then(() => online.clearLobbyInvite(lid)).catch(() => toast('Could not join this lobby.')).finally(() => { joining = false; });
  };

  cleanups.push(online.watch(`lobbies/${lid}`, v => {
    const was = l?.players?.[me];
    l = v;
    if (l && autoJoin && !was) join();
    if (was && !leaving && l?.status === 'open' && !l.players?.[me]) toast('You were removed from the lobby.');
    paint();
  }, () => { l = null; paint(); }));
  cleanups.push(online.watch(`friends/${me}`, v => { friends = online.withoutRetired(v); paintInvites(); }));
  cleanups.push(online.watch('status', v => { status = online.withoutRetired(v); paintInvites(); }));
}
