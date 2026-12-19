// The bots: eight medieval characters from total beginner to about 1500, all powered by js/engine.js,
// plus Gotham, Hikaru and Magnus (Stockfish held to their rating; Magnus is also the Game Review coach) and Netanyahu,
// who plays at full Stockfish strength and talks the whole game.
// Weaker bots search shallower, add noise to their judgement and sometimes blunder. The settings are tuned so each
// bot plays at its rating: measured in bot-vs-bot games, with Stockfish held to 1320 as the fixed point (Dec 2026).
// Ids are older names kept so wins already saved on profiles (and the frames they unlock) still count.

export const BOTS = [
  {
    id: 'pebble', name: 'Horse', rating: 250, look: { k: 'emoji', e: '🐴', c: 'brown' },
    blurb: 'Only knows how to move in an L, and isn’t too sure about that either.',
    cfg: { depth: 1, noise: 350, blunder: 0.38, timeMs: 150 },
    hi: 'Neigh! Which one is the queen again?', win: 'Neigh?! I won?!', lose: 'Neigh… GG, you’re really good',
  },
  {
    id: 'sprout', name: 'Peasant', rating: 500, look: { k: 'emoji', e: '🧑‍🌾', c: 'olive' },
    blurb: 'Swaps any piece it can get its hands on. Loves a scrappy game.',
    cfg: { depth: 1, noise: 200, blunder: 0.25, timeMs: 200 },
    hi: 'Fresh from the fields. Let’s play!', win: 'Not bad for a farmer!', lose: 'Back to the fields for me. GG',
  },
  {
    id: 'clover', name: 'Troll', rating: 600, look: { k: 'emoji', e: '🧌', c: 'pine' },
    blurb: 'Knows the basics and hits harder than you’d expect.',
    cfg: { depth: 2, noise: 160, blunder: 0.26, timeMs: 250 },
    hi: 'Troll smash pawns!', win: 'Troll win! Troll happy.', lose: 'Troll… lose? GG',
  },
  {
    id: 'willow', name: 'Elf', rating: 700, look: { k: 'emoji', e: '🧝', c: 'aurora' },
    blurb: 'Sharp-eyed and patient. Very good at punishing rushed attacks.',
    cfg: { depth: 2, noise: 150, blunder: 0.235, timeMs: 300, book: true },
    hi: 'Take your time. I will.', win: 'Patience wins again. GG', lose: 'A fine shot. GG',
  },
  {
    id: 'fern', name: 'Squire', rating: 800, look: { k: 'emoji', e: '🛡️', c: 'sky' },
    blurb: 'Still in training, but plays real openings and spots most of your loose pieces.',
    cfg: { depth: 2, noise: 132, blunder: 0.185, timeMs: 350, book: true },
    hi: 'Good luck, my liege!', win: 'GG! Watch out for loose pieces', lose: 'Well fought. I have much to learn',
  },
  {
    id: 'oak', name: 'Wizard', rating: 1000, look: { k: 'emoji', e: '🧙', c: 'indigo' },
    blurb: 'Solid, tactical and always a few moves ahead.',
    cfg: { depth: 2, noise: 95, blunder: 0.105, timeMs: 450, book: true },
    hi: 'Show me what you’ve got.', win: 'I foresaw this. GG', lose: 'You out-magicked me. Great game.',
  },
  {
    id: 'redwood', name: 'Knight', rating: 1200, look: { k: 'emoji', e: '⚔️', c: 'ink' },
    blurb: 'Armoured, strong in every part of the game and very hard to knock off its horse.',
    cfg: { depth: 3, noise: 80, blunder: 0.1, timeMs: 600, book: true },
    hi: 'Draw your sword.', win: 'Victory is mine. GG', lose: 'I yield. A worthy knight!',
  },
  {
    id: 'dragon', name: 'Dragon', rating: 1500, look: { k: 'emoji', e: '🐉', c: 'fire', f: 'dragon' },
    blurb: 'The strongest of the medieval bots. Thinks the longest and shows no mercy.',
    cfg: { depth: 3, noise: 35, blunder: 0.035, timeMs: 900, book: true },
    hi: 'Your kingdom is mine.', win: 'As expected. GG', lose: 'Impossible… a true knight of TGS!',
  },
  {
    id: 'gotham', name: 'Gotham', rating: 2300, look: { k: 'img', src: 'img/coach/gotham.webp', c: 'ink' }, boss: true, stockfish: true, elo: 2300,
    blurb: 'Knows every opening trap there is and can’t wait to show you one.',
    cfg: { timeMs: 900 },
    hi: 'Alright, let’s see what you’ve got.', win: 'Good game! Go check the review, you’ll learn a lot.', lose: 'Oh no. Well played, that was really good.',
  },
  {
    id: 'hikaru', name: 'Hikaru', rating: 2800, look: { k: 'img', src: 'img/coach/hikaru.webp', c: 'ink' }, boss: true, stockfish: true, elo: 2800,
    blurb: 'Plays fast, attacks hard and loves a wild position. Blink and your king is gone.',
    cfg: { timeMs: 1000 },
    hi: 'Alright, let’s go. Good luck.', win: 'GG! That was fun.', lose: 'Wow. Well played, honestly.',
  },
  {
    id: 'magnus', name: 'Magnus', rating: 2900, look: { k: 'img', src: 'img/coach/magnus.webp', c: 'ink' }, boss: true, stockfish: true, elo: 2900,
    blurb: 'Your coach from Game Review. Grinds out tiny advantages until there’s nothing left.',
    cfg: { timeMs: 1300 },
    hi: 'Let’s play. Take your time.', win: 'Good game. Let’s look at it in the review.', lose: 'Very well played. You earned that.',
  },
  {
    // Full Stockfish strength. His rating is kept a mystery on purpose.
    id: 'netanyahu', name: 'Netanyahu', rating: '????', look: { k: 'img', src: 'img/coach/netanyahu.webp', c: 'ink' },
    tag: 'Most requested', boss: true, stockfish: true,
    blurb: '',
    cfg: { timeMs: 1500 },
    hi: 'So you’re the one who wanted to play me. Alright. Show me.', win: 'gg. Go check your review, there’s a lot in there.', lose: 'Well. I didn’t see that coming. Good game.',
    // Lines while playing, picked by what just happened (see botTalk in game.js).
    talk: {
      mate: ['gg, go next.', 'You see what’s coming, right?', 'Look at your king. Then look again.', 'This is almost over.'],
      blunder: ['Free real estate.', 'You just left that there?', 'Did you mean to do that?', 'Bro.', 'That one’s going in the highlight reel.', 'Thanks, I’ll take that.'],
      check: ['Check.', 'Check. Where’s he going to go?', 'Check again.'],
      capture: ['Mine now.', 'Had plans for that? Too bad.', 'Your side of the board is looking empty.'],
      winning: ['You can still resign, you know.', 'This is getting kind of sad.', 'I’m not even trying.', 'Want to talk about it?', 'Still want to keep going?'],
      idle: ['Hm. Okay.', 'Interesting choice.', 'Called it.', 'Sure, why not.', 'You’re overthinking it.', 'Is that really the plan?', 'Yeah, no.'],
    },
  },
];

// Bots that count for the "beat every bot" badge. Gotham, Hikaru, Magnus and Netanyahu are bonus bots, not needed for it.
export const BEATABLE = BOTS.filter(b => !b.boss).map(b => b.id);

export const bot = id => BOTS.find(b => b.id === id) || BOTS[0];

// Time controls offered against bots ('none' = no clock).
export const BOT_TCS = ['none', '3+2', '5+0', '10+0', '15+10'];

// One Web Worker per game screen; replies come back by request id so stale answers are ignored.
export class Engine {
  constructor() {
    this.seq = 0;
    this.waiting = new Map();
    this.worker = null;
    this.destroyed = false;
  }
  start() {
    if (this.worker || this.destroyed) return;
    this.worker = new Worker('js/engine.js');
    this.worker.onmessage = e => {
      const w = this.waiting.get(e.data.id);
      this.waiting.delete(e.data.id);
      w?.resolve(w.full ? e.data : e.data.move);
    };
    this.worker.onerror = err => {
      console.error('Engine worker error', err);
      for (const w of this.waiting.values()) w.resolve(null);
      this.waiting.clear();
      this.worker?.terminate();
      this.worker = null;
    };
  }
  ask(job) {
    if (this.destroyed) return Promise.resolve(null);
    this.start();
    const id = ++this.seq;
    // Analysis jobs resolve with { move, score, mate }; move requests with just the move.
    return new Promise(resolve => { this.waiting.set(id, { resolve, full: !!job.analyze }); this.worker.postMessage({ id, ...job }); });
  }
  // Stops any search in progress (a fresh worker is spun up on the next ask).
  cancel() {
    if (!this.waiting.size) return;
    for (const w of this.waiting.values()) w.resolve(null);
    this.waiting.clear();
    this.worker?.terminate();
    this.worker = null;
  }
  destroy() {
    this.destroyed = true;
    for (const w of this.waiting.values()) w.resolve(null);
    this.waiting.clear();
    this.worker?.terminate();
    this.worker = null;
  }
}
