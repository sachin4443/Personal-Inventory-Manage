"""Makes the website logo / icons and the Android launcher icon + splash logo from the navy & gold coin logo
(branding/369numis-coin-navy-gold.jpg, the coin on black).
Run: python3 branding/make_coin_logo.py   (needs Pillow and numpy)

The coin is cut out along its round edge (soft, anti-aliased), so it sits on any background.
The picture itself is not redrawn or recoloured."""
import os
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'branding', '369numis-coin-navy-gold.jpg')
WEB = os.path.join(ROOT, 'server', 'assets', 'brand')
AND = os.path.join(ROOT, 'android', 'app', 'src', 'main', 'res', 'drawable-nodpi')
NAVY = (8, 8, 8)        # #080808 royal black (app icon background, maskable icon)
PEARL = (253, 251, 247)    # #FDFBF7


def coin():
    src = Image.open(SRC).convert('RGB')
    a = np.asarray(src).astype(int)
    ys, xs = np.nonzero(a.sum(axis=2) > 120)          # everything that is not the black background
    cx, cy = (xs.min() + xs.max()) / 2, (ys.min() + ys.max()) / 2
    r = min(xs.max() - xs.min(), ys.max() - ys.min()) / 2 - 1.5
    S = 4                                               # mask drawn 4x for a smooth edge
    W, H = src.size
    m = Image.new('L', (W * S, H * S), 0)
    ImageDraw.Draw(m).ellipse(((cx - r) * S, (cy - r) * S, (cx + r) * S, (cy + r) * S), fill=255)
    m = m.resize((W, H), Image.LANCZOS)
    out = src.convert('RGBA')
    out.putalpha(m)
    box = (int(cx - r) - 1, int(cy - r) - 1, int(cx + r) + 2, int(cy + r) + 2)
    c = out.crop(box)
    side = max(c.size)
    sq = Image.new('RGBA', (side, side), (0, 0, 0, 0))
    sq.alpha_composite(c, ((side - c.width) // 2, (side - c.height) // 2))
    return sq


def fit(img, size, pad=0.0, bg=None):
    """The coin centred on a square canvas; pad = empty share on each side."""
    out = Image.new('RGBA', (size, size), bg + (255,) if bg else (0, 0, 0, 0))
    d = int(round(size * (1 - 2 * pad)))
    c = img.resize((d, d), Image.LANCZOS)
    if d < 200:
        c = c.filter(ImageFilter.UnsharpMask(radius=0.6, percent=60, threshold=2))  # small icons: keep the 369 crisp
    out.alpha_composite(c, ((size - d) // 2, (size - d) // 2))
    return out


def save(img, *parts, exact=False):
    p = os.path.join(*parts)
    if not exact and img.width >= 128:
        # 256 colours with light dithering: looks the same, a fraction of the bytes (pages load faster)
        img = img.quantize(colors=256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.FLOYDSTEINBERG)
    img.save(p, optimize=True)
    print('wrote', os.path.relpath(p, ROOT), img.size, os.path.getsize(p) // 1024, 'KB')


def monochrome(c, size, d):
    """Android 13+ themed icon: the phone colours it, so only the shape counts – the ring and the navy 369 / NUMIS."""
    a = np.asarray(c.resize((d, d), Image.LANCZOS)).astype(int)
    r, g, b, al = a[..., 0], a[..., 1], a[..., 2], a[..., 3]
    navy = (b > r + 12) & (r + g + b < 330) & (al > 200)
    yy, xx = np.mgrid[0:d, 0:d]
    rad = np.hypot(xx - d / 2, yy - d / 2) / (d / 2)
    inner = navy & (rad < 0.80)                          # the numbers and the word, not the outer band
    ring = (rad > 0.93) & (rad < 1.0)
    alpha = np.where(inner | ring, 255, 0).astype(np.uint8)
    m = Image.fromarray(alpha, 'L').filter(ImageFilter.GaussianBlur(0.6))
    out = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    layer = Image.new('RGBA', (d, d), (255, 255, 255, 255))
    layer.putalpha(m)
    out.alpha_composite(layer, ((size - d) // 2, (size - d) // 2))
    return out


def main():
    c = coin()
    # website (Admin → Logo can still replace these with an uploaded logo)
    save(fit(c, 512), WEB, 'logo.png')
    save(fit(c, 512, 0.02), WEB, 'icon-512.png')
    save(fit(c, 192, 0.02), WEB, 'icon-192.png')
    save(fit(c, 180, 0.06, NAVY), WEB, 'icon-180.png')                     # iPhone home screen: no transparency, royal black
    save(fit(c, 512, 0.12, NAVY), WEB, 'icon-maskable-512.png')            # safe zone for round / squircle masks
    save(fit(c, 64), WEB, 'favicon-64.png')
    save(fit(c, 32), WEB, 'favicon-32.png')
    # Android launcher icon: 108 dp canvas, the coin inside the 66 dp safe circle
    save(Image.new('RGBA', (432, 432), NAVY + (255,)), AND, 'ic_launcher_background.png')
    save(fit(c, 432, (432 - 286) / 2 / 432), AND, 'ic_launcher_foreground.png')  # round coin: may fill the 72 dp circle the launcher shows
    save(monochrome(c, 432, 280), AND, 'ic_launcher_monochrome.png')
    save(fit(c, 600), AND, 'splash_logo.png')


if __name__ == '__main__':
    main()
