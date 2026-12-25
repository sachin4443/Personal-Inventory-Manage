/* Browser test of the product manager: filter menu, editable table (price, category with "+ New", no sub category anywhere, photos),
   change many at once, and delete in one step. Run: node test/e2e/items.js (needs a local PostgreSQL). Screenshots go to $SHOTS. */
const path = require('path');
const os = require('os');
const S = path.resolve(__dirname, '..', '..');
const { startServer, Client2, register } = require(S + '/test/helpers');
const { chromium } = require('playwright');
const OUT = process.env.SHOTS || os.tmpdir();
const PNG = Buffer.from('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7LbYa7Hf4qDFYYujFsctTlqctjhrcd7iosVli6sW1y1uWty2uGtx3+KhhRaPLZ5aPLd4afHa4q3Fe4uPFp8tvlp8t/hp8dvyF2g10Gqw1VCr4VYjrUZbjbUabzXRarLVVKvpVjOtZlvNtZpvtdBqsdVSq+VWK61WW621Wm+10Wqz1Var7VY7rXZb7bXab3XQ6rDVUavjVietTludtTpvddHqstVVq+tWN61uW921um/10Eqrx1ZPrZ5bvbR6bfXW6r3VR6vPVl+tvlv9tPpt/Qu0GWgz2GaozXCbkTajbcbajLeZaDPZZqrNdJuZNrNt5trMt1los9hmqc1ym5U2q23W2qy32Wiz2WarzXabnTa7bfba7Lc5aHPY5qjNcZuTNqdtztqct7loc9nmqs11m5s2t23u2ty3eWijzWObpzbPbV7avLZ5a/Pe5qPNZ5uvNt9tftr8tv0F2g20G2w31G643Ui70XZj7cbbTbSbbDfVbrrdTLvZdnPt5tsttFtst9Ruud1Ku9V2a+3W222022y31W673U673XZ77fbbHbQ7bHfU7rjdSbvTdmftzttdtLtsd9Xuut1Nu9t2d+3u2z200+6x3VO753Yv7V7bvbV7b/fR7rPdV7vvdj/tftv/Ah0GOgx2GOow3GGkw2iHsQ7jHSY6THaY6jDdYabDbIe5DvMdFjosdljqsNxhpcNqh7UO6x02Omx22Oqw3WGnw26HvQ77HQ46HHY46nDc4aTDaYezDucdLjpcdrjqcN3hpsNth7sO9x0eOujw2OGpw3OHlw6vHd46vHf46PDZ4avDd4efDr8df4FOA50GOw11Gu400mm001in8U4TnSY7TXWa7jTTabbTXKf5TgudFjstdVrutNJptdNap/VOG502O2112u6002m3016n/U4HnQ47HXU67nTS6bTTWafzThedLjtddbrudNPpttNdp/tOD510euz01Om500un105vnd47fXT67PTV6bvTT6ffzr9Al4Eug12Gugx3Geky2mWsy3iXiS6TXaa6THeZ6TLbZa7LfJeFLotdlrosd1npstplrct6l40um122umx32emy22Wvy36Xgy6HXY66HHc56XLa5azLeZeLLpddrrpcd7npctvlrst9l4cuujx2eery3OWly2uXty7vXT66fHb56vLd5afLb9dfoNtAt8FuQ92Gu410G+021m2820S3yW5T3aa7zXSb7TbXbb7bQrfFbkvdlrutdFvtttZtvdtGt81uW922u+102+22122/20G3w25H3Y67nXQ77XbW7bzbRbfLblfdrrvddLvtdtftvttDN90euz11e+720u2121u3924f3T67fXX77vbT7bf7L9BjoMdgj6Eewz1Geoz2GOsx3mOix2SPqR7TPWZ6zPaY6zHfY6HHYo+lHss9Vnqs9ljrsd5jo8dmj60e2z12euz22Oux3+Ogx2GPox7HPU56nPY463He46LHZY+rHtc9bnrc9rjrcd/joYcejz2eejz3eOnx2uOtx3uPjx6fPb56fPf46fHb8xfoNdBrsNdQr+FeI71Ge431Gu810Wuy11Sv6V4zvWZ7zfWa77XQa7HXUq/lXiu9Vnut9VrvtdFrs9dWr+1eO712e+312u910Ouw11Gv414nvU57nfU673XR67LXVa/rXje9bnvd9brv9dBLr8deT72ee730eu311uu910evz15fvb57/fT67f0L9BnoM9hnqM9wn5E+o33G+oz3megz2Weqz3SfmT6zfeb6zPdZ6LPYZ6nPcp+VPqt91vqs99nos9lnq892n50+u332+uz3Oehz2Oeoz3Gfkz6nfc76nPe56HPZ56rPdZ+bPrd97vrc93noo89jn6c+z31e+rz2eevz3uejz2efrz7ffX76/Pb9BfoN9BvsN9RvuN9Iv9F+Y/3G+030m+w31W+630y/2X5z/eb7LfRb7LfUb7nfSr/Vfmv91vtt9Nvst9Vvu99Ov91+e/32+x30O+x31O+430m/035n/c77XfS77HfV77rfTb/bfnf97vs99NPvsd9Tv+d+L/1e+731e+/30e+z31e/734//X77/wf7nFGliFNPSgAAAABJRU5ErkJggg==', 'base64');

(async () => {
  const srv = await startServer();
  const owner = new Client2(srv.base);
  await register(srv, owner, 'owner@example.com', 'Sita Ram', 'Sita Coins');
  const mk = async (b) => (await owner.post('/api/items', { openingStock: 1, ...b })).data;
  const a = await mk({ name: '10 Rupees 1986', salePrice: 350, costPrice: 120 });
  const b = await mk({ name: '1 Rupee 1985', salePrice: 0 });
  const c = await mk({ name: '1/4 Anna 1939', salePrice: 75 });
  const d = await mk({ name: '500 Rupees fancy 786', salePrice: 2500, costPrice: 900 });
  const e = await mk({ name: 'Old coin set', salePrice: 1200 });
  // a and d have photos (d has two)
  for (const [id, n] of [[a.id, 1], [d.id, 2]]) {
    for (let k = 0; k < n; k++) {
      const fd = new FormData(); fd.append('ownerType', 'item'); fd.append('ownerId', String(id)); fd.append('kind', 'photo');
      fd.append('file', new Blob([PNG], { type: 'image/png' }), `p${k}.png`);
      await owner.req('POST', '/api/files', fd);
    }
  }
  await owner.post('/api/txns', { type: 'sale', partyName: 'Ramesh', lines: [{ itemId: e.id, qty: 1, rate: 1200 }], paid: 1200 });

  const browser = await chromium.launch();
  const errors = [];
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 860 } });
  await ctx.addCookies([{ name: 'sh_session', value: owner.cookie.split('=')[1], url: srv.base }]);
  const page = await ctx.newPage();
  page.on('pageerror', (x) => errors.push('page error: ' + x.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/status of 409|status of 404/.test(m.text())) errors.push('console: ' + m.text()); });
  const shot = (p, n) => p.screenshot({ path: path.join(OUT, `items-${n}.png`) });
  const item = async (id) => (await owner.get('/api/items/' + id)).data;
  const rowsShown = () => page.locator('.itable tbody tr').count();

  // 1. the table is the default on a computer
  await page.goto(srv.base + '/items');
  await page.waitForSelector('.itable');
  if (await rowsShown() !== 5) errors.push('table rows: ' + await rowsShown());
  await page.waitForFunction(() => [...document.querySelectorAll('.tphoto img')].every((i) => i.complete));
  await shot(page, '01-table');

  // 2. edit the price in the table: Enter saves
  const price = page.getByLabel(`Sale price of ${b.code}`);
  await price.fill('149');
  await price.press('Enter');
  await page.waitForSelector('.cell-wrap.ok');
  if (Number((await item(b.id)).sale_price) !== 149) errors.push('price not saved from the table');

  // 3. "+ New category…" right in the row
  await page.getByLabel('Category').nth(0).selectOption({ label: '+ New category…' });
  await page.getByLabel('Category name').fill('Banknote');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.waitForFunction(() => !document.querySelector('.sheet'));
  await page.waitForTimeout(400);
  const firstId = Number((await page.locator('.itable tbody tr').first().locator('.tcode').textContent()).split(' ')[0].replace(/\D/g, '')) || null;
  const first = (await owner.get('/api/items?sort=name')).data[0];
  if (first.category !== 'Banknote') errors.push('new category not set on the row: ' + JSON.stringify(first.category) + ' ' + firstId);
  // sub categories are not used any more: no column, no filter, no field
  if (await page.getByLabel('Sub category').count()) errors.push('a sub category control is still shown in the table');
  if (await page.locator('th', { hasText: /Sub category/i }).count()) errors.push('sub category column still shown');
  await shot(page, '02-table-category');

  // 4. photos from the table
  await page.getByLabel(`Photos of ${c.code}`).click();
  await page.waitForSelector('text=Photos · ' + c.code);
  await page.locator('.sheet input[type=file]').first().setInputFiles({ name: 'c.png', mimeType: 'image/png', buffer: require('./photo').bigPhoto() });
  await page.waitForFunction(() => document.querySelectorAll('.sheet .gallery img').length === 1);
  await shot(page, '03-photo-sheet');
  await page.keyboard.press('Escape');
  await page.waitForFunction((code) => document.querySelector(`[aria-label="Photos of ${code}"] img`), c.code);

  // 5. filters: quick chip, menu (price range, photos, date), removable chips
  await page.getByRole('button', { name: 'No photo' }).first().click();
  await page.waitForFunction(() => document.querySelectorAll('.itable tbody tr').length === 2); // b, e
  await page.getByRole('button', { name: 'No photo' }).first().click();
  await page.getByRole('button', { name: 'Filters' }).click();
  await page.getByRole('button', { name: /^2\+ photos/ }).click();
  await page.waitForFunction(() => document.querySelectorAll('.itable tbody tr').length === 1);
  await page.getByRole('button', { name: /^Any$/ }).first().click(); // photos: any
  await page.getByRole('button', { name: '₹100–500' }).click();
  await page.waitForFunction(() => document.querySelectorAll('.itable tbody tr').length === 2); // a 350, b 149
  await page.getByRole('button', { name: 'Today' }).click();
  if (await page.locator('.sheet').getByLabel('Sub category').count()) errors.push('sub category still in the filter menu');
  await shot(page, '04-filter-menu');
  await page.getByRole('button', { name: /^Show 2 items/ }).click();
  await page.waitForSelector('.fchip');
  await shot(page, '05-filtered');
  await page.getByRole('button', { name: 'Clear all' }).click();
  await page.waitForFunction(() => document.querySelectorAll('.itable tbody tr').length === 5);
  if (!/items$/.test(page.url())) errors.push('filters not cleared from the URL: ' + page.url());

  // 6. change many at once: category + 10% price
  await page.getByLabel(`Select ${c.code}`).check();
  await page.getByLabel(`Select ${d.code}`).check();
  await page.getByRole('button', { name: /Edit/ }).click();
  await page.getByText('Change category', { exact: true }).click();
  await page.locator('.sheet').getByLabel('Category', { exact: true }).selectOption({ label: '+ New category…' });
  await page.getByLabel('Category name').fill('Coin');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByLabel('or change price by %').fill('10');
  await shot(page, '06-bulk-edit');
  await page.getByRole('button', { name: /Apply to 2 item/ }).click();
  await page.waitForSelector('text=2 item(s) changed');
  const cc = await item(c.id); const dd = await item(d.id);
  if (cc.category !== 'Coin' || dd.category !== 'Coin') errors.push('bulk category');
  if (Number(dd.sale_price) !== 2750) errors.push('bulk price % ' + dd.sale_price);

  // 7. delete from the table: one tap (Undo for a few seconds)
  await page.getByLabel(`Delete ${b.code}`).click();
  await page.waitForFunction(() => document.querySelectorAll('.itable tbody tr').length === 4);
  await page.waitForTimeout(5600);
  if ((await owner.get('/api/items/' + b.id)).status !== 404) errors.push('table delete');

  // 8. delete an item that is in a bill from its own page: one tap, back on the list
  await page.goto(srv.base + '/items/' + e.id);
  await page.getByRole('button', { name: 'Delete item' }).click();
  await page.waitForURL(/\/items$/);
  await page.waitForSelector('.itable');
  if (await page.getByText('Old coin set').count()) errors.push('deleted item still listed');
  await page.waitForTimeout(5600); // deleted on the server once the Undo time is over
  if ((await owner.get('/api/items/' + e.id)).status !== 404) errors.push('detail delete');

  // 9. categories page: categories only (no sub categories, no "+ Sub"); phone: cards + filter menu
  await page.goto(srv.base + '/categories');
  await page.waitForSelector('text=Banknote');
  if (await page.getByRole('button', { name: /^Sub$/ }).count()) errors.push('"+ Sub" still on the categories page');
  await shot(page, '07-categories');
  const phone = await browser.newContext({ viewport: { width: 400, height: 860 }, deviceScaleFactor: 2 });
  await phone.addCookies([{ name: 'sh_session', value: owner.cookie.split('=')[1], url: srv.base }]);
  const pp = await phone.newPage();
  pp.on('pageerror', (x) => errors.push('phone page error: ' + x.message));
  await pp.evaluate(() => 0);
  await pp.goto(srv.base + '/items');
  await pp.evaluate(() => localStorage.removeItem('sh_items_view'));
  await pp.reload();
  await pp.waitForSelector('.list .row');
  await shot(pp, '08-phone-list');
  await pp.getByRole('button', { name: 'Filters' }).click();
  await pp.waitForSelector('text=Date added');
  await pp.waitForTimeout(600);
  await shot(pp, '09-phone-filters');
  await pp.keyboard.press('Escape');
  await pp.waitForTimeout(400);
  await pp.locator('.view-switch button').nth(1).click();
  await pp.waitForSelector('.itable');
  await shot(pp, '10-phone-table');

  // 10. phone with touch (as in the Android app): delete from the item page with taps, an item that is in a bill
  const f = await mk({ name: 'Touch delete test', salePrice: 50 });
  await owner.post('/api/txns', { type: 'sale', partyName: 'Ramesh', lines: [{ itemId: f.id, qty: 1, rate: 50 }], paid: 50 });
  const tp = await browser.newContext({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true });
  await tp.addCookies([{ name: 'sh_session', value: owner.cookie.split('=')[1], url: srv.base }]);
  const tt = await tp.newPage();
  tt.on('pageerror', (x) => errors.push('touch page error: ' + x.message));
  await tt.goto(srv.base + '/items');
  await tt.locator('.list .row', { hasText: 'Touch delete test' }).tap();
  await tt.waitForURL(/\/items\/\d+$/);
  await tt.getByRole('button', { name: 'Delete item' }).tap();
  await tt.waitForURL(/\/items$/, { timeout: 5000 }).catch(() => errors.push('touch delete: did not come back to the list (' + tt.url() + ')'));
  await tt.waitForTimeout(500);
  if (await tt.getByText('Touch delete test').count()) errors.push('touch delete: item still listed');
  await tt.waitForTimeout(5600);
  if ((await owner.get('/api/items/' + f.id)).status !== 404) errors.push('touch delete: item not deleted');

  console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'OK: product manager works without errors');
  if (errors.length) process.exitCode = 1;
  await browser.close(); await srv.stop(); process.exit(process.exitCode || 0);
})().catch((x) => { console.error(x); process.exit(1); });
