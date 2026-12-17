// Game sounds: recordings in /sounds (move, capture and check are the owner's own), with synthesized fallbacks while they load (or if they fail).
let ctx;
let enabled = localStorage.getItem('sound') !== 'off';
const FILES = ['move', 'capture', 'castle', 'check', 'promote', 'start', 'win', 'end', 'lowtime', 'notify', 'chat', 'illegal'];
const buffers = {};
const VERSION = 2; // bump when a sound file changes, so browsers fetch the new one instead of a cached copy
let loading = false;

function load() {
  if (loading || !enabled) return;
  loading = true;
  for (const n of FILES) {
    fetch(`sounds/${n}.mp3?v=${VERSION}`).then(r => (r.ok ? r.arrayBuffer() : null)).then(b => (b ? ctx.decodeAudioData(b) : null)).then(buf => { if (buf) buffers[n] = buf; }).catch(() => {});
  }
}

function playBuffer(buf, gain = 1) {
  const src = ctx.createBufferSource();
  src.buffer = buf;
  if (gain === 1) src.connect(ctx.destination);
  else {
    const g = ctx.createGain();
    g.gain.value = gain;
    src.connect(g).connect(ctx.destination);
  }
  src.start();
}

export const sound = {
  get on() { return enabled; },
  toggle() { enabled = !enabled; localStorage.setItem('sound', enabled ? 'on' : 'off'); return enabled; },
  // Never throws: callers play a sound just before showing a challenge or opening a game, and a sound
  // error (Safari with Web Audio turned off, e.g. Lockdown Mode or a managed school Mac) must not stop that.
  play(name) {
    if (!enabled || !start()) return;
    try {
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      load();
      if (name === 'premove' && buffers.move) return playBuffer(buffers.move, 0.35);
      if (buffers[name]) return playBuffer(buffers[name]);
      const f = SOUNDS[name];
      if (f) f(ctx.currentTime + 0.005);
    } catch (e) { console.warn('sound', e); }
  },
};
// Creates the audio context once; false when this browser has no working Web Audio.
function start() {
  if (ctx) return true;
  const AC = window.AudioContext || window.webkitAudioContext;
  try { ctx = AC ? new AC() : null; } catch { ctx = null; }
  return !!ctx;
}
// Browsers only allow audio after a user gesture; decode the files on the first one so the first move is instant.
addEventListener('pointerdown', () => { if (enabled && start()) load(); }, { once: true });

function knock(t, { freq = 900, q = 6, gain = 0.9, decay = 0.06 } = {}) {
  const len = Math.ceil(ctx.sampleRate * (decay + 0.05));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * decay * 0.25));
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass'; bp.frequency.value = freq; bp.Q.value = q;
  const body = ctx.createOscillator();
  body.frequency.setValueAtTime(freq * 0.32, t);
  body.frequency.exponentialRampToValueAtTime(freq * 0.18, t + decay);
  const bg = ctx.createGain();
  bg.gain.setValueAtTime(gain * 0.35, t);
  bg.gain.exponentialRampToValueAtTime(0.001, t + decay);
  const g = ctx.createGain(); g.gain.value = gain;
  src.connect(bp).connect(g).connect(ctx.destination);
  body.connect(bg).connect(ctx.destination);
  src.start(t); body.start(t); body.stop(t + decay + 0.02);
}

function tone(t, freq, dur, gain = 0.15, type = 'sine') {
  const o = ctx.createOscillator();
  o.type = type; o.frequency.value = freq;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(ctx.destination);
  o.start(t); o.stop(t + dur + 0.02);
}

const SOUNDS = {
  move: t => knock(t, { freq: 1100 }),
  capture: t => { knock(t, { freq: 1500, gain: 1, decay: 0.05 }); knock(t + 0.035, { freq: 800, gain: 0.7 }); },
  castle: t => { knock(t, { freq: 1100 }); knock(t + 0.09, { freq: 950 }); },
  check: t => { knock(t, { freq: 1300 }); tone(t, 880, 0.18, 0.08, 'triangle'); },
  promote: t => { knock(t, { freq: 1100 }); tone(t + 0.04, 1046, 0.25, 0.07, 'triangle'); },
  premove: t => knock(t, { freq: 1800, gain: 0.4, decay: 0.03 }),
  illegal: t => tone(t, 180, 0.15, 0.12, 'square'),
  start: t => { tone(t, 523, 0.18); tone(t + 0.12, 784, 0.3); },
  end: t => { tone(t, 784, 0.18); tone(t + 0.12, 523, 0.35); },
  win: t => { tone(t, 523, 0.15); tone(t + 0.1, 659, 0.15); tone(t + 0.2, 1046, 0.45); },
  lowtime: t => { tone(t, 1200, 0.08, 0.1, 'square'); tone(t + 0.14, 1200, 0.08, 0.1, 'square'); },
  correct: t => { tone(t, 784, 0.1, 0.09); tone(t + 0.07, 1175, 0.2, 0.09); },
  notify: t => { tone(t, 988, 0.12, 0.1); tone(t + 0.1, 1318, 0.25, 0.1); },
};
