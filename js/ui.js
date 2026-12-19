// Small shared UI helpers.
import { BADGE_TITLES, cleanLook } from './achievements.js';
export const SITE = 'TGS Chess';

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ESC[c]);

// ---------- avatars ----------
// A look is { k: 'letter'|'emoji'|'piece'|'photo', e: emoji, p: piece code, c: colour id, f: frame id, v: photo version }.
// Profiles keep it at users/{uid}/look; photos live at photos/{uid} so lists stay light.

export const AV_COLORS = [
  { id: 'forest', bg: '#4f8a55' }, { id: 'pine', bg: '#2f6b5b' }, { id: 'olive', bg: '#7f8f3f' }, { id: 'teal', bg: '#2f8a86' },
  { id: 'sky', bg: '#4c88a0' }, { id: 'blue', bg: '#3f6fc4' }, { id: 'indigo', bg: '#5a55b8' }, { id: 'purple', bg: '#8a55b8' },
  { id: 'pink', bg: '#c4507a' }, { id: 'red', bg: '#c4483d' }, { id: 'orange', bg: '#d0752f' }, { id: 'gold', bg: '#c9a227' },
  { id: 'brown', bg: '#8b6a4f' }, { id: 'slate', bg: '#56606e' }, { id: 'ink', bg: '#24292e' },
  { id: 'sunset', bg: 'linear-gradient(135deg, #f59e5b, #d9467a)' }, { id: 'ocean', bg: 'linear-gradient(135deg, #3fb4c4, #3f5fc4)' },
  { id: 'aurora', bg: 'linear-gradient(135deg, #5ad19a, #6a5ad1)' }, { id: 'lime', bg: 'linear-gradient(135deg, #b5d94a, #3f9a55)' },
  { id: 'berry', bg: 'linear-gradient(135deg, #b84ad9, #d94a6a)' }, { id: 'fire', bg: 'linear-gradient(135deg, #f7c548, #e2513c)' },
];
const HASH_COLORS = ['forest', 'pine', 'olive', 'teal', 'sky', 'brown', 'red', 'indigo', 'orange'];
const colorBg = id => (AV_COLORS.find(c => c.id === id) || AV_COLORS[0]).bg;

export const AV_EMOJI = ['🦊', '🐸', '🐢', '🦉', '🐱', '🐶', '🐼', '🦁', '🐯', '🐙', '🦈', '🐧', '🦄', '🐉', '🦖', '🐝',
  '🔥', '⚡', '🌙', '⭐', '🍀', '🌵', '🌊', '❄️', '💎', '👑', '🎯', '🚀', '🧠', '👾', '🎮', '🎸', '🏀', '⚽', '🍕', '🧋', '😎', '🤓', '🗿', '💀'];
export const AV_PIECES = ['wK', 'wQ', 'wR', 'wB', 'wN', 'wP', 'bK', 'bQ', 'bR', 'bB', 'bN', 'bP'];
const PHOTO_RE = /^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/;

const looks = new Map();   // uid -> look (null = default)
const photos = new Map();  // uid -> { v, url }
const pending = new Map(); // uid -> Promise, so each profile is fetched once
let source = null;         // { look(uid), photo(uid) } -> Promise

function hashColor(n) {
  let h = 0;
  for (const c of n) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return HASH_COLORS[h % HASH_COLORS.length];
}

// src: a uid (look loaded and cached on demand) or a look object (bots, previews).
export function avatar(name, size = 32, src = null) {
  const uid = typeof src === 'string' ? src : null;
  const look = uid ? looks.get(uid) : src;
  return avHtml(String(name || '?'), size, look, uid);
}

function avHtml(n, size, look, uid) {
  let inner = esc([...n][0].toUpperCase());
  let ready = !uid || looks.has(uid);
  if (look?.k === 'emoji' && look.e) inner = `<span class="av-e">${esc(look.e)}</span>`;
  else if (look?.k === 'piece' && AV_PIECES.includes(look.p)) inner = `<i class="av-p p-${look.p}"></i>`;
  else if (look?.k === 'img' && /^img\/[\w/-]+\.webp$/.test(look.src || '')) inner = `<img src="${look.src}" alt="" draggable="false">`; // site pictures, e.g. the coach
  else if (look?.k === 'photo') {
    const url = look.url || (uid && photos.get(uid)?.v === look.v ? photos.get(uid).url : null);
    if (url && PHOTO_RE.test(url)) inner = `<img src="${url}" alt="" draggable="false">`;
    else if (uid) ready = false;
  }
  const bg = colorBg(look?.c || hashColor(n));
  let frame = '', vars = '';
  if (look?.f && look.f !== 'none') {
    if (FRAMES.some(f => f.id === look.f)) frame = ` data-frame="${esc(look.f)}"`;
    else if (look.fd || customFrames[look.f]) { // an admin-made frame (fd: one being previewed): colour and effect go in as CSS variables
      const c = cleanLook(look.fd || customFrames[look.f]);
      frame = ` data-frame="custom" data-fx="${c.fx || 'plain'}"`;
      vars = `;--fc:${c.color}${c.colors.length ? `;--fg:${[...c.colors, c.colors[0]].join(',')}` : ''}`;
    }
  }
  const data = uid ? ` data-uid="${esc(uid)}" data-n="${esc(n)}" data-s="${size}"${ready ? ' data-h' : ''}` : '';
  return `<span class="av" style="--s:${size}px;--av:${bg}${vars}"${frame}${data} aria-hidden="true">${inner}</span>`;
}

const UNLOADED = '.av[data-uid]:not([data-h]), .ttl-slot:not([data-h])';

export function setAvatarSource(s) {
  source = s;
  let queued = false;
  const hasPendingAvatar = records => {
    for (const r of records) {
      for (const n of r.addedNodes) {
        if (n.nodeType !== 1) continue;
        if (n.matches?.(UNLOADED) || n.querySelector?.(UNLOADED)) return true;
      }
    }
    return false;
  };
  new MutationObserver(records => {
    if (queued || !hasPendingAvatar(records)) return;
    queued = true;
    setTimeout(() => { queued = false; hydrate(); }, 30);
  }).observe(document.body, { childList: true, subtree: true });
  hydrate();
}

// Seeds the cache from data already loaded (profiles, leaderboard rows) and repaints that player.
export function primeLook(uid, look) {
  look = look || null;
  if (looks.has(uid) && JSON.stringify(looks.get(uid)) === JSON.stringify(look)) return;
  looks.set(uid, look);
  repaint(uid);
}

export function primePhoto(uid, v, url) { photos.set(uid, { v, url }); repaint(uid); }

function repaint(uid) {
  for (const el of document.querySelectorAll(`.av[data-uid="${CSS.escape(uid)}"]`)) {
    el.outerHTML = avHtml(el.dataset.n, +el.dataset.s, looks.get(uid), uid);
  }
  for (const el of document.querySelectorAll(`.ttl-slot[data-tuid="${CSS.escape(uid)}"]`)) { el.innerHTML = titleHtml(looks.get(uid)?.t); el.dataset.h = ''; }
}

// ---------- titles (see achievements.js): worn as look.t, shown next to names ----------
let customTitles = {}; // titles/ from the database: admin-made titles
let customFrames = {}; // customFrames/ from the database: admin-made frames

export function setCustomFrames(map) {
  customFrames = map || {};
  for (const [uid, look] of looks) if (look?.f && customFrames[look.f]) repaint(uid);
}
export const getCustomFrames = () => customFrames;

export function setCustomTitles(map) {
  customTitles = map || {};
  for (const el of document.querySelectorAll('.ttl-slot[data-h]')) el.innerHTML = titleHtml(looks.get(el.dataset.tuid)?.t);
}
export const getCustomTitles = () => customTitles;

// A title's badge from its definition, or from an id (badge title or custom title). '' when there's nothing to show.
export function titleHtml(t) {
  const d = typeof t === 'string' ? BADGE_TITLES[t] || customTitles[t] : t;
  if (!d?.name) return '';
  const { fx, color, colors } = cleanLook(d);
  const tg = colors.length ? `;--tg:${[...colors, colors[0]].join(',')}` : '';
  return `<span class="ttl${fx ? ` fx-${fx}` : ''}" style="--tc:${color}${tg}"><span>${esc(d.name)}</span></span>`;
}

// The title a player is wearing, filled in once their look has loaded (the same load as their avatar).
export function titleTag(uid) {
  if (!uid) return '';
  const ready = looks.has(uid);
  return `<span class="ttl-slot" data-tuid="${esc(uid)}"${ready ? ' data-h' : ''}>${ready ? titleHtml(looks.get(uid)?.t) : ''}</span>`;
}

function hydrate() {
  if (!source) return;
  const uids = new Set([...document.querySelectorAll(UNLOADED)].map(el => el.dataset.uid || el.dataset.tuid));
  for (const uid of uids) {
    if (pending.has(uid)) continue;
    const p = (async () => {
      if (!looks.has(uid)) looks.set(uid, (await source.look(uid).catch(() => null)) || null);
      const look = looks.get(uid);
      if (look?.k === 'photo' && photos.get(uid)?.v !== look.v) {
        const ph = await source.photo(uid).catch(() => null);
        photos.set(uid, { v: look.v, url: ph?.d && PHOTO_RE.test(ph.d) ? ph.d : null });
        if (!ph?.d) looks.set(uid, { ...look, k: 'letter' });
      }
      repaint(uid);
    })().finally(() => pending.delete(uid));
    pending.set(uid, p);
  }
}

// Frames unlock from your record and the bots you've beaten.
export const FRAMES = [
  { id: 'none', name: 'None', test: () => true, hint: '' },
  { id: 'silver', name: 'Silver', test: u => (u.stats?.played || 0) >= 10, hint: 'Play 10 games' },
  { id: 'gold', name: 'Gold', test: u => (u.stats?.wins || 0) >= 25, hint: 'Win 25 games' },
  { id: 'flame', name: 'Flame', test: u => (u.stats?.bestStreak || 0) >= 5, hint: 'Win 5 in a row' },
  { id: 'champion', name: 'Champion', test: u => Object.values(u.trophies || {}).some(x => x.place === 1), hint: 'Win a tournament' },
  // One frame per bot (except the Horse), won by beating it. leaf/oak/redwood are older ids kept so frames already worn stay valid.
  { id: 'peasant', name: 'Peasant', test: u => !!u.bots?.sprout?.w, hint: 'Beat the Peasant' },
  { id: 'troll', name: 'Troll', test: u => !!u.bots?.clover?.w, hint: 'Beat the Troll' },
  { id: 'leaf', name: 'Squire', test: u => !!u.bots?.fern?.w, hint: 'Beat the Squire' },
  { id: 'elf', name: 'Elf', test: u => !!u.bots?.willow?.w, hint: 'Beat the Elf' },
  { id: 'oak', name: 'Wizard', test: u => !!u.bots?.oak?.w, hint: 'Beat the Wizard' },
  { id: 'redwood', name: 'Knight', test: u => !!u.bots?.redwood?.w, hint: 'Beat the Knight' },
  { id: 'dragon', name: 'Dragon', test: u => !!u.bots?.dragon?.w, hint: 'Beat the Dragon' },
];

export const BANNERS = [
  { id: 'meadow', name: 'Meadow', bg: 'linear-gradient(120deg, #a8d5a2, #4f8a55)' },
  { id: 'forest', name: 'Forest', bg: 'linear-gradient(120deg, #2f6b5b, #1c3a2c)' },
  { id: 'ocean', name: 'Ocean', bg: 'linear-gradient(120deg, #7fd3e0, #3f5fc4)' },
  { id: 'sunset', name: 'Sunset', bg: 'linear-gradient(120deg, #f7c548, #e2513c 55%, #8a3fa8)' },
  { id: 'aurora', name: 'Aurora', bg: 'linear-gradient(120deg, #5ad19a, #3fb4c4 45%, #6a5ad1)' },
  { id: 'candy', name: 'Candy', bg: 'linear-gradient(120deg, #ffc3d8, #b98cf0)' },
  { id: 'night', name: 'Night', bg: 'radial-gradient(circle at 80% 20%, #4a5a8a, #141a2e 60%)' },
  { id: 'board', name: 'Chessboard', bg: 'conic-gradient(#739552 90deg, #ebecd0 90deg 180deg, #739552 180deg 270deg, #ebecd0 270deg) 0 0 / 48px 48px' },
  { id: 'gold', name: 'Gold', bg: 'linear-gradient(120deg, #f6e3a1, #c9a227 50%, #8b6a1f)' },
];
export const bannerBg = id => (BANNERS.find(b => b.id === id) || BANNERS[0]).bg;
// An uploaded banner image, or the preset gradient when there isn't one.
export const bannerStyle = (id, url) => (id === 'photo' && url ? `url("${url}") center / cover no-repeat` : bannerBg(id === 'photo' ? null : id));

// A button that needs a second click within 3 seconds to confirm.
export function confirmClick(b, label = 'Sure?') {
  if (b.dataset.sure === '1') return true;
  const added = !b.classList.contains('btn-danger');
  b.dataset.sure = '1'; b.dataset.label = b.textContent; b.textContent = label; b.classList.add('btn-danger');
  setTimeout(() => { if (b.isConnected) { b.dataset.sure = ''; b.textContent = b.dataset.label; if (added) b.classList.remove('btn-danger'); } }, 3000);
  return false;
}

export function toast(msg, { html = false, actions = [], timeout = 3500, cls = '' } = {}) {
  const box = document.getElementById('toasts');
  const t = document.createElement('div');
  t.className = `toast ${cls}`;
  t.setAttribute('role', 'status');
  t.innerHTML = `<div class="toast-msg">${html ? msg : esc(msg)}</div>`;
  if (actions.length) {
    const row = document.createElement('div');
    row.className = 'toast-actions';
    for (const a of actions) {
      const b = document.createElement('button');
      b.className = `btn btn-sm ${a.primary ? 'btn-primary' : ''}`;
      b.textContent = a.label;
      b.onclick = () => { a.onClick(); close(); };
      row.append(b);
    }
    t.append(row);
  }
  const close = () => { t.classList.add('out'); setTimeout(() => t.remove(), 200); };
  box.append(t);
  if (timeout) setTimeout(close, timeout);
  return close;
}

const ICONS = {
  bullet: '<path d="m3 21 3-3m-1-3 4 4 9-9c2.5-2.5 3-6 3-7-1 0-4.5.5-7 3z"/>',
  blitz: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  rapid: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2.5M9 2h6M12 2v3"/>',
  daily: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  trophy: '<path d="M8 21h8m-4-4v4M7 4h10v5a5 5 0 0 1-10 0zM7 6H4a3 3 0 0 0 3 4m10-4h3a3 3 0 0 1-3 4"/>',
  bot: '<rect x="4" y="8" width="16" height="12" rx="3"/><path d="M12 4v4M9.5 13v1M14.5 13v1M9 17h6M2 13v2M22 13v2"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  brush: '<path d="M18.4 2.6a2 2 0 0 1 2.9 2.9L11 15.8 8.2 13z"/><path d="M7 14.5c-2 0-3.5 1.6-3.5 3.5 0 1.2-.6 2-1.5 2.5 1 .6 2.4 1 3.5 1 2.5 0 4.5-2 4.5-4.5z"/>',
  flame: '<path d="M12 22c4 0 7-3 7-7 0-5-5-7-5-12-3 2-5 5-5 8-1-1-2-2-2-3-1 2-2 4-2 7 0 4 3 7 7 7z"/>',
  megaphone: '<path d="M3 11v2a1 1 0 0 0 1 1h3l6 5V5L7 10H4a1 1 0 0 0-1 1zM17 8a5 5 0 0 1 0 8"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  shuffle: '<path d="M3 7h3c4 0 6 10 10 10h5m0 0-3-3m3 3-3 3M3 17h3c1.6 0 2.8-1.6 3.9-3.5M21 7h-5c-1.6 0-2.8 1.6-3.9 3.5M21 7l-3-3m3 3-3 3"/>',
  four: '<path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6z"/><circle cx="12" cy="12" r="1.5"/>',
  heart: '<path d="M12 21s-7.5-4.6-9.5-9.3C1.1 8.3 3.3 4.5 7 4.5c2.1 0 3.7 1.2 5 3 1.3-1.8 2.9-3 5-3 3.7 0 5.9 3.8 4.5 7.2C19.5 16.4 12 21 12 21z"/>',
};
// A game in a player's list (userGames): 4-player games open in their own screen and show a finishing place.
const SEAT_NAMES = { r: 'Red', b: 'Blue', y: 'Yellow', g: 'Green' };
export const gameHref = (gid, e) => (e.four ? `#/four/g/${gid}` : `#/game/${gid}`);
export const playedAs = e => (e.four ? `${SEAT_NAMES[e.color]} in 4-player chess` : e.color === 'w' ? 'White' : 'Black');
export const fourResult = e => `${['', '1st', '2nd', '3rd', '4th'][e.place] || 'Finished'} of 4`;

export const icon = (name, cls = 'i') => `<svg class="${cls} ic-${name}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] || ''}</svg>`;

// Scrolls a move list (down on wide screens, sideways on phones) to show its current move, without moving the page.
export function showCurrent(list) {
  const el = list.querySelector('.mv.cur');
  if (!el) return;
  const a = el.getBoundingClientRect(), b = list.getBoundingClientRect();
  list.scrollTop += Math.min(0, a.top - b.top) + Math.max(0, a.bottom - b.bottom);
  list.scrollLeft += Math.min(0, a.left - b.left - 40) + Math.max(0, a.right - b.right + 40);
}

export function timeAgo(ts) {
  if (!ts) return '';
  const s = Math.max(1, Math.round((Date.now() - ts) / 1000));
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  return d < 30 ? `${d}d ago` : new Date(ts).toLocaleDateString();
}

export function confetti(host) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const c = document.createElement('canvas');
  c.className = 'confetti';
  host.append(c);
  const r = host.getBoundingClientRect();
  const dpr = devicePixelRatio || 1;
  c.width = r.width * dpr; c.height = r.height * dpr;
  const ctx = c.getContext('2d');
  ctx.scale(dpr, dpr);
  const colors = ['#7fb36b', '#ebecd0', '#e9c46a', '#4f8a55', '#ffffff'];
  const parts = Array.from({ length: 90 }, () => ({
    x: r.width / 2, y: r.height / 2, vx: (Math.random() - 0.5) * 12, vy: -Math.random() * 11 - 3,
    s: 4 + Math.random() * 5, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.3, c: colors[(Math.random() * colors.length) | 0],
  }));
  const start = performance.now();
  (function frame(t) {
    const life = (t - start) / 1600;
    ctx.clearRect(0, 0, r.width, r.height);
    for (const p of parts) {
      p.vy += 0.35; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.rot += p.vr;
      ctx.save(); ctx.globalAlpha = Math.max(0, 1 - life); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
      ctx.fillStyle = p.c; ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); ctx.restore();
    }
    if (life < 1) requestAnimationFrame(frame); else c.remove();
  })(start);
}
