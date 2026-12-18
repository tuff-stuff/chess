// The 4-player chess screen (rules in ./four.js): the board, the four players and their clocks, and the bots.
// Online games live at games4/{gid}, with a chat; local games (against bots, or four people on one device) only in this tab.
import { esc, avatar, toast, confetti, titleTag } from './ui.js';
import { sound } from './sound.js';
import { tc, label, baseMs, formatClock } from './logic.js';
import * as F from './four.js';
import { mountChat } from './chat.js';

const OUT = { mate: 'checkmated', stalemate: 'stalemated', time: 'out of time', resign: 'resigned', king: 'king captured' };
const PLACE = ['', '1st', '2nd', '3rd', '4th'];

// The 14x14 board, drawn from `seat`'s side. Click or drag to move.
export class Board4 {
  constructor(el, { seat = 'r', dests = () => [], onMove = () => {} } = {}) {
    this.el = el;
    this.seat = seat;
    this.opts = { dests, onMove };
    this.selected = null;
    el.classList.add('board4');
    el.innerHTML = '<div class="b4-sqs"></div><div class="b4-pcs"></div>';
    this.sqEl = el.firstChild;
    this.pcEl = el.lastChild;
    el.addEventListener('pointerdown', e => this.down(e));
    el.addEventListener('pointermove', e => this.drag(e));
    el.addEventListener('pointerup', e => this.up(e));
    el.addEventListener('pointercancel', () => { this.dragging = null; this.paint(); });
    el.addEventListener('contextmenu', e => e.preventDefault());
  }

  // Board square -> [column, row] on screen.
  cell(i) { const [fx, fy] = F.toFrame(this.seat, i % F.N, Math.floor(i / F.N)); return [fx, F.N - 1 - fy]; }

  squareAt(e) {
    const r = this.el.getBoundingClientRect();
    const c = Math.floor(((e.clientX - r.left) / r.width) * F.N), row = Math.floor(((e.clientY - r.top) / r.height) * F.N);
    const [x, y] = F.fromFrame(this.seat, c, F.N - 1 - row);
    return F.onBoard(x, y) ? y * F.N + x : null;
  }

  set(st, { last = null, checks = [] } = {}) {
    this.st = st;
    this.last = last;
    this.checks = checks;
    if (this.selected != null && !this.opts.dests(this.selected).length) this.selected = null;
    this.paint();
  }

  paint() {
    if (!this.st) return;
    const sqs = [], pcs = [];
    const dests = this.selected == null ? [] : this.opts.dests(this.selected).map(m => m.to);
    for (let i = 0; i < F.N * F.N; i++) {
      const x = i % F.N, y = Math.floor(i / F.N);
      if (!F.onBoard(x, y)) continue;
      const cls = [(x + y) % 2 ? 'light' : 'dark'];
      if (this.last?.includes(i) || this.selected === i) cls.push('last');
      if (dests.includes(i)) cls.push(this.st.board[i] ? 'dest cap' : 'dest');
      const p = this.st.board[i];
      if (p?.[1] === 'K' && this.checks.includes(p[0])) cls.push('check');
      sqs.push([i, cls.join(' ')]);
      if (p) pcs.push([i, p]);
    }
    this.sqEl.innerHTML = sqs.map(([i, c]) => `<div class="sq4 ${c}" style="${this.style(i)}"></div>`).join('');
    this.pcEl.innerHTML = pcs.map(([i, p]) => `<div class="pc4 seat-${p[0]} p-w${p[1]}" data-i="${i}" style="${this.style(i)}"></div>`).join('');
  }

  style(i) { const [c, r] = this.cell(i); return `left:${(c * 100) / F.N}%;top:${(r * 100) / F.N}%`; }

  down(e) {
    if (e.button !== 0) return;
    const i = this.squareAt(e);
    if (i == null) return;
    if (this.selected != null && this.opts.dests(this.selected).some(m => m.to === i)) { const f = this.selected; this.selected = null; this.opts.onMove(f, i); return; }
    if (this.opts.dests(i).length) {
      this.selected = i;
      this.dragging = { i, x: e.clientX, y: e.clientY };
      this.el.setPointerCapture(e.pointerId);
    } else this.selected = null;
    this.paint();
    if (this.dragging) this.dragging.el = this.pcEl.querySelector(`[data-i="${i}"]`); // paint() made new piece elements
  }

  drag(e) {
    const d = this.dragging;
    if (!d?.el) return;
    if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5) return;
    d.moved = true;
    d.el.classList.add('dragging');
    d.el.style.transform = `translate(${e.clientX - d.x}px, ${e.clientY - d.y}px)${e.pointerType === 'touch' ? ' scale(1.5)' : ''}`;
  }

  up(e) {
    const d = this.dragging;
    this.dragging = null;
    if (!d?.moved) return;
    const i = this.squareAt(e);
    if (i != null && i !== d.i && this.opts.dests(d.i).some(m => m.to === i)) { this.selected = null; this.opts.onMove(d.i, i); return; }
    this.paint();
  }
}

// opts: { gid (online) | local: { tcId, bots } , online, nav }
export class FourView {
  constructor(root, opts) {
    this.root = root;
    this.opts = opts;
    this.online = opts.online;
    this.me = opts.gid ? this.online.me.uid : 'local';
    root.innerHTML = `
    <div class="game four">
      <div class="board-col"><div class="board-wrap"><div class="b4-host"></div><div class="over-card" hidden></div></div></div>
      <aside class="side">
        <div class="side-tc"></div>
        <div class="side-body">
          <div class="side-status"></div>
          <ol class="four-players"></ol>
          <div class="actions"></div>
          <div class="four-chat" hidden></div>
        </div>
      </aside>
    </div>`;
    this.$ = s => root.querySelector(s);
    this.board = new Board4(this.$('.b4-host'), {
      dests: i => (this.canMove() && this.st.board[i]?.[0] === this.st.turn ? F.legalMoves(this.st).filter(m => m.from === i) : []),
      onMove: (from, to) => this.send(F.tokenOf({ from, to })),
    });
    root.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b) this.action(b.dataset.act, b); });
    this.timer = setInterval(() => this.tick(), 200);
    if (opts.gid) this.unsub = this.online.watch(`games4/${opts.gid}`, g => (g ? this.onData(g) : this.missing()));
    else {
      const { tcId, bots } = opts.local, now = Date.now(), t = tc(tcId);
      const you = this.online?.me.uid ? this.online.me.name : 'You';
      const seats = Object.fromEntries(F.SEATS.map((s, i) => [s, bots && i > 0 ? { bot: true, name: `${F.SEAT_NAMES[s]} bot` } : { uid: 'local', name: bots ? you : F.SEAT_NAMES[s] }]));
      this.onData({ tc: tcId, status: 'active', host: 'local', seats, moves: '', clock: Object.fromEntries(F.SEATS.map(s => [s, baseMs(t)])), startedAt: now, lastMoveAt: now });
      sound.play('start');
    }
  }

  destroy() { this.destroyed = true; clearInterval(this.timer); clearTimeout(this.botTimer); this.unsub?.(); this.chat?.destroy(); }

  get local() { return !this.opts.gid; }
  get now() { return this.local ? Date.now() : this.online.serverNow(); }
  // The seat drawn at the bottom: yours, or Red for spectators and pass-and-play.
  get mySeat() { return F.SEATS.find(s => this.g?.seats[s]?.uid === this.me && !(this.local && !this.opts.local.bots)) || null; }
  canMove() { return this.g?.status === 'active' && !this.st.over && F.controls(this.g, this.st.turn, this.me) && !this.g.seats[this.st.turn].bot; }

  missing() { this.$('.side-status').innerHTML = '<div class="empty"><h3>Game not found</h3><p>The link may be wrong.</p><a class="btn btn-primary" href="#/four">Back to 4-player chess</a></div>'; }

  onData(g) {
    const prev = this.st;
    this.g = g;
    this.st = F.replay(g.moves);
    if (!this.oriented) { this.oriented = true; this.board.seat = this.mySeat || 'r'; }
    if (!this.local && !this.chat) {
      this.$('.four-chat').hidden = false;
      this.chat = mountChat(this.$('.four-chat'), { room: this.opts.gid, online: this.online, canSend: !!this.mySeat, quick: true });
    }
    if (prev && this.st.ply > prev.ply) this.moveSound(prev);
    this.board.set(this.st, { last: this.st.last, checks: F.SEATS.filter(s => F.inCheck(this.st, s)) });
    if (g.status === 'over' && !this.finished) this.gameOver(!!prev && prev.over !== true);
    if (g.status === 'over' && this.mySeat && !this.local && !this.recorded) { this.recorded = true; this.online.finishFour(this.opts.gid, g).catch(e => console.error(e)); }
    this.render();
    this.botTurn();
  }

  moveSound(prev) {
    if (this.st.order.length > prev.order.length) sound.play(this.st.over ? 'end' : 'check');
    else if (F.SEATS.some(s => F.inCheck(this.st, s))) sound.play('check');
    else if (this.st.captured) sound.play('capture');
    else sound.play('move');
  }

  // Plays a token now on this screen, then (online) asks the database to accept it.
  send(token) {
    const ply = this.st.ply, bot = !!this.g.seats[this.st.turn]?.bot;
    const next = F.applyToken(this.g, token, this.now, this.me, tc(this.g.tc).inc, ply);
    if (!next) { if (!bot) sound.play('illegal'); return; }
    this.onData(next);
    if (this.local) return;
    this.online.sendMove4(this.opts.gid, token, ply).then(res => {
      if (!res.committed && !bot) toast('That move didn’t count: the game had moved on.');
    }).catch(() => toast('Move did not reach the server. Check your connection.'));
  }

  // Bots move from the host's browser, or after a short wait from any other player's, so they keep going if the host leaves.
  // If two browsers send a move for the same bot, the move number check lets only the first one count.
  botTurn() {
    const g = this.g, s = this.st.turn;
    if (g.status !== 'active' || this.st.over || !g.seats[s]?.bot || !F.controls(g, s, this.me)) return;
    const ply = this.st.ply;
    clearTimeout(this.botTimer);
    this.botTimer = setTimeout(() => {
      if (this.destroyed || this.st.ply !== ply || this.g.status !== 'active') return;
      const token = F.botMove(this.st);
      if (token) this.send(token);
    }, (this.local || this.me === g.host ? 450 : 2500) + Math.random() * 500);
  }

  tick() {
    if (!this.g || this.g.status !== 'active') return;
    this.renderClocks();
    const left = F.clocks4(this.g, this.st, this.now)[this.st.turn];
    const inGame = this.local || F.SEATS.some(s => this.g.seats[s].uid === this.me);
    if (left <= 0 && inGame && Date.now() - (this.lastClaim || 0) > 1000) {
      this.lastClaim = Date.now();
      this.send(`t:${this.st.turn}`);
    }
  }

  gameOver(fresh) {
    this.finished = true;
    const mine = this.mySeat;
    const won = mine && this.g.winner === mine;
    if (fresh) { sound.play(won ? 'win' : 'end'); if (won) confetti(this.$('.b4-host')); this.showOverCard(); }
  }

  showOverCard() {
    const el = this.$('.over-card'), g = this.g, place = F.places(this.st);
    const title = g.winner ? (g.winner === this.mySeat ? 'You won!' : `${esc(g.seats[g.winner].name)} won`) : 'Draw';
    el.innerHTML = `
      <div class="oc-head ${g.winner && g.winner === this.mySeat ? 'win' : ''}"><h2>${title}</h2><p>${g.winner ? 'Last king standing' : 'Only kings were left'}</p></div>
      <ol class="four-podium">${F.SEATS.slice().sort((a, b) => place[a] - place[b]).map(s => `<li><span class="seat-dot seat-${s}"></span><b>${PLACE[place[s]]}</b>${esc(g.seats[s].name)}</li>`).join('')}</ol>
      <div class="oc-actions">${this.againBtn()}</div>
      <button class="oc-x" data-act="close" aria-label="Close">×</button>`;
    el.hidden = false;
    requestAnimationFrame(() => el.classList.add('show'));
  }

  againBtn() {
    return this.local ? `<button class="btn btn-primary" data-act="again">Play again</button><a class="btn" href="#/four">4-player menu</a>` : '<a class="btn btn-primary" href="#/four">New 4-player game</a>';
  }

  render() {
    const g = this.g, st = this.st, t = tc(g.tc);
    this.$('.side-tc').innerHTML = `<span>${label(t)}</span><em>4-player chess · ${this.local ? (this.opts.local.bots ? 'vs bots' : 'Pass and play') : 'Casual'}</em>`;
    const mine = this.mySeat;
    let status;
    if (g.status === 'over') status = `<div class="result"><b>${g.winner ? (g.winner === mine ? 'You won!' : `${esc(g.seats[g.winner].name)} won`) : 'Draw'}</b><span>${mine ? `You finished ${PLACE[F.places(st)[mine]]}` : 'Game over'}</span></div>`;
    else if (this.canMove()) status = `<div class="note"><b>${mine ? 'Your move' : `${F.SEAT_NAMES[st.turn]} to move`}</b>${F.inCheck(st, st.turn) ? ' · Check!' : ''}</div>`;
    else if (mine && st.out[mine]) status = `<div class="note">You’re out (${OUT[st.out[mine]]}). Keep watching!</div>`;
    else status = `<div class="note">${esc(g.seats[st.turn].name)} is thinking…</div>`;
    this.$('.side-status').innerHTML = status;
    const place = F.places(st);
    this.$('.four-players').innerHTML = F.SEATS.map(s => {
      const p = g.seats[s], out = st.out[s];
      const tuid = !this.local ? p.uid : this.opts.local.bots && !p.bot ? this.online?.me.uid : null; // your title shows in games against bots too
      return `<li class="${st.turn === s && g.status === 'active' ? 'turn' : ''} ${out ? 'is-out' : ''}" data-seat="${s}">
        <span class="seat-dot seat-${s}" title="${F.SEAT_NAMES[s]}"></span>${avatar(p.name, 32, p.bot || this.local ? { k: 'emoji', e: p.bot ? '🤖' : '♟', c: 'forest' } : p.uid)}
        <span class="fp-name"><b>${p.uid && !this.local ? `<a href="#/profile/${p.uid}">${esc(p.name)}</a>` : esc(p.name)}${titleTag(tuid)}</b><small>${out ? OUT[out] : g.status === 'over' ? PLACE[place[s]] : F.SEAT_NAMES[s]}${s === mine ? ' · you' : ''}</small></span>
        <span class="clock"></span></li>`;
    }).join('');
    this.renderClocks();
    const act = this.$('.actions');
    if (g.status === 'over' || (mine && st.out[mine] && this.local)) act.innerHTML = this.againBtn();
    else {
      const canResign = this.local ? !this.opts.local.bots || !st.out.r : mine && !st.out[mine];
      act.innerHTML = `${canResign ? '<button class="btn" data-act="resign">Resign</button>' : ''}<button class="btn" data-act="turn">Turn the board</button>`;
    }
  }

  renderClocks() {
    const t = tc(this.g.tc), c = F.clocks4(this.g, this.st, this.now);
    for (const s of F.SEATS) {
      const el = this.$(`.four-players [data-seat="${s}"] .clock`);
      if (!el) continue;
      const text = this.st.out[s] ? '–' : formatClock(c[s], false);
      if (el.textContent !== text) el.textContent = text;
      el.classList.toggle('running', this.g.status === 'active' && this.st.turn === s);
      el.classList.toggle('low', !this.st.out[s] && c[s] < Math.min(20000, baseMs(t) * 0.1 + 5000));
    }
  }

  action(a, btn) {
    switch (a) {
      case 'resign': {
        if (btn.dataset.sure !== '1') { btn.dataset.sure = '1'; btn.classList.add('btn-danger'); btn.textContent = 'Confirm resign'; setTimeout(() => { if (btn.isConnected) { btn.dataset.sure = ''; btn.classList.remove('btn-danger'); btn.textContent = 'Resign'; } }, 3000); return; }
        // Pass and play: the player to move resigns. Otherwise: you.
        this.send(`r:${this.local && !this.opts.local.bots ? this.st.turn : this.mySeat || 'r'}`);
        break;
      }
      case 'turn': this.board.seat = F.SEATS[(F.SEATS.indexOf(this.board.seat) + 1) % 4]; this.board.paint(); break;
      case 'close': { const el = this.$('.over-card'); el.classList.remove('show'); setTimeout(() => { el.hidden = true; }, 200); break; }
      case 'again': this.opts.nav(`#/four/local?tc=${encodeURIComponent(this.g.tc)}&bots=${this.opts.local.bots}&r=${Date.now()}`); break;
    }
  }
}
