// Achievements: badges worked out from what a profile already stores (results, ratings, bots,
// tournament trophies and daily puzzles), so nothing extra is saved and old games count too.
import { CATEGORIES } from './logic.js';

const best = u => Math.max(0, ...CATEGORIES.map(c => u.ratings?.[c] || 0));
const playedEvery = u => CATEGORIES.filter(c => (u.games?.[c] || 0) > 0).length;
const botsBeaten = (u, botIds) => botIds.filter(id => u.bots?.[id]?.w).length;
const places = u => Object.values(u.trophies || {}).map(t => t.place);

// Each badge: id, name, how to get it, an emoji, a colour, and a progress function giving [have, need].
export const BADGES = [
  { id: 'first-win', name: 'First win', how: 'Win an online game', emoji: '🥇', color: 'yellow', progress: u => [u.stats?.wins || 0, 1] },
  { id: 'wins-10', name: 'Ten wins', how: 'Win 10 online games', emoji: '🔟', color: 'orange', progress: u => [u.stats?.wins || 0, 10] },
  { id: 'wins-50', name: 'Fifty wins', how: 'Win 50 online games', emoji: '🏅', color: 'red', progress: u => [u.stats?.wins || 0, 50] },
  { id: 'games-100', name: 'Century', how: 'Play 100 online games', emoji: '💯', color: 'blue', progress: u => [u.stats?.played || 0, 100] },
  { id: 'streak-5', name: 'On fire', how: 'Win 5 games in a row', emoji: '🔥', color: 'orange', progress: u => [u.stats?.bestStreak || 0, 5] },
  { id: 'streak-10', name: 'Unstoppable', how: 'Win 10 games in a row', emoji: '☄️', color: 'red', progress: u => [u.stats?.bestStreak || 0, 10] },
  { id: 'all-rounder', name: 'All-rounder', how: 'Play bullet, blitz, rapid and daily', emoji: '🎯', color: 'teal', progress: u => [playedEvery(u), CATEGORIES.length] },
  { id: 'rating-1000', name: 'Climber', how: 'Reach a 1000 rating', emoji: '🧗', color: 'green', progress: u => [best(u), 1000] },
  { id: 'rating-1200', name: 'High flyer', how: 'Reach a 1200 rating', emoji: '🪁', color: 'blue', progress: u => [best(u), 1200] },
  { id: 'rating-1500', name: 'Expert', how: 'Reach a 1500 rating', emoji: '👑', color: 'yellow', progress: u => [best(u), 1500] },
  { id: 'bot-first', name: 'Bot buster', how: 'Beat any bot', emoji: '🤖', color: 'teal', progress: (u, bots) => [botsBeaten(u, bots), 1] },
  { id: 'bot-all', name: 'Bot master', how: 'Beat every bot', emoji: '🦾', color: 'green', progress: (u, bots) => [botsBeaten(u, bots), bots.length] },
  { id: 'podium', name: 'On the podium', how: 'Finish top 3 in a tournament', emoji: '🥉', color: 'tan', progress: u => [places(u).some(p => p <= 3) ? 1 : 0, 1] },
  { id: 'champion', name: 'Champion', how: 'Win a tournament', emoji: '🏆', color: 'yellow', progress: u => [places(u).includes(1) ? 1 : 0, 1] },
  { id: 'puzzle-first', name: 'Puzzler', how: 'Solve a daily puzzle', emoji: '🧩', color: 'blue', progress: u => [u.puzzle?.solved || 0, 1] },
  { id: 'puzzle-7', name: 'Puzzle week', how: 'Solve the daily puzzle 7 days in a row', emoji: '📅', color: 'teal', progress: u => [u.puzzle?.best || 0, 7] },
  { id: 'puzzle-30', name: 'Puzzle pro', how: 'Solve 30 daily puzzles', emoji: '🧠', color: 'red', progress: u => [u.puzzle?.solved || 0, 30] },
];

// Every badge with whether it's earned and how far along the player is.
export function achievements(u, botIds = []) {
  return BADGES.map(b => {
    const [have, need] = b.progress(u || {}, botIds);
    return { ...b, have: Math.min(have, need), need, got: have >= need };
  });
}

export const earnedIds = (u, botIds) => achievements(u, botIds).filter(a => a.got).map(a => a.id);

// ---------- titles: each badge gives a title of the same name, worn next to your name (look.t) ----------
// fx: '' plain colour, 'shimmer' a shine sweeping across, 'fire' a flickering orange glow, 'glow' the same flicker in
// its own colour, 'rainbow' cycling colours, 'colors' cycling through its own colours in order, 'gold' Champion's gold.
// Admins can also make custom titles (titles/{id}) and frames (customFrames/{id}) and give them out (titleGrants, frameGrants).
export const TITLE_FX = ['', 'shimmer', 'fire', 'glow', 'rainbow', 'colors', 'gold'];
const HEX = /^#[0-9a-f]{6}$/i;

// A title's or custom frame's look, made safe to put in a style attribute: a known effect, a #rrggbb colour, and for
// 'colors' its 2-6 colours in order (falls back to plain if there aren't 2 good ones).
export function cleanLook(d) {
  const color = HEX.test(d?.color || '') ? d.color : '#5b7a5b';
  const colors = Object.values(d?.colors || {}).filter(c => HEX.test(c)).slice(0, 6);
  let fx = TITLE_FX.includes(d?.fx) ? d.fx : '';
  if (fx === 'colors' && colors.length < 2) fx = '';
  return { fx, color, colors: fx === 'colors' ? colors : [] };
}
const LOOKS = {
  'first-win': ['#c99a06', ''], 'wins-10': ['#e8740c', ''], 'wins-50': ['#d64541', 'shimmer'], 'games-100': ['#3c78d8', ''],
  'streak-5': ['#e8590c', 'fire'], 'streak-10': ['#d6336c', 'fire'], 'all-rounder': ['#0c8599', ''], 'rating-1000': ['#2f9e44', ''],
  'rating-1200': ['#1c7ed6', 'shimmer'], 'rating-1500': ['#7048e8', 'rainbow'], 'bot-first': ['#0c8599', ''], 'bot-all': ['#2f9e44', 'rainbow'],
  podium: ['#a0703a', ''], champion: ['#d4a017', 'gold'], 'puzzle-first': ['#3c78d8', ''], 'puzzle-7': ['#0c8599', ''], 'puzzle-30': ['#c92a2a', 'shimmer'],
};
export const BADGE_TITLES = Object.fromEntries(BADGES.map(b => [b.id, { name: b.name, color: LOOKS[b.id][0], fx: LOOKS[b.id][1], how: b.how }]));

// The titles a player can pick from: every badge title (open once earned) and the custom titles an admin gave them.
// custom: titles/ from the database; grants: titleGrants/{uid}.
export function titleChoices(u, botIds = [], custom = {}, grants = {}) {
  const earned = new Set(earnedIds(u, botIds));
  const given = Object.keys(grants || {}).filter(id => custom?.[id]).map(id => ({ id, ...custom[id], how: 'Given by an admin', got: true }));
  return [...given, ...Object.entries(BADGE_TITLES).map(([id, t]) => ({ id, ...t, got: earned.has(id) }))];
}
