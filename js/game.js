// The game screen, for online games (Firebase) and pass-and-play on one device.
import { Chess } from 'https://cdn.jsdelivr.net/npm/chess.js@1.4.0/+esm';
import { Board } from './board.js';
import { sound } from './sound.js';
import { tc, label, category, clocks, clockAfterMove, plyCount, formatClock, canMate, REASONS, baseMs } from './logic.js';
import { esc, avatar, toast, confetti, icon } from './ui.js';
import { mountChat } from './chat.js';

const VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9 };
const START = { p: 8, n: 2, b: 2, r: 2, q: 1 };

export function replayFen(moves) {
  const c = new Chess();
  for (const u of moves ? moves.split(' ') : []) c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
  return c;
}

export const canMateAfter = (moves, color) => canMate(replayFen(moves).fen().split(' ')[0], color);

export class GameView {
  // opts: { mode: 'online'|'local', gid, tcId, online (module), nav(hash) }
  constructor(root, opts) {
    this.root = root;
    this.opts = opts;
    this.online = opts.online;
    this.local = opts.mode === 'local';
    this.viewPly = null; // null = following the live position
    this.resetReplay();
    root.innerHTML = TEMPLATE;
    this.$ = sel => root.querySelector(sel);
    this.$$ = sel => root.querySelectorAll(sel);
    this.board = new Board(this.$('.board-host'), {
      orientation: 'w',
      movable: () => this.movable(),
      dests: sq => this.dests(sq),
      onMove: (f, t, p) => this.userMove(f, t, p),
      onPremove: (f, t, p) => { this.premove = [f, t, p]; this.board.setPremove([f, t]); sound.play('premove'); },
      onPremoveCancel: () => this.clearPremove(),
    });
    this.board.setPosition(this.fens[0], { animate: false });
    this.bind();
    this.timer = setInterval(() => this.tick(), 100);
    this.keys = e => this.onKey(e);
    document.addEventListener('keydown', this.keys);
    if (this.local) {
      const t = tc(opts.tcId);
      const now = Date.now();
      this.onData({
        tc: opts.tcId, cat: category(t), status: 'active', moves: '', clock: { w: baseMs(t), b: baseMs(t) },
        startedAt: now, lastMoveAt: now, wName: 'White', bName: 'Black', white: 'local', black: 'local',
      });
    } else {
      this.unsub = this.online.watch(`games/${opts.gid}`, g => this.onData(g));
    }
  }

  destroy() {
    clearInterval(this.timer);
    clearTimeout(this.missTimer);
    document.removeEventListener('keydown', this.keys);
    this.unsub?.();
    this.unsubOpp?.();
    this.chat?.destroy();
    if (!this.local) this.online.setPresence(null);
  }

  // Chat appears once the game has two players; spectators can read but not write.
  setupChat() {
    if (this.local || this.chat || !this.g || this.g.status === 'open') return;
    this.$('.side-tabs').hidden = false;
    const badge = this.$('.side-tabs .badge');
    this.chat = mountChat(this.$('.tab-chat'), {
      room: this.opts.gid, online: this.online, canSend: !!this.myColor, quick: true,
      onUnread: n => { badge.hidden = !n; badge.textContent = n; },
    });
  }

  showTab(name) {
    const chat = name === 'chat';
    this.$('.tab-chat').hidden = !chat;
    this.$('.tab-moves').hidden = chat;
    this.$$('.side-tabs [role=tab]').forEach(b => { const on = b.dataset.act === `tab-${name}`; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
    if (chat) { this.chat?.markRead(); this.$('.tab-chat input')?.focus(); } else this.renderMoves();
  }

  resetReplay() {
    this.chess = new Chess();
    this.uci = [];
    this.sans = [];
    this.fens = [this.chess.fen()];
    this.lasts = [null];
    this.checks = [null];
  }

  get me() { return this.local ? null : this.online.me.uid; }
  get myColor() {
    if (this.local) return null;
    return this.g?.white === this.me ? 'w' : this.g?.black === this.me ? 'b' : null;
  }
  get now() { return this.local ? Date.now() : this.online.serverNow(); }
  get ply() { return this.uci.length; }
  get turn() { return this.ply % 2 ? 'b' : 'w'; }
  get live() { return this.viewPly === null || this.viewPly === this.ply; }

  // ---------- replay ----------

  applyUci(u) {
    const m = this.chess.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
    this.uci.push(u);
    this.sans.push(m.san);
    this.fens.push(this.chess.fen());
    this.lasts.push([m.from, m.to]);
    this.checks.push(this.chess.inCheck() ? kingSquare(this.chess) : null);
    return m;
  }

  sync(moves) {
    const arr = moves ? moves.split(' ') : [];
    const same = this.uci.every((u, i) => arr[i] === u);
    if (!same || arr.length < this.uci.length) { this.resetReplay(); this.viewPly = null; }
    const added = [];
    for (let i = this.uci.length; i < arr.length; i++) added.push(this.applyUci(arr[i]));
    return added;
  }

  showPly(p, animate = true) {
    p = Math.max(0, Math.min(this.ply, p));
    this.viewPly = p === this.ply ? null : p;
    this.board.setPosition(this.fens[p], { lastMove: this.lasts[p], check: this.checks[p], animate });
    this.renderMoves();
    this.renderPlayers();
  }

  // ---------- data ----------

  onData(g) {
    // A rematch game may not be written yet when we arrive; only call it missing if it never shows up.
    if (!g) { this.missTimer ||= setTimeout(() => { if (!this.g) this.renderMissing(); }, 4000); return; }
    const prev = this.g;
    this.g = g;
    const live = !this.local && g.status === 'active' && !!this.myColor;
    if (!this.local && live !== this.presLive) { this.presLive = live; this.online.setPresence(live ? this.opts.gid : null); }
    if (!this.oriented) {
      this.oriented = true;
      const mine = this.myColor || (g.status === 'open' && g.creator === this.me ? g.creatorColor : null);
      this.board.setOrientation(mine || (g.status === 'open' && g.creator !== this.me ? (g.creatorColor === 'w' ? 'b' : 'w') : 'w'));
      this.watchOpponent();
    }
    if (prev?.status === 'open' && g.status === 'active') { this.oriented = false; this.onData(g); sound.play('start'); return; }
    const added = this.sync(g.moves);
    if (this.live) {
      this.board.setPosition(this.fens[this.ply], { lastMove: this.lasts[this.ply], check: this.checks[this.ply], animate: !!prev });
      const last = added[added.length - 1];
      if (last && prev && !this.justMoved) moveSound(last, this.chess);
    }
    this.justMoved = false;
    if (g.status === 'over' && prev && prev.status !== 'over') this.gameOver(true);
    else if (g.status === 'over' && !this.finished) this.gameOver(false);
    if (g.rematch?.next && prev && !prev.rematch?.next && this.myColor && g.rematch.offers?.[this.me]) { this.opts.nav(`#/game/${g.rematch.next}`); return; }
    this.setupChat();
    this.tryPremove();
    this.render();
  }

  watchOpponent() {
    if (this.local || !this.g) return;
    const opp = this.myColor === 'w' ? this.g.black : this.myColor === 'b' ? this.g.white : null;
    this.unsubOpp?.();
    if (!opp) return;
    this.unsubOpp = this.online.watch(`status/${opp}`, s => { this.oppOnline = !!s; this.renderPlayers(); });
  }

  movable() {
    if (!this.g || this.g.status !== 'active' || !this.live) return null;
    if (this.local) return 'both';
    return this.myColor;
  }

  dests(sq) {
    const p = this.board.pieceAt(sq);
    if (!p) return { moves: [] };
    if (p[0] === this.turn) {
      return { moves: this.chess.moves({ square: sq, verbose: true }).map(m => ({ to: m.to, promotion: m.promotion })) };
    }
    // Premove: moves this piece could make if it were its turn, plus pawn captures that may become possible.
    const parts = this.chess.fen().split(' ');
    parts[1] = p[0]; parts[3] = '-';
    let moves = [];
    try { moves = new Chess(parts.join(' '), { skipValidation: true }).moves({ square: sq, verbose: true }).map(m => ({ to: m.to, promotion: m.promotion })); } catch { /* odd position: no premoves */ }
    if (p[1] === 'P') {
      const f = sq.charCodeAt(0), r = +sq[1] + (p[0] === 'w' ? 1 : -1);
      for (const df of [-1, 1]) {
        const to = String.fromCharCode(f + df) + r;
        if (/^[a-h][1-8]$/.test(to) && !moves.some(m => m.to === to)) moves.push({ to, promotion: r === 1 || r === 8 ? 'q' : undefined });
      }
    }
    return { moves, premove: true };
  }

  userMove(from, to, promo) {
    if (this.g.status !== 'active') return;
    let m;
    try { m = this.applyUci(from + to + (promo || '')); } catch { sound.play('illegal'); this.showPly(this.ply, false); return; }
    this.viewPly = null;
    this.board.setPosition(this.fens[this.ply], { lastMove: this.lasts[this.ply], check: this.checks[this.ply] });
    moveSound(m, this.chess);
    const outcome = this.outcome(m.color);
    const uci = this.uci[this.ply - 1];
    const plyBefore = this.ply - 1;
    if (this.local) {
      const g = this.g, now = Date.now();
      const next = { ...g, clock: clockAfterMove(g, now), moves: g.moves ? `${g.moves} ${uci}` : uci, lastMoveAt: now };
      if (outcome) Object.assign(next, { status: 'over', endedAt: now }, outcome);
      if (this.autoFlip && !outcome) setTimeout(() => this.board.setOrientation(this.turn), 250);
      this.justMoved = true;
      this.onData(next);
      return;
    }
    this.justMoved = true;
    this.online.sendMove(this.opts.gid, plyBefore, uci, clockAfterMove, outcome).then(res => {
      if (!res.committed) { this.resetReplay(); this.onData(this.g); }
    }).catch(() => { toast('Move did not reach the server. Check your connection.'); this.resetReplay(); this.onData(this.g); });
    this.render();
  }

  outcome(mover) {
    const c = this.chess;
    if (c.isCheckmate()) return { result: mover === 'w' ? '1-0' : '0-1', reason: 'checkmate' };
    if (c.isStalemate()) return { result: '1/2-1/2', reason: 'stalemate' };
    if (c.isInsufficientMaterial()) return { result: '1/2-1/2', reason: 'insufficient' };
    if (c.isThreefoldRepetition()) return { result: '1/2-1/2', reason: 'repetition' };
    if (c.isDrawByFiftyMoves?.()) return { result: '1/2-1/2', reason: 'fifty' };
    return null;
  }

  tryPremove() {
    if (!this.premove || !this.myColor || this.turn !== this.myColor || this.g.status !== 'active') return;
    const [f, t, p] = this.premove;
    this.clearPremove();
    if (this.chess.moves({ square: f, verbose: true }).some(m => m.to === t)) setTimeout(() => this.userMove(f, t, p), 0);
  }

  clearPremove() { this.premove = null; this.board.setPremove(null); }

  tick() {
    const g = this.g;
    if (!g || g.status !== 'active') return;
    this.renderClocks();
    if (this.local) {
      const ply = plyCount(g.moves);
      if (ply >= 2 && clocks(g, this.now)[this.turn] <= 0) {
        const winner = this.turn === 'w' ? 'b' : 'w';
        const draw = !canMateAfter(g.moves, winner);
        this.onData({ ...g, status: 'over', endedAt: Date.now(), clock: clocks(g, this.now), result: draw ? '1/2-1/2' : winner === 'w' ? '1-0' : '0-1', reason: draw ? 'timeoutvsinsufficient' : 'timeout' });
      }
      return;
    }
    if (this.myColor && Date.now() - (this.lastClaim || 0) > 1000) {
      this.lastClaim = Date.now();
      this.online.claimIfOver(this.opts.gid, g);
    }
  }

  // ---------- end of game ----------

  async gameOver(fresh) {
    this.finished = true;
    this.clearPremove();
    const g = this.g;
    const mine = this.myColor;
    const won = mine && ((g.result === '1-0' && mine === 'w') || (g.result === '0-1' && mine === 'b'));
    if (fresh) {
      sound.play(won ? 'win' : 'end');
      if (won) confetti(this.$('.board-host'));
    }
    let rating = null;
    if (!this.local && mine) rating = await this.online.applyResult(this.opts.gid, g).catch(() => null);
    this.ratingChange = rating;
    if (fresh) this.showOverCard();
    this.render();
  }

  resultText() {
    const g = this.g;
    if (g.reason === 'abort') return { title: 'Game aborted', sub: 'No one made a first move in time' };
    const reason = REASONS[g.reason] || g.reason;
    if (g.result === '1/2-1/2') return { title: 'Draw', sub: `by ${reason}` };
    const winner = g.result === '1-0' ? 'w' : 'b';
    const mine = this.myColor;
    const name = winner === 'w' ? g.wName : g.bName;
    if (!mine) return { title: `${esc(name)} won`, sub: `by ${reason}` };
    return { title: winner === mine ? 'You won!' : 'You lost', sub: `by ${reason}` };
  }

  showOverCard() {
    const el = this.$('.over-card');
    const { title, sub } = this.resultText();
    const g = this.g;
    const d = this.ratingChange?.delta;
    el.innerHTML = `
      <div class="oc-head ${title === 'You won!' ? 'win' : ''}"><h2>${title}</h2><p>${sub}</p></div>
      <div class="oc-players">
        <div>${avatar(g.wName, 56)}<b>${esc(g.wName)}</b></div>
        <span class="oc-score">${g.result === '*' ? '–' : g.result.replace('1/2', '½').replace('1/2', '½')}</span>
        <div>${avatar(g.bName, 56)}<b>${esc(g.bName)}</b></div>
      </div>
      ${d != null ? `<div class="oc-rating"><span>${category(tc(g.tc))} rating</span><strong>${this.ratingChange.rating}</strong><em class="${d >= 0 ? 'up' : 'down'}">${d >= 0 ? '+' : ''}${d}</em></div>` : ''}
      <div class="oc-actions">
        ${this.myColor && g.reason !== 'abort' ? '<button class="btn btn-primary" data-act="rematch">Rematch</button>' : ''}
        <button class="btn ${this.myColor && g.reason !== 'abort' ? '' : 'btn-primary'}" data-act="newgame">New ${label(tc(g.tc))}</button>
        <button class="btn btn-ghost" data-act="review">Review game</button>
      </div>
      <button class="oc-x" data-act="review" aria-label="Close">×</button>`;
    el.hidden = false;
    requestAnimationFrame(() => el.classList.add('show'));
  }

  // ---------- rendering ----------

  render() {
    if (!this.g) return;
    this.root.classList.toggle('is-open', this.g.status === 'open');
    this.renderPlayers();
    this.renderClocks();
    this.renderMoves();
    this.renderSide();
  }

  renderMissing() {
    this.$('.side-body').innerHTML = '<div class="empty"><h3>Game not found</h3><p>The link may be wrong or the game was removed.</p><a class="btn btn-primary" href="#/">Back to play</a></div>';
  }

  renderPlayers() {
    const g = this.g;
    if (!g) return;
    const bottom = this.board.orientation;
    const fen = this.fens[this.viewPly ?? this.ply];
    for (const [pos, color] of [['bottom', bottom], ['top', bottom === 'w' ? 'b' : 'w']]) {
      const el = this.$(`.pbar.${pos}`);
      const name = color === 'w' ? g.wName : g.bName;
      const uid = color === 'w' ? g.white : g.black;
      const rating = color === 'w' ? g.wRating : g.bRating;
      const isOpp = !this.local && uid && uid !== this.me && this.myColor;
      el.querySelector('.pb-who').innerHTML = name
        ? `${avatar(name, 40)}<div><div class="pb-name">${uid && !this.local ? `<a href="#/profile/${uid}">${esc(name)}</a>` : esc(name)}${rating ? `<span class="pb-rating">(${rating})</span>` : ''}${isOpp ? `<i class="dot ${this.oppOnline ? 'on' : ''}" title="${this.oppOnline ? 'Online' : 'Offline'}"></i>` : ''}</div><div class="pb-caps">${captured(fen, color)}</div></div>`
        : `${avatar('?', 40)}<div><div class="pb-name muted">Waiting for opponent…</div><div class="pb-caps"></div></div>`;
    }
  }

  renderClocks() {
    const g = this.g;
    if (!g) return;
    const t = tc(g.tc);
    const c = g.status === 'active' ? clocks(g, this.now) : g.clock;
    const bottom = this.board.orientation;
    for (const [pos, color] of [['bottom', bottom], ['top', bottom === 'w' ? 'b' : 'w']]) {
      const el = this.$(`.pbar.${pos} .clock`);
      const ms = c[color];
      const running = g.status === 'active' && this.turn === color && plyCount(g.moves) >= 2;
      el.textContent = formatClock(ms, !!t.days);
      el.classList.toggle('running', g.status === 'active' && this.turn === color);
      el.classList.toggle('low', !t.days && ms < Math.min(20000, baseMs(t) * 0.1 + 5000));
      if (running && color === this.myColor && !t.days && ms < 10000 && !this.lowWarned) { this.lowWarned = true; sound.play('lowtime'); }
    }
    const fm = this.$('.first-move');
    const ply = plyCount(g.moves);
    if (!this.local && g.status === 'active' && ply < 2 && !t.days) {
      const left = Math.max(0, Math.ceil((30000 - (this.now - (g.lastMoveAt || g.startedAt))) / 1000));
      const side = ply === 0 ? 'w' : 'b';
      fm.hidden = false;
      fm.textContent = side === this.myColor ? `Make your first move · ${left}s` : `${esc(side === 'w' ? g.wName : g.bName)} has ${left}s to move`;
    } else fm.hidden = true;
  }

  renderMoves() {
    const list = this.$('.moves');
    const cur = this.viewPly ?? this.ply;
    let html = '';
    for (let i = 0; i < this.sans.length; i += 2) {
      html += `<li><span class="mn">${i / 2 + 1}.</span>${mv(i + 1, this.sans[i], cur)}${this.sans[i + 1] ? mv(i + 2, this.sans[i + 1], cur) : ''}</li>`;
    }
    if (this.g?.status === 'over' && this.g.result !== '*') html += `<li class="mres">${this.g.result.replace(/1\/2/g, '½')}</li>`;
    if (html !== this.movesHtml) {
      this.movesHtml = html;
      list.innerHTML = html || '<li class="hint">Moves will appear here</li>';
    }
    list.querySelectorAll('.mv').forEach(b => b.classList.toggle('cur', +b.dataset.ply === cur));
    const active = list.querySelector('.mv.cur');
    if (active) active.scrollIntoView({ block: 'nearest' });
    else list.scrollTop = list.scrollHeight;
  }

  renderSide() {
    const g = this.g;
    const t = tc(g.tc);
    this.$('.side-tc').innerHTML = `${icon(category(t))}<span>${label(t)}</span><em>${this.local ? 'Pass and play' : `${category(t)[0].toUpperCase()}${category(t).slice(1)} · Rated`}</em>`;
    const body = this.$('.side-status');
    const act = this.$('.actions');
    const mine = this.myColor;

    if (g.status === 'open') {
      const creator = g.creator === this.me;
      const url = location.href.split('#')[0] + `#/game/${this.opts.gid}`;
      const youPlay = g.creatorColor === 'w' ? 'Black' : 'White';
      body.innerHTML = creator
        ? `<div class="wait"><div class="spinner"></div><h3>${g.invited ? 'Waiting for them to accept' : 'Waiting for an opponent'}</h3>
           ${g.invited ? '' : `<p>Send this link to a friend. The first person to open it plays you.</p><div class="copy"><input readonly value="${url}" aria-label="Invite link"><button class="btn" data-act="copy">Copy</button></div>`}</div>`
        : `<div class="wait"><h3>${esc(g.creatorColor === 'w' ? g.wName : g.bName)} wants to play</h3><p>${label(t)} · ${category(t)} · you play ${youPlay}</p></div>`;
      act.innerHTML = creator
        ? '<button class="btn" data-act="cancel">Cancel challenge</button>'
        : this.me ? `<button class="btn btn-primary" data-act="accept">Accept and play</button>${g.invited === this.me ? '<button class="btn" data-act="decline">Decline</button>' : ''}` : '';
      return;
    }
    if (g.status === 'declined' || g.status === 'cancelled') {
      body.innerHTML = `<div class="wait"><h3>${g.status === 'declined' ? 'Challenge declined' : 'Challenge cancelled'}</h3></div>`;
      act.innerHTML = '<a class="btn btn-primary" href="#/">Back to play</a>';
      return;
    }

    let status = '';
    if (g.status === 'over') {
      const { title, sub } = this.resultText();
      const d = this.ratingChange?.delta;
      status = `<div class="result"><b>${title}</b><span>${sub}${d != null ? ` · <em class="${d >= 0 ? 'up' : 'down'}">${d >= 0 ? '+' : ''}${d}</em>` : ''}</span></div>`;
    } else if (g.drawOffer && mine && g.drawOffer !== this.me) {
      status = '<div class="offer"><span>Your opponent offers a draw</span><button class="btn btn-sm btn-primary" data-act="draw-accept">Accept</button><button class="btn btn-sm" data-act="draw-decline">Decline</button></div>';
    } else if (g.drawOffer && g.drawOffer === this.me) {
      status = '<div class="note">Draw offered. Waiting for an answer.</div>';
    } else if (this.local) {
      status = `<div class="note">${this.turn === 'w' ? 'White' : 'Black'} to move</div>`;
    } else if (!mine) {
      status = '<div class="note"><span class="live-dot"></span>Watching live</div>';
    } else {
      status = `<div class="note">${this.turn === mine ? '<b>Your move</b>' : 'Waiting for your opponent'}</div>`;
    }
    body.innerHTML = status;

    if (g.status === 'over') {
      const r = g.rematch?.offers || {};
      const oppWants = mine && Object.keys(r).some(u => u !== this.me);
      act.innerHTML = this.local
        ? `<button class="btn btn-primary" data-act="newgame">Play again</button><a class="btn" href="#/">Home</a>`
        : mine && g.reason !== 'abort'
          ? `<button class="btn ${oppWants ? 'btn-primary pulse' : 'btn-primary'}" data-act="rematch" ${r[this.me] ? 'disabled' : ''}>${r[this.me] ? 'Rematch sent…' : oppWants ? 'Accept rematch' : 'Rematch'}</button><button class="btn" data-act="newgame">New ${label(t)}</button>`
          : `<button class="btn btn-primary" data-act="newgame">New ${label(t)}</button>`;
      return;
    }
    if (this.local) {
      act.innerHTML = `<button class="btn" data-act="local-draw">${svg('half')}Draw</button><button class="btn" data-act="resign">${svg('flag')}Resign</button><label class="toggle"><input type="checkbox" data-act="autoflip" ${this.autoFlip ? 'checked' : ''}> Flip after each move</label>`;
      return;
    }
    if (!mine) { act.innerHTML = ''; return; }
    act.innerHTML = plyCount(g.moves) < 2
      ? `<button class="btn" data-act="abort">${svg('x')}Abort</button>`
      : `<button class="btn" data-act="draw" ${g.drawOffer ? 'disabled' : ''}>${svg('half')}Offer draw</button><button class="btn" data-act="resign">${svg('flag')}Resign</button>`;
  }

  // ---------- events ----------

  bind() {
    this.root.addEventListener('click', e => {
      const b = e.target.closest('[data-act], .mv');
      if (!b) return;
      if (b.classList.contains('mv')) { this.showPly(+b.dataset.ply); return; }
      this.action(b.dataset.act, b);
    });
    this.root.addEventListener('change', e => {
      if (e.target.dataset.act === 'autoflip') { this.autoFlip = e.target.checked; if (this.autoFlip) this.board.setOrientation(this.turn); this.renderPlayers(); this.renderClocks(); }
    });
  }

  async action(a, btn) {
    const gid = this.opts.gid, on = this.online, g = this.g;
    switch (a) {
      case 'first': this.showPly(0); break;
      case 'prev': this.showPly((this.viewPly ?? this.ply) - 1); break;
      case 'next': this.showPly((this.viewPly ?? this.ply) + 1); break;
      case 'last': this.showPly(this.ply); break;
      case 'flip':
        this.board.setOrientation(this.board.orientation === 'w' ? 'b' : 'w');
        this.renderPlayers(); this.renderClocks(); break;
      case 'copy': {
        const input = this.$('.copy input');
        try { await navigator.clipboard.writeText(input.value); } catch { input.select(); document.execCommand('copy'); }
        btn.textContent = 'Copied'; setTimeout(() => (btn.textContent = 'Copy'), 1500); break;
      }
      case 'cancel': await on.cancelOpenGame(gid); if (g.invited) on.clearChallenge(this.me, g.invited); this.opts.nav('#/'); break;
      case 'accept':
        if (!(await on.joinGame(gid))) toast('Someone else took this seat first.');
        on.clearChallenge(g.creator);
        break;
      case 'decline': await on.declineChallenge(g.creator, gid); this.opts.nav('#/'); break;
      case 'abort': on.endGame(gid, x => (plyCount(x.moves) < 2 ? { result: '*', reason: 'abort' } : null)); break;
      case 'resign':
        if (btn.dataset.confirm !== '1') {
          btn.dataset.confirm = '1';
          btn.classList.add('btn-danger');
          btn.innerHTML = `${svg('flag')}Confirm resign`;
          setTimeout(() => { if (btn.isConnected) { btn.dataset.confirm = ''; btn.classList.remove('btn-danger'); btn.innerHTML = `${svg('flag')}Resign`; } }, 3000);
          return;
        }
        if (this.local) {
          const loser = this.turn;
          this.onData({ ...g, status: 'over', endedAt: Date.now(), clock: clocks(g, this.now), result: loser === 'w' ? '0-1' : '1-0', reason: 'resign' });
        } else {
          const mine = this.myColor;
          on.endGame(gid, () => ({ result: mine === 'w' ? '0-1' : '1-0', reason: 'resign' }));
        }
        break;
      case 'local-draw': this.onData({ ...g, status: 'over', endedAt: Date.now(), clock: clocks(g, this.now), result: '1/2-1/2', reason: 'agreement' }); break;
      case 'draw': on.offerDraw(gid); toast('Draw offered'); break;
      case 'draw-accept': on.endGame(gid, x => (x.drawOffer && x.drawOffer !== this.me ? { result: '1/2-1/2', reason: 'agreement' } : null)); break;
      case 'draw-decline': on.clearDraw(gid); break;
      case 'rematch': this.hideOverCard(); await on.rematch(gid, g); break;
      case 'newgame': this.opts.nav(this.local ? `#/local/${g.tc}?r=${Date.now()}` : `#/play?seek=${encodeURIComponent(g.tc)}`); break;
      case 'review': this.hideOverCard(); break;
      case 'tab-moves': this.showTab('moves'); break;
      case 'tab-chat': this.showTab('chat'); break;
    }
  }

  hideOverCard() {
    const el = this.$('.over-card');
    el.classList.remove('show');
    setTimeout(() => (el.hidden = true), 200);
  }

  onKey(e) {
    if (e.target.closest('input, textarea')) return;
    const map = { ArrowLeft: 'prev', ArrowRight: 'next', ArrowUp: 'first', ArrowDown: 'last', f: 'flip' };
    if (map[e.key]) { e.preventDefault(); this.action(map[e.key]); }
  }
}

function mv(ply, san, cur) {
  return `<button class="mv${ply === cur ? ' cur' : ''}" data-ply="${ply}">${figurine(san, ply % 2 ? 'w' : 'b')}</button>`;
}

function figurine(san, color) {
  return san.replace(/^([KQRBN])/, (_, p) => `<i class="fig p-${color}${p}"></i>`);
}

function moveSound(m, chess) {
  if (chess.isCheckmate()) return;
  if (chess.inCheck()) sound.play('check');
  else if (m.flags.includes('p')) sound.play('promote');
  else if (m.flags.includes('k') || m.flags.includes('q')) sound.play('castle');
  else if (m.flags.includes('c') || m.flags.includes('e')) sound.play('capture');
  else sound.play('move');
}

function kingSquare(chess) {
  const turn = chess.turn();
  for (const row of chess.board()) for (const s of row) if (s && s.type === 'k' && s.color === turn) return s.square;
  return null;
}

// Pieces this color has captured (shown next to their name), plus their material lead.
function captured(fen, color) {
  const board = fen.split(' ')[0];
  const count = c => [...board].filter(x => x === c).length;
  const opp = color === 'w' ? 'b' : 'w';
  let html = '', mat = 0;
  for (const p of ['p', 'n', 'b', 'r', 'q']) {
    const theirs = count(opp === 'w' ? p.toUpperCase() : p);
    const ours = count(color === 'w' ? p.toUpperCase() : p);
    mat += (ours - theirs) * VALUES[p];
    const n = Math.max(0, START[p] - theirs);
    if (n) html += `<span class="cap-group">${`<i class="cap p-${opp}${p.toUpperCase()}"></i>`.repeat(n)}</span>`;
  }
  return html + (mat > 0 ? `<span class="adv">+${mat}</span>` : '');
}

function svg(name) {
  const paths = {
    flag: '<path d="M5 21V4m0 0h11l-2 4 2 4H5"/>',
    half: '<circle cx="12" cy="12" r="8"/><path d="M12 4v16" /><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
  };
  return `<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${paths[name]}</svg>`;
}

const TEMPLATE = `
<div class="game">
  <div class="board-col">
    <div class="pbar top"><div class="pb-who"></div><div class="clock"></div></div>
    <div class="board-wrap">
      <div class="board-host"></div>
      <div class="over-card" hidden></div>
    </div>
    <div class="pbar bottom"><div class="pb-who"></div><div class="clock"></div></div>
  </div>
  <aside class="side">
    <div class="side-tc"></div>
    <div class="side-body">
      <div class="side-status"></div>
      <div class="first-move" hidden></div>
      <div class="side-tabs" role="tablist" hidden>
        <button role="tab" class="on" aria-selected="true" data-act="tab-moves">Moves</button>
        <button role="tab" aria-selected="false" data-act="tab-chat">Chat<span class="badge" hidden></span></button>
      </div>
      <div class="tab-chat" hidden></div>
      <div class="tab-moves">
      <ol class="moves"></ol>
      <div class="navbtns">
        <button class="btn btn-icon" data-act="first" aria-label="First move" title="First move (↑)"><svg viewBox="0 0 24 24"><path d="M6 5v14M18 5l-9 7 9 7z"/></svg></button>
        <button class="btn btn-icon" data-act="prev" aria-label="Previous move" title="Previous (←)"><svg viewBox="0 0 24 24"><path d="M16 5l-9 7 9 7z"/></svg></button>
        <button class="btn btn-icon" data-act="next" aria-label="Next move" title="Next (→)"><svg viewBox="0 0 24 24"><path d="M8 5l9 7-9 7z"/></svg></button>
        <button class="btn btn-icon" data-act="last" aria-label="Latest move" title="Latest (↓)"><svg viewBox="0 0 24 24"><path d="M18 5v14M6 5l9 7-9 7z"/></svg></button>
        <button class="btn btn-icon" data-act="flip" aria-label="Flip board" title="Flip board (F)"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M7 4v16m0 0-3-3m3 3 3-3M17 20V4m0 0-3 3m3-3 3 3"/></svg></button>
      </div>
      </div>
      <div class="actions"></div>
    </div>
  </aside>
</div>`;
