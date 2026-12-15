// Friends page: add people by username, answer requests, and challenge friends in one click.
import { esc, avatar, toast, timeAgo } from './ui.js';
import { sound } from './sound.js';

export function friendsView(view, { online, cleanups, challenge }) {
  const me = online.me.uid;
  let friends = {}, reqs = {}, sent = {}, status = {};
  view.innerHTML = `
  <section class="friends-page">
    <header class="page-head"><h1>Friends</h1><p class="muted">Add friends by username, then challenge them with one click.</p></header>
    <div class="card fr-add">
      <form class="fr-form" novalidate>
        <label class="field-label" for="fr-name">Add a friend</label>
        <div class="fr-row">
          <input id="fr-name" name="name" maxlength="17" autocomplete="off" spellcheck="false" autocapitalize="off" placeholder="Type their username">
          <button class="btn btn-primary" type="submit">Send request</button>
        </div>
        <p class="fr-msg" role="status"></p>
      </form>
    </div>
    <div class="card fr-reqs" hidden><h2>Friend requests <span class="count"></span></h2><ul class="people"></ul></div>
    <div class="card"><h2>Your friends <span class="count fr-count"></span></h2><ul class="people fr-list"><li class="hint">Loading…</li></ul></div>
    <div class="card fr-sent" hidden><h2>Sent requests</h2><ul class="people"></ul></div>
  </section>`;
  const $ = s => view.querySelector(s);

  const paint = () => {
    const rq = Object.entries(reqs);
    $('.fr-reqs').hidden = !rq.length;
    $('.fr-reqs .count').textContent = rq.length || '';
    $('.fr-reqs ul').innerHTML = rq.map(([uid, r]) => `<li>${avatar(r.name, 36, uid)}<a class="person" href="#/profile/${uid}"><b>${esc(r.name)}</b><span>wants to be friends · ${timeAgo(r.at)}</span></a>
      <span class="fr-btns"><button class="btn btn-sm btn-ghost" data-decline="${uid}">Decline</button><button class="btn btn-sm btn-primary" data-accept="${uid}" data-name="${esc(r.name)}">Accept</button></span></li>`).join('');

    const sn = Object.entries(sent);
    $('.fr-sent').hidden = !sn.length;
    $('.fr-sent ul').innerHTML = sn.map(([uid, r]) => `<li>${avatar(r.name, 32, uid)}<a class="person" href="#/profile/${uid}"><b>${esc(r.name)}</b><span>waiting for them to accept</span></a><button class="btn btn-sm btn-ghost" data-cancel="${uid}">Cancel</button></li>`).join('');

    const list = Object.entries(friends).sort(([a, x], [b, y]) => (!!status[b] - !!status[a]) || x.name.localeCompare(y.name));
    $('.fr-count').textContent = list.length || '';
    $('.fr-list').innerHTML = list.length ? list.map(([uid, f]) => {
      const st = status[uid];
      const state = st?.playing ? '<span class="fr-state playing">Playing now</span>' : st?.idle ? '<span class="fr-state idle">Idle</span>' : st ? '<span class="fr-state on">Online</span>' : '<span class="fr-state">Offline</span>';
      return `<li>${avatar(f.name, 36, uid)}<a class="person" href="#/profile/${uid}"><b>${esc(f.name)}</b>${state}</a>
        <span class="fr-btns">${st?.playing ? `<a class="btn btn-sm btn-ghost" href="#/game/${st.playing}"><span class="live-dot"></span>Watch</a>` : ''}
        <a class="btn btn-sm" href="#/messages/${uid}">Message</a>
        <button class="btn btn-sm btn-primary" data-challenge="${uid}" data-name="${esc(f.name)}">Challenge</button>
        <button class="btn btn-sm btn-ghost btn-icon fr-remove" data-remove="${uid}" data-name="${esc(f.name)}" aria-label="Remove ${esc(f.name)}" title="Remove friend">×</button></span></li>`;
    }).join('') : '<li class="hint">No friends yet. Type a username above to add someone.</li>';
  };

  $('.fr-form').onsubmit = async e => {
    e.preventDefault();
    const input = e.target.name, msg = $('.fr-msg'), btn = e.target.querySelector('[type=submit]');
    const name = input.value.trim();
    if (!name) { msg.textContent = 'Type a username first.'; msg.className = 'fr-msg err'; return; }
    btn.disabled = true;
    try {
      const r = await online.addFriend(name);
      msg.textContent = r.msg;
      msg.className = `fr-msg ${r.ok ? 'ok' : 'err'}`;
      if (r.ok) { input.value = ''; sound.play('notify'); }
    } catch (ex) {
      console.error(ex);
      msg.textContent = 'Could not send the request. Have the new database rules been published?';
      msg.className = 'fr-msg err';
    }
    btn.disabled = false;
  };

  view.addEventListener('click', async e => {
    const b = e.target.closest('button');
    if (!b) return;
    const d = b.dataset;
    if (d.accept) { b.disabled = true; await online.acceptFriend(d.accept, d.name); toast(`You and ${d.name} are now friends!`); }
    if (d.decline) await online.declineFriend(d.decline);
    if (d.cancel) await online.cancelFriendRequest(d.cancel);
    if (d.challenge) challenge({ uid: d.challenge, name: d.name });
    if (d.remove) {
      if (d.confirm !== '1') { d.confirm = '1'; b.textContent = 'Remove?'; b.classList.add('btn-danger'); b.classList.remove('btn-icon'); return; }
      await online.removeFriend(d.remove);
    }
  });

  cleanups.push(online.watch(`friends/${me}`, v => { friends = online.withoutRetired(v); paint(); }));
  cleanups.push(online.watch(`friendReqs/${me}`, v => { reqs = online.withoutRetired(v); paint(); }));
  cleanups.push(online.watch(`friendSent/${me}`, v => { sent = v || {}; paint(); }));
  cleanups.push(online.watch('status', v => { status = v || {}; paint(); }));
}
