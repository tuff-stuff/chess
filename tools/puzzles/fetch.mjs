// Collects easy, popular Lichess puzzles (CC0) from the Hugging Face copy of the Lichess puzzle database.
// Run: node tools/puzzles/fetch.mjs tools/puzzles/collected.json 300
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const [out, more = '300'] = process.argv.slice(2);
// Same chess.js the site uses, loaded straight from the CDN so the repo needs no install.
const src = await (await fetch('https://cdn.jsdelivr.net/npm/chess.js@1.4.0/dist/esm/chess.js')).text();
const { Chess } = await import('data:text/javascript,' + encodeURIComponent(src));

const have = new Map(existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')).map(p => [p.id, p]) : []);
const want = have.size + Number(more);
const where = '"Rating">=800 AND "Rating"<=1400 AND "Popularity">=90 AND "NbPlays">=2000 AND "RatingDeviation"<90';
const api = 'https://datasets-server.huggingface.co/filter?dataset=Lichess/chess-puzzles&config=default&split=train';

const first = await (await fetch(`${api}&where=${encodeURIComponent(where)}&offset=0&length=1`)).json();
const total = first.num_rows_total;
for (let tries = 0; have.size < want && tries < 60; tries++) {
  const offset = Math.floor(Math.random() * (total - 100));
  const res = await fetch(`${api}&where=${encodeURIComponent(where)}&offset=${offset}&length=100`);
  if (!res.ok) { await new Promise(r => setTimeout(r, 5000)); continue; }
  const rows = (await res.json()).rows.map(r => r.row);
  // Take a few from each page so the puzzles come from all over the database.
  for (const r of rows.sort(() => Math.random() - 0.5).slice(0, 8)) {
    const moves = r.Moves.split(' ');
    if (have.has(r.PuzzleId) || moves.length > 6 || r.Themes.includes('veryLong')) continue;
    // The database's position is before the opponent's last move; the site starts after it.
    const c = new Chess(r.FEN);
    c.move({ from: moves[0].slice(0, 2), to: moves[0].slice(2, 4), promotion: moves[0][4] });
    have.set(r.PuzzleId, { id: r.PuzzleId, rating: r.Rating, fen: c.fen(), last: moves[0], moves: moves.slice(1), themes: r.Themes });
    if (have.size >= want) break;
  }
  await new Promise(r => setTimeout(r, 500));
}
writeFileSync(out, JSON.stringify([...have.values()]));
console.log(have.size, 'puzzles in', out);
