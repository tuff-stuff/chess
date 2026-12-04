// The bots: seven characters from total beginner to club strength, all powered by js/engine.js.
// Ratings are rough guides; weaker bots search shallower, add noise to their judgement and sometimes blunder.

export const BOTS = [
  {
    id: 'pebble', name: 'Pebble', rating: 250, look: { k: 'emoji', e: '🪨', c: 'slate' },
    blurb: 'Just found out the horsey moves in an L. Pretty excited about it.',
    cfg: { depth: 1, noise: 400, blunder: 0.45, timeMs: 150 },
    hi: 'hi!! which one is the queen again', win: 'wait… I WON?', lose: 'gg! you are really good',
  },
  {
    id: 'sprout', name: 'Sprout', rating: 500, look: { k: 'emoji', e: '🌱', c: 'lime' },
    blurb: 'Trades anything that isn’t nailed down. Loves a scrappy game.',
    cfg: { depth: 1, noise: 200, blunder: 0.25, timeMs: 200 },
    hi: 'Let’s grow some pawns 🌱', win: 'Rooted you out!', lose: 'GG, I’ll grow back stronger',
  },
  {
    id: 'clover', name: 'Clover', rating: 800, look: { k: 'emoji', e: '🍀', c: 'forest' },
    blurb: 'Knows the basics and gets lucky more than you’d like.',
    cfg: { depth: 2, noise: 110, blunder: 0.12, timeMs: 300 },
    hi: 'Feeling lucky today 🍀', win: 'Lucky me!', lose: 'Luck ran out. GG',
  },
  {
    id: 'fern', name: 'Fern', rating: 1100, look: { k: 'emoji', e: '🌿', c: 'teal' },
    blurb: 'Plays real openings and spots most of your loose pieces.',
    cfg: { depth: 3, noise: 55, blunder: 0.06, timeMs: 500, book: true },
    hi: 'Good luck, have fun!', win: 'GG! Watch out for loose pieces', lose: 'Nicely played. GG',
  },
  {
    id: 'willow', name: 'Willow', rating: 1400, look: { k: 'emoji', e: '🍃', c: 'aurora' },
    blurb: 'Calm, patient, and very good at punishing rushed attacks.',
    cfg: { depth: 4, noise: 28, blunder: 0.02, timeMs: 800, book: true },
    hi: 'Take your time. I will.', win: 'Patience wins again. GG', lose: 'You bent me but I didn’t break… oh wait. GG',
  },
  {
    id: 'oak', name: 'Oak', rating: 1700, look: { k: 'emoji', e: '🌳', c: 'brown' },
    blurb: 'Solid, tactical and hard to knock over. The school-team test.',
    cfg: { depth: 64, noise: 10, blunder: 0, timeMs: 1100, book: true },
    hi: 'Show me what you’ve got.', win: 'Solid as an oak. GG', lose: 'Timber! Great game.',
  },
  {
    id: 'redwood', name: 'Redwood', rating: 2000, look: { k: 'emoji', e: '🌲', c: 'ink', f: 'redwood' },
    blurb: 'The final boss. Full strength, no mercy, no mistakes on purpose.',
    cfg: { depth: 64, noise: 0, blunder: 0, timeMs: 2200, book: true },
    hi: 'Prepare yourself.', win: 'As expected. GG', lose: 'Impossible… you are the real final boss.',
  },
];

export const bot = id => BOTS.find(b => b.id === id) || BOTS[0];

// Time controls offered against bots ('none' = no clock).
export const BOT_TCS = ['none', '3+2', '5+0', '10+0', '15+10'];

// One Web Worker per game screen; replies come back by request id so stale answers are ignored.
export class Engine {
  constructor() {
    this.seq = 0;
    this.waiting = new Map();
    this.start();
  }
  start() {
    this.worker = new Worker('js/engine.js');
    this.worker.onmessage = e => {
      const w = this.waiting.get(e.data.id);
      this.waiting.delete(e.data.id);
      w?.resolve(w.full ? e.data : e.data.move);
    };
  }
  ask(job) {
    const id = ++this.seq;
    // Analysis jobs resolve with { move, score, mate }; move requests with just the move.
    return new Promise(resolve => { this.waiting.set(id, { resolve, full: !!job.analyze }); this.worker.postMessage({ id, ...job }); });
  }
  // Stops any search in progress (a fresh worker is quicker than waiting for it to finish).
  cancel() {
    if (!this.waiting.size) return;
    for (const w of this.waiting.values()) w.resolve(null);
    this.waiting.clear();
    this.worker.terminate();
    this.start();
  }
  destroy() { for (const w of this.waiting.values()) w.resolve(null); this.waiting.clear(); this.worker.terminate(); }
}
