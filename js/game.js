// The game screen, for online games (Firebase), games against a bot, and pass-and-play on one device.
import { Chess } from 'https://cdn.jsdelivr.net/npm/chess.js@1.4.0/+esm';
import { Board } from './board.js';
import { sound } from './sound.js';
import { tc, label, category, clocks, clockAfterMove, plyCount, formatClock, canMate, REASONS, baseMs, premoveDests } from './logic.js';
import { esc, avatar, toast, confetti, icon, showCurrent, titleTag } from './ui.js';
import { mountChat } from './chat.js';
import { Engine } from './bots.js';
import { Stockfish } from './stockfish.js';
import { Chess960 } from './chess960.js';

// The top bots play with Stockfish (at their rating, or full strength for Netanyahu); this gives it the bots' Engine shape (ask -> uci) and keeps the last evaluation for his talk.
class FullStrength {
  constructor(elo) { this.sf = new Stockfish(elo); this.last = null; }
  async ask(job) { const r = await this.sf.ask({ fen: job.fen, moves: job.moves, timeMs: job.timeMs, depth: 30 }); this.last = r; return r?.move || null; }
  cancel() {} // shortcut: a running search finishes (at most timeMs) and its answer is ignored
  destroy() { this.sf.destroy(); }
}
import { prefs } from './prefs.js';

const HINT_WARN = 'hint-warn-off';
// Asks before the first hint or takeback of a bot game. Resolves true to go ahead.
function helpWarning(kind) {
  const dlg = document.getElementById('dialog');
  dlg.innerHTML = `
    <form method="dialog" class="dlg">
      <h2>${kind === 'hint' ? 'Use a hint?' : 'Take back your move?'}</h2>
      <p class="muted dlg-sub">If you win this game after a hint or a takeback, the win won’t count toward your bot record, badges or avatar frames.</p>
      <label class="cz-toggle"><span><b>Don’t show this again</b></span><input type="checkbox" class="switch" name="off"></label>
      <div class="dlg-actions"><button class="btn" value="cancel">Cancel</button><button class="btn btn-primary" value="ok">${kind === 'hint' ? 'Show hint' : 'Take back'}</button></div>
    </form>`;
  dlg.returnValue = ''; // Escape keeps the old value
  dlg.showModal();
  return new Promise(res => dlg.addEventListener('close', () => {
    const ok = dlg.returnValue === 'ok';
    if (ok && dlg.querySelector('[name=off]').checked) localStorage.setItem(HINT_WARN, '1');
    res(ok);
  }, { once: true }));
}

// An unfinished bot game is kept here so a refresh picks it up again.
const BOT_SAVE = 'bot-game';
export function savedBotGame(uid) {
  try {
    const s = JSON.parse(localStorage.getItem(BOT_SAVE));
    return s?.g?.status === 'active' && (s.g.white === uid || s.g.black === uid) ? s : null;
  } catch { return null; }
}

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

const VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9 };
const START = { p: 8, n: 2, b: 2, r: 2, q: 1 };

// start960: the Chess960 start position number, or null for normal chess.
const newChess = start960 => (start960 == null ? new Chess() : new Chess960(Chess, start960));

export function replayFen(moves, start960 = null) {
  const c = newChess(start960);
  for (const u of moves ? moves.split(' ') : []) c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
  return c;
}

export const canMateAfter = (moves, color, start960) => canMate(replayFen(moves, start960).fen().split(' ')[0], color);

export class GameView {
  // opts: { mode: 'online'|'local'|'bot', gid, tcId, online (module, may be null offline), nav(hash), bot, color }
  constructor(root, opts) {
    this.root = root;
    this.opts = opts;
    this.online = opts.online;
    this.local = opts.mode !== 'online'; // no Firebase game behind this screen
    this.botDef = opts.mode === 'bot' ? opts.bot : null;
    this.humanColor = opts.color;
    this.untimed = opts.tcId === 'none';
    this.premoves = []; // at most one queued [from, to, promo], played when your turn comes
    this.viewPly = null; // null = following the live position
    this.start960 = opts.resume?.g.start960 ?? opts.start960 ?? null; // online games set it when the game loads
    this.resetReplay();
    root.innerHTML = TEMPLATE;
    this.$ = sel => root.querySelector(sel);
    this.$$ = sel => root.querySelectorAll(sel);
    this.clockEls = { bottom: this.$('.pbar.bottom .clock'), top: this.$('.pbar.top .clock') };
    this.firstMoveEl = this.$('.first-move');
    this.board = new Board(this.$('.board-host'), {
      orientation: 'w',
      movable: () => this.movable(),
      dests: sq => this.dests(sq),
      onMove: (f, t, p) => this.userMove(f, t, p),
      onPremove: (f, t, p) => { this.premoves = [[f, t, p]]; this.showPremoves(); sound.play('premove'); },
      onPremoveCancel: () => this.clearPremove(),
    });
    this.board.setPosition(this.fens[0], { animate: false });
    this.bind();
    if (!(this.local && this.untimed)) this.timer = setInterval(() => this.tick(), 100);
    this.keys = e => this.onKey(e);
    document.addEventListener('keydown', this.keys);
    root.querySelector('.game').classList.toggle('untimed', this.untimed);
    if (this.local) {
      const t = tc(opts.tcId);
      const now = Date.now();
      const g = {
        tc: opts.tcId, cat: category(t), status: 'active', moves: '', clock: { w: baseMs(t), b: baseMs(t) },
        startedAt: now, lastMoveAt: now, wName: 'White', bName: 'Black', white: 'local', black: 'local',
        ...(this.start960 == null ? {} : { start960: this.start960 }),
      };
      if (this.botDef) {
        const b = this.botDef, h = this.humanColor, me = this.online?.me;
        const human = { uid: me?.uid || 'you', name: me?.name || 'You', look: me?.uid ? null : { k: 'letter', c: 'forest' } };
        const other = h === 'w' ? 'b' : 'w';
        Object.assign(g, {
          [h === 'w' ? 'white' : 'black']: human.uid, [`${h}Name`]: human.name, [`${h}Look`]: human.look,
          [other === 'w' ? 'white' : 'black']: 'bot', [`${other}Name`]: b.name, [`${other}Look`]: b.look, [`${other}Rating`]: b.rating,
        });
        this.engine = b.stockfish ? new FullStrength(b.elo) : new Engine();
        this.botLine = b.hi;
        this.hints = 0;
        this.takebacks = 0;
        const r = opts.resume;
        // The clock doesn't run while the page was closed.
        if (r) { Object.assign(g, r.g, { lastMoveAt: now }); this.hints = r.hints || 0; this.takebacks = r.takebacks || 0; }
      }
      this.onData(g);
      if (this.botDef) this.botMove();
    } else {
      this.unsub = this.online.watch(`games/${opts.gid}`, g => this.onData(g));
    }
  }

  destroy() {
    this.destroyed = true;
    clearInterval(this.timer);
    clearTimeout(this.missTimer);
    document.removeEventListener('keydown', this.keys);
    this.unsub?.();
    this.unsubOpp?.();
    this.unsubWatchers?.();
    this.leaveWatchers?.();
    this.chat?.destroy();
    this.engine?.destroy();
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
    this.chess = newChess(this.start960);
    this.uci = [];
    this.sans = [];
    this.fens = [this.chess.fen()];
    this.lasts = [null];
    this.checks = [null];
  }

  get me() { return this.local ? null : this.online.me.uid; }
  get myColor() {
    if (this.local) return this.botDef ? this.humanColor : null;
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
    if (!this.local) this.syncWatchers(g);
    if (!this.oriented) {
      this.oriented = true;
      const mine = this.myColor || (g.status === 'open' && g.creator === this.me ? g.creatorColor : null);
      this.board.setOrientation(mine || (g.status === 'open' && g.creator !== this.me ? (g.creatorColor === 'w' ? 'b' : 'w') : 'w'));
      this.watchOpponent();
    }
    if (prev?.status === 'open' && g.status === 'active') { this.oriented = false; this.onData(g); sound.play('start'); return; }
    if ((g.start960 ?? null) !== this.start960) { this.start960 = g.start960 ?? null; this.resetReplay(); }
    const added = this.sync(g.moves);
    if (this.live) {
      if (!this.justMoved || added.length) this.board.setPosition(this.fens[this.ply], { lastMove: this.lasts[this.ply], check: this.checks[this.ply], animate: !!prev });
      const last = added[added.length - 1];
      if (last && prev && !this.justMoved) moveSound(last, this.chess);
    }
    this.justMoved = false;
    if (this.botDef) this.saveBot();
    if (g.status === 'over' && prev && prev.status !== 'over') this.gameOver(true);
    else if (g.status === 'over' && !this.finished) this.gameOver(false);
    if (g.rematch?.next && prev && !prev.rematch?.next && this.myColor && g.rematch.offers?.[this.me]) { this.opts.nav(`#/game/${g.rematch.next}`); return; }
    this.setupChat();
    this.tryPremove();
    this.render();
  }

  // Spectators list themselves under watchers/ while the game is on; everyone sees the eye count.
  syncWatchers(g) {
    const watching = g.status === 'active' && !this.myColor && !!this.me;
    if (watching && !this.leaveWatchers) this.leaveWatchers = this.online.joinWatchers(this.opts.gid);
    if (!watching && this.leaveWatchers) { this.leaveWatchers(); this.leaveWatchers = null; }
    if (g.status === 'active' && !this.unsubWatchers) {
      this.unsubWatchers = this.online.watch(`watchers/${this.opts.gid}`, v => { this.watchers = this.online.withoutRetired(v); this.renderWatchers(); }, () => {});
    }
    if (g.status !== 'active' && this.unsubWatchers) { this.unsubWatchers(); this.unsubWatchers = null; this.watchers = null; }
    this.renderWatchers();
  }

  renderWatchers() {
    const el = this.$('.watchers');
    const list = Object.entries(this.watchers || {}).map(([uid, w]) => (uid === this.me ? 'You' : w.name));
    el.hidden = !list.length;
    if (!list.length) { el.innerHTML = ''; return; }
    const label = `${list.length} ${list.length === 1 ? 'person' : 'people'} watching`;
    el.innerHTML = `<button type="button" class="watch-btn" aria-label="${label}">${icon('eye')}<span>${list.length}</span></button>
      <div class="watch-pop" role="tooltip"><b>${label}</b>${list.map(n => `<span>${esc(n)}</span>`).join('')}</div>`;
  }

  watchOpponent() {
    if (this.local || !this.g) return;
    const opp = this.myColor === 'w' ? this.g.black : this.myColor === 'b' ? this.g.white : null;
    this.unsubOpp?.();
    if (!opp) return;
    this.unsubOpp = this.online.watch(`status/${opp}`, s => { this.oppOnline = s ? (s.idle ? 'idle' : 'on') : ''; this.renderPlayers(); });
  }

  movable() {
    if (!this.g || this.g.status !== 'active' || !this.live) return null;
    if (this.local && !this.botDef) return 'both';
    return this.myColor;
  }

  dests(sq) {
    const p = this.board.pieceAt(sq);
    if (!p) return { moves: [] };
    if (p[0] === this.turn || !prefs.premove) {
      if (p[0] !== this.turn) return { moves: [] };
      return { moves: this.chess.moves({ square: sq, verbose: true }).map(m => ({ to: m.to, promotion: m.promotion })) };
    }
    // Premove: any square this piece could reach if the way were clear.
    return { moves: premoveDests(this.board.fen, sq), premove: true };
  }

  userMove(from, to, promo) {
    if (this.g.status !== 'active') return;
    let m;
    try { m = this.applyUci(from + to + (promo || '')); } catch { sound.play('illegal'); this.showPly(this.ply, false); return; }
    this.viewPly = null;
    this.board.setPosition(this.fens[this.ply], { lastMove: this.lasts[this.ply], check: this.checks[this.ply] });
    moveSound(m, this.chess);
    if (this.local) { this.commitLocal(m); return; }
    const outcome = this.outcome(m.color);
    const uci = this.uci[this.ply - 1];
    const plyBefore = this.ply - 1;
    this.justMoved = true;
    this.online.sendMove(this.opts.gid, plyBefore, uci, clockAfterMove, outcome).then(res => {
      if (!res.committed) { this.resetReplay(); this.onData(this.g); }
    }).catch(() => { toast('Move did not reach the server. Check your connection.'); this.resetReplay(); this.onData(this.g); });
    this.render();
  }

  // Records a move already applied to this.chess, for games that live only in this tab.
  commitLocal(m) {
    const g = this.g, now = Date.now();
    const uci = this.uci[this.ply - 1];
    const outcome = this.outcome(m.color);
    const next = { ...g, clock: this.untimed ? g.clock : clockAfterMove(g, now), moves: g.moves ? `${g.moves} ${uci}` : uci, lastMoveAt: now };
    if (outcome) Object.assign(next, { status: 'over', endedAt: now }, outcome);
    if (this.autoFlip && !outcome) setTimeout(() => { if (!this.destroyed) this.board.setOrientation(this.turn); }, 250);
    this.justMoved = true;
    this.board.arrows.clear(); this.board.renderArrows();
    this.onData(next);
    if (this.botDef && !outcome) this.botMove();
  }

  // Asks the engine for the bot's reply, with a short human-looking pause.
  async botMove() {
    const g = this.g;
    if (!g || g.status !== 'active' || this.turn === this.humanColor) return;
    const seq = (this.botSeq = (this.botSeq || 0) + 1);
    const ply = this.ply, cfg = this.botDef.cfg;
    let timeMs = cfg.timeMs;
    if (!this.untimed) {
      const t = tc(g.tc), left = clocks(g, Date.now())[this.turn];
      timeMs = Math.max(60, Math.min(timeMs, left / 40 + t.inc * 600));
    }
    this.thinking = true;
    this.renderSide();
    const started = Date.now();
    const uci = await this.engine.ask({ ...cfg, ...this.enginePos(), timeMs });
    if (!uci || this.destroyed || this.botSeq !== seq || this.ply !== ply || this.g.status !== 'active') return;
    // Fast bots still "think" a little, less when short on time.
    const minWait = this.untimed || clocks(this.g, Date.now())[this.turn] > 30000 ? 350 + Math.random() * 600 : 80;
    const wait = Math.max(0, minWait - (Date.now() - started));
    if (wait) await new Promise(r => setTimeout(r, wait));
    if (this.destroyed || this.botSeq !== seq || this.ply !== ply || this.g.status !== 'active') return;
    this.thinking = false;
    let m;
    try { m = this.applyUci(uci); } catch { return; }
    if (this.viewPly === null) this.board.setPosition(this.fens[this.ply], { lastMove: this.lasts[this.ply], check: this.checks[this.ply] });
    moveSound(m, this.chess);
    this.botTalk(m);
    this.commitLocal(m);
  }

  // The bots' engine only knows normal castling, so in Chess960 it gets the current position (where castling is off).
  enginePos() { return this.start960 == null ? { fen: START_FEN, moves: this.uci } : { fen: this.chess.fen(), moves: [] }; }

  // Bots with lines to say (Netanyahu) comment on the game after their moves.
  botTalk(m) {
    const talk = this.botDef.talk, r = this.engine.last;
    if (!talk || !r) return;
    const score = r.mate != null ? (r.mate > 0 ? 10000 : -10000) : r.score; // r was asked on the bot's turn, so it's the bot's view
    const jump = score - (this.botScore ?? 0);
    this.botScore = score;
    const kind = r.mate > 0 ? 'mate' : jump > 250 && score > 200 ? 'blunder' : this.chess.inCheck() ? 'check'
      : m.captured && m.captured !== 'p' ? 'capture' : score > 600 && Math.random() < 0.5 ? 'winning' : Math.random() < 0.35 ? 'idle' : null;
    if (!kind) return;
    const lines = talk[kind].filter(l => l !== this.botLine);
    this.botLine = lines[Math.floor(Math.random() * lines.length)];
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
    if (!this.premoves.length || !this.myColor || this.g.status !== 'active') return;
    if (this.turn !== this.myColor) { this.showPremoves(); return; }
    const [f, t, p] = this.premoves.shift();
    this.showPremoves();
    if (!this.chess.moves({ square: f, verbose: true }).some(m => m.to === t)) return; // no longer legal: dropped
    setTimeout(() => { if (!this.destroyed) this.userMove(f, t, p); }, 0);
  }

  saveBot() {
    if (this.g.status === 'active') localStorage.setItem(BOT_SAVE, JSON.stringify({ bot: this.botDef.id, color: this.humanColor, g: this.g, hints: this.hints, takebacks: this.takebacks }));
    else localStorage.removeItem(BOT_SAVE);
  }

  // The queued premove shows only as highlighted squares; pieces stay where they really are.
  showPremoves() { this.board.setPremoves(this.premoves.map(m => m.slice(0, 2))); }

  clearPremove() {
    this.premoves = [];
    this.board.setPremoves([]);
  }

  tick() {
    const g = this.g;
    if (!g || g.status !== 'active') return;
    this.renderClocks();
    if (this.local) {
      if (!this.untimed && this.ply >= 2 && clocks(g, this.now)[this.turn] <= 0) {
        const winner = this.turn === 'w' ? 'b' : 'w';
        const draw = !canMateAfter(g.moves, winner, this.start960);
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
    clearInterval(this.timer);
    this.timer = null;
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
    if (g.tid) this.online.reportTournamentGame(g.tid, g.mid, this.opts.gid, g).catch(e => console.error(e));
    if (this.botDef) {
      this.engine.destroy();
      this.thinking = false;
      const draw = g.result === '1/2-1/2';
      this.botLine = draw ? 'A draw! Good game.' : won ? this.botDef.lose : this.botDef.win;
      // A win with hints or takebacks isn't recorded, so it can't earn badges or avatar frames.
      if (fresh && this.online?.me?.uid && !(won && (this.hints || this.takebacks))) {
        const first = await this.online.recordBot(this.botDef.id, draw ? 'd' : won ? 'w' : 'l').catch(() => false);
        if (first && won) toast(`First win against ${this.botDef.boss ? '' : 'the '}${this.botDef.name}!${this.botDef.id === 'pebble' || this.botDef.boss ? '' : ` You unlocked the ${this.botDef.name} avatar frame.`}`, { timeout: 5000 });
      }
    }
    if (this.destroyed) return;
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
    const d = g.practice ? null : this.ratingChange?.delta;
    const helped = this.botDef && (this.hints || this.takebacks) ? `<p class="oc-help">${this.hints} ${this.hints === 1 ? 'hint' : 'hints'} · ${this.takebacks} ${this.takebacks === 1 ? 'takeback' : 'takebacks'}${title === 'You won!' ? '<br>Wins with hints or takebacks don’t count toward badges or frames.' : ''}</p>` : '';
    el.innerHTML = `
      <div class="oc-head ${title === 'You won!' ? 'win' : ''}"><h2>${title}</h2><p>${sub}</p></div>
      <div class="oc-players">
        <div>${avatar(g.wName, 56, this.avSrc('w'))}<b>${esc(g.wName)}</b></div>
        <span class="oc-score">${g.result === '*' ? '–' : g.result.replace('1/2', '½').replace('1/2', '½')}</span>
        <div>${avatar(g.bName, 56, this.avSrc('b'))}<b>${esc(g.bName)}</b></div>
      </div>
      ${g.practice ? '<div class="oc-rating"><span>Practice match</span><strong>No rating change</strong></div>' : ''}
      ${d != null ? `<div class="oc-rating"><span>${category(tc(g.tc))} rating</span><strong>${this.ratingChange.rating}</strong><em class="${d >= 0 ? 'up' : 'down'}">${d >= 0 ? '+' : ''}${d}</em></div>` : ''}
      ${helped}
      ${g.tid ? `<div class="oc-actions"><a class="btn btn-primary" href="#/t/${g.tid}">Back to tournament</a>${this.reviewBtn()}</div><button class="oc-x" data-act="review" aria-label="Close">×</button>` : this.botDef ? `<div class="oc-actions"><button class="btn btn-primary" data-act="rematch">Rematch</button><button class="btn" data-act="newgame">Pick another bot</button>${this.reviewBtn()}</div><button class="oc-x" data-act="review" aria-label="Close">×</button>` : `
      <div class="oc-actions">
        ${this.myColor && g.reason !== 'abort' ? '<button class="btn btn-primary" data-act="rematch">Rematch</button>' : ''}
        <button class="btn ${this.myColor && g.reason !== 'abort' ? '' : 'btn-primary'}" data-act="newgame">${this.newLabel()}</button>
        ${this.reviewBtn()}
      </div>
      <button class="oc-x" data-act="review" aria-label="Close">×</button>`}`;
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

  // What to draw as a player's avatar: a bot's look, or the player's uid so their custom look loads.
  avSrc(color) {
    const g = this.g;
    const look = color === 'w' ? g.wLook : g.bLook;
    if (look) return look;
    const uid = color === 'w' ? g.white : g.black;
    if (!this.local || (this.botDef && uid === this.online?.me?.uid)) return uid;
    return null;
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
      const real = uid && (!this.local || (this.botDef && uid === this.online?.me?.uid)); // a signed-in player, not a bot or pass and play
      el.querySelector('.pb-who').innerHTML = name
        ? `${avatar(name, 40, this.avSrc(color))}<div><div class="pb-name">${uid && !this.local ? `<a href="#/profile/${uid}">${esc(name)}</a>` : esc(name)}${real ? titleTag(uid) : ''}${rating ? `<span class="pb-rating">(${rating})</span>` : ''}${isOpp ? `<i class="dot ${this.oppOnline}" title="${{ on: 'Online', idle: 'AFK' }[this.oppOnline] || 'Offline'}"></i>` : ''}</div><div class="pb-caps">${captured(fen, color)}</div></div>`
        : `${avatar('?', 40)}<div><div class="pb-name muted">Waiting for opponent…</div><div class="pb-caps"></div></div>`;
    }
  }

  renderClocks() {
    const g = this.g;
    if (!g) return;
    const t = tc(g.tc);
    const c = g.status === 'active' ? clocks(g, this.now) : g.clock;
    const bottom = this.board.orientation;
    const ply = this.ply;
    for (const [pos, color] of [['bottom', bottom], ['top', bottom === 'w' ? 'b' : 'w']]) {
      const el = this.clockEls[pos];
      const ms = c[color];
      const running = g.status === 'active' && this.turn === color && ply >= 2;
      const text = formatClock(ms, !!t.days);
      if (el.textContent !== text) el.textContent = text;
      el.classList.toggle('running', g.status === 'active' && this.turn === color);
      el.classList.toggle('low', !t.days && ms < Math.min(20000, baseMs(t) * 0.1 + 5000));
      if (running && color === this.myColor && !t.days && ms < 10000 && !this.lowWarned) { this.lowWarned = true; sound.play('lowtime'); }
    }
    const fm = this.firstMoveEl;
    if (!this.local && g.status === 'active' && ply < 2 && !t.days) {
      const left = Math.max(0, Math.ceil((30000 - (this.now - (g.lastMoveAt || g.startedAt))) / 1000));
      const side = ply === 0 ? 'w' : 'b';
      const msg = side === this.myColor ? `Make your first move · ${left}s` : `${side === 'w' ? g.wName : g.bName} has ${left}s to move`;
      fm.hidden = false;
      if (fm.textContent !== msg) fm.textContent = msg;
    } else fm.hidden = true;
  }

  renderMoves() {
    const list = this.$('.moves');
    const cur = this.viewPly ?? this.ply;
    let html = '';
    for (let i = 0; i < this.sans.length; i += 2) {
      html += `<li><span class="mn">${i / 2 + 1}.</span>${mv(i + 1, this.sans[i])}${this.sans[i + 1] ? mv(i + 2, this.sans[i + 1]) : ''}</li>`;
    }
    if (this.g?.status === 'over' && this.g.result !== '*') html += `<li class="mres">${this.g.result.replace(/1\/2/g, '½')}</li>`;
    if (html !== this.movesHtml) {
      this.movesHtml = html;
      list.innerHTML = html || '<li class="hint">Moves will appear here</li>';
    }
    list.querySelector('.mv.cur')?.classList.remove('cur');
    list.querySelector(`.mv[data-ply="${cur}"]`)?.classList.add('cur');
    showCurrent(list);
  }

  renderSide() {
    const g = this.g;
    const t = tc(g.tc);
    const tcText = this.untimed ? 'No clock' : label(t);
    this.$('.side-tc').innerHTML = `${this.untimed ? icon('daily') : icon(category(t))}<span>${tcText}</span><em>${this.start960 == null ? '' : 'Chess960 · '}${this.botDef ? `vs ${esc(this.botDef.name)} · Bot` : this.local ? 'Pass and play' : this.g?.tid ? `<a href="#/t/${this.g.tid}">🏆 ${esc(this.g.tName || 'Tournament')}</a>${this.g.unrated ? ' · Casual' : ''}` : `${category(t)[0].toUpperCase()}${category(t).slice(1)} · ${this.g?.practice ? 'Practice' : this.g?.unrated ? 'Casual' : 'Rated'}`}</em>`;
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
      const d = g.practice ? null : this.ratingChange?.delta;
      status = `<div class="result"><b>${title}</b><span>${sub}${g.practice ? ' · Practice' : ''}${d != null ? ` · <em class="${d >= 0 ? 'up' : 'down'}">${d >= 0 ? '+' : ''}${d}</em>` : ''}</span></div>`;
    } else if (g.drawOffer && mine && g.drawOffer !== this.me) {
      status = '<div class="offer"><span>Your opponent offers a draw</span><button class="btn btn-sm btn-primary" data-act="draw-accept">Accept</button><button class="btn btn-sm" data-act="draw-decline">Decline</button></div>';
    } else if (g.drawOffer && g.drawOffer === this.me) {
      status = '<div class="note">Draw offered. Waiting for an answer.</div>';
    } else if (this.botDef) {
      status = this.thinking ? `<div class="note">${esc(this.botDef.name)} is thinking<span class="think-dots"><i></i><i></i><i></i></span></div>` : '<div class="note"><b>Your move</b></div>';
    } else if (this.local) {
      status = `<div class="note">${this.turn === 'w' ? 'White' : 'Black'} to move</div>`;
    } else if (!mine) {
      status = '<div class="note"><span class="live-dot"></span>Watching live</div>';
    } else {
      status = `<div class="note">${this.turn === mine ? '<b>Your move</b>' : 'Waiting for your opponent'}</div>`;
    }
    // The bubble pops in only when the bot says something new, not every time this box redraws.
    const fresh = this.botLine !== this.shownLine;
    this.shownLine = this.botLine;
    if (this.botDef) status = `<div class="bot-say">${avatar(this.botDef.name, 36, this.botDef.look)}<p${fresh ? ' class="fresh"' : ''}><b>${esc(this.botDef.name)}</b> ${esc(this.botLine)}</p></div>` + status;
    body.innerHTML = status;

    if (g.status === 'over' && this.botDef) {
      act.innerHTML = `${this.reviewBtn(true)}<button class="btn btn-primary" data-act="rematch">Rematch</button><button class="btn" data-act="newgame">Another bot</button>`;
      return;
    }
    if (this.botDef) {
      const mine = this.humanColor === 'w' ? Math.ceil(this.ply / 2) : Math.floor(this.ply / 2);
      act.innerHTML = `<button class="btn" data-act="hint" ${this.thinking ? 'disabled' : ''}>${svg('bulb')}Hint</button><button class="btn" data-act="takeback" ${mine ? '' : 'disabled'}>${svg('undo')}Takeback</button><button class="btn" data-act="resign">${svg('flag')}Resign</button>`;
      return;
    }
    if (g.status === 'over') {
      const r = g.rematch?.offers || {};
      const oppWants = mine && Object.keys(r).some(u => u !== this.me);
      act.innerHTML = g.tid
        ? `${this.reviewBtn(true)}<a class="btn btn-primary" href="#/t/${g.tid}">Back to tournament</a>`
        : this.local
        ? `${this.reviewBtn(true)}<button class="btn btn-primary" data-act="newgame">Play again</button><a class="btn" href="#/">Home</a>`
        : mine && g.reason !== 'abort'
          ? `${this.reviewBtn(true)}<button class="btn ${oppWants ? 'btn-primary pulse' : 'btn-primary'}" data-act="rematch" ${r[this.me] ? 'disabled' : ''}>${r[this.me] ? 'Rematch sent…' : oppWants ? 'Accept rematch' : 'Rematch'}</button><button class="btn" data-act="newgame">${this.newLabel()}</button>`
          : `${this.reviewBtn(true)}<button class="btn btn-primary" data-act="newgame">${this.newLabel()}</button>`;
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
          const loser = this.botDef ? this.humanColor : this.turn;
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
      case 'rematch':
        if (this.botDef) { this.opts.nav(`#/bot/${this.botDef.id}?c=${this.humanColor === 'w' ? 'b' : 'w'}&tc=${g.tc}${this.start960 == null ? '' : '&v=960'}&r=${Date.now()}`); break; }
        this.hideOverCard(); await on.rematch(gid, g); break;
      case 'newgame':
        if (this.start960 != null) this.opts.nav(this.local && !this.botDef ? `#/local/${g.tc}?v=960&r=${Date.now()}` : '#/960');
        else this.opts.nav(this.botDef ? '#/bots' : this.local ? `#/local/${g.tc}?r=${Date.now()}` : `#/play?seek=${encodeURIComponent(g.tc)}`);
        break;
      case 'hint': {
        if (!this.botDef || g.status !== 'active' || this.turn !== this.humanColor || this.thinking) break;
        if (!this.hints && !this.takebacks && !localStorage.getItem(HINT_WARN) && !(await helpWarning('hint'))) break;
        if (this.destroyed || this.g.status !== 'active' || this.turn !== this.humanColor || this.thinking) break;
        btn.disabled = true;
        const ply = this.ply;
        const u = await this.engine.ask({ ...this.enginePos(), timeMs: 700, book: true });
        btn.disabled = false;
        if (!u || this.destroyed || this.g.status !== 'active' || this.ply !== ply) break;
        this.hints++;
        this.saveBot();
        this.showPly(this.ply, false);
        this.board.hint(u.slice(0, 2), u.slice(2, 4));
        break;
      }
      case 'takeback': {
        if (!this.botDef || g.status !== 'active') break;
        const back = () => this.turn === this.humanColor ? 2 : 1;
        const can = () => this.g.status === 'active' && this.ply - back() >= (this.humanColor === 'b' ? 1 : 0);
        if (!can()) break;
        if (!this.hints && !this.takebacks && !localStorage.getItem(HINT_WARN) && !(await helpWarning('takeback'))) break;
        if (this.destroyed || !can()) break;
        const n = back();
        this.botSeq = (this.botSeq || 0) + 1;
        this.engine.cancel();
        this.thinking = false;
        this.clearPremove();
        this.board.arrows.clear(); this.board.renderArrows();
        this.takebacks++;
        this.viewPly = null;
        this.onData({ ...this.g, moves: this.uci.slice(0, this.ply - n).join(' '), lastMoveAt: Date.now() });
        break;
      }
      case 'review': this.hideOverCard(); break;
      case 'gamereview':
        if (this.local) {
          sessionStorage.setItem('review', JSON.stringify({
            moves: this.uci, wName: g.wName, bName: g.bName, wSrc: this.avSrc('w'), bSrc: this.avSrc('b'),
            result: g.result, reason: g.reason, myColor: this.myColor,
          }));
          this.opts.nav('#/review/local');
        } else this.opts.nav(`#/review/g/${this.opts.gid}`);
        break;
      case 'tab-moves': this.showTab('moves'); break;
      case 'tab-chat': this.showTab('chat'); break;
    }
  }

  // Game Review with the coach, once there's something to review.
  reviewBtn(full = false) {
    if (!this.g || this.g.status !== 'over' || this.ply < 2 || this.start960 != null) return ''; // shortcut: Game Review starts every game from the normal position, so Chess960 games skip it
    return `<button class="btn btn-review ${full ? 'full' : ''}" data-act="gamereview"><span class="rv-owl">🦉</span>Game Review</button>`;
  }

  newLabel() { return this.start960 == null ? `New ${label(tc(this.g.tc))}` : 'New Chess960'; }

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

function mv(ply, san) {
  return `<button class="mv" data-ply="${ply}">${figurine(san, ply % 2 ? 'w' : 'b')}</button>`;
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
  const counts = {};
  const sp = fen.indexOf(' ');
  const end = sp === -1 ? fen.length : sp;
  for (let i = 0; i < end; i++) {
    const ch = fen[i];
    if ((ch >= 'A' && ch <= 'Z') || (ch >= 'a' && ch <= 'z')) counts[ch] = (counts[ch] || 0) + 1;
  }
  const opp = color === 'w' ? 'b' : 'w';
  let html = '', mat = 0;
  for (const p of ['p', 'n', 'b', 'r', 'q']) {
    const theirs = counts[opp === 'w' ? p.toUpperCase() : p] || 0;
    const ours = counts[color === 'w' ? p.toUpperCase() : p] || 0;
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
    bulb: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/>',
    undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  };
  return `<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${paths[name]}</svg>`;
}

const TEMPLATE = `
<div class="game">
  <div class="board-col">
    <div class="pbar top"><div class="pb-who"></div><div class="watchers" hidden></div><div class="clock"></div></div>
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
