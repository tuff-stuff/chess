// Everything that reads or writes the Realtime Database.
import {
  db, auth, signupName, ref, get, set, update, push, remove, onValue, runTransaction, onDisconnect,
  serverTimestamp, query, orderByChild, limitToLast, equalTo, startAt, endAt, limitToFirst, updateProfile, loginName, serverNow,
} from './fb.js';
import { START_RATING, CATEGORIES, tc, category, baseMs, plyCount, clocks, newRating } from './logic.js';
import * as T from './tourney.js';
import { afterSolve } from './puzzle.js';
import { random960 } from './chess960.js';
import { SEATS, SEAT_NAMES, applyToken, othersLabel, replay, places } from './four.js';

export const me = { uid: null, name: null, profile: null, admin: false };

// Retired accounts: retired/{uid} = { name, by, at }. They keep their games but drop out of
// search, leaderboards and friends lists. Kept live for the whole session.
export const retired = new Map();
export const isRetired = uid => retired.has(uid);
export const notRetired = rows => rows.filter(r => !retired.has(r.id));
let onRetired = null;
export const onRetiredChange = fn => { onRetired = fn; };
export const withoutRetired = obj => Object.fromEntries(Object.entries(obj || {}).filter(([uid]) => !retired.has(uid)));

const blankProfile = name => ({
  name,
  lname: name.toLowerCase(),
  createdAt: serverTimestamp(),
  ratings: Object.fromEntries(CATEGORIES.map(c => [c, START_RATING])),
  games: Object.fromEntries(CATEGORIES.map(c => [c, 0])),
  stats: { wins: 0, losses: 0, draws: 0, played: 0, streak: 0, bestStreak: 0 },
});

// Creates the profile on first sign-in and keeps me.profile live.
export async function startSession(user, onProfile) {
  me.uid = user.uid;
  // displayName is set just after sign-up, so a brand-new account may not have it yet.
  me.name = user.displayName || signupName || user.email.split('@')[0];
  const pRef = ref(db, `users/${user.uid}`);
  const snap = await get(pRef);
  if (!snap.exists()) await set(pRef, blankProfile(me.name));
  else if (!snap.val().lname && snap.val().name) set(ref(db, `users/${user.uid}/lname`), snap.val().name.toLowerCase()).catch(() => {});
  me.admin = !!(await get(ref(db, `admins/${user.uid}`)).then(s => s.val()).catch(() => false));
  // Loaded before any page draws, so a retired account never flashes up in a list.
  const fill = v => { retired.clear(); for (const [uid, r] of Object.entries(v || {})) retired.set(uid, r); };
  fill(await get(ref(db, 'retired')).then(s => s.val()).catch(() => null));
  const unsubRetired = onValue(ref(db, 'retired'), s => { fill(s.val()); onRetired?.(); }, () => {});
  const unsub = onValue(pRef, s => { me.profile = s.val(); if (me.profile) me.name = me.profile.name; onProfile(me.profile); });
  // Presence: shown in "Online now" while this tab is connected, as idle while it's in the background.
  const statusRef = ref(db, `status/${user.uid}`);
  const unsubConn = onValue(ref(db, '.info/connected'), s => {
    if (!s.val()) return;
    onDisconnect(statusRef).remove().then(() => setPresence());
  });
  const onFocus = () => { if (isIdle() !== idle) setPresence(); };
  const events = ['visibilitychange', 'focus', 'blur'];
  events.forEach(e => (e === 'visibilitychange' ? document : window).addEventListener(e, onFocus));
  settlePending();
  return () => { unsub(); unsubRetired(); retired.clear(); unsubConn(); events.forEach(e => (e === 'visibilitychange' ? document : window).removeEventListener(e, onFocus)); remove(statusRef); };
}

let playing = null, idle = false;
const isIdle = () => document.hidden || !document.hasFocus(); // another tab, another window or minimised
export function setPresence(gid = playing) {
  playing = gid;
  if (!me.uid) return;
  idle = isIdle();
  set(ref(db, `status/${me.uid}`), {
    name: me.name, rating: me.profile?.ratings?.blitz ?? START_RATING, at: serverTimestamp(), playing: gid || null, idle: idle || null,
  });
}

// onErr runs if the database refuses the read (for example, rules not published).
export const watch = (path, cb, onErr) => onValue(ref(db, path), s => cb(s.val()), e => { console.error(path, e); onErr?.(e); });

export function watchQuery(path, child, n, cb, onErr) {
  return onValue(query(ref(db, path), orderByChild(child), limitToLast(n)), s => {
    const rows = [];
    s.forEach(c => { rows.push({ id: c.key, ...c.val() }); });
    cb(rows.reverse());
  }, e => { console.error(path, e); onErr?.(e); });
}

export const getOnce = async path => (await get(ref(db, path))).val();

// ---- Chat (room = game id or 'lobby') ----

// Tournament rooms (t_<tid>) live at tchat/<tid>, direct messages (dm_<a_b>) at dm/<a_b>; everything else at chat/<room>.
const chatPath = room => (room.startsWith('t_') ? `tchat/${room.slice(2)}` : room.startsWith('dm_') ? `dm/${room.slice(3)}` : `chat/${room}`);

const LOBBY_TTL = 30 * 60 * 1000; // lobby messages disappear after 30 minutes (keep in step with database.rules.json)

export function watchChat(room, n, cb) {
  const lobby = room === 'lobby';
  const q = lobby
    ? query(ref(db, chatPath(room)), orderByChild('at'), startAt(serverNow() - LOBBY_TTL), limitToLast(n))
    : query(ref(db, chatPath(room)), limitToLast(n));
  if (lobby) clearOldLobby();
  let rows = [];
  const emit = () => cb(lobby ? rows.filter(m => (m.at || serverNow()) > serverNow() - LOBBY_TTL) : rows);
  const unsub = onValue(q, s => {
    rows = [];
    s.forEach(c => { rows.push({ id: c.key, ...c.val() }); });
    emit();
  });
  // Re-check every minute so messages vanish while the page stays open.
  const timer = lobby ? setInterval(emit, 60000) : null;
  return () => { unsub(); clearInterval(timer); };
}

// Deletes lobby messages older than 30 minutes (any signed-in browser may do this; the rules allow it).
async function clearOldLobby() {
  try {
    const s = await get(query(ref(db, 'chat/lobby'), orderByChild('at'), endAt(serverNow() - LOBBY_TTL - 60000), limitToFirst(200)));
    const gone = {};
    s.forEach(c => { gone[c.key] = null; });
    if (Object.keys(gone).length) await update(ref(db, 'chat/lobby'), gone);
  } catch { /* rules not published yet: messages are still hidden after 30 minutes */ }
}

export const deleteChat = (room, id) => remove(ref(db, `${chatPath(room)}/${id}`));
// Unsend: the text is removed for everyone and a note stays in its place. Keeps `at` so the lobby still clears it.
export const unsendChat = (room, m) => set(ref(db, `${chatPath(room)}/${m.id}`), { uid: me.uid, name: m.name, at: m.at, unsent: true });
// ---- Direct messages ----
// dm/{a_b}/{msgId} = { uid, name, text, at }        a_b = both account ids, sorted, so each pair has one room
// inbox/{uid}/{otherUid} = { name, text, at, from, unread }  one row per conversation, newest message only
export const dmRoom = other => `dm_${[me.uid, other].sort().join('_')}`;
export function sendDM(other, otherName, text) {
  const key = dmRoom(other).slice(3), at = serverTimestamp();
  return update(ref(db), {
    [`dm/${key}/${push(ref(db, `dm/${key}`)).key}`]: { uid: me.uid, name: me.name, text, at },
    [`inbox/${me.uid}/${other}`]: { name: otherName, text, at, from: me.uid, unread: false },
    [`inbox/${other}/${me.uid}`]: { name: me.name, text, at, from: me.uid, unread: true },
  });
}
// If the unsent message is the newest in the conversation, the inbox previews say so too.
export async function unsendDM(other, m) {
  await unsendChat(dmRoom(other), m);
  const row = (await get(ref(db, `inbox/${me.uid}/${other}`))).val();
  if (!row || row.from !== me.uid || row.at !== m.at) return;
  const at = serverTimestamp(), text = '';
  await update(ref(db), {
    [`inbox/${me.uid}/${other}`]: { ...row, text, unsent: true },
    [`inbox/${other}/${me.uid}`]: { name: me.name, text, at, from: me.uid, unread: false, unsent: true },
  });
}
export const markDMRead = other => set(ref(db, `inbox/${me.uid}/${other}/unread`), false);

export const sendChat = (room, text) => set(push(ref(db, chatPath(room))), { uid: me.uid, name: me.name, text, at: serverTimestamp() });

// ---- Customization ----

export const saveLook = look => set(ref(db, `users/${me.uid}/look`), look);
export const saveCustom = custom => update(ref(db, `users/${me.uid}/custom`), custom);
export const savePrefs = prefs => set(ref(db, `users/${me.uid}/prefs`), prefs);
export const savePhoto = (d, v) => set(ref(db, `photos/${me.uid}`), { d, v });
export const removePhoto = () => remove(ref(db, `photos/${me.uid}`));
export const saveBanner = (d, v) => set(ref(db, `banners/${me.uid}`), { d, v });
export const removeBanner = () => remove(ref(db, `banners/${me.uid}`));

// Bot record: users/{uid}/bots/{botId} = { w, l, d }. Resolves true on the first win against that bot.
export async function recordBot(botId, r) {
  let first = false;
  await runTransaction(ref(db, `users/${me.uid}/bots/${botId}`), b => {
    b = b || { w: 0, l: 0, d: 0 };
    first = r === 'w' && !b.w;
    b[r] = (b[r] || 0) + 1;
    b.at = Date.now();
    return b;
  });
  return first;
}

// ---- Daily puzzle ----
// Counts today's puzzle toward your streak and adds you to the "Solved today" list.
export async function savePuzzle(key, clean) {
  await runTransaction(ref(db, `users/${me.uid}/puzzle`), p => afterSolve(p, key, clean));
  await set(ref(db, `puzzleSolves/${key}/${me.uid}`), { name: me.name, at: serverTimestamp(), clean: !!clean });
}

// Puzzle practice rating: users/{uid}/ptrain = { rating, played, solved }. Rush: rush/{uid} = { name, score, at }, your best only.
export const saveLearn = id => set(ref(db, `users/${me.uid}/learn/${id}`), true); // finished Learn lessons
export const savePuzzleTraining = t => set(ref(db, `users/${me.uid}/ptrain`), t);
export const saveRush = score => set(ref(db, `rush/${me.uid}`), { name: me.name, score, at: serverTimestamp() });

// ---- Spectators: watchers/{gid}/{uid} while someone who isn't playing has the game open ----
export function joinWatchers(gid) {
  const r = ref(db, `watchers/${gid}/${me.uid}`);
  onDisconnect(r).remove();
  set(r, { name: me.name, at: serverTimestamp() }).catch(() => {});
  return () => { onDisconnect(r).cancel(); remove(r).catch(() => {}); };
}

// ---- Boss ideas: players suggest a new boss and heart the ones they like ----
export const suggestBoss = ({ boss, pic, elo, notes }) => set(push(ref(db, 'bossIdeas')), {
  uid: me.uid, name: me.name, boss, at: serverTimestamp(), ...(pic ? { pic } : {}), ...(elo ? { elo } : {}), ...(notes ? { notes } : {}),
});
export const heartBoss = (id, on) => set(ref(db, `bossIdeas/${id}/hearts/${me.uid}`), on || null);
export const deleteBossIdea = id => remove(ref(db, `bossIdeas/${id}`));
export const setBotHidden = (id, on) => set(ref(db, `hiddenBots/${id}`), on || null); // admins only
// The banner on the play page. Admins only; empty text takes it down.
export const setAnnouncement = text => set(ref(db, 'announcement'), text ? { text, by: me.uid, at: serverTimestamp() } : null);

// ---- Creating and joining games ----

function seat(color, uid, name, profile, cat) {
  const k = color === 'w' ? 'w' : 'b';
  return {
    [color === 'w' ? 'white' : 'black']: uid,
    [`${k}Name`]: name,
    [`${k}Rating`]: profile?.ratings?.[cat] ?? START_RATING,
    [`${k}Games`]: profile?.games?.[cat] ?? 0,
  };
}

// A practice match changes no rating, wins or streak; unrated also keeps it out of the weekly lists.
const practiceFields = on => (on ? { practice: true, unrated: true } : {});

function newGameBase(tcId, practice = false) {
  const t = tc(tcId);
  return {
    tc: tcId, cat: category(t), moves: '', clock: { w: baseMs(t), b: baseMs(t) },
    createdAt: serverTimestamp(), creator: me.uid, ...practiceFields(practice),
  };
}

async function linkPlayers(gid, g) {
  const now = serverNow();
  await update(ref(db), {
    [`userGames/${g.white}/${gid}`]: { opp: g.black, oppName: g.bName, color: 'w', tc: g.tc, active: true, at: now },
    [`userGames/${g.black}/${gid}`]: { opp: g.white, oppName: g.wName, color: 'b', tc: g.tc, active: true, at: now },
  });
}

// An open seat anyone with the link (or only `invited`) can take.
export async function createOpenGame(tcId, colorPref, invited = null, practice = false) {
  const color = colorPref === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : colorPref;
  const cat = category(tc(tcId));
  const gRef = push(ref(db, 'games'));
  await set(gRef, {
    ...newGameBase(tcId, practice), status: 'open', invited, creatorColor: color,
    ...seat(color, me.uid, me.name, me.profile, cat),
  });
  return gRef.key;
}

export async function joinGame(gid) {
  const res = await runTransaction(ref(db, `games/${gid}`), g => {
    if (!g) return g;
    if (g.status !== 'open' || g.creator === me.uid || (g.invited && g.invited !== me.uid)) return;
    const mine = g.creatorColor === 'w' ? 'b' : 'w';
    Object.assign(g, seat(mine, me.uid, me.name, me.profile, g.cat));
    g.status = 'active';
    g.startedAt = g.lastMoveAt = serverNow();
    return g;
  });
  if (res.committed) await linkPlayers(gid, res.snapshot.val());
  return res.committed;
}

async function createActiveGame(tcId, opp, oppUid, myColor, practice) {
  const cat = category(tc(tcId));
  const gRef = push(ref(db, 'games'));
  const now = serverNow();
  const g = {
    ...newGameBase(tcId, practice), status: 'active', creatorColor: myColor, startedAt: now, lastMoveAt: now,
    ...seat(myColor, me.uid, me.name, me.profile, cat),
    ...seat(myColor === 'w' ? 'b' : 'w', oppUid, opp.name, opp.profile || { ratings: { [cat]: opp.rating }, games: { [cat]: opp.games } }, cat),
  };
  await set(gRef, g);
  await linkPlayers(gRef.key, g);
  return gRef.key;
}

export const cancelOpenGame = gid => runTransaction(ref(db, `games/${gid}/status`), s => (s === 'open' ? 'cancelled' : undefined));

// ---- Matchmaking ----

const STALE = 3 * 60000;

// Pairs with the closest-rated waiting player, or joins the queue. Calls onGame(gid) when matched.
// Practice matches wait in their own queue, so only players who also want practice meet.
export async function seek(tcId, onGame, practice = false) {
  const cat = category(tc(tcId));
  const myRating = me.profile?.ratings?.[cat] ?? START_RATING;
  const qKey = practice ? `${tcId}p` : tcId;
  const qRef = ref(db, `queue/${qKey}`);
  const pRef = ref(db, `pairings/${me.uid}`);
  await remove(pRef); // before queueing, so a match made meanwhile is never wiped
  let opp = null;
  const res = await runTransaction(qRef, q => {
    q = q || {};
    opp = null;
    const now = serverNow();
    let best = Infinity;
    for (const [uid, e] of Object.entries(q)) {
      if (uid === me.uid) continue;
      if (now - e.at > STALE) { delete q[uid]; continue; }
      const d = Math.abs(e.rating - myRating);
      if (d < best) { best = d; opp = { uid, ...e }; }
    }
    if (opp) delete q[opp.uid];
    else q[me.uid] = { name: me.name, rating: myRating, games: me.profile?.games?.[cat] ?? 0, at: now };
    return q;
  });
  if (!res.committed) throw new Error('Could not reach the matchmaking queue.');
  if (opp) {
    const gid = await createActiveGame(tcId, opp, opp.uid, Math.random() < 0.5 ? 'w' : 'b', practice);
    await set(ref(db, `pairings/${opp.uid}`), gid);
    onGame(gid);
    return () => {};
  }
  const mine = ref(db, `queue/${qKey}/${me.uid}`);
  onDisconnect(mine).remove();
  // Refresh our timestamp so we never look stale while still waiting.
  const keepAlive = setInterval(() => update(mine, { at: serverNow() }), 60000);
  const unsub = onValue(pRef, s => {
    if (!s.val()) return;
    stop();
    remove(pRef);
    onGame(s.val());
  });
  const stop = () => { unsub(); clearInterval(keepAlive); remove(mine); onDisconnect(mine).cancel(); };
  return stop;
}

// ---- Direct challenges ----

export async function challenge(toUid, tcId, colorPref, practice = false) {
  const gid = await createOpenGame(tcId, colorPref, toUid, practice);
  await set(ref(db, `challenges/${toUid}/${me.uid}`), {
    gid, name: me.name, tc: tcId, rating: me.profile?.ratings?.[category(tc(tcId))] ?? START_RATING, at: serverTimestamp(), ...(practice ? { practice: true } : {}),
  });
  return gid;
}

export const clearChallenge = (fromUid, toUid = me.uid) => remove(ref(db, `challenges/${toUid}/${fromUid}`));

export async function declineChallenge(fromUid, gid) {
  await runTransaction(ref(db, `games/${gid}/status`), s => (s === 'open' ? 'declined' : undefined));
  await clearChallenge(fromUid);
}

// ---- In-game actions (all transactions, so both players can't both win a race) ----

const gameTx = (gid, fn) => runTransaction(ref(db, `games/${gid}`), g => (g ? fn(g) : g));

export function sendMove(gid, ply, uci, nextClock, outcome) {
  return gameTx(gid, g => {
    if (g.status !== 'active' || plyCount(g.moves) !== ply) return;
    const now = serverNow();
    const turn = ply % 2 ? 'b' : 'w';
    if (ply >= 2 && clocks(g, now)[turn] <= 0) return; // flagged before the move landed; the clock loop ends it
    g.clock = nextClock(g, now);
    g.moves = g.moves ? `${g.moves} ${uci}` : uci;
    g.lastMoveAt = now;
    g.drawOffer = null;
    if (outcome) Object.assign(g, { status: 'over', endedAt: now, ...outcome });
    return g;
  });
}

export function endGame(gid, decide) {
  return gameTx(gid, g => {
    if (g.status !== 'active') return;
    const out = decide(g, serverNow());
    if (!out) return;
    return Object.assign(g, { status: 'over', endedAt: serverNow(), drawOffer: null }, out);
  });
}

export const offerDraw = gid => set(ref(db, `games/${gid}/drawOffer`), me.uid);
export const clearDraw = gid => set(ref(db, `games/${gid}/drawOffer`), null);

// Both players press Rematch -> the second one creates the next game with colors swapped.
export async function rematch(gid, g) {
  const nextKey = push(ref(db, 'games')).key;
  let creating = false;
  await runTransaction(ref(db, `games/${gid}/rematch`), r => {
    r = r || {};
    r.offers = { ...(r.offers || {}), [me.uid]: true };
    creating = false;
    if (!r.next && r.offers[g.white] && r.offers[g.black]) { r.next = nextKey; creating = true; }
    return r;
  });
  const oppUid = g.white === me.uid ? g.black : g.white;
  if (!creating) {
    // First to ask: also pop the offer up for the opponent wherever they are on the site.
    const r = await getOnce(`games/${gid}/rematch`);
    if (!r?.next) {
      await set(ref(db, `challenges/${oppUid}/${me.uid}`), {
        rematchOf: gid, name: me.name, tc: g.tc, rating: me.profile?.ratings?.[g.cat] ?? START_RATING, at: serverTimestamp(), ...(g.practice ? { practice: true } : {}),
      }).catch(() => {});
    }
    return r?.next || null;
  }
  clearChallenge(oppUid).catch(() => {});
  const myColor = g.white === me.uid ? 'b' : 'w';
  const oppProfile = await getOnce(`users/${oppUid}`);
  const cat = g.cat;
  const now = serverNow();
  const ng = {
    ...newGameBase(g.tc, !!g.practice), status: 'active', creatorColor: myColor, startedAt: now, lastMoveAt: now,
    ...seat(myColor, me.uid, me.name, me.profile, cat),
    ...seat(myColor === 'w' ? 'b' : 'w', oppUid, oppProfile?.name || 'Opponent', oppProfile, cat),
    ...(g.start960 == null ? {} : { start960: random960(), unrated: true }),
  };
  await set(ref(db, `games/${nextKey}`), ng);
  await linkPlayers(nextKey, ng);
  // Tell the player who asked first, so they're taken to the new game even if they left the old one.
  await set(ref(db, `challenges/${oppUid}/${me.uid}`), { started: nextKey, name: me.name, at: serverTimestamp() }).catch(() => {});
  return nextKey;
}

// ---- Lobbies for Chess960 and 4-player chess ----
// lobbies/{lid} = { mode: '960'|'four', tc, host, hostName, status: 'open'|'started'|'closed', createdAt, players: { uid: { name, at } }, gid }
// lobbyInvites/{uid}/{lid} = { from, name, mode, tc, at }   pops up for the invited player, like a challenge
export const LOBBY_SIZE = { 960: 2, four: 4 };

export async function createLobby(mode, tcId) {
  const lRef = push(ref(db, 'lobbies'));
  await set(lRef, { mode, tc: tcId, host: me.uid, hostName: me.name, status: 'open', createdAt: serverTimestamp(), players: { [me.uid]: { name: me.name, at: serverTimestamp() } } });
  return lRef.key;
}
export const joinLobby = lid => set(ref(db, `lobbies/${lid}/players/${me.uid}`), { name: me.name, at: serverTimestamp() });
export const leaveLobby = (lid, uid = me.uid) => remove(ref(db, `lobbies/${lid}/players/${uid}`));
export const setLobbyTc = (lid, tcId) => set(ref(db, `lobbies/${lid}/tc`), tcId);
export const closeLobby = lid => set(ref(db, `lobbies/${lid}/status`), 'closed');
export const inviteToLobby = (lid, l, uid) => set(ref(db, `lobbyInvites/${uid}/${lid}`), { from: me.uid, name: me.name, mode: l.mode, tc: l.tc, at: serverTimestamp() });
export const clearLobbyInvite = lid => remove(ref(db, `lobbyInvites/${me.uid}/${lid}`));

// The host starts the game with the first players who joined, in random seats; empty 4-player seats get bots.
export async function startLobby(lid) {
  const l = await getOnce(`lobbies/${lid}`);
  if (!l || l.host !== me.uid || l.status !== 'open') return null;
  const players = Object.entries(l.players || {}).sort((a, b) => (a[1].at || 0) - (b[1].at || 0)).slice(0, LOBBY_SIZE[l.mode])
    .map(([uid, p]) => ({ uid, name: p.name, r: Math.random() })).sort((a, b) => a.r - b.r);
  const t = tc(l.tc), now = serverNow();
  let gid;
  if (l.mode === '960') {
    if (players.length < 2) return null;
    const cat = category(t);
    const [wp, bp] = await Promise.all(players.map(p => getOnce(`users/${p.uid}`)));
    gid = push(ref(db, 'games')).key;
    const g = {
      ...newGameBase(l.tc), status: 'active', creatorColor: players[0].uid === me.uid ? 'w' : 'b', startedAt: now, lastMoveAt: now,
      start960: random960(), unrated: true, lobby: lid,
      ...seat('w', players[0].uid, players[0].name, wp, cat), ...seat('b', players[1].uid, players[1].name, bp, cat),
    };
    await set(ref(db, `games/${gid}`), g);
    await linkPlayers(gid, g);
  } else {
    if (players.length < 2) return null;
    gid = push(ref(db, 'games4')).key;
    const seats = Object.fromEntries(SEATS.map((s, i) => [s, players[i] ? { uid: players[i].uid, name: players[i].name } : { bot: true, name: `${SEAT_NAMES[s]} bot` }]));
    await set(ref(db, `games4/${gid}`), {
      tc: l.tc, status: 'active', host: me.uid, seats, moves: '', clock: Object.fromEntries(SEATS.map(s => [s, baseMs(t)])),
      startedAt: now, lastMoveAt: now, createdAt: serverTimestamp(), lobby: lid,
    });
    // Each player's list of games (userGames), marked four so the home page and archive open it in the 4-player screen.
    await update(ref(db), Object.fromEntries(SEATS.filter(s => seats[s].uid).map(s => [`userGames/${seats[s].uid}/${gid}`,
      { four: true, color: s, oppName: othersLabel(seats, seats[s].uid), tc: l.tc, active: true, at: now }])));
  }
  await update(ref(db, `lobbies/${lid}`), { status: 'started', gid });
  return gid;
}

// ---- 4-player games: games4/{gid}, see ./four.js. Moves, resigns and timeouts are all tokens checked by applyToken ----
export const sendMove4 = (gid, token, ply) => runTransaction(ref(db, `games4/${gid}`), g => (g ? applyToken(g, token, serverNow(), me.uid, tc(g.tc).inc, ply) ?? undefined : g));

// Records how a finished 4-player game went in your list of games: first place alone is a win, shared first a draw.
export async function finishFour(gid, g) {
  const seat = SEATS.find(s => g.seats?.[s]?.uid === me.uid);
  if (!seat || g.status !== 'over') return;
  const place = places(replay(g.moves))[seat];
  const result = place > 1 ? 'loss' : g.winner ? 'win' : 'draw';
  await update(ref(db, `userGames/${me.uid}/${gid}`), {
    four: true, color: seat, oppName: othersLabel(g.seats, me.uid), tc: g.tc, active: false, result, place, endedAt: g.endedAt, at: g.startedAt,
  });
}

// ---- Results: each player records their own result (security rules only let you write your own profile) ----

export async function applyResult(gid, g) {
  if (!me.uid || g.status !== 'over' || (g.white !== me.uid && g.black !== me.uid)) return null;
  const color = g.white === me.uid ? 'w' : 'b';
  const oppUid = color === 'w' ? g.black : g.white;
  const oppName = color === 'w' ? g.bName : g.wName;
  const entryRef = ref(db, `userGames/${me.uid}/${gid}`);
  if (g.reason === 'abort') {
    await update(entryRef, { active: false, result: 'aborted', endedAt: g.endedAt });
    return null;
  }
  const score = g.result === '1/2-1/2' ? 0.5 : (g.result === '1-0') === (color === 'w') ? 1 : 0;
  const mine = g[`${color}Rating`], theirs = g[color === 'w' ? 'bRating' : 'wRating'];
  const delta = g.unrated ? 0 : newRating(mine, theirs, score, g[`${color}Games`] || 0) - mine;
  // Already counted? applied/{uid}/{gid} can be added but never removed; users/{uid}/applied is the older list.
  const u = await getOnce(`users/${me.uid}`);
  const counted = async () => {
    const e = await getOnce(`userGames/${me.uid}/${gid}`);
    return e?.delta != null ? { delta: e.delta, rating: e.rating } : null;
  };
  if (!u || u.applied?.[gid] || (await getOnce(`applied/${me.uid}/${gid}`))) return counted();
  const s = { wins: 0, losses: 0, draws: 0, played: 0, streak: 0, bestStreak: 0, ...u.stats };
  s.played++;
  if (score === 1) { s.wins++; s.streak++; s.bestStreak = Math.max(s.bestStreak, s.streak); }
  else if (score === 0) { s.losses++; s.streak = 0; } else { s.draws++; s.streak = 0; }
  let rating = u.ratings?.[g.cat] ?? START_RATING;
  // One write for everything, so the security rules can check the rating change against this game.
  const p = `users/${me.uid}`;
  const upd = { [`applied/${me.uid}/${gid}`]: true, [`${p}/lastGame`]: gid, ...(g.practice ? {} : { [`${p}/stats`]: s }) };
  if (!g.unrated) {
    rating = Math.max(100, rating + delta);
    upd[`${p}/ratings/${g.cat}`] = rating;
    upd[`${p}/games/${g.cat}`] = (u.games?.[g.cat] || 0) + 1;
  }
  try { await update(ref(db), upd); } catch (e) { console.error(gid, e); return counted(); } // e.g. another tab counted it first
  const result = score === 1 ? 'win' : score === 0 ? 'loss' : 'draw';
  await update(entryRef, {
    active: false, result, reason: g.reason, delta, rating, endedAt: g.endedAt, opp: oppUid, oppName, color, tc: g.tc,
  });
  await runTransaction(ref(db, `h2h/${me.uid}/${oppUid}`), h => {
    h = h || { w: 0, l: 0, d: 0 };
    h.name = oppName;
    h[result[0]]++;
    h.last = { result, reason: g.reason, at: g.endedAt, gid };
    return h;
  });
  return { delta, rating };
}

// Games that ended while this player was away (e.g. flagged after closing the tab).
async function settlePending() {
  const list = (await getOnce(`userGames/${me.uid}`)) || {};
  for (const [gid, e] of Object.entries(list)) {
    if (!e.active) continue;
    try {
      if (e.four) {
        const g4 = await getOnce(`games4/${gid}`);
        if (!g4) await update(ref(db, `userGames/${me.uid}/${gid}`), { active: false, result: 'aborted' });
        else if (g4.status === 'over') await finishFour(gid, g4);
        continue;
      }
      let g = await getOnce(`games/${gid}`);
      if (!g || g.status === 'declined' || g.status === 'cancelled') { await update(ref(db, `userGames/${me.uid}/${gid}`), { active: false, result: 'aborted' }); continue; }
      if (g.status === 'active') {
        const res = await claimIfOver(gid, g);
        if (res?.committed) g = res.snapshot.val();
      }
      if (g?.status === 'over') await applyResult(gid, g);
    } catch (err) { console.error(gid, err); } // one refused game shouldn't stop the rest
  }
}

// Called from anywhere that sees an active game: ends it on time / first-move abort.
export function claimIfOver(gid, g) {
  const now = serverNow();
  const t = tc(g.tc);
  const ply = plyCount(g.moves);
  if (ply < 2 && !t.days && now - (g.lastMoveAt || g.startedAt) > 30000) {
    return endGame(gid, x => (plyCount(x.moves) < 2 ? { result: '*', reason: 'abort' } : null));
  }
  if (ply < 2) return;
  const turn = ply % 2 ? 'b' : 'w';
  if (clocks(g, now)[turn] > 0) return;
  return endGame(gid, (x, n) => {
    const p = plyCount(x.moves);
    const side = p % 2 ? 'b' : 'w';
    if (clocks(x, n)[side] > 0) return null;
    return timeoutOutcome(x, side);
  });
}

// Defined here so the game screen and the background settle share one rule.
let canMateFn = null;
export const setCanMate = fn => { canMateFn = fn; };
function timeoutOutcome(g, flagged) {
  const winner = flagged === 'w' ? 'b' : 'w';
  if (canMateFn && !canMateFn(g.moves, winner, g.start960)) return { result: '1/2-1/2', reason: 'timeoutvsinsufficient' };
  return { result: winner === 'w' ? '1-0' : '0-1', reason: 'timeout' };
}
export { timeoutOutcome };

// ---- Friends ----
// friends/{uid}/{friendUid} = { name, at }   accepted friends, written on both sides
// friendReqs/{toUid}/{fromUid} = { name, at } requests waiting for an answer
// friendSent/{uid}/{toUid} = { name, at }    requests you sent (so you can see and cancel them)

// Finds a player by username, ignoring capital letters. Returns { uid, name } or null.
// Retired accounts are skipped unless all is set (admins, and checking if a name is taken).
export async function findUser(name, { all = false } = {}) {
  name = name.trim().replace(/^@/, '');
  if (!/^[A-Za-z0-9_]{3,16}$/.test(name)) return null;
  for (const [field, value] of [['lname', name.toLowerCase()], ['name', name]]) {
    const s = await get(query(ref(db, 'users'), orderByChild(field), equalTo(value)));
    let hit = null;
    s.forEach(c => { if (all || !retired.has(c.key)) hit ||= { uid: c.key, name: c.val().name }; });
    if (hit) return hit;
  }
  return null;
}

// Sends a friend request (or accepts theirs if they already asked you). Returns a message for the user.
export async function addFriend(name) {
  const u = await findUser(name);
  if (!u) return { ok: false, msg: `No player called "${name.trim()}". Check the spelling.` };
  if (u.uid === me.uid) return { ok: false, msg: 'That’s you!' };
  if (await getOnce(`friends/${me.uid}/${u.uid}`)) return { ok: false, msg: `${u.name} is already your friend.` };
  if (await getOnce(`friendReqs/${me.uid}/${u.uid}`)) { await acceptFriend(u.uid, u.name); return { ok: true, msg: `You and ${u.name} are now friends!` }; }
  await update(ref(db), {
    [`friendReqs/${u.uid}/${me.uid}`]: { name: me.name, at: serverTimestamp() },
    [`friendSent/${me.uid}/${u.uid}`]: { name: u.name, at: serverTimestamp() },
  });
  return { ok: true, msg: `Friend request sent to ${u.name}.` };
}

export const acceptFriend = (uid, name) => update(ref(db), {
  [`friends/${me.uid}/${uid}`]: { name, at: serverTimestamp() },
  [`friends/${uid}/${me.uid}`]: { name: me.name, at: serverTimestamp() },
  [`friendReqs/${me.uid}/${uid}`]: null,
  [`friendSent/${uid}/${me.uid}`]: null,
});
export const declineFriend = uid => update(ref(db), { [`friendReqs/${me.uid}/${uid}`]: null, [`friendSent/${uid}/${me.uid}`]: null });
export const cancelFriendRequest = uid => update(ref(db), { [`friendReqs/${uid}/${me.uid}`]: null, [`friendSent/${me.uid}/${uid}`]: null });
export const removeFriend = uid => update(ref(db), { [`friends/${me.uid}/${uid}`]: null, [`friends/${uid}/${me.uid}`]: null });

// ---- Account ----
// Changes your username. Your old games keep the name you had then.
export async function renameUser(newName) {
  newName = newName.trim();
  if (!/^[A-Za-z0-9_]{3,16}$/.test(newName)) return 'Usernames are 3 to 16 letters, numbers or underscores.';
  const old = me.name, lnew = newName.toLowerCase(), lold = old.toLowerCase();
  if (newName === old) return 'That’s already your username.';
  const last = me.profile?.nameChangedAt || 0;
  if (lnew !== lold && serverNow() - last < 3 * 86400000) {
    const days = Math.ceil((last + 3 * 86400000 - serverNow()) / 86400000);
    return `You can change your username again in ${days} ${days === 1 ? 'day' : 'days'}.`;
  }
  if (lnew !== lold) {
    const [owner, entry] = await Promise.all([findUser(newName, { all: true }), getOnce(`logins/${lnew}`)]);
    if ((owner && owner.uid !== me.uid) || (entry && entry.uid !== me.uid)) return 'That username is taken. Try another.';
  }
  const updates = {
    [`users/${me.uid}/name`]: newName,
    [`users/${me.uid}/lname`]: lnew,
    [`status/${me.uid}/name`]: newName,
  };
  if (lnew !== lold) {
    updates[`logins/${lnew}`] = { uid: me.uid, login: loginName() };
    updates[`users/${me.uid}/nameChangedAt`] = serverTimestamp();
    const oldEntry = await getOnce(`logins/${lold}`);
    if (oldEntry?.uid === me.uid) updates[`logins/${lold}`] = null;
  }
  const friends = await getOnce(`friends/${me.uid}`).catch(() => null);
  for (const f of Object.keys(friends || {})) updates[`friends/${f}/${me.uid}/name`] = newName;
  await update(ref(db), updates);
  if (auth.currentUser) await updateProfile(auth.currentUser, { displayName: newName }).catch(() => {});
  me.name = newName;
  setPresence();
  return null;
}

// Retires your own account (after a password check in Customize). Only an admin can bring it back.
export async function retireMe() {
  await set(ref(db, `retired/${me.uid}`), { name: me.name, by: me.name, at: serverTimestamp() });
  await remove(ref(db, `status/${me.uid}`)).catch(() => {});
}

// ---- Admin: accounts ----
export const adminRetire = (uid, name) => set(ref(db, `retired/${uid}`), { name, by: me.name, at: serverTimestamp() });
export const adminUnretire = uid => remove(ref(db, `retired/${uid}`));
export const adminResetNameWait = uid => set(ref(db, `users/${uid}/nameChangedAt`), null);

// Renames any player. They sign in with the new name; the old one is freed. Old games keep the old name.
export async function adminRename(uid, newName) {
  newName = newName.trim();
  if (!/^[A-Za-z0-9_]{3,16}$/.test(newName)) return 'Usernames are 3 to 16 letters, numbers or underscores.';
  const old = await getOnce(`users/${uid}/name`);
  if (!old) return 'Player not found.';
  if (newName === old) return 'That’s already their username.';
  const lnew = newName.toLowerCase(), lold = old.toLowerCase();
  const updates = { [`users/${uid}/name`]: newName, [`users/${uid}/lname`]: lnew };
  if (lnew !== lold) {
    const [owner, entry, oldEntry] = await Promise.all([findUser(newName, { all: true }), getOnce(`logins/${lnew}`), getOnce(`logins/${lold}`)]);
    if ((owner && owner.uid !== uid) || (entry && entry.uid !== uid)) return 'That username is taken. Try another.';
    // An account that was never renamed has no logins entry: its sign-in name is its first username.
    updates[`logins/${lnew}`] = { uid, login: oldEntry?.uid === uid ? oldEntry.login : lold };
    if (oldEntry?.uid === uid) updates[`logins/${lold}`] = null;
  }
  const friends = await getOnce(`friends/${uid}`).catch(() => null);
  for (const f of Object.keys(friends || {})) updates[`friends/${f}/${uid}/name`] = newName;
  if (retired.has(uid)) updates[`retired/${uid}/name`] = newName;
  await update(ref(db), updates);
  return null;
}

// ---- Bug and idea reports ----
export async function sendReport({ type, text, page, shot }) {
  const rRef = push(ref(db, 'reports'));
  await set(rRef, {
    uid: me.uid, name: me.name, type, text, page: page || '', ua: navigator.userAgent.slice(0, 200),
    at: serverTimestamp(), status: 'new', ...(shot ? { shot } : {}),
  });
  return rRef.key;
}

// ---- Admin (rules only let accounts listed under admins/ do these) ----
export const setReportStatus = (id, status) => set(ref(db, `reports/${id}/status`), status);
export const deleteReport = id => remove(ref(db, `reports/${id}`));
export const banUser = (uid, name, reason) => set(ref(db, `bans/${uid}`), { name, reason: reason || '', by: me.name, at: serverTimestamp() });
export const unbanUser = uid => remove(ref(db, `bans/${uid}`));
export const adminRemovePhoto = uid => remove(ref(db, `photos/${uid}`));
export const adminRemoveBanner = async uid => {
  await remove(ref(db, `banners/${uid}`));
  await update(ref(db, `users/${uid}/custom`), { banner: 'meadow', bv: null });
};
// ---- Custom titles and frames (admins). kind 'titles': defined at titles/{id}, given at titleGrants/{uid}/{id}, worn as
// look.t. kind 'frames': customFrames/{id}, frameGrants/{uid}/{id}, look.f. A definition is { name, color, fx, colors?, by, at }.
const CUSTOM = { titles: ['titles', 'titleGrants', 't'], frames: ['customFrames', 'frameGrants', 'f'] };
export const adminCreateCustom = (kind, d) => set(push(ref(db, CUSTOM[kind][0])), { ...d, by: me.name, at: serverTimestamp() });
export const adminDeleteCustom = (kind, id) => remove(ref(db, `${CUSTOM[kind][0]}/${id}`));
export const adminGiveCustom = (kind, uid, id) => set(ref(db, `${CUSTOM[kind][1]}/${uid}/${id}`), true);
// Taking one back also takes it off the player if they're wearing it.
export async function adminTakeCustom(kind, uid, id) {
  const [, grants, key] = CUSTOM[kind];
  await remove(ref(db, `${grants}/${uid}/${id}`));
  if ((await getOnce(`users/${uid}/look/${key}`)) === id) await remove(ref(db, `users/${uid}/look/${key}`));
}
export const adminClearBio = uid => set(ref(db, `users/${uid}/custom/bio`), '');
export const adminCancelTournament = tid => set(ref(db, `tournaments/${tid}/status`), 'cancelled');
export const adminDeleteTournament = tid => remove(ref(db, `tournaments/${tid}`));

// Deletes a game everywhere and takes back what it did to both players' ratings and results.
// (A win streak can't be rebuilt, so streaks stay as they are.)
export async function adminDeleteGame(gid) {
  const g = await getOnce(`games/${gid}`);
  for (const uid of [g?.white, g?.black].filter(Boolean)) {
    const e = await getOnce(`userGames/${uid}/${gid}`);
    if (e?.result && e.result !== 'aborted') {
      const key = { win: 'wins', loss: 'losses', draw: 'draws' }[e.result];
      await runTransaction(ref(db, `users/${uid}`), u => {
        if (!u) return u;
        if (u.applied?.[gid]) delete u.applied[gid];
        if (!g.unrated && e.delta && u.ratings?.[g.cat] != null) u.ratings[g.cat] = Math.max(100, u.ratings[g.cat] - e.delta);
        if (!g.unrated && u.games?.[g.cat]) u.games[g.cat]--;
        if (u.stats && !g.practice) { u.stats.played = Math.max(0, (u.stats.played || 0) - 1); u.stats[key] = Math.max(0, (u.stats[key] || 0) - 1); }
        return u;
      });
      if (e.opp) {
        await runTransaction(ref(db, `h2h/${uid}/${e.opp}`), h => {
          if (!h) return h;
          h[e.result[0]] = Math.max(0, (h[e.result[0]] || 0) - 1);
          if (h.last?.gid === gid) delete h.last;
          return h.w || h.l || h.d ? h : null;
        });
      }
    }
  }
  const gone = { [`games/${gid}`]: null };
  for (const uid of [g?.white, g?.black].filter(Boolean)) gone[`userGames/${uid}/${gid}`] = null;
  await update(ref(db), gone);
}

// ---- Tournaments ----
// The whole tournament lives at tournaments/{tid}; every change is a transaction run through ./tourney.js,
// so whichever player's browser notices a finished game can advance the bracket.

const entry = t => ({ name: me.name, rating: me.profile?.ratings?.[category(tc(t.tc))] ?? START_RATING, at: serverNow() });

export async function createTournament(opts) {
  const tRef = push(ref(db, 'tournaments'));
  const t = { ...opts, host: me.uid, hostName: me.name, createdAt: serverTimestamp(), status: 'open', code: Math.random().toString(36).slice(2, 8) };
  if (opts.hostPlays) t.players = { [me.uid]: entry(opts) };
  delete t.hostPlays;
  await set(tRef, t);
  if (opts.hostPlays) await set(ref(db, `users/${me.uid}/tourneys/${tRef.key}`), true);
  return tRef.key;
}

const statusOf = t => Object.fromEntries(Object.entries(t.matches || {}).map(([k, m]) => [k, m.status]));

// Runs fn on the tournament; afterwards tells players whose match just became ready.
async function tourneyTx(tid, fn) {
  let before = {};
  const res = await runTransaction(ref(db, `tournaments/${tid}`), t => {
    if (!t) return t;
    before = statusOf(t);
    return fn(t) ? t : undefined;
  });
  if (res.committed && res.snapshot.exists()) {
    const t = res.snapshot.val();
    const updates = {};
    for (const [mid, m] of Object.entries(t.matches || {})) {
      if (m.status === 'ready' && before[mid] !== 'ready' && m.a && m.b) {
        for (const u of [m.a, m.b]) updates[`tnotify/${u}/${tid}`] = { mid, name: t.name, at: serverNow() };
      }
    }
    if (Object.keys(updates).length) update(ref(db), updates).catch(() => {});
  }
  return res;
}

export async function joinTournament(tid, code) {
  let why = null;
  const res = await tourneyTx(tid, t => {
    why = null;
    if (t.status !== 'open') { why = 'This tournament has already started.'; return false; }
    if (t.players?.[me.uid]) return false;
    if (t.private && t.code !== code && t.host !== me.uid) { why = 'This tournament is invite-only. Ask the host for the link.'; return false; }
    if (Object.keys(t.players || {}).length >= t.max) { why = 'This tournament is full.'; return false; }
    const r = entry(t).rating;
    if ((t.minRating && r < t.minRating) || (t.maxRating && r > t.maxRating)) { why = `Your rating (${r}) is outside this tournament’s range.`; return false; }
    t.players = { ...(t.players || {}), [me.uid]: entry(t) };
    return true;
  });
  if (res.committed) await set(ref(db, `users/${me.uid}/tourneys/${tid}`), true);
  return why;
}

export async function leaveTournament(tid, uid = me.uid) {
  await tourneyTx(tid, t => {
    if (t.status !== 'open' || !t.players?.[uid] || (uid !== me.uid && t.host !== me.uid)) return false;
    delete t.players[uid];
    return true;
  });
  if (uid === me.uid) await remove(ref(db, `users/${me.uid}/tourneys/${tid}`));
}

export const startTournament = tid => tourneyTx(tid, t => {
  const n = Object.keys(t.players || {}).length;
  if (t.status !== 'open' || n < 2) return false;
  if (t.host !== me.uid && !(t.startAt && serverNow() >= t.startAt)) return false;
  T.start(t, serverNow());
  return true;
});

export const cancelTournament = tid => tourneyTx(tid, t => {
  if (t.host !== me.uid || t.status === 'done') return false;
  t.status = 'cancelled';
  return true;
});

export const updateTournament = (tid, changes) => tourneyTx(tid, t => {
  if (t.host !== me.uid || t.status !== 'open') return false;
  Object.assign(t, changes);
  return true;
});

export const setReady = (tid, mid, on = true) => set(ref(db, `tournaments/${tid}/matches/${mid}/ready/${me.uid}`), on || null);

// Once both players are ready, the first browser to get here creates the game.
export async function launchMatchGame(tid, mid) {
  const key = push(ref(db, 'games')).key;
  const res = await runTransaction(ref(db, `tournaments/${tid}/matches/${mid}`), m => {
    if (!m) return m;
    if (m.gid || m.status !== 'ready' || !m.a || !m.b || !m.ready?.[m.a] || !m.ready?.[m.b]) return;
    m.gid = key;
    m.status = 'live';
    return m;
  });
  if (!res.committed) return null;
  const m = res.snapshot.val();
  const t = await getOnce(`tournaments/${tid}`);
  const ws = T.whiteSide(m);
  const white = m[ws], black = m[ws === 'a' ? 'b' : 'a'];
  const cat = category(tc(t.tc));
  const [wp, bp] = await Promise.all([getOnce(`users/${white}`), getOnce(`users/${black}`)]);
  const now = serverNow();
  const g = {
    ...newGameBase(t.tc), status: 'active', creatorColor: 'w', startedAt: now, lastMoveAt: now,
    ...seat('w', white, wp?.name || t.players[white]?.name, wp, cat),
    ...seat('b', black, bp?.name || t.players[black]?.name, bp, cat),
    tid, mid, tName: t.name, unrated: !t.rated,
  };
  await set(ref(db, `games/${key}`), g);
  await linkPlayers(key, g);
  return key;
}

// Counts a finished tournament game (safe to call more than once, from anyone).
export async function reportTournamentGame(tid, mid, gid, g) {
  if (!tid || !mid || g.status !== 'over') return;
  await tourneyTx(tid, t => T.recordGame(t, mid, gid, g, serverNow()));
}

export const awardMatch = (tid, mid, side, reason) => tourneyTx(tid, t => {
  const m = t.matches?.[mid];
  if (!m) return false;
  if (reason === 'noshow') {
    // Only the player who showed up can claim, once the no-show time has passed.
    const mine = m.a === me.uid ? 'a' : m.b === me.uid ? 'b' : null;
    const other = mine === 'a' ? m.b : m.a;
    if (!mine || mine !== side || !t.noShow || m.status !== 'ready' || !m.ready?.[me.uid] || m.ready?.[other]) return false;
    if (serverNow() - (m.readyAt || 0) < t.noShow * 60000) return false;
  } else if (t.host !== me.uid) return false;
  return T.award(t, mid, side, reason, serverNow());
});

export const resetMatch = (tid, mid) => tourneyTx(tid, t => {
  const m = t.matches?.[mid];
  if (t.host !== me.uid || !m || m.status !== 'live') return false;
  m.status = 'ready'; m.gid = null; m.ready = null; m.readyAt = serverNow();
  return true;
});

export async function awardTrophy(tid, t, place) {
  const path = `users/${me.uid}/trophies/${tid}`;
  if (await getOnce(path)) return false;
  await set(ref(db, path), { name: t.name, icon: t.icon || '🏆', place, format: t.format, at: t.finishedAt || serverNow() });
  return true;
}

export const clearNotify = tid => remove(ref(db, `tnotify/${me.uid}/${tid}`));

export { auth };
export { serverNow };
