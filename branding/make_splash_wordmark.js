/* Renders the brand wordmark ("369 NUMIS", same style as web/src/lib/BrandWordmark.jsx and type.css) with the real
   Cormorant Garamond 700 into android/app/src/main/res/drawable-nodpi/splash_wordmark.png (for the dark looks) and
   splash_wordmark_light.png (for Pearl White: deeper gold, navy NUMIS), 3x, transparent, for the app's native splash. Run from the repo root after `cd web && npm ci`:  node branding/make_splash_wordmark.js */
const path = require('path');
const fs = require('fs');
const os = require('os');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');
const font = path.join(root, 'web/node_modules/@fontsource/cormorant-garamond/files/cormorant-garamond-latin-700-normal.woff2');
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wm-'));
  fs.copyFileSync(font, path.join(dir, 'cg700.woff2'));
  const page = (grad, word) => `<!doctype html><style>@font-face{font-family:"CG";font-weight:700;src:url("cg700.woff2") format("woff2")}
html,body{margin:0;background:transparent}
.bwm{display:inline-flex;align-items:baseline;gap:.14em;white-space:nowrap;line-height:1.15;font-family:"CG";font-weight:700;font-size:44px;padding:4px 6px 10px}
.n{background:${grad};-webkit-background-clip:text;background-clip:text;color:transparent;letter-spacing:.01em}
.w{font-size:.5em;letter-spacing:.26em;margin-right:-.13em;color:${word}}</style><span class="bwm" id="m"><b class="n">369</b><b class="w">NUMIS</b></span>`;
  const out = [
    ['splash_wordmark.png', page('linear-gradient(180deg,#F3DDA0 0%,#D4AF62 55%,#9E7A36 100%)', '#F5F0E5')],
    ['splash_wordmark_light.png', page('linear-gradient(180deg,#C9A256 0%,#A9853E 55%,#7A5B22 100%)', '#14243A')]
  ];
  const b = await chromium.launch();
  const pg = await b.newPage({ viewport: { width: 600, height: 200 }, deviceScaleFactor: 3 });
  for (const [name, html] of out) {
    fs.writeFileSync(path.join(dir, 'w.html'), html);
    await pg.goto('file://' + path.join(dir, 'w.html'));
    await pg.evaluate(() => document.fonts.ready);
    if (!(await pg.evaluate(() => document.fonts.check('700 44px CG')))) throw new Error('font did not load');
    await (await pg.$('#m')).screenshot({ path: path.join(root, 'android/app/src/main/res/drawable-nodpi/' + name), omitBackground: true });
  }
  await b.close();
  console.log('written splash_wordmark.png and splash_wordmark_light.png');
})().catch((e) => { console.error(e); process.exit(1); });
