// Small shared UI helpers.
export const SITE = 'Chess Club';

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ESC[c]);

const AVATAR_COLORS = ['#4f8a55', '#3d7a6c', '#7f8f3f', '#b7824a', '#4c88a0', '#ad5f52', '#638a36', '#2f6b5b', '#8b7a4f'];
export function avatar(name, size = 32) {
  const n = String(name || '?');
  let h = 0;
  for (const c of n) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return `<span class="av" style="--s:${size}px;background:${AVATAR_COLORS[h % AVATAR_COLORS.length]}" aria-hidden="true">${esc(n[0].toUpperCase())}</span>`;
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
  flame: '<path d="M12 22c4 0 7-3 7-7 0-5-5-7-5-12-3 2-5 5-5 8-1-1-2-2-2-3-1 2-2 4-2 7 0 4 3 7 7 7z"/>',
};
export const icon = (name, cls = 'i') => `<svg class="${cls} ic-${name}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] || ''}</svg>`;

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
