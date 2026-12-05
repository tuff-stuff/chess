// Board theme, accent colour and gameplay settings. Kept in localStorage, and synced to the
// player's profile when signed in so a Chromebook at school and a laptop at home match.

export const BOARDS = [
  { id: 'green', name: 'Classic green', light: '#ebecd0', dark: '#739552' },
  { id: 'wood', name: 'Wood', light: '#f0d9b5', dark: '#b58863' },
  { id: 'ocean', name: 'Ocean', light: '#dee3e6', dark: '#8ca2ad' },
  { id: 'lavender', name: 'Lavender', light: '#efefef', dark: '#8877b7' },
  { id: 'mint', name: 'Mint', light: '#e9f3e6', dark: '#86b39a' },
  { id: 'coral', name: 'Coral', light: '#f3e3d3', dark: '#cf8a65' },
  { id: 'candy', name: 'Candy', light: '#fbe4ec', dark: '#e58fae' },
  { id: 'slate', name: 'Slate', light: '#c9ced6', dark: '#6e7a8a' },
  { id: 'night', name: 'Midnight', light: '#8796a8', dark: '#3f4b5c' },
];

// Piece sets: each one's images are set up in css/app.css under [data-pieces="id"].
export const PIECE_SETS = [
  { id: 'cartoon', name: 'Cartoon' },
  { id: 'wooden', name: 'Wooden' },
  { id: 'classic', name: 'Classic' },
];

export const ACCENTS = [
  { id: 'green', name: 'Green', color: '#4f8a55' },
  { id: 'teal', name: 'Teal', color: '#2f8a86' },
  { id: 'blue', name: 'Blue', color: '#3f74c4' },
  { id: 'purple', name: 'Purple', color: '#7a5bc0' },
  { id: 'rose', name: 'Rose', color: '#c4507a' },
  { id: 'orange', name: 'Orange', color: '#d0752f' },
];

export const SPEEDS = [
  { id: 'off', name: 'Off', ms: 0 },
  { id: 'fast', name: 'Fast', ms: 110 },
  { id: 'normal', name: 'Normal', ms: 200 },
  { id: 'slow', name: 'Slow', ms: 320 },
];

const DEFAULTS = { board: 'green', pieces: 'cartoon', accent: 'green', dots: true, coords: true, autoQueen: false, premove: true, speed: 'normal' };

export const prefs = { ...DEFAULTS, ...safeParse(localStorage.getItem('prefs')) };

function safeParse(s) { try { return JSON.parse(s) || {}; } catch { return {}; } }

let onSave = null;
// Called by the app once signed in: remote settings win, later changes are pushed back.
export function syncPrefs(remote, save) {
  onSave = save;
  if (remote) Object.assign(prefs, pick(remote));
  localStorage.setItem('prefs', JSON.stringify(prefs));
  applyPrefs();
}
export const stopSync = () => { onSave = null; };

const pick = o => Object.fromEntries(Object.keys(DEFAULTS).filter(k => k in o).map(k => [k, o[k]]));

export function setPref(key, value) {
  prefs[key] = value;
  localStorage.setItem('prefs', JSON.stringify(prefs));
  applyPrefs();
  onSave?.({ ...prefs });
}

export function applyPrefs() {
  const root = document.documentElement;
  const b = BOARDS.find(x => x.id === prefs.board) || BOARDS[0];
  root.style.setProperty('--sq-light', b.light);
  root.style.setProperty('--sq-dark', b.dark);
  root.dataset.accent = prefs.accent;
  root.dataset.pieces = prefs.pieces;
  root.style.setProperty('--anim', `${(SPEEDS.find(s => s.id === prefs.speed) || SPEEDS[2]).ms}ms`);
  root.classList.toggle('no-dots', !prefs.dots);
  root.classList.toggle('no-coords', !prefs.coords);
}

applyPrefs();
