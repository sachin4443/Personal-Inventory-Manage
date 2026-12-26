"""369 Numis cover for a Reference Library book.  python3 scripts/library-cover.py <title> <years> <out.webp> [logo.webp]
Navy and gold, the coin logo, the title and a small credit line. 1240 x 1754 (A4)."""
import sys
from PIL import Image, ImageDraw, ImageFont, ImageFilter

title, years, out = sys.argv[1], sys.argv[2], sys.argv[3]
logo = sys.argv[4] if len(sys.argv) > 4 else 'web/public/img/numis-coin-logo.webp'
W, H = 1240, 1754
SERIF = '/usr/share/fonts/truetype/crosextra/Caladea-Bold.ttf'
SANS = '/usr/share/fonts/opentype/inter/Inter-Medium.otf'
SANSB = '/usr/share/fonts/opentype/inter/Inter-SemiBold.otf'
GOLD, GOLD2, NAVY, NAVY2, IVORY = (212, 175, 101), (240, 214, 150), (16, 30, 52), (24, 44, 74), (247, 241, 228)

im = Image.new('RGB', (W, H), NAVY)
d = ImageDraw.Draw(im)
for y in range(H):  # soft vertical gradient
    t = y / H
    d.line([(0, y), (W, y)], fill=tuple(round(NAVY2[i] * (1 - t) + NAVY[i] * t) for i in range(3)))
glow = Image.new('L', (W, H), 0); g = ImageDraw.Draw(glow); g.ellipse((W * .12, H * .14, W * .88, H * .56), fill=70)
im = Image.composite(Image.new('RGB', (W, H), (60, 70, 92)), im, glow.filter(ImageFilter.GaussianBlur(160)))
d = ImageDraw.Draw(im)
d.rectangle((48, 48, W - 48, H - 48), outline=GOLD, width=4)
d.rectangle((66, 66, W - 66, H - 66), outline=(150, 122, 70), width=1)

def center(y, text, font, fill, spacing=0):
    if spacing:
        w = sum(d.textlength(c, font=font) for c in text) + spacing * (len(text) - 1); x = (W - w) / 2
        for c in text: d.text((x, y), c, font=font, fill=fill); x += d.textlength(c, font=font) + spacing
    else:
        d.text(((W - d.textlength(text, font=font)) / 2, y), text, font=font, fill=fill)

center(150, '369 NUMIS', ImageFont.truetype(SANSB, 44), GOLD, spacing=14)
center(214, 'REFERENCE LIBRARY', ImageFont.truetype(SANS, 26), (190, 170, 130), spacing=8)
lg = Image.open(logo).convert('RGBA'); s = 470; lg = lg.resize((s, s), Image.LANCZOS)
sh = Image.new('L', (W, H), 0); ImageDraw.Draw(sh).ellipse(((W - s) / 2 + 10, 330, (W + s) / 2 + 10, 330 + s + 20), fill=150)
im.paste((5, 10, 20), (0, 0), sh.filter(ImageFilter.GaussianBlur(26)))
im.paste(lg, ((W - s) // 2, 310), lg)
d = ImageDraw.Draw(im)
center(870, 'PRICE GUIDE', ImageFont.truetype(SANSB, 36), GOLD, spacing=12)
d.line((W / 2 - 160, 932, W / 2 + 160, 932), fill=GOLD, width=2)
f = ImageFont.truetype(SERIF, 104)
lines, cur = [], ''
for w in title.split():
    if d.textlength((cur + ' ' + w).strip(), font=f) > W - 260: lines.append(cur); cur = w
    else: cur = (cur + ' ' + w).strip()
lines.append(cur)
y = 975
for ln in lines: center(y, ln, f, IVORY); y += 122
center(y + 18, years, ImageFont.truetype(SERIF, 64), GOLD2)
center(y + 130, 'With market estimates  ·  2025-26', ImageFont.truetype(SANS, 32), (205, 196, 176))
center(H - 196, 'KEEP YESTERDAY ALIVE', ImageFont.truetype(SANSB, 26), GOLD, spacing=9)
center(H - 138, 'Price data: Indian Coinage, 12th edition, by Sainath Reddappa. Used with permission.', ImageFont.truetype(SANS, 21), (160, 156, 146))
im.save(out, 'WEBP', quality=82, method=6)
print(out)
