// Messages page: your conversations on the left, a chat with one person on the right (#/messages/<uid>).
import { esc, avatar, timeAgo, toast } from './ui.js';
import { mountChat, clean } from './chat.js';

export function messagesView(view, other, { online, cleanups, nav }) {
  const me = online.me.uid;
  if (other === me) { nav('#/messages'); return; }
  view.innerHTML = `
  <section class="dm-page">
    <header class="page-head"><h1>Messages</h1><p class="muted">Message anyone on TGS Chess. Be kind: if someone bothers you, tell an admin with the Feedback button.</p></header>
    <div class="dm-wrap ${other ? 'has-chat' : ''}">
      <div class="card dm-side">
        <form class="dm-new" novalidate>
          <label class="field-label" for="dm-name">New message</label>
          <div class="fr-row"><input id="dm-name" name="name" maxlength="17" autocomplete="off" spellcheck="false" autocapitalize="off" placeholder="Type a username"><button class="btn btn-primary" type="submit">Message</button></div>
          <p class="fr-msg" role="status"></p>
        </form>
        <div class="dm-friends" hidden><h3 class="field-label">Friends</h3><div class="ch-friends"></div></div>
        <ul class="people dm-list"><li class="hint">Loading…</li></ul>
      </div>
      <div class="card dm-main">${other ? '<header class="dm-head"><a class="btn btn-sm btn-ghost dm-back" href="#/messages">‹ All</a><span class="dm-who"></span></header><div class="dm-chat"></div>' : '<p class="hint dm-empty">Pick a conversation, or type a username to start one.</p>'}</div>
    </div>
  </section>`;
  const $ = s => view.querySelector(s);

  cleanups.push(online.watch(`inbox/${me}`, v => {
    const rows = Object.entries(v || {}).sort((a, b) => (b[1].at || 0) - (a[1].at || 0));
    $('.dm-list').innerHTML = rows.length ? rows.map(([uid, c]) => `<li class="${uid === other ? 'on' : ''} ${c.unread ? 'unread' : ''}">
      <a class="person" href="#/messages/${uid}">${avatar(c.name, 36, uid)}<span><b>${esc(c.name)}</b><span>${c.from === me ? 'You: ' : ''}${esc(clean(c.text || ''))}</span></span></a>
      <small class="muted">${timeAgo(c.at)}</small></li>`).join('') : '<li class="hint">No messages yet.</li>';
    if (other && v?.[other]?.unread) online.markDMRead(other).catch(() => {});
  }, () => { $('.dm-list').innerHTML = '<li class="hint">Could not load your messages. If this keeps happening, the site’s new database rules may not be published yet.</li>'; }));

  // Friends as one-click chips, so you don't have to type their username.
  cleanups.push(online.watch(`friends/${me}`, v => {
    const list = Object.entries(v || {}).sort((a, b) => a[1].name.localeCompare(b[1].name));
    $('.dm-friends').hidden = !list.length;
    $('.dm-friends .ch-friends').innerHTML = list.map(([uid, f]) => `<a class="ch-friend ${uid === other ? 'on' : ''}" href="#/messages/${uid}">${avatar(f.name, 24, uid)}${esc(f.name)}</a>`).join('');
  }));

  $('.dm-new').onsubmit = async e => {
    e.preventDefault();
    const msg = $('.fr-msg'), name = e.target.name.value.trim();
    if (!name) { msg.textContent = 'Type a username first.'; msg.className = 'fr-msg err'; return; }
    const u = await online.findUser(name).catch(() => null);
    if (!u) { msg.textContent = `No player called “${name}”.`; msg.className = 'fr-msg err'; return; }
    if (u.uid === me) { msg.textContent = 'That’s you!'; msg.className = 'fr-msg err'; return; }
    nav(`#/messages/${u.uid}`);
  };

  if (!other) return;
  online.getOnce(`users/${other}/name`).then(name => {
    const box = $('.dm-chat');
    if (!box) return;
    if (!name) { box.innerHTML = '<p class="hint">Player not found.</p>'; return; }
    $('.dm-who').innerHTML = `<a class="person" href="#/profile/${other}">${avatar(name, 32, other)}<b>${esc(name)}</b></a>`;
    const chat = mountChat(box, { room: online.dmRoom(other), online, canSend: true, send: t => online.sendDM(other, name, t) });
    cleanups.push(() => chat.destroy());
    box.querySelector('input')?.focus();
  }).catch(() => toast('Could not open this conversation.'));
}
