// Every opening lesson must be a legal game from the start, with + only on moves that give check.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { OPENINGS, LEVELS, ICONS, opening, variations } from '../js/openings.js';

const code = readFileSync(new URL('../js/engine.js', import.meta.url), 'utf8');
const { Pos } = vm.runInContext(`${code}\n;({ Pos })`, vm.createContext({ self: {}, console, Date, Math }));
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const sq = s => (s.charCodeAt(1) - 49) * 16 + (s.charCodeAt(0) - 97);
const name = s => 'abcdefgh'[s & 7] + ((s >> 4) + 1);

// Plays one move written in standard notation; fails unless exactly one legal move fits it.
function play(pos, san, where) {
  const m = san.replace(/[+#]$/, '').match(/^(?:(O-O-O|O-O)|([NBRQK])?([a-h])?([1-8])?x?([a-h][1-8])(?:=([NBRQ]))?)$/);
  assert.ok(m, `${where}: can't read ${san}`);
  const fits = [];
  for (const mv of pos.gen(false)) {
    if (!pos.make(mv)) continue;
    pos.unmake();
    const from = mv & 127, to = (mv >> 7) & 127, piece = Math.abs(pos.b[from]);
    if (m[1]) { if (piece === 6 && Math.abs((to & 7) - (from & 7)) === 2 && (m[1] === 'O-O') === ((to & 7) === 6)) fits.push(mv); continue; }
    if (piece !== ' PNBRQK'.indexOf(m[2] || 'P') || name(to) !== m[5]) continue;
    if ((m[3] && name(from)[0] !== m[3]) || (m[4] && name(from)[1] !== m[4])) continue;
    if (piece === 1 && !m[3] && (from & 7) !== (to & 7)) continue; // a pawn capture names its file
    fits.push(mv);
  }
  assert.equal(fits.length, 1, `${where}: ${san} fits ${fits.length} legal moves`);
  pos.make(fits[0]);
  assert.equal(pos.inCheck(), /[+#]$/.test(san), `${where}: ${san} ${pos.inCheck() ? 'gives check, add +' : 'is not check, drop +'}`);
}

for (const o of OPENINGS) {
  test(`opening ${o.id} is a legal game`, () => {
    const pos = new Pos(START);
    o.moves.forEach(([san], i) => play(pos, san, `${o.id} ply ${i + 1}`));
    assert.ok(o.level >= 0 && o.level < LEVELS.length, `${o.id}: level`);
    if (o.group) {
      const main = opening(o.group);
      assert.ok(main && !main.group && main.side === o.side, `${o.id}: variation of a main opening on the same side`);
    }
    assert.ok(ICONS[o.id] || ICONS[o.group], `${o.id} needs an icon`);
  });
}

test('variations are listed under their main opening', () => {
  assert.ok(variations('sicilian').length >= 2);
  assert.ok(variations('sicilian').every(v => v.group === 'sicilian'));
  assert.deepEqual(variations('sicilian-najdorf'), []);
});
