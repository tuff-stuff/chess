import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { ref, set, update, get, remove, runTransaction, serverTimestamp } from 'firebase/database';
import fs from 'fs';
const env = await initializeTestEnvironment({ projectId: 'demo-chess', database: { host: '127.0.0.1', port: 9123, rules: fs.readFileSync(new URL('../../database.rules.json', import.meta.url), 'utf8') } });
const now = Date.now();
const day = Math.round((Date.UTC(new Date().getFullYear(), new Date().getMonth(), new Date().getDate()) - Date.UTC(2026, 0, 1)) / 86400000);
const blank = name => ({ name, lname: name.toLowerCase(), createdAt: now, ratings: { bullet: 800, blitz: 800, rapid: 800, daily: 800 }, games: { bullet: 0, blitz: 0, rapid: 0, daily: 0 }, stats: { wins: 0, losses: 0, draws: 0, played: 0, streak: 0, bestStreak: 0 } });
const seed = async () => {
  await env.clearDatabase();
  await env.withSecurityRulesDisabled(async c => {
    const db = c.database();
    await set(ref(db), {
      users: { alice: blank('alice'), bob: blank('bob') },
      games: {
        g1: { status: 'over', white: 'alice', black: 'bob', result: '1-0', cat: 'blitz', tc: '3+2', endedAt: now - 1000, reason: 'checkmate' },
        g2: { status: 'over', white: 'alice', black: 'bob', result: '0-1', cat: 'blitz', tc: '3+2', endedAt: now - 500, reason: 'resign' },
        g3: { status: 'over', white: 'alice', black: 'bob', result: '1-0', cat: 'rapid', tc: '10+0', endedAt: now - 500, unrated: true, reason: 'resign' },
        old: { status: 'over', white: 'alice', black: 'bob', result: '1-0', cat: 'blitz', tc: '3+2', endedAt: now - 40 * 86400000, reason: 'resign' },
      },
      tournaments: { t1: { status: 'done', winner: 'alice', players: { alice: { name: 'alice' }, bob: { name: 'bob' }, cara: { name: 'cara' } } } },
    });
  });
};
const as = uid => env.authenticatedContext(uid).database();
// Mirrors applyResult: one multi-path update.
const apply = async (db, uid, gid, cat, delta, win, loss, rated = true) => {
  const u = (await get(ref(db, `users/${uid}`))).val();
  const st = { ...u.stats }; st.played++;
  if (win) { st.wins++; st.streak++; st.bestStreak = Math.max(st.bestStreak, st.streak); } else if (loss) { st.losses++; st.streak = 0; } else { st.draws++; st.streak = 0; }
  const p = `users/${uid}`;
  const upd = { [`applied/${uid}/${gid}`]: true, [`${p}/lastGame`]: gid, [`${p}/stats`]: st };
  if (rated) { upd[`${p}/ratings/${cat}`] = u.ratings[cat] + delta; upd[`${p}/games/${cat}`] = u.games[cat] + 1; }
  return update(ref(db), upd);
};
let pass = 0, fail = 0;
const t = async (name, p, ok) => { try { await (ok ? assertSucceeds(p) : assertFails(p)); pass++; } catch (e) { fail++; console.log('FAIL', ok ? 'should allow' : 'should block', '-', name, e.message?.slice(0, 120)); } };

await seed();
const A = as('alice'), B = as('bob'), C = as('cara');
// normal play
await t('new player profile', set(ref(C, 'users/cara'), blank('cara')), true);
await t('win applied', apply(A, 'alice', 'g1', 'blitz', 20, true, false), true);
await t('loss applied', apply(A, 'alice', 'g2', 'blitz', -18, false, true), true);
await t('unrated game stats', apply(A, 'alice', 'g3', 'rapid', 0, true, false, false), true);
await t('bob loss on g1', apply(B, 'bob', 'g1', 'blitz', -20, false, true), true);
await t('bot record', runTransaction(ref(A, 'users/alice/bots/oak'), b => { b = b || { w: 0, l: 0, d: 0 }; b.w++; b.at = Date.now(); return b; }), true);
await t('puzzle first solve', set(ref(A, 'users/alice/puzzle'), { streak: 1, best: 1, solved: 1, clean: 1, last: 'x', day }), true);
await t('trophy winner', set(ref(A, 'users/alice/trophies/t1'), { name: 'T', icon: '🏆', place: 1, format: 'ko', at: now }), true);
await t('trophy 2nd', set(ref(B, 'users/bob/trophies/t1'), { name: 'T', icon: '🏆', place: 2, format: 'ko', at: now }), true);
await t('frame mint', set(ref(A, 'users/alice/look'), { k: 'emoji', e: '🦊', f: 'mint' }), true);
await t('frame oak after beating oak', set(ref(A, 'users/alice/look'), { k: 'emoji', e: '🦊', f: 'oak' }), true);
await t('dragon frame before beating the dragon', set(ref(A, 'users/alice/look'), { k: 'emoji', e: '🦊', f: 'dragon' }), false);
await t('dragon bot record', runTransaction(ref(A, 'users/alice/bots/dragon'), b => { b = b || { w: 0, l: 0, d: 0 }; b.w++; b.at = Date.now(); return b; }), true);
await t('dragon frame after beating the dragon', set(ref(A, 'users/alice/look'), { k: 'emoji', e: '🦊', f: 'dragon' }), true);
await t('new open game', set(ref(A, 'games/n1'), { status: 'open', creator: 'alice', tc: '3+2', moves: '' }), true);
await t('new active game', set(ref(A, 'games/n2'), { status: 'active', white: 'alice', black: 'bob', moves: '' }), true);
await t('end own game', update(ref(A, 'games/n2'), { status: 'over', result: '0-1', reason: 'resign', endedAt: now }), true);
await t('save prefs', set(ref(A, 'users/alice/prefs'), { accent: 'green' }), true);
// cheats
await seed();
await t('rating to 3000', set(ref(A, 'users/alice/ratings/blitz'), 3000), false);
await t('rating +20 with no game', set(ref(A, 'users/alice/ratings/blitz'), 820), false);
await t('wins to 100', set(ref(A, 'users/alice/stats/wins'), 100), false);
await t('gain from a lost game', apply(A, 'alice', 'g2', 'blitz', 20, false, true), false);
await t('win counted on a lost game', apply(A, 'alice', 'g2', 'blitz', -18, true, false), false);
await t('+100 from a win', apply(A, 'alice', 'g1', 'blitz', 100, true, false), false);
await t('rating in wrong category', apply(A, 'alice', 'g1', 'bullet', 20, true, false), false);
await t('rating from unrated game', apply(A, 'alice', 'g3', 'rapid', 20, true, false), false);
await t('game older than 30 days', apply(A, 'alice', 'old', 'blitz', 20, true, false), false);
await set(ref(C, 'users/cara'), blank('cara'));
await t("someone else's game", apply(C, 'cara', 'g1', 'blitz', 20, true, false), false);
await apply(A, 'alice', 'g1', 'blitz', 20, true, false);
await t('same game twice', apply(A, 'alice', 'g1', 'blitz', 20, true, false), false);
await t('delete applied mark', remove(ref(A, 'applied/alice/g1')), false);
await t('delete all applied marks', remove(ref(A, 'applied/alice')), false);
await t('rating with lastGame but no applied mark', update(ref(A), { 'users/alice/lastGame': 'g2', 'users/alice/ratings/blitz': 840 }), false);
await t('stats without a game', update(ref(A, 'users/alice/stats'), { played: 2, wins: 2 }), false);
await t("another player's applied mark", set(ref(A, 'applied/bob/g9'), true), false);
await t('create a finished game', set(ref(A, 'games/f1'), { status: 'over', white: 'alice', black: 'bob', result: '1-0', cat: 'blitz', endedAt: now }), false);
await t('game against yourself', set(ref(A, 'games/f2'), { status: 'active', white: 'alice', black: 'alice' }), false);
await t('delete own profile', remove(ref(A, 'users/alice')), false);
await t('start with high rating', set(ref(C, 'users/cara'), { ...blank('cara'), ratings: { bullet: 2000, blitz: 800, rapid: 800, daily: 800 } }), false);
await t('puzzle streak 50', set(ref(A, 'users/alice/puzzle'), { streak: 50, best: 50, solved: 50, clean: 0, last: 'x', day }), false);
await t('puzzle far future day', set(ref(A, 'users/alice/puzzle'), { streak: 1, best: 1, solved: 1, clean: 0, last: 'x', day: day + 10 }), false);
await set(ref(A, 'users/alice/puzzle'), { streak: 1, best: 1, solved: 1, clean: 0, last: 'x', day });
await t('puzzle same day twice', set(ref(A, 'users/alice/puzzle'), { streak: 2, best: 2, solved: 2, clean: 0, last: 'x', day }), false);
await t('puzzle next day ok', set(ref(A, 'users/alice/puzzle'), { streak: 2, best: 2, solved: 2, clean: 0, last: 'y', day: day + 1 }), true);
await t('fake champion trophy', set(ref(B, 'users/bob/trophies/t1'), { place: 1 }), false);
await t('trophy for tournament not in', set(ref(C, 'users/cara/trophies/t2'), { place: 2 }), false);
await t('gold frame with no wins', set(ref(A, 'users/alice/look'), { k: 'emoji', f: 'gold' }), false);
await t('edit other player', set(ref(B, 'users/alice/ratings/blitz'), 800), false);
// direct messages (mirrors sendDM: one multi-path update)
const dm = (db, from, fromName, to, toName, text = 'hi') => {
  const key = [from, to].sort().join('_'), at = serverTimestamp();
  return update(ref(db), {
    [`dm/${key}/m${Math.random().toString(36).slice(2)}`]: { uid: from, name: fromName, text, at },
    [`inbox/${from}/${to}`]: { name: toName, text, at, from, unread: false },
    [`inbox/${to}/${from}`]: { name: fromName, text, at, from, unread: true },
  });
};
await t('send a direct message', dm(A, 'alice', 'alice', 'bob', 'bob'), true);
await t('reply to a direct message', dm(B, 'bob', 'bob', 'alice', 'alice'), true);
await t('read own conversation', get(ref(B, 'dm/alice_bob')), true);
await t('read someone else\'s conversation', get(ref(C, 'dm/alice_bob')), false);
await t('read someone else\'s inbox', get(ref(C, 'inbox/bob')), false);
await t('mark own message read', set(ref(B, 'inbox/bob/alice/unread'), false), true);
await t('message as someone else', dm(C, 'alice', 'alice', 'bob', 'bob'), false);
await t('fake name in their inbox', set(ref(C, 'inbox/bob/cara'), { name: 'alice', text: 'hi', at: serverTimestamp(), from: 'cara', unread: true }), false);
await t('write into another pair', set(ref(C, 'dm/alice_bob/x'), { uid: 'cara', name: 'cara', text: 'hi', at: serverTimestamp() }), false);
await t('wipe their inbox row', remove(ref(A, 'inbox/bob/alice')), false);
await t('message too long', dm(A, 'alice', 'alice', 'bob', 'bob', 'x'.repeat(201)), false);
await env.withSecurityRulesDisabled(c => set(ref(c.database(), 'bans/alice'), { name: 'alice', reason: '', by: 'x', at: now }));
await t('banned player sends a message', dm(A, 'alice', 'alice', 'bob', 'bob'), false);
await env.withSecurityRulesDisabled(c => set(ref(c.database(), 'dm/alice_bob/u1'), { uid: 'bob', name: 'bob', text: 'oops', at: now }));
await t('unsend another player.s message', set(ref(A, 'dm/alice_bob/u1'), { uid: 'bob', name: 'bob', at: now, unsent: true }), false);
await t('unsend own message', set(ref(B, 'dm/alice_bob/u1'), { uid: 'bob', name: 'bob', at: now, unsent: true }), true);
await t('edit an unsent message back', set(ref(B, 'dm/alice_bob/u1'), { uid: 'bob', name: 'bob', text: 'new', at: now }), false);
await env.withSecurityRulesDisabled(c => set(ref(c.database(), 'chat/lobby/u2'), { uid: 'bob', name: 'bob', text: 'hey', at: now }));
await t('unsend someone else\'s lobby message', set(ref(C, 'chat/lobby/u2'), { uid: 'bob', name: 'bob', at: now, unsent: true }), false);
await t('unsend but keep the text', set(ref(B, 'chat/lobby/u2'), { uid: 'bob', name: 'bob', text: 'hey', at: now, unsent: true }), false);
await env.withSecurityRulesDisabled(c => update(ref(c.database(), 'chat/lobby'), { old: { uid: 'bob', name: 'bob', text: 'old', at: Date.now() - 31 * 60000 }, recent: { uid: 'bob', name: 'bob', text: 'new', at: Date.now() - 10 * 60000 } }));
await t('anyone clears a lobby message over 30 minutes old', remove(ref(C, 'chat/lobby/old')), true);
await t('anyone clears a lobby message under 30 minutes old', remove(ref(C, 'chat/lobby/recent')), false);
// puzzle practice rating, Rush best score, Learn progress
await env.withSecurityRulesDisabled(c => remove(ref(c.database(), 'bans/alice')));
await t('first practice puzzle', set(ref(B, 'users/bob/ptrain'), { rating: 830, played: 1, solved: 1 }), true);
await t('practice rating jumps too far', set(ref(B, 'users/bob/ptrain'), { rating: 1500, played: 2, solved: 2 }), false);
await t('practice played skips ahead', set(ref(B, 'users/bob/ptrain'), { rating: 850, played: 9, solved: 2 }), false);
await t('practice next puzzle', set(ref(B, 'users/bob/ptrain'), { rating: 815, played: 2, solved: 1 }), true);
await t('rush score', set(ref(B, 'rush/bob'), { name: 'bob', score: 12, at: serverTimestamp() }), true);
await t('rush lower score', set(ref(B, 'rush/bob'), { name: 'bob', score: 8, at: serverTimestamp() }), false);
await t('rush impossible score', set(ref(B, 'rush/bob'), { name: 'bob', score: 500, at: serverTimestamp() }), false);
await t('rush score for someone else', set(ref(B, 'rush/alice'), { name: 'alice', score: 20, at: serverTimestamp() }), false);
await t('finish a lesson', set(ref(B, 'users/bob/learn/t-fork'), true), true);
await t('odd lesson value', set(ref(B, 'users/bob/learn/t-fork'), 'yes'), false);
// retiring accounts; admins rename players
await seed();
await env.withSecurityRulesDisabled(c => set(ref(c.database(), 'admins/alice'), true));
const ret = name => ({ name, by: name, at: serverTimestamp() });
await t('retire your own account', set(ref(B, 'retired/bob'), ret('bob')), true);
await t('bring back your own account', remove(ref(B, 'retired/bob')), false);
await t('retire someone else', set(ref(C, 'retired/alice'), ret('alice')), false);
await t('admin brings an account back', remove(ref(A, 'retired/bob')), true);
await t('admin retires an account', set(ref(A, 'retired/bob'), { name: 'bob', by: 'alice', at: serverTimestamp() }), true);
await t('admin renames a player', update(ref(A), { 'users/bob/name': 'robert', 'users/bob/lname': 'robert', 'logins/robert': { uid: 'bob', login: 'bob' } }), true);
await t('player moves someone else\'s sign-in name', set(ref(C, 'logins/robert'), { uid: 'cara', login: 'cara' }), false);
await t('player renames someone else', update(ref(C), { 'users/bob/name': 'bobby', 'users/bob/lname': 'bobby', 'logins/bobby': { uid: 'bob', login: 'bob' } }), false);
// spectators and boss ideas
await seed();
await env.withSecurityRulesDisabled(c => update(ref(c.database()), { 'users/cara': blank('cara'), 'games/live': { status: 'active', white: 'alice', black: 'bob', moves: '' }, 'admins/alice': true }));
const watcher = name => ({ name, at: serverTimestamp() });
await t('watch a live game', set(ref(C, 'watchers/live/cara'), watcher('cara')), true);
await t('stop watching', remove(ref(C, 'watchers/live/cara')), true);
await t('a player lists as a watcher', set(ref(A, 'watchers/live/alice'), watcher('alice')), false);
await t('watch a finished game', set(ref(C, 'watchers/g1/cara'), watcher('cara')), false);
await t('list someone else as watching', set(ref(C, 'watchers/live/bob'), watcher('bob')), false);
await t('watch under a fake name', set(ref(C, 'watchers/live/cara'), watcher('magnus')), false);
const idea = (uid, extra = {}) => ({ uid, name: uid, boss: 'Captain', pic: 'data:image/webp;base64,AAAA', at: serverTimestamp(), ...extra });
await t('suggest a boss', set(ref(C, 'bossIdeas/i1'), idea('cara', { elo: 2000, notes: 'Plays fast' })), true);
await t('suggest as someone else', set(ref(C, 'bossIdeas/i2'), idea('bob')), false);
await t('suggest with no picture', set(ref(C, 'bossIdeas/i3'), { ...idea('cara'), pic: null }), true);
await t('suggest with a picture that isn\'t an image', set(ref(C, 'bossIdeas/i6'), idea('cara', { pic: 'javascript:alert(1)' })), false);
await t('suggest with a silly rating', set(ref(C, 'bossIdeas/i4'), idea('cara', { elo: 99999 })), false);
await t('suggest with hearts already on it', set(ref(C, 'bossIdeas/i5'), idea('cara', { hearts: { bob: true, alice: true } })), false);
await t('heart an idea', set(ref(B, 'bossIdeas/i1/hearts/bob'), true), true);
await t('take your heart back', remove(ref(B, 'bossIdeas/i1/hearts/bob')), true);
await t('heart for someone else', set(ref(B, 'bossIdeas/i1/hearts/alice'), true), false);
await t('heart a missing idea', set(ref(B, 'bossIdeas/nope/hearts/bob'), true), false);
await t('edit someone else\'s idea', set(ref(B, 'bossIdeas/i1/boss'), 'Bob'), false);
await t('delete someone else\'s idea', remove(ref(B, 'bossIdeas/i1')), false);
await t('admin deletes an idea', remove(ref(A, 'bossIdeas/i1')), true);
// admins hide a boss from players
await t('admin hides a boss', set(ref(A, 'hiddenBots/netanyahu'), true), true);
await t('admin reads the whole hidden list', get(ref(A, 'hiddenBots')), true);
await t('player reads the whole hidden list', get(ref(B, 'hiddenBots')), false);
await t('signed-out visitor reads the whole hidden list', get(ref(env.unauthenticatedContext().database(), 'hiddenBots')), false);
await t('player checks one boss', get(ref(B, 'hiddenBots/netanyahu')), true);
await t('signed-out visitor checks one boss', get(ref(env.unauthenticatedContext().database(), 'hiddenBots/netanyahu')), true);
await t('player brings a boss back', remove(ref(B, 'hiddenBots/netanyahu')), false);
await t('player hides a boss', set(ref(B, 'hiddenBots/magnus'), true), false);
await t('admin brings a boss back', remove(ref(A, 'hiddenBots/netanyahu')), true);
const ann = by => ({ text: 'Lunch tournament today!', by, at: serverTimestamp() });
await t('player posts an announcement', set(ref(B, 'announcement'), ann('bob')), false);
await t('admin posts an announcement as someone else', set(ref(A, 'announcement'), ann('bob')), false);
await t('admin posts an announcement', set(ref(A, 'announcement'), ann('alice')), true);
await t('signed-out visitor reads the announcement', get(ref(env.unauthenticatedContext().database(), 'announcement')), true);
await t('player takes the announcement down', remove(ref(B, 'announcement')), false);
await t('admin takes the announcement down', remove(ref(A, 'announcement')), true);
// practice matches: no rating, no wins or streak, and the flag can't be switched later
await seed();
await env.withSecurityRulesDisabled(c => update(ref(c.database()), {
  'games/p1': { status: 'over', white: 'alice', black: 'bob', result: '1-0', cat: 'blitz', tc: '3+2', endedAt: now - 500, reason: 'resign', practice: true, unrated: true },
  'games/live2': { status: 'active', white: 'alice', black: 'bob', cat: 'blitz', tc: '3+2', moves: '' },
}));
await t('practice win adds to wins', apply(A, 'alice', 'p1', 'blitz', 0, true, false, false), false);
await t('practice win adds rating', apply(A, 'alice', 'p1', 'blitz', 20, true, false), false);
await t('practice result marked as counted', update(ref(A), { 'applied/alice/p1': true, 'users/alice/lastGame': 'p1' }), true);
await t('turn a rated game into practice mid-game', set(ref(A, 'games/live2/unrated'), true), false);
await t('turn a practice game back into rated', update(ref(A, 'games/p1'), { practice: null, unrated: null }), false);
await t('create a practice game', set(ref(A, 'games/p2'), { status: 'open', creator: 'alice', tc: '3+2', moves: '', practice: true, unrated: true }), true);
// Chess960: always unrated, and the start position can't change mid-game
await t('create a Chess960 game', set(ref(A, 'games/c1'), { status: 'active', white: 'alice', black: 'bob', tc: '3+2', moves: '', start960: 400, unrated: true }), true);
await t('create a rated Chess960 game', set(ref(A, 'games/c2'), { status: 'active', white: 'alice', black: 'bob', tc: '3+2', moves: '', start960: 400 }), false);
await t('change the Chess960 start position', set(ref(A, 'games/c1/start960'), 12), false);
await t('play a Chess960 move', update(ref(B, 'games/c1'), { moves: 'e2e4' }), true);
// lobbies: only the host runs a lobby; players add or remove only themselves, while it's open
await seed();
const lobby = { mode: 'four', tc: '5+0', host: 'alice', hostName: 'alice', status: 'open', players: { alice: { name: 'alice', at: now } } };
await t('create a lobby', set(ref(A, 'lobbies/l1'), lobby), true);
await t('create a lobby for someone else', set(ref(B, 'lobbies/l2'), lobby), false);
await t('create a lobby for an unknown mode', set(ref(A, 'lobbies/l3'), { ...lobby, mode: 'chaos' }), false);
await t('join a lobby', set(ref(B, 'lobbies/l1/players/bob'), { name: 'bob', at: now }), true);
await t('join a lobby under a fake name', set(ref(C, 'lobbies/l1/players/cara'), { name: 'alice', at: now }), false);
await t('add someone else to a lobby', set(ref(B, 'lobbies/l1/players/cara'), { name: 'cara', at: now }), false);
await t('player changes the time control', set(ref(B, 'lobbies/l1/tc'), '1+0'), false);
await t('player takes over the lobby', set(ref(B, 'lobbies/l1/host'), 'bob'), false);
await t('player invites from the lobby', set(ref(B, 'lobbyInvites/cara/l1'), { from: 'bob', name: 'bob', mode: 'four', tc: '5+0', at: now }), true);
await t('invite in someone else’s name', set(ref(B, 'lobbyInvites/cara/l1'), { from: 'alice', name: 'alice', mode: 'four', tc: '5+0', at: now }), false);
await t('outsider sends a lobby invite', set(ref(C, 'lobbyInvites/bob/l1'), { from: 'cara', name: 'cara', mode: 'four', tc: '5+0', at: now }), false);
await t('read someone else’s invites', get(ref(B, 'lobbyInvites/cara')), false);
await t('invited player clears the invite', remove(ref(C, 'lobbyInvites/cara/l1')), true);
await t('host removes a player', remove(ref(A, 'lobbies/l1/players/bob')), true);
await t('host changes the time control', set(ref(A, 'lobbies/l1/tc'), '3+2'), true);
await t('host starts the lobby', update(ref(A, 'lobbies/l1'), { status: 'started', gid: 'f1' }), true);
await t('join a lobby that started', set(ref(C, 'lobbies/l1/players/cara'), { name: 'cara', at: now }), false);
// 4-player games: only seated players write, and seats can't be changed
const seats = { r: { uid: 'alice', name: 'alice' }, b: { uid: 'bob', name: 'bob' }, y: { bot: true, name: 'Yellow bot' }, g: { bot: true, name: 'Green bot' } };
await t('host creates a 4-player game', set(ref(A, 'games4/f1'), { tc: '5+0', status: 'active', host: 'alice', seats, moves: '', clock: { r: 1, b: 1, y: 1, g: 1 }, lastMoveAt: now }), true);
await t('create a 4-player game that is already over', set(ref(A, 'games4/f2'), { tc: '5+0', status: 'over', host: 'alice', seats, moves: '' }), false);
await t('seated player moves', update(ref(B, 'games4/f1'), { moves: 'h2-h4' }), true);
await t('outsider moves in a 4-player game', update(ref(C, 'games4/f1'), { moves: 'h2-h4 b8-d8' }), false);
await t('player turns a bot seat into theirs', set(ref(B, 'games4/f1/seats/y'), { uid: 'bob', name: 'bob' }), false);
await t('player turns another player into a bot', set(ref(B, 'games4/f1/seats/r/bot'), true), false);
await t('player changes the host', set(ref(B, 'games4/f1/host'), 'bob'), false);
const msg = (uid, name) => ({ uid, name, text: 'gg', at: serverTimestamp() });
await t('player chats in a 4-player game', set(ref(B, 'chat/f1/m1'), msg('bob', 'bob')), true);
await t('outsider chats in a 4-player game', set(ref(C, 'chat/f1/m2'), msg('cara', 'cara')), false);
await t('player marks a 4-player game in their own list', set(ref(B, 'userGames/bob/f1'), { four: true, color: 'b', tc: '5+0', active: false, result: 'loss', place: 3 }), true);
// titles: badge titles only once earned; custom titles only from admins, worn only if given
await seed();
const off = v => env.withSecurityRulesDisabled(c => update(ref(c.database()), v));
await off({ 'admins/alice': true });
const wear = (db, uid, t) => set(ref(db, `users/${uid}/look`), { k: 'letter', t });
await t('wear a badge title before earning it', wear(B, 'bob', 'first-win'), false);
await off({ 'users/bob/stats/wins': 1 });
await t('wear a badge title once earned', wear(B, 'bob', 'first-win'), true);
await t('keep wearing it after the record changes', (async () => { await off({ 'users/bob/stats/wins': 0 }); return set(ref(B, 'users/bob/look'), { k: 'emoji', e: '🐸', t: 'first-win' }); })(), true);
await t('wear the Expert title with a low rating', wear(B, 'bob', 'rating-1500'), false);
await t('wear the Champion title with no trophies', wear(B, 'bob', 'champion'), false);
await t('wear a made-up title', wear(B, 'bob', 'king'), false);
await t('player makes a custom title', set(ref(B, 'titles/x1'), { name: 'Boss', color: '#ff0000', fx: 'gold' }), false);
await t('admin makes a custom title', set(ref(A, 'titles/x1'), { name: 'Club captain', color: '#d4a017', fx: 'gold', by: 'alice', at: now }), true);
await t('admin makes a title with a bad colour', set(ref(A, 'titles/x2'), { name: 'Oops', color: 'red;}', fx: '' }), false);
await t('admin makes a title with an unknown effect', set(ref(A, 'titles/x2'), { name: 'Oops', color: '#000000', fx: 'sparkles' }), false);
await t('admin makes a second title', set(ref(A, 'titles/x3'), { name: 'Helper', color: '#3c78d8', fx: '' }), true);
await t('player gives themselves a title', set(ref(B, 'titleGrants/bob/x1'), true), false);
await t('wear a custom title nobody gave you', wear(B, 'bob', 'x1'), false);
await t('admin gives a title', set(ref(A, 'titleGrants/bob/x1'), true), true);
await t('wear a custom title you were given', wear(B, 'bob', 'x1'), true);
await t('wear a different custom title you weren’t given', wear(B, 'bob', 'x3'), false);
await t('admin takes the title off a player', remove(ref(A, 'users/bob/look/t')), true);
await t('admin takes a title back', remove(ref(A, 'titleGrants/bob/x1')), true);
await t('admin deletes a title', remove(ref(A, 'titles/x3')), true);
// custom frames, and the glow and custom-colours effects
await t('admin makes a glow title', set(ref(A, 'titles/x4'), { name: 'Glowy', color: '#00ccff', fx: 'glow' }), true);
await t('admin makes a custom-colours title', set(ref(A, 'titles/x5'), { name: 'Team', color: '#000000', fx: 'colors', colors: ['#ff0000', '#ffffff', '#0000ff'] }), true);
await t('custom colours with a bad colour', set(ref(A, 'titles/x6'), { name: 'Bad', color: '#000000', fx: 'colors', colors: ['#ff0000', 'blue'] }), false);
await t('custom colours with more than 6', set(ref(A, 'titles/x6'), { name: 'Many', color: '#000000', fx: 'colors', colors: Array(7).fill('#123456') }), false);
await t('admin makes a custom frame', set(ref(A, 'customFrames/f1'), { name: 'Club colours', color: '#3c78d8', fx: 'colors', colors: ['#3c78d8', '#ffd43b'] }), true);
await t('player makes a custom frame', set(ref(B, 'customFrames/f2'), { name: 'Mine', color: '#3c78d8', fx: '' }), false);
await t('player gives themselves a frame', set(ref(B, 'frameGrants/bob/f1'), true), false);
await t('wear a custom frame nobody gave you', set(ref(B, 'users/bob/look/f'), 'f1'), false);
await t('admin gives a frame', set(ref(A, 'frameGrants/bob/f1'), true), true);
await t('wear a custom frame you were given', set(ref(B, 'users/bob/look/f'), 'f1'), true);
await t('change avatar while wearing it', set(ref(B, 'users/bob/look'), { k: 'emoji', e: '🦉', f: 'f1' }), true);
await t('wear a frame you haven’t earned', set(ref(B, 'users/bob/look/f'), 'dragon'), false);
await t('admin takes a frame back', remove(ref(A, 'frameGrants/bob/f1')), true);
console.log(`\n${pass} passed, ${fail} failed`);
await env.cleanup();
process.exit(fail ? 1 : 0);
