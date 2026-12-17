"""Makes every logo / icon file of 369numis from branding/369numis-logo-source.jpg (the logo on white).
Run: python3 branding/make_brand.py   (needs Pillow and numpy)

The white background is turned into transparency (colour-to-alpha), the round frame is redrawn
sharp at any size with the logo's orange -> purple gradient, and the 369 monogram is used alone
for the small icons, where the words would be too small to read."""
import os
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'branding', '369numis-logo-source.jpg')
WEB = os.path.join(ROOT, 'server', 'assets', 'brand')
AND = os.path.join(ROOT, 'android', 'app', 'src', 'main', 'res', 'drawable-nodpi')

STOPS = [(0.0, (250, 119, 3)), (0.5, (170, 51, 57)), (1.0, (33, 10, 118))]  # from the logo's ring


def white_to_alpha(img):
    """GIMP-style colour-to-alpha for a white background: soft edges stay soft, colours stay true."""
    a = np.asarray(img.convert('RGB')).astype(np.float64)
    d = (255.0 - a) / 255.0                      # how far each channel is from white
    alpha = d.max(axis=2)
    alpha = np.clip((alpha - 0.04) / 0.96, 0, 1)  # JPEG noise near white -> fully clear
    safe = np.where(alpha > 0, alpha, 1)[..., None]
    rgb = 255.0 - (255.0 - a) / safe
    out = np.dstack([np.clip(rgb, 0, 255), alpha * 255]).astype(np.uint8)
    return Image.fromarray(out, 'RGBA')


def gradient(size):
    w, h = size
    t = np.linspace(0, 1, h)[:, None]
    cols = np.zeros((h, 1, 3))
    for (t0, c0), (t1, c1) in zip(STOPS, STOPS[1:]):
        m = ((t >= t0) & (t <= t1))[..., None]
        k = ((t - t0) / (t1 - t0))[..., None]
        cols = np.where(m, np.array(c0) + (np.array(c1) - np.array(c0)) * k, cols)
    return Image.fromarray(np.repeat(cols, w, axis=1).astype(np.uint8), 'RGB')


def ring_icon(size, mono, ring=True, bg=(255, 255, 255, 255), pad=0.0, ring_w=0.055, mono_scale=0.62, circle_bg=True):
    """A round badge: white disc, gradient ring, the 369 monogram. Drawn 4x and scaled down (sharp edges)."""
    S = size * 4
    out = Image.new('RGBA', (S, S), bg if bg else (0, 0, 0, 0))
    inset = int(S * pad)
    box = (inset, inset, S - inset, S - inset)
    if circle_bg:
        disc = Image.new('L', (S, S), 0)
        ImageDraw.Draw(disc).ellipse(box, fill=255)
        out.paste(Image.new('RGBA', (S, S), (255, 255, 255, 255)), (0, 0), disc)
    d = box[2] - box[0]
    if ring:
        rw = int(d * ring_w)
        mask = Image.new('L', (S, S), 0)
        md = ImageDraw.Draw(mask)
        md.ellipse(box, fill=255)
        md.ellipse((box[0] + rw, box[1] + rw, box[2] - rw, box[3] - rw), fill=0)
        g = gradient((S, d)).convert('RGBA')
        layer = Image.new('RGBA', (S, S), (0, 0, 0, 0))
        layer.paste(g, (0, box[1]))
        out.paste(layer, (0, 0), mask)
    mw = int(d * mono_scale)
    mh = int(mw * mono.height / mono.width)
    m = mono.resize((mw, mh), Image.LANCZOS)
    out.alpha_composite(m, ((S - mw) // 2, (S - mh) // 2 + int(d * 0.01)))
    return out.resize((size, size), Image.LANCZOS)


def save(img, *parts):
    p = os.path.join(*parts)
    img.save(p, optimize=True)
    print('wrote', os.path.relpath(p, ROOT), img.size)


def main():
    src = Image.open(SRC).convert('RGB')
    clear = white_to_alpha(src)
    full = clear.crop((134, 134, 1146, 1146))                 # ring + 369 + words
    # white inside the ring, so the black words also show on dark screens; outside stays transparent
    disc = Image.new('L', full.size, 0)
    ImageDraw.Draw(disc).ellipse((8, 8, full.width - 9, full.height - 9), fill=255)
    base = Image.new('RGBA', full.size, (0, 0, 0, 0))
    base.paste(Image.new('RGBA', full.size, (255, 255, 255, 255)), (0, 0), disc.filter(ImageFilter.GaussianBlur(1.5)))
    base.alpha_composite(full)
    full = base
    mono = clear.crop((410, 324, 870, 713))                    # the 369 monogram alone
    words = clear.crop((334, 764, 952, 946))                   # "369numis / Keep yesterday alive"

    # website: logo (login, invoices, shop), app icons, favicons
    save(full.resize((1024, 1024), Image.LANCZOS), WEB, 'logo.png')
    save(ring_icon(512, mono, bg=None), WEB, 'icon-512.png')
    save(ring_icon(192, mono, bg=None), WEB, 'icon-192.png')
    save(ring_icon(180, mono, bg=(255, 255, 255, 255), pad=0.04), WEB, 'icon-180.png')           # iPhone: no transparency
    save(ring_icon(512, mono, bg=(255, 255, 255, 255), pad=0.12), WEB, 'icon-maskable-512.png')  # Android crops a circle
    save(ring_icon(64, mono, bg=None, ring_w=0.07, mono_scale=0.68), WEB, 'favicon-64.png')
    save(ring_icon(32, mono, bg=None, ring_w=0.09, mono_scale=0.72), WEB, 'favicon-32.png')

    # Android launcher (adaptive icon 108dp = 432px; the visible part is the middle 66%)
    save(Image.new('RGBA', (432, 432), (255, 255, 255, 255)), AND, 'ic_launcher_background.png')
    save(ring_icon(432, mono, bg=None, pad=0.2, circle_bg=False), AND, 'ic_launcher_foreground.png')
    m = ring_icon(432, mono, bg=None, pad=0.2, circle_bg=False)
    a = np.asarray(m)[..., 3]
    save(Image.fromarray(np.dstack([np.full_like(a, 255)] * 3 + [a]), 'RGBA'), AND, 'ic_launcher_monochrome.png')
    # splash: the whole logo
    save(full.resize((600, 600), Image.LANCZOS), AND, 'splash_logo.png')

    # copies for people (print, social media profile picture)
    save(full.resize((1024, 1024), Image.LANCZOS), ROOT, 'branding', '369numis-logo.png')
    save(ring_icon(1024, mono, bg=(255, 255, 255, 255), pad=0.03), ROOT, 'branding', '369numis-icon-1024.png')
    save(words.resize((words.width * 2, words.height * 2), Image.LANCZOS), ROOT, 'branding', '369numis-wordmark.png')


if __name__ == '__main__':
    main()
