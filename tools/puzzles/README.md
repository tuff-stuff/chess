# Daily puzzles

`data/puzzles.json` holds the daily puzzles, one per day in order. They come from the
[Lichess puzzle database](https://database.lichess.org/#puzzles), which is public domain.

To add more:

```
python tools/puzzles/fetch.py tools/puzzles/collected.json
python tools/puzzles/build.py tools/puzzles/collected.json data/puzzles.json
```

`fetch.py` asks Lichess for easy puzzles (rated 600 to 1500) one at a time and adds them to
`collected.json`. Lichess limits how fast you can ask, so it pauses when told to and may stop
early; run it again later to get more. `build.py` keeps whole weeks of puzzles and orders them so
Monday's is the easiest and Sunday's the hardest.

Adding puzzles changes which puzzle falls on which day, so do it between days, not in the middle of one.
