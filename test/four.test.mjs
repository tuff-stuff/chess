// 4-player chess rules, clocks and the shared game record.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newState, legalMoves, replay, play, sqIndex, sqName, onBoard, botMove, applyToken, clocks4, places, inCheck, othersLabel, N } from '../js/four.js';

const at = (st, s) => st.board[sqIndex(s)];

test('start position: 4 armies of 16, corners cut off, 20 first moves each', () => {
  const st = newState();
  assert.equal(st.board.filter(Boolean).length, 64);
  assert.ok(!onBoard(0, 0) && !onBoard(2, 13) && onBoard(3, 0) && onBoard(0, 3));
  assert.equal(at(st, 'h1'), 'rK');
  assert.equal(at(st, 'g1'), 'rQ');
  assert.equal(at(st, 'g14'), 'yK');
  assert.equal(at(st, 'a7'), 'bK');
  assert.equal(at(st, 'n8'), 'gK');
  assert.equal(at(st, 'b5'), 'bP');
  assert.equal(legalMoves(st).length, 20);
  assert.equal(sqName(sqIndex('n14')), 'n14');
  for (const s of 'rbyg') { st.turn = s; assert.equal(legalMoves(st).length, 20, s); }
});

test('turns go Red, Blue, Yellow, Green and pawns move toward the middle', () => {
  const st = replay('h2-h4 b8-d8 g13-g11 m9-k9');
  assert.equal(st.ply, 4);
  assert.equal(st.turn, 'r');
  assert.equal(at(st, 'h4'), 'rP');
  assert.equal(at(st, 'd8'), 'bP');
  assert.equal(at(st, 'g11'), 'yP');
  assert.equal(at(st, 'k9'), 'gP');
  assert.ok(!legalMoves(replay('h2-h4 b8-d8 g13-g11')).some(m => sqName(m.from) === 'm7'), 'm7 is pinned by Red’s queen');
  assert.equal(play(st, 'h4-h3'), false, 'pawns never move backwards');
  assert.equal(play(st, 'b5-c5'), false, 'not Blue’s turn');
});

test('a pawn becomes a queen on the 8th rank', () => {
  const st = newState();
  st.board[sqIndex('e7')] = 'rP';
  assert.ok(play(st, 'e7-e8'));
  assert.equal(at(st, 'e8'), 'rQ');
});

test('castling both ways, and not after the king moved', () => {
  const st = newState();
  for (const s of ['i1', 'j1', 'e1', 'f1', 'g1']) st.board[sqIndex(s)] = null;
  const ks = legalMoves(st).filter(m => m.castle);
  assert.equal(ks.length, 2);
  assert.ok(play(st, 'h1-j1'));
  assert.equal(at(st, 'j1'), 'rK');
  assert.equal(at(st, 'i1'), 'rR');
  const q = newState();
  for (const s of ['e1', 'f1', 'g1']) q.board[sqIndex(s)] = null;
  assert.ok(play(q, 'h1-f1'));
  assert.equal(at(q, 'g1'), 'rR');
  const moved = newState();
  for (const s of ['i1', 'j1']) moved.board[sqIndex(s)] = null;
  moved.moved.add(sqIndex('h1'));
  assert.ok(!legalMoves(moved).some(m => m.castle));
});

test('checkmate knocks a player out, their pieces turn grey and the turn skips them', () => {
  const st = newState();
  st.board.fill(null);
  const put = (s, p) => { st.board[sqIndex(s)] = p; };
  put('h1', 'rK'); put('a7', 'bK'); put('g14', 'yK'); put('n8', 'gK');
  put('a11', 'bN'); // Blue's knight, will go grey
  put('b10', 'rR'); put('d5', 'rQ'); // the rook holds the b-file, the queen mates on the a-file
  st.turn = 'r';
  assert.ok(play(st, 'd5-a5'));
  assert.equal(st.out.b, 'mate');
  assert.equal(at(st, 'a11'), 'dN');
  assert.equal(at(st, 'a7'), null, 'the king leaves the board');
  assert.equal(st.turn, 'y');
  assert.deepEqual(st.order, ['b']);
});

test('resigning, the last player left wins, and finishing places', () => {
  const st = replay('h2-h3 r:b r:y');
  assert.equal(st.turn, 'g');
  assert.ok(!st.over);
  assert.ok(play(st, 'r:g'));
  assert.ok(st.over);
  assert.equal(st.winner, 'r');
  assert.deepEqual(places(st), { r: 1, g: 2, y: 3, b: 4 });
});

test('the bot always finds a legal move and takes a free queen', () => {
  let st = newState();
  for (let i = 0; i < 80 && !st.over; i++) assert.ok(play(st, botMove(st)), `bot move ${i}`);
  st = newState();
  st.board[sqIndex('h3')] = 'bQ'; // en prise to Red's pawns on g2 and i2
  assert.ok(['g2-h3', 'i2-h3'].includes(botMove(st)));
  assert.equal(inCheck(st, 'r'), false);
});

test('the game record: turn order, clocks, increments and who may move', () => {
  const g = { status: 'active', moves: '', host: 'u1', clock: { r: 60000, b: 60000, y: 60000, g: 60000 }, lastMoveAt: 0,
    seats: { r: { uid: 'u1' }, b: { uid: 'u2' }, y: { bot: true }, g: { uid: 'u3' } } };
  assert.equal(applyToken(g, 'h2-h4', 1000, 'u2'), null, 'Blue can’t move for Red');
  const g1 = applyToken(g, 'h2-h4', 5000, 'u1', 2);
  assert.equal(g1.clock.r, 57000);
  assert.equal(g1.moves, 'h2-h4');
  const g2 = applyToken(g1, 'b8-d8', 6000, 'u2');
  assert.equal(applyToken(g2, 'g13-g11', 7000, 'u9'), null, 'someone outside the game can’t play the bot');
  assert.equal(applyToken(g2, 'g13-g11', 7000, 'u3', 0, 1), null, 'a bot move meant for an earlier turn');
  assert.ok(applyToken(g2, 'g13-g11', 7000, 'u3', 0, 2), 'any player in the game can play the bot');
  const g3 = applyToken(g2, 'g13-g11', 7000, 'u1', 0, 2);
  assert.equal(clocks4(g3, replay(g3.moves), 17000).g, 50000);
  assert.equal(applyToken(g3, 't:g', 17000, 'u1'), null, 'Green still has time');
  const g4 = applyToken(g3, 't:g', 70000, 'u2');
  assert.equal(g4.clock.g, 0);
  assert.equal(replay(g4.moves).turn, 'r');
  const end = applyToken(applyToken(g4, 'r:b', 71000, 'u2'), 'r:y', 72000, 'u1');
  assert.equal(end.status, 'over');
  assert.equal(end.winner, 'r');
  assert.deepEqual(end.order, ['g', 'b', 'y']);
  assert.equal(N, 14);
});

test('the other players, as shown in your list of games', () => {
  const seats = { r: { uid: 'u1', name: 'Alice' }, b: { uid: 'u2', name: 'Bob' }, y: { bot: true }, g: { uid: 'u3', name: 'Cara' } };
  assert.equal(othersLabel(seats, 'u1'), 'Bob, Cara and 1 bot');
  assert.equal(othersLabel({ ...seats, g: { bot: true } }, 'u2'), 'Alice and 2 bots');
  assert.equal(othersLabel({ ...seats, y: { uid: 'u4', name: 'Dan' } }, 'u4'), 'Alice, Bob and Cara');
});
