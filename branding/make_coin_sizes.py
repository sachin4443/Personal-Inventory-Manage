"""Small sizes of the 369numis coin logo (web/public/img/numis-coin-logo.webp, transparent outside the coin):
chat button, chat header and reply avatars on the web, and the Android splash images.
Run: python3 branding/make_coin_sizes.py"""
from PIL import Image
src = Image.open('web/public/img/numis-coin-logo.webp').convert('RGBA')
def out(size, path, q=90):
    src.resize((size, size), Image.LANCZOS).save(path, 'WEBP', quality=q, method=6)
for s in (64, 128):
    out(s, f'web/public/img/numis-coin-logo-{s}.webp')
res = 'android/app/src/main/res/'
# in-app animated splash (shown about 200 dp wide; 512 px is sharp on xxxhdpi)
out(512, res + 'drawable-nodpi/splash_coin.webp', 92)
# the Android 12+ system splash icon (res/drawable/splash_icon.xml) reuses splash_coin with an inset
