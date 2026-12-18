// Chat box used in games (room = game id) and on the home page (room = 'lobby').
import { esc, avatar, timeAgo, titleTag } from './ui.js';
import { sound } from './sound.js';

// shortcut: a small word list keeps chat school-appropriate; a server-side filter would catch more creative spellings.
const BLOCKED = ['fuck', 'shit', 'bitch', 'cunt', 'dick', 'pussy', 'nigger', 'nigga', 'faggot', 'fag', 'retard', 'slut', 'whore', 'asshole', 'bastard', 'cock', 'porn', 'rape', 'kys'];
const BLOCK_RE = new RegExp(`\\b\\w*(${BLOCKED.join('|')})\\w*\\b`, 'gi');
export const clean = text => text.replace(BLOCK_RE, w => w.replace(/[aeiou]/gi, '*'));

const QUICK = ['Good luck!', 'Have fun!', 'Nice move', 'Oops', 'GG', 'Thanks!', 'Rematch?'];

// opts: { room, online, canSend: bool, quick: bool, onUnread(n), send(text) and unsend(msg) to replace the normal ones }
export function mountChat(el, { room, online, canSend, quick = false, onUnread, send: sendText = t => online.sendChat(room, t), unsend = m => online.unsendChat(room, m) }) {
  el.classList.add('chat');
  el.innerHTML = `
    <ol class="chat-log" aria-live="polite"><li class="hint">No messages yet. Say hi.</li></ol>
    ${canSend ? `
      ${quick ? `<div class="chat-quick">${QUICK.map(q => `<button type="button" class="chip">${q}</button>`).join('')}</div>` : ''}
      <form class="chat-form"><input maxlength="200" placeholder="Send a message…" aria-label="Chat message" autocomplete="off"><button class="btn btn-sm btn-primary" aria-label="Send">Send</button></form>`
    : '<p class="chat-ro">Only the players can chat in this game.</p>'}`;
  const log = el.querySelector('.chat-log');
  let first = true, lastSent = 0, unread = 0, seen = 0;

  let byId = {};
  const unsub = online.watchChat(room, 60, msgs => {
    const atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
    byId = Object.fromEntries(msgs.map(m => [m.id, m]));
    log.innerHTML = msgs.length ? msgs.map(m => {
      const mine = m.uid === online.me.uid;
      if (m.unsent) return `<li class="${mine ? 'mine' : ''} chat-unsent">${mine ? '' : avatar(m.name, 26, m.uid)}<div><p>${mine ? 'You' : esc(m.name)} unsent a message</p></div>${online.me.admin ? `<button class="chat-del" data-del="${m.id}" title="Delete this note (admin)" aria-label="Delete this unsent message note">×</button>` : ''}</li>`;
      return `<li class="${mine ? 'mine' : ''}">${mine ? '' : avatar(m.name, 26, m.uid)}<div><span class="chat-meta"><b>${esc(m.name)}</b>${titleTag(m.uid)} ${timeAgo(m.at)}</span><p>${esc(clean(m.text))}</p></div>${mine ? `<button class="chat-unsend" data-unsend="${m.id}" title="Unsend" aria-label="Unsend this message">↶</button>` : ''}${online.me.admin ? `<button class="chat-del" data-del="${m.id}" title="Delete message (admin)" aria-label="Delete message">×</button>` : ''}</li>`;
    }).join('') : '<li class="hint">No messages yet. Say hi.</li>';
    if (first || atBottom) log.scrollTop = log.scrollHeight;
    const fresh = msgs.filter(m => m.uid !== online.me.uid).length;
    if (!first && fresh > seen) {
      sound.play('chat');
      if (!el.offsetParent) onUnread?.(unread += fresh - seen);
    }
    seen = fresh;
    first = false;
  });

  const send = async text => {
    text = clean(text.trim()).slice(0, 200);
    if (!text) return;
    if (Date.now() - lastSent < 1500) return; // light spam guard
    lastSent = Date.now();
    try { await sendText(text); } catch { log.insertAdjacentHTML('beforeend', '<li class="hint">Message not sent.</li>'); }
  };
  el.querySelector('.chat-form')?.addEventListener('submit', e => {
    e.preventDefault();
    const input = e.target.querySelector('input');
    send(input.value);
    input.value = '';
  });
  log.addEventListener('click', e => {
    const b = e.target.closest('[data-del]');
    if (b) online.deleteChat(room, b.dataset.del).catch(() => {});
    const u = e.target.closest('[data-unsend]');
    if (u && byId[u.dataset.unsend] && confirm('Unsend this message? It will be removed for everyone.')) unsend(byId[u.dataset.unsend]).catch(() => log.insertAdjacentHTML('beforeend', '<li class="hint">Couldn’t unsend that message.</li>'));
  });
  el.querySelector('.chat-quick')?.addEventListener('click', e => { const b = e.target.closest('.chip'); if (b) send(b.textContent); });

  return {
    destroy: unsub,
    markRead() { unread = 0; onUnread?.(0); log.scrollTop = log.scrollHeight; },
  };
}
