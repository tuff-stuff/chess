# Piece sets

Each set is a folder in `img/pieces/` with 12 images: `wK wQ wR wB wN wP bK bQ bR bB bN bP`.

To add a set from 12 drawings (PNG with a see-through background):

1. Name the drawings `wK.png`, `wQ.png`, … `bP.png` and put them in one folder.
2. Run (needs Python 3 with Pillow and numpy):
   ```
   python tools/pieces/clean.py <that folder> img/pieces/<set name>
   ```
   This makes every outline the same width, sizes each piece type like the others (pawn smallest,
   king tallest) and lines up their bases. Add `--redraw-lines` to also even out the lines inside the
   pieces; that works for light or grey pieces but not when a piece's fill is nearly black.
3. Add one line to `css/app.css` next to `[data-pieces="wooden"]`, pointing at the new folder.
4. Add the set to `PIECE_SETS` in `js/prefs.js`. It then shows in Customize.
