# Daily puzzles

`data/puzzles.json` holds the daily puzzles, one per day in order. They come from the
[Lichess puzzle database](https://database.lichess.org/#puzzles), which is public domain.

To add more (needs Node 18+ and Python 3):

```
node tools/puzzles/fetch.mjs tools/puzzles/collected.json 300
python tools/puzzles/build.py tools/puzzles/collected.json data/puzzles.json
```

`fetch.mjs` adds that many easy, popular puzzles (rated 800 to 1400, no very long ones) to
`collected.json`, taken from random spots in the
[Hugging Face copy](https://huggingface.co/datasets/Lichess/chess-puzzles) of the database.
`build.py` keeps whole weeks of puzzles and orders them so Monday's is the easiest and Sunday's the
hardest. It leaves today's puzzle where it is and puts the new puzzles before any that have been
shown already. Run it on the day you publish, since "today" is the computer's date.

## Practice puzzles

`data/practice/<band>.json` holds the puzzles for practice, Puzzle Rush and the Learn tab's Tactics and
Checkmates lessons: about 500 per rating band (400, 800, 1200, 1600, 2000 and 2400 and up), all from the
same Lichess database. To collect more (puzzles already there are kept):

```
node tools/puzzles/practice.mjs 600
```
