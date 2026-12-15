// Collects puzzles for practice, Puzzle Rush and themes from the Hugging Face copy of the Lichess puzzle database (CC0).
// Writes data/practice/<band>.json, one file per rating band, so the site loads only the band it needs.
// Run: node tools/puzzles/practice.mjs 500   (puzzles per band; already collected ones are kept)
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';

const per = Number(process.argv[2] || 500);
const BANDS = [[400, 800], [800, 1200], [1200, 1600], [1600, 2000], [2000, 2400], [2400, 2900]];
const src = await (await fetch('https://cdn.jsdelivr.net/npm/chess.js@1.4.0/dist/esm/chess.js')).text();
const { Chess } = await import('data:text/javascript,' + encodeURIComponent(src));
const api = 'https://datasets-server.huggingface.co/filter?dataset=Lichess/chess-puzzles&config=default&split=train';
const daily = new Set(JSON.parse(readFileSync('data/puzzles.json', 'utf8')).map(p => p.id));
mkdirSync('data/practice', { recursive: true });

for (const [lo, hi] of BANDS) {
  const file = `data/practice/${lo}.json`;
  const have = new Map(existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).map(p => [p.id, p]) : []);
  const where = `"Rating">=${lo} AND "Rating"<${hi} AND "Popularity">=85 AND "NbPlays">=500 AND "RatingDeviation"<100`;
  const first = await (await fetch(`${api}&where=${encodeURIComponent(where)}&offset=0&length=1`)).json();
  const total = first.num_rows_total;
  for (let tries = 0; have.size < per && tries < 120; tries++) {
    const res = await fetch(`${api}&where=${encodeURIComponent(where)}&offset=${Math.floor(Math.random() * (total - 100))}&length=100`);
    if (!res.ok) { await new Promise(r => setTimeout(r, 5000)); continue; }
    for (const r of (await res.json()).rows.map(x => x.row).sort(() => Math.random() - 0.5).slice(0, 15)) {
      const moves = r.Moves.split(' ');
      if (have.has(r.PuzzleId) || daily.has(r.PuzzleId) || moves.length > 8) continue;
      // The database's position is before the opponent's last move; the site starts after it.
      const c = new Chess(r.FEN);
      c.move({ from: moves[0].slice(0, 2), to: moves[0].slice(2, 4), promotion: moves[0][4] });
      have.set(r.PuzzleId, { id: r.PuzzleId, rating: r.Rating, fen: c.fen(), last: moves[0], moves: moves.slice(1), themes: r.Themes });
      if (have.size >= per) break;
    }
    await new Promise(r => setTimeout(r, 400));
  }
  writeFileSync(file, '[\n' + [...have.values()].sort((a, b) => a.rating - b.rating).map(p => JSON.stringify(p)).join(',\n') + '\n]\n');
  console.log(lo, have.size, 'puzzles');
}
