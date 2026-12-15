// Interactive chessboard: drag or click to move, premoves, drawn arrows (right-drag or drag from an empty square), promotion picker.
import { prefs } from './prefs.js';

const FILES = 'abcdefgh';
let nextMarkerId = 0;

const sqXY = sq => [FILES.indexOf(sq[0]), +sq[1] - 1];
const xySq = (f, r) => FILES[f] + (r + 1);

export function parseFen(fen) {
  const map = new Map();
  fen.split(' ')[0].split('/').forEach((row, i) => {
    let f = 0;
    for (const c of row) {
      if (/\d/.test(c)) f += +c;
      else { map.set(xySq(f, 7 - i), (c === c.toUpperCase() ? 'w' : 'b') + c.toUpperCase()); f++; }
    }
  });
  return map;
}

export class Board {
  // opts: { orientation, movable(): 'w'|'b'|'both'|null, dests(from) -> {moves:[{to,promotion}], premove},
  //         onMove(from,to,promo), onPremove(from,to,promo)|null, onPremoveCancel() }; premoves can be chained
  constructor(el, opts) {
    this.el = el;
    this.opts = opts;
    this.orientation = opts.orientation || 'w';
    this.pieces = new Map();
    this.lastMove = null;
    this.check = null;
    this.selected = null;
    this.premoves = [];
    this.marks = new Set();
    this.hintSq = null; // the piece a puzzle hint points at, until the position changes
    this.arrows = new Set();
    this.markerId = `ah-${++nextMarkerId}`;
    this.hoverEl = null;
    el.classList.add('board');
    el.innerHTML = `<div class="coords"></div><div class="hl"></div><div class="pcs"></div>
      <svg class="arrows" viewBox="0 0 8 8"><defs><marker id="${this.markerId}" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="2.4" markerHeight="2.4" orient="auto"><path d="M0 0 10 5 0 10z" fill="currentColor"/></marker></defs><g></g></svg>
      <div class="promo" hidden></div><div class="badges"></div>`;
    this.hlEl = el.querySelector('.hl');
    this.pcsEl = el.querySelector('.pcs');
    this.arrowsEl = el.querySelector('.arrows g');
    this.promoEl = el.querySelector('.promo');
    this.badgeEl = el.querySelector('.badges');
    el.addEventListener('pointerdown', e => this.down(e));
    el.addEventListener('pointermove', e => this.move(e));
    el.addEventListener('pointerup', e => this.up(e));
    el.addEventListener('pointercancel', () => { if (this.arrowDrag) { this.arrowDrag = this.preview = null; this.renderArrows(); } this.cancelDrag(); });
    el.addEventListener('contextmenu', e => e.preventDefault());
    this.renderCoords();
  }

  xy(sq) {
    const [f, r] = sqXY(sq);
    return this.orientation === 'w' ? [f, 7 - r] : [7 - f, r];
  }

  place(el, sq) {
    const [x, y] = this.xy(sq);
    el.style.transform = `translate(${x * 100}%, ${y * 100}%)`;
  }

  squareAt(e, r = this.el.getBoundingClientRect()) {
    const x = Math.floor(((e.clientX - r.left) / r.width) * 8);
    const y = Math.floor(((e.clientY - r.top) / r.height) * 8);
    if (x < 0 || x > 7 || y < 0 || y > 7) return null;
    return this.orientation === 'w' ? xySq(x, 7 - y) : xySq(7 - x, y);
  }

  setOrientation(o) {
    if (o === this.orientation) return;
    this.orientation = o;
    for (const [sq, el] of this.pieces) { el.style.transition = 'none'; this.place(el, sq); }
    this.pcsEl.offsetWidth;
    for (const el of this.pieces.values()) el.style.transition = '';
    this.renderCoords();
    this.renderHighlights();
    this.renderArrows();
    this.renderBadge();
  }

  // A small marker in the corner of a square (move classifications in the game review).
  setBadge(sq, html) { this.badge = sq ? { sq, html } : null; this.renderBadge(); }
  renderBadge() {
    if (!this.badge) { this.badgeEl.innerHTML = ''; return; }
    const [x, y] = this.xy(this.badge.sq);
    this.badgeEl.innerHTML = `<div class="sq-badge" style="left:${(x + 1) * 12.5}%;top:${y * 12.5}%">${this.badge.html}</div>`;
  }

  setPosition(fen, { lastMove = null, check = null, animate = true } = {}) {
    this.cancelPromo?.();
    this.hintSq = null;
    const next = parseFen(fen);
    const old = new Map(this.pieces);
    const result = new Map();
    const pending = [];
    for (const [sq, p] of next) {
      const el = old.get(sq);
      if (el && el.dataset.p === p) { result.set(sq, el); old.delete(sq); } else pending.push([sq, p]);
    }
    const instantEls = [];
    for (const [sq, p] of pending) {
      // Reuse the nearest piece of the same kind so moves (and castling rooks) slide instead of blinking.
      let best = null, bestD = 99;
      for (const [osq, el] of old) {
        if (el.dataset.p !== p) continue;
        const [a, b] = sqXY(osq), [c, d] = sqXY(sq);
        const dist = Math.hypot(a - c, b - d);
        if (dist < bestD) { bestD = dist; best = osq; }
      }
      let el;
      if (best) {
        el = old.get(best);
        old.delete(best);
        const instant = !animate || el === this.dropped;
        if (instant) { el.style.transition = 'none'; instantEls.push(el); }
        this.place(el, sq);
      } else {
        el = document.createElement('div');
        el.className = `piece p-${p}`;
        el.dataset.p = p;
        el.style.transition = 'none';
        this.place(el, sq);
        this.pcsEl.append(el);
        instantEls.push(el);
      }
      result.set(sq, el);
    }
    // One reflow for every newly placed or instant piece instead of one per piece.
    if (instantEls.length) {
      this.pcsEl.offsetWidth;
      for (const el of instantEls) el.style.transition = '';
    }
    for (const el of old.values()) {
      if (animate) { el.classList.add('gone'); setTimeout(() => el.remove(), 160); } else el.remove();
    }
    this.dropped = null;
    this.pieces = result;
    this.fen = fen;
    this.lastMove = lastMove;
    this.check = check;
    if (this.selected && !result.has(this.selected)) this.selected = null;
    this.renderHighlights();
  }

  setPremoves(list) { this.premoves = list; this.renderHighlights(); }

  pieceAt(sq) { return this.pieces.get(sq)?.dataset.p; }

  canMoveColor(color) {
    const m = this.opts.movable();
    return m === 'both' ? color === this.fen.split(' ')[1] : m === color;
  }

  destsFrom(sq) { return sq ? this.opts.dests(sq) : { moves: [] }; }

  select(sq) {
    this.selected = sq;
    this.renderHighlights();
  }

  down(e) {
    if (!this.promoEl.hidden) return;
    const sq = this.squareAt(e);
    if (!sq) return;
    if (e.button === 2) { this.rightStart = sq; return; }
    if (e.button !== 0) return;
    const p = this.pieceAt(sq);
    const own = p && this.canMoveColor(p[0]);
    const isDest = this.selected && sq !== this.selected && !own && this.destsFrom(this.selected).moves.some(m => m.to === sq);
    // Dragging from a square you can't move draws an arrow (for screens with no right button); a plain click still clears.
    if (!own && !isDest) {
      this.arrowDrag = { from: sq, x: e.clientX, y: e.clientY, moved: false };
      this.el.setPointerCapture(e.pointerId);
      return;
    }
    if (this.marks.size || this.arrows.size) { this.marks.clear(); this.arrows.clear(); this.renderArrows(); }
    if (this.selected && sq !== this.selected && !own) {
      if (this.destsFrom(this.selected).moves.some(m => m.to === sq)) { this.tryMove(this.selected, sq); return; }
    }
    if (own) {
      const wasSelected = this.selected === sq;
      this.select(sq);
      this.drag = { sq, el: this.pieces.get(sq), x: e.clientX, y: e.clientY, rect: this.el.getBoundingClientRect(), moved: false, wasSelected, touch: e.pointerType === 'touch' };
      this.el.setPointerCapture(e.pointerId);
    } else {
      this.selected = null;
      if (this.premoves.length) this.opts.onPremoveCancel?.();
      this.renderHighlights();
    }
  }

  move(e) {
    const a = this.arrowDrag;
    if (a) {
      if (!a.moved && Math.hypot(e.clientX - a.x, e.clientY - a.y) < 6) return;
      a.moved = true;
      const to = this.squareAt(e);
      this.preview = to && to !== a.from ? a.from + to : null;
      this.renderArrows();
      return;
    }
    const d = this.drag;
    if (!d) return;
    if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < (d.touch ? 10 : 4)) return;
    d.moved = true;
    const r = d.rect;
    const size = r.width / 8;
    d.el.classList.add('dragging');
    d.el.style.transition = 'none';
    // On a phone the piece is drawn bigger so it shows around the finger.
    d.el.style.transform = `translate(${e.clientX - r.left - size / 2}px, ${e.clientY - r.top - size / 2}px)${d.touch ? ' scale(1.5)' : ''}`;
    const hover = this.squareAt(e, r);
    if (hover !== this.hover) { this.hover = hover; this.renderHover(); }
  }

  up(e) {
    const a = this.arrowDrag;
    if (a && e.button === 0) {
      this.arrowDrag = null;
      this.preview = null;
      const end = this.squareAt(e);
      if (a.moved && end && end !== a.from) toggle(this.arrows, a.from + end);
      else {
        this.marks.clear(); this.arrows.clear();
        this.selected = null;
        if (this.premoves.length) this.opts.onPremoveCancel?.();
      }
      this.renderArrows();
      this.renderHighlights();
      return;
    }
    if (e.button === 2 && this.rightStart) {
      const end = this.squareAt(e);
      if (end) {
        if (end === this.rightStart) toggle(this.marks, end);
        else toggle(this.arrows, this.rightStart + end);
        this.renderArrows();
        this.renderHighlights();
      }
      this.rightStart = null;
      return;
    }
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    this.hover = null;
    this.renderHover();
    d.el.classList.remove('dragging');
    const target = this.squareAt(e, d.rect);
    if (d.moved) {
      if (target && target !== d.sq && this.destsFrom(d.sq).moves.some(m => m.to === target)) {
        this.dropped = d.el;
        this.tryMove(d.sq, target);
        return;
      }
      this.snap(d.el, d.sq);
    } else if (d.wasSelected) {
      this.selected = null;
    }
    this.renderHighlights();
  }

  cancelDrag() {
    if (!this.drag) return;
    this.snap(this.drag.el, this.drag.sq);
    this.drag.el.classList.remove('dragging');
    this.drag = null;
    this.hover = null;
    this.renderHover();
  }

  snap(el, sq) {
    el.style.transition = 'none';
    this.place(el, sq);
    el.offsetWidth;
    el.style.transition = '';
  }

  async tryMove(from, to) {
    const { moves, premove } = this.destsFrom(from);
    const el = this.pieces.get(from);
    const needsPromo = moves.some(m => m.to === to && m.promotion);
    this.selected = null;
    if (premove) {
      this.snap(el, from);
      this.dropped = null;
      this.opts.onPremove?.(from, to, needsPromo ? 'q' : undefined);
      return;
    }
    let promo;
    if (needsPromo && prefs.autoQueen) promo = 'q';
    else if (needsPromo) {
      if (this.dropped) this.place(el, to);
      promo = await this.askPromotion(to, el.dataset.p[0]);
      if (!promo) { this.dropped = null; this.snap(el, from); this.renderHighlights(); return; }
    }
    this.opts.onMove(from, to, promo);
  }

  askPromotion(sq, color) {
    return new Promise(resolve => {
      const [x, y] = this.xy(sq);
      const top = y === 0;
      this.promoEl.hidden = false;
      this.promoEl.innerHTML = '';
      const strip = document.createElement('div');
      strip.className = 'promo-strip';
      strip.style.left = `${x * 12.5}%`;
      strip.style[top ? 'top' : 'bottom'] = '0';
      const order = top ? ['q', 'n', 'r', 'b'] : ['b', 'r', 'n', 'q'];
      for (const k of order) {
        const b = document.createElement('button');
        b.className = `promo-piece p-${color}${k.toUpperCase()}`;
        b.setAttribute('aria-label', { q: 'Queen', n: 'Knight', r: 'Rook', b: 'Bishop' }[k]);
        b.onclick = ev => { ev.stopPropagation(); done(k); };
        strip.append(b);
      }
      const close = document.createElement('button');
      close.className = 'promo-x';
      close.textContent = '×';
      close.setAttribute('aria-label', 'Cancel promotion');
      close.onclick = ev => { ev.stopPropagation(); done(null); };
      if (top) strip.append(close); else strip.prepend(close);
      this.promoEl.append(strip);
      this.promoEl.onpointerdown = ev => { if (ev.target === this.promoEl) done(null); };
      const done = v => { this.cancelPromo = null; this.promoEl.hidden = true; resolve(v); };
      this.cancelPromo = () => done(null);
    });
  }

  renderCoords() {
    const c = this.el.querySelector('.coords');
    let html = '';
    for (let i = 0; i < 8; i++) {
      const rank = this.orientation === 'w' ? 8 - i : i + 1;
      const file = this.orientation === 'w' ? FILES[i] : FILES[7 - i];
      html += `<span class="rk ${i % 2 ? 'on-dark' : 'on-light'}" style="top:${i * 12.5}%">${rank}</span>`;
      html += `<span class="fl ${i % 2 ? 'on-light' : 'on-dark'}" style="left:${i * 12.5}%">${file}</span>`;
    }
    c.innerHTML = html;
  }

  renderHighlights() {
    const add = (sq, cls) => {
      const d = document.createElement('div');
      d.className = `sq ${cls}`;
      this.place(d, sq);
      frag.append(d);
    };
    const frag = document.createDocumentFragment();
    if (this.lastMove) { add(this.lastMove[0], 'last'); add(this.lastMove[1], 'last'); }
    for (const [a, b] of this.premoves) { add(a, 'pre'); add(b, 'pre'); }
    for (const m of this.marks) add(m, 'mark');
    if (this.hintSq) add(this.hintSq, 'hint-sq');
    if (this.check) add(this.check, 'check');
    if (this.selected) {
      add(this.selected, 'sel');
      const seen = new Set();
      for (const m of this.destsFrom(this.selected).moves) {
        if (seen.has(m.to)) continue;
        seen.add(m.to);
        add(m.to, this.pieceAt(m.to) ? 'dest cap' : 'dest');
      }
    }
    this.hlEl.replaceChildren(frag);
    this.hoverEl = null;
    this.renderHover();
  }

  renderHover() {
    if (!this.hover || !this.drag?.moved) { this.hoverEl?.remove(); this.hoverEl = null; return; }
    if (!this.hoverEl) {
      this.hoverEl = document.createElement('div');
      this.hoverEl.className = 'sq hover';
      this.hlEl.append(this.hoverEl);
    }
    this.place(this.hoverEl, this.hover);
  }

  // A green arrow suggesting a move (cleared by the next click like any arrow).
  hint(from, to) {
    this.marks.clear();
    this.hintSq = null;
    this.arrows = new Set([from + to]);
    this.hintArrow = from + to;
    this.renderArrows();
    this.renderHighlights();
  }

  renderArrows() {
    this.el.classList.toggle('hinting', !!this.hintArrow && this.arrows.has(this.hintArrow));
    let html = '';
    for (const a of this.preview ? [...this.arrows, this.preview] : this.arrows) {
      const [x1, y1] = this.xy(a.slice(0, 2)), [x2, y2] = this.xy(a.slice(2));
      const dx = x2 - x1, dy = y2 - y1;
      const knight = (Math.abs(dx) === 1 && Math.abs(dy) === 2) || (Math.abs(dx) === 2 && Math.abs(dy) === 1);
      const s = [x1 + 0.5, y1 + 0.5];
      const e = [x2 + 0.5, y2 + 0.5];
      const back = 0.28; // stop short so the head sits inside the target square
      if (knight) {
        const corner = Math.abs(dy) > Math.abs(dx) ? [s[0], e[1]] : [e[0], s[1]];
        const ux = Math.sign(e[0] - corner[0]), uy = Math.sign(e[1] - corner[1]);
        html += `<polyline points="${s} ${corner} ${e[0] - ux * back},${e[1] - uy * back}" marker-end="url(#${this.markerId})"/>`;
      } else {
        const len = Math.hypot(dx, dy);
        html += `<line x1="${s[0] + (dx / len) * 0.2}" y1="${s[1] + (dy / len) * 0.2}" x2="${e[0] - (dx / len) * back}" y2="${e[1] - (dy / len) * back}" marker-end="url(#${this.markerId})"/>`;
      }
    }
    this.arrowsEl.innerHTML = html;
  }
}

function toggle(set, v) { set.has(v) ? set.delete(v) : set.add(v); }
