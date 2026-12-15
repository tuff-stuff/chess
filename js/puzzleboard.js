// One puzzle on a board: you play your moves, the opponent's replies play themselves. Used by the daily puzzle,
// practice and Puzzle Rush. opts: { status(html, cls), onSolved({ mistakes, hints }), onWrong(mistakes), retry }
// retry: after a wrong move, take it back and let the player try again (otherwise the board stops).
import { Chess } from 'https://cdn.jsdelivr.net/npm/chess.js@1.4.0/+esm';
import { Board } from './board.js';
import { sound } from './sound.js';
import { isRight } from './puzzle.js';

const ok = '<img class="cls-ic" src="img/review/best.png" alt="Right">';
const no = '<img class="cls-ic" src="img/review/mistake.png" alt="Wrong">';
export const sideName = c => (c === 'w' ? 'White' : 'Black');

export class PuzzleBoard {
  constructor(el, { status, onSolved, onWrong, retry = true }) {
    Object.assign(this, { status, onSolved, onWrong, retry });
    this.chess = new Chess();
    this.timers = new Set();
    this.p = null;
    this.locked = true;
    this.board = new Board(el, {
      orientation: 'w',
      movable: () => (this.busy || this.locked || this.chess.turn() !== this.me ? null : this.me),
      dests: sq => ({ moves: this.chess.moves({ square: sq, verbose: true }).map(m => ({ to: m.to, promotion: m.promotion })) }),
      onMove: (f, t, promo) => this.play(f + t + (promo || '')),
    });
  }

  later(fn, ms) {
    const id = setTimeout(() => { this.timers.delete(id); fn(); }, ms);
    this.timers.add(id);
  }

  destroy() { this.timers.forEach(clearTimeout); this.timers.clear(); this.locked = true; }

  // Sets up puzzle p. atEnd: show the final position, already solved.
  load(p, { atEnd = false } = {}) {
    this.timers.forEach(clearTimeout); this.timers.clear();
    this.p = p;
    this.chess.load(p.fen);
    this.me = this.chess.turn();
    this.step = 0; this.mistakes = 0; this.hints = 0; this.busy = false; this.locked = atEnd;
    this.board.setBadge(null);
    this.board.setOrientation(this.me);
    if (atEnd) { for (const u of p.moves) this.move(u); this.show(p.moves.at(-1), false); return; }
    this.show(p.last, false);
    this.status(`<b>${sideName(this.me)} to move.</b> Find the best move${p.moves.length > 2 ? ', then keep going' : ''}.`, `turn-${this.me}`);
  }

  move(u) { return this.chess.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); }
  kingSquare() { return this.chess.board().flat().find(x => x && x.type === 'k' && x.color === this.chess.turn())?.square || null; }
  show(u, animate = true) { this.board.setPosition(this.chess.fen(), { lastMove: u ? [u.slice(0, 2), u.slice(2, 4)] : null, check: this.chess.inCheck() ? this.kingSquare() : null, animate }); }

  play(uci) {
    const p = this.p;
    let mv;
    try { mv = this.move(uci); } catch { return; }
    if (!mv) return;
    if (!isRight(uci, p.moves[this.step], this.chess.isCheckmate())) {
      this.mistakes++;
      sound.play('illegal');
      this.show(uci);
      this.board.setBadge(mv.to, no);
      this.busy = true;
      this.onWrong?.(this.mistakes);
      if (!this.retry) { this.locked = true; return; }
      this.status('<b>Not quite.</b> That isn’t the best move here. Try again.', 'bad');
      this.later(() => { this.chess.undo(); this.board.setBadge(null); this.show(this.step ? p.moves[this.step - 1] : p.last); this.busy = false; }, 900);
      return;
    }
    sound.play(mv.captured ? 'capture' : 'move');
    this.show(uci);
    this.board.setBadge(mv.to, ok);
    this.step++;
    if (this.step >= p.moves.length || this.chess.isCheckmate()) { this.locked = true; this.onSolved({ mistakes: this.mistakes, hints: this.hints }); return; }
    this.status('<b>Good move!</b> Keep going…', 'good');
    this.busy = true;
    this.later(() => {
      const reply = this.move(p.moves[this.step]);
      this.step++;
      this.board.setBadge(null);
      sound.play(reply.captured ? 'capture' : 'move');
      this.show(p.moves[this.step - 1]);
      this.busy = false;
      this.status(`<b>Your move again.</b> ${this.chess.inCheck() ? 'You’re in check!' : 'What’s next?'}`, `turn-${this.me}`);
    }, 550);
  }

  // First hint glows the piece to move, the second draws the move.
  hint() {
    if (this.busy || this.locked || this.chess.turn() !== this.me) return false;
    const u = this.p.moves[this.step];
    this.hints++;
    if (this.hints === 1) { this.board.hintSq = u.slice(0, 2); this.board.renderHighlights(); this.status('<b>Hint:</b> the piece to move has a blue glow. Where can it go?', 'hint'); }
    else { this.board.hint(u.slice(0, 2), u.slice(2, 4)); this.status('<b>Hint:</b> follow the green arrow.', 'hint'); }
    return true;
  }

  // Plays the whole solution from the start, then calls done().
  solution(done) {
    if (this.busy) return;
    this.busy = true; this.locked = true;
    this.chess.load(this.p.fen); this.board.setBadge(null); this.show(this.p.last, false);
    let i = 0;
    const next = () => {
      if (i >= this.p.moves.length) { this.busy = false; done?.(); return; }
      const u = this.p.moves[i++], m = this.move(u);
      sound.play(m.captured ? 'capture' : 'move'); this.show(u); this.later(next, 800);
    };
    this.later(next, 500);
  }
}
