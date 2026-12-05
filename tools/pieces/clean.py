# Turns 12 piece drawings into a matching set for the board: one outline width, one height per
# piece type (pawn smallest, king tallest), bases lined up, saved as 256px WebP.
# Run: python tools/pieces/clean.py <folder with wK.png ... bP.png> img/pieces/<set name> [--redraw-lines]
# --redraw-lines also redraws the lines inside each piece at the same width. Use it when the
#   pieces are light or mid-grey inside (like Cartoon); leave it off when the fill is nearly as dark
#   as the outline (like Wooden's black pieces), or it mistakes the fill for lines.
# Needs Python 3 with Pillow and numpy. Takes a few minutes with --redraw-lines.
import sys, os
import numpy as np
from PIL import Image, ImageFilter, ImageDraw

HEIGHT = {'K': 0.80, 'Q': 0.79, 'R': 0.72, 'B': 0.77, 'N': 0.76, 'P': 0.64}  # share of the square
MAX_WIDTH = 0.9    # wide pieces are shrunk to fit this share of the square instead
BOTTOM = 0.91      # where every piece's base sits
LINE = 6           # outline width in output pixels (out of 256)
INK = np.array([22, 22, 22.])
U = 4              # work at 4x size for smooth edges

def binary(alpha, k):
    m = Image.fromarray(((alpha > 128) * 255).astype('uint8'))
    return np.array(m.filter(ImageFilter.MinFilter(k)).filter(ImageFilter.MaxFilter(k))) > 0

def shift(a, dy, dx):
    r = np.zeros_like(a); H, W = a.shape[:2]
    r[max(dy, 0):H + min(dy, 0), max(dx, 0):W + min(dx, 0)] = a[max(-dy, 0):H + min(-dy, 0), max(-dx, 0):W + min(-dx, 0)]
    return r

def depth(m, most):  # how far each pixel is inside the shape, up to `most`
    d = np.zeros(m.shape); cur = Image.fromarray((m * 255).astype('uint8'))
    for _ in range(most):
        d += np.array(cur) > 0; cur = cur.filter(ImageFilter.MinFilter(3))
    return d

def flood(m, x, y):  # the connected part of m that contains (x, y)
    im = Image.fromarray((m * 255).astype('uint8')).copy()
    ImageDraw.floodfill(im, (int(x), int(y)), 128)
    return np.array(im) == 128

def thin(b):  # Zhang-Suen thinning: a line one pixel wide down the middle of b
    ys, xs = np.nonzero(b)
    if not len(ys): return b.copy()
    y0, x0 = max(ys.min() - 1, 0), max(xs.min() - 1, 0)
    c = b[y0:ys.max() + 2, x0:xs.max() + 2].astype(np.uint8)
    changed = True
    while changed:
        changed = False
        for step in (0, 1):
            P = [shift(c, -1, 0), shift(c, -1, 1), shift(c, 0, 1), shift(c, 1, 1), shift(c, 1, 0), shift(c, 1, -1), shift(c, 0, -1), shift(c, -1, -1)]
            B = sum(P); A = sum(((P[i] == 0) & (P[(i + 1) % 8] == 1)).astype(int) for i in range(8))
            c1 = P[0] * P[2] * P[4] == 0 if step == 0 else P[0] * P[2] * P[6] == 0
            c2 = P[2] * P[4] * P[6] == 0 if step == 0 else P[0] * P[4] * P[6] == 0
            rm = (c == 1) & (B >= 2) & (B <= 6) & (A == 1) & c1 & c2
            if rm.any(): c[rm] = 0; changed = True
    out = np.zeros(b.shape, bool); out[y0:y0 + c.shape[0], x0:x0 + c.shape[1]] = c.astype(bool)
    return out

def widen(m, r):
    out = m.copy()
    for dy in range(-r, r + 1):
        for dx in range(-r, r + 1):
            if dy * dy + dx * dx <= r * r + r: out |= shift(m, dy, dx)
    return out

def fill_in(rgb, known, m):  # colour the unknown pixels from their known neighbours
    col = rgb.copy(); col[~known] = 0
    for _ in range(200):
        todo = m & ~known
        if not todo.any(): break
        k = known.astype(float)
        s = sum(shift(col * k[:, :, None], dy, dx) for dy in (-1, 0, 1) for dx in (-1, 0, 1))
        c = sum(shift(k, dy, dx) for dy in (-1, 0, 1) for dx in (-1, 0, 1))
        new = todo & (c > 0)
        col[new] = s[new] / c[new][:, None]; known = known | new
    return col

def clean(path, kind, redraw):
    a0 = np.array(Image.open(path).convert('RGBA'))
    m0 = binary(a0[:, :, 3], 5)
    d0 = depth(m0, 40); y, x = np.unravel_index(np.argmax(d0), d0.shape)
    m0 = flood(m0, x, y)  # just the piece, without stray specks
    a0[:, :, 3] = np.where(np.array(Image.fromarray((m0 * 255).astype('uint8')).filter(ImageFilter.MaxFilter(5))) > 0, a0[:, :, 3], 0)
    ys, xs = np.nonzero(m0); x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
    N = 256 * U; W = LINE * U
    f = min(HEIGHT[kind] * N / (y1 - y0), MAX_WIDTH * N / (x1 - x0))
    crop = Image.fromarray(a0).crop((x0 - 6, y0 - 6, x1 + 6, y1 + 6))
    a = np.array(crop.resize((round(crop.width * f), round(crop.height * f)), Image.BICUBIC)).astype(float)
    m = binary(a[:, :, 3], 5)
    dd = depth(m, W + 4 * U)
    ink = dd <= W  # the outer outline, the same width all round
    rgb = a[:, :, :3]
    if redraw:
        dark = (rgb.mean(2) < 50) & m
        inner = dark & (dd > W + 2 * U)
        redo = np.zeros_like(inner); keep = np.zeros_like(inner); left = inner.copy()
        while left.any():  # long thin marks are lines to redraw; blobs like eyes stay as drawn
            ys, xs = np.nonzero(left); part = flood(left, xs[0], ys[0]); left &= ~part
            length = thin(part).sum(); width = part.sum() / max(length, 1)
            (redo if length > 5 * width and part.sum() > W * W else keep)[part] = True
        ink = (ink | widen(thin(redo), W // 2) | keep) & m
        rgb = fill_in(rgb, m & ~(dark & ~keep), m)
    rgb = np.where(ink[:, :, None], INK, rgb)
    img = Image.fromarray(np.dstack([rgb, m * 255.]).clip(0, 255).astype('uint8'), 'RGBA')
    img = img.crop(img.getbbox())
    img = img.resize((round(img.width / U), round(img.height / U)), Image.LANCZOS)
    out = Image.new('RGBA', (256, 256), (0, 0, 0, 0))
    out.paste(img, ((256 - img.width) // 2, round(256 * BOTTOM) - img.height), img)
    return out

if __name__ == '__main__':
    src, dst = sys.argv[1], sys.argv[2]
    redraw = '--redraw-lines' in sys.argv
    os.makedirs(dst, exist_ok=True)
    for p in ['wK', 'wQ', 'wR', 'wB', 'wN', 'wP', 'bK', 'bQ', 'bR', 'bB', 'bN', 'bP']:
        clean(os.path.join(src, p + '.png'), p[1], redraw).save(os.path.join(dst, p + '.webp'), 'WEBP', quality=90, method=6)
        print(p, 'done', flush=True)
