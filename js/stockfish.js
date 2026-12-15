// Stockfish 19 lite (engine/, GPL-3.0, from github.com/nmrugg/stockfish.js) for Game Review.
// Same ask() as the bots' Engine for analysis jobs, plus `second`: the next best move, for "only move" checks.
// Falls back to the site's own engine (js/engine.js) if Stockfish can't start, e.g. a browser without WebAssembly.
import { Engine } from './bots.js';

const MATE = 100000;

export class Stockfish {
  // elo: play at about this strength (Stockfish's own UCI_Elo setting); leave out for full strength.
  constructor(elo = null) {
    this.elo = elo;
    this.worker = null;
    this.ready = null;
    this.queue = Promise.resolve();
    this.onLine = null;
    this.fallback = null;
    this.destroyed = false;
  }

  start() {
    this.ready ||= new Promise((resolve, reject) => {
      if (typeof WebAssembly !== 'object') { reject(new Error('No WebAssembly')); return; }
      const w = this.worker = new Worker('engine/stockfish.js');
      const timer = setTimeout(() => reject(new Error('Stockfish took too long to start')), 20000);
      w.onerror = e => { clearTimeout(timer); reject(e); this.onLine?.('error'); };
      w.onmessage = e => {
        const line = String(e.data);
        if (line === 'readyok') { clearTimeout(timer); resolve(); return; }
        if (line === 'uciok') {
          w.postMessage('setoption name MultiPV value 2'); w.postMessage('setoption name Hash value 32');
          if (this.elo) { w.postMessage('setoption name UCI_LimitStrength value true'); w.postMessage(`setoption name UCI_Elo value ${this.elo}`); }
          w.postMessage('isready'); return;
        }
        this.onLine?.(line);
      };
      w.postMessage('uci');
    });
    return this.ready;
  }

  // job: { fen, moves: [uci], timeMs, depth } -> { move, score, mate, second } (scores for the side to move), or null if stopped.
  ask(job) {
    if (this.destroyed) return Promise.resolve(null);
    if (this.fallback) return this.fallback.ask(job);
    const run = this.queue.then(() => this.start()).then(() => this.search(job), e => {
      console.warn('Stockfish unavailable, using the built-in engine', e);
      this.worker?.terminate();
      this.fallback ||= new Engine();
      return this.fallback.ask({ ...job, analyze: true });
    });
    this.queue = run.catch(() => {});
    return run;
  }

  search({ fen, moves = [], timeMs = 500, depth = 18 }) {
    if (this.destroyed) return null;
    return new Promise(resolve => {
      const lines = [];
      let mated = false;
      this.onLine = line => {
        if (line === 'error') { this.onLine = null; resolve(null); return; }
        if (line.startsWith('info') && line.includes(' score ')) {
          const k = +(line.match(/ multipv (\d+)/)?.[1] || 1) - 1;
          const [, kind, v] = line.match(/ score (cp|mate) (-?\d+)/);
          const move = line.match(/ pv (\S+)/)?.[1] || null;
          if (kind === 'mate' && +v === 0) mated = true;
          lines[k] = kind === 'mate' ? { move, score: Math.sign(+v || -1) * MATE, mate: +v } : { move, score: +v, mate: null };
        } else if (line.startsWith('bestmove')) {
          this.onLine = null;
          const best = line.split(' ')[1];
          if (this.destroyed) { resolve(null); return; }
          if (!best || best === '(none)') { resolve(mated ? { move: null, score: -MATE, mate: 0, second: null } : { move: null, score: 0, mate: null, second: null }); return; }
          const top = lines[0]?.move === best ? lines[0] : { ...(lines[0] || { score: 0, mate: null }), move: best };
          resolve({ ...top, second: lines[1] || null });
        }
      };
      this.worker.postMessage(`position fen ${fen}${moves.length ? ` moves ${moves.join(' ')}` : ''}`);
      this.worker.postMessage(`go depth ${depth} movetime ${Math.round(timeMs)}`);
    });
  }

  destroy() {
    this.destroyed = true;
    this.onLine?.('error');
    this.worker?.terminate();
    this.worker = null;
    this.fallback?.destroy();
  }
}
