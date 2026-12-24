'use strict';
/**
 * Stock-takes (Phase 2 step 5).
 *  start   – snapshot of what should be in a place (and the places inside it), or everywhere
 *  scan    – a QR label, a scanner's input, or a typed product ID; every scan is kept (who, when)
 *  finish  – the mismatch report: missing, wrong count, unexpected (recorded somewhere else), sold but here, unknown
 *  resolve – an owner or manager decides each line; only then does stock or place change (with a stock adjustment
 *            or a product-history entry that names the stock-take)
 */
const db = require('../db');
const { AppError, bad, notFound, conflict } = require('../lib/errors');
const { nextNumber } = require('./business');
const v = require('../lib/validate');

const TOKEN = /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{12}$/;
const ITEM = `i.id, i.code, i.name, i.stock, i.quantity_item, i.active, i.place_id, place_path(i.place_id) AS place`;

/** The product a scan means, in this business: a label address (…/q/TOKEN), a bare token, or a product ID. */
async function identify(c, bizId, raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  const m = /\/q\/([0-9A-Za-z]+)\/?(?:[?#].*)?$/.exec(s);
  const tok = (m ? m[1] : s).toUpperCase();
  if (m || TOKEN.test(tok)) {
    const it = await c.one(`SELECT ${ITEM} FROM items i WHERE i.business_id = $1 AND i.qr_token = $2`, [bizId, tok]);
    if (it || m) return it;
  }
  return c.one(`SELECT ${ITEM} FROM items i WHERE i.business_id = $1 AND (upper(i.code) = upper($2) OR upper(i.legacy_code) = upper($2))
    ORDER BY (upper(i.code) = upper($2)) DESC LIMIT 1`, [bizId, s]);
}

async function load(c, bizId, id, lock = false) {
  const st = await c.one(`SELECT * FROM stocktakes WHERE business_id = $1 AND id = $2${lock ? ' FOR UPDATE' : ''}`, [bizId, id]);
  if (!st) throw notFound('Stock-take not found.');
  return st;
}

/** Start: the snapshot is the active products with stock in that place (and places inside it), or all of them. */
async function start(c, bizId, userId, b) {
  const placeId = b.placeId ? v.id(b.placeId, 'place') : null;
  let placePath = '';
  if (placeId) {
    const p = await c.one('SELECT place_path(id) AS path FROM places WHERE business_id = $1 AND id = $2', [bizId, placeId]);
    if (!p) throw bad('This place no longer exists.');
    placePath = p.path;
  }
  const open = await c.one(`SELECT number FROM stocktakes WHERE business_id = $1 AND status = 'open' AND COALESCE(place_id, 0) = $2`, [bizId, placeId || 0]);
  if (open) throw conflict(`Stock-take #${open.number} of ${placePath || 'everything'} is still open. Finish or cancel it first.`);
  const number = await nextNumber(c, bizId, 'stocktake');
  const st = await c.one(`INSERT INTO stocktakes(business_id, number, place_id, place_path, note, started_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
    [bizId, number, placeId, placePath, v.str(b.note, { field: 'Note', max: 300 }), userId]);
  await c.q(`INSERT INTO stocktake_expected(stocktake_id, item_id, qty, quantity_item, place_id)
    SELECT $2, i.id, i.stock, i.quantity_item, i.place_id FROM items i
    WHERE i.business_id = $1 AND i.active AND i.stock > 0
      AND ($3::bigint IS NULL OR i.place_id IN (WITH RECURSIVE dn(id) AS (SELECT id FROM places WHERE id = $3 UNION ALL SELECT p.id FROM places p JOIN dn ON p.parent_id = dn.id) SELECT id FROM dn))`,
  [bizId, st.id, placeId]);
  return st;
}

/** Live numbers: expected pieces/products, found, extra (unexpected, sold or unknown). */
async function totals(c, stId) {
  return c.one(`SELECT
      (SELECT count(*)::int FROM stocktake_expected WHERE stocktake_id = $1) AS expected,
      (SELECT count(DISTINCT s.item_id)::int FROM stocktake_scans s JOIN stocktake_expected e ON e.stocktake_id = s.stocktake_id AND e.item_id = s.item_id
        WHERE s.stocktake_id = $1 AND s.result IN ('ok', 'again', 'count')) AS found,
      (SELECT count(DISTINCT COALESCE(s.item_id::text, 'raw:' || upper(s.raw)))::int FROM stocktake_scans s
        WHERE s.stocktake_id = $1 AND s.result IN ('unexpected', 'sold', 'unknown')) AS extra,
      (SELECT count(*)::int FROM stocktake_scans WHERE stocktake_id = $1) AS scans`, [stId]);
}

const MSG = {
  ok: (it) => `${it.code} · ${it.name}`,
  again: (it) => `${it.code} was already scanned – counted once`,
  count: (it, n) => `${it.code}: ${n} counted`,
  unexpected: (it) => `${it.code} is not expected here${it.place ? ` – recorded in ${it.place}` : ' – it has no place yet'}`,
  sold: (it) => `${it.code} is recorded as sold (or out of stock) but is here`,
  unknown: () => 'Unknown label – no product of yours has this code'
};

/** One scan (or a count for a quantity item). A scan resent with the same clientKey is kept once. */
async function scan(c, bizId, stId, userId, b) {
  const st = await load(c, bizId, stId, true);
  if (st.status !== 'open') throw bad('This stock-take is finished. Start a new one to scan again.');
  const raw = v.str(b.raw, { field: 'Scan', max: 300, required: true });
  const clientKey = b.clientKey ? v.str(b.clientKey, { field: 'Scan id', max: 80 }) : null;
  if (clientKey) {
    const prev = await c.one('SELECT result, item_id, counted FROM stocktake_scans WHERE stocktake_id = $1 AND client_key = $2', [st.id, clientKey]);
    if (prev) return { ...(await describe(c, bizId, prev)), repeated: true, totals: await totals(c, st.id) };
  }
  const counted = b.counted === undefined || b.counted === null || b.counted === '' ? null : v.round3(v.num(b.counted, { field: 'Count', min: 0, max: 1e7 }));
  const it = await identify(c, bizId, raw);
  let result;
  if (!it) result = 'unknown';
  else {
    const exp = await c.one('SELECT qty, quantity_item FROM stocktake_expected WHERE stocktake_id = $1 AND item_id = $2', [st.id, it.id]);
    const seen = await c.one(`SELECT 1 FROM stocktake_scans WHERE stocktake_id = $1 AND item_id = $2 AND result <> 'count' LIMIT 1`, [st.id, it.id]);
    if (exp) result = counted !== null && it.quantity_item ? 'count' : seen && !it.quantity_item ? 'again' : 'ok';
    else if (counted !== null && it.quantity_item && Number(it.stock) > 0) result = 'unexpected';
    else result = seen ? 'again' : Number(it.stock) > 0 ? 'unexpected' : 'sold';
    if (!exp && seen && result === 'again') {
      const first = await c.one(`SELECT result FROM stocktake_scans WHERE stocktake_id = $1 AND item_id = $2 ORDER BY id LIMIT 1`, [st.id, it.id]);
      result = first.result === 'sold' || first.result === 'unexpected' ? first.result : 'again';
    }
  }
  try {
    await c.q(`INSERT INTO stocktake_scans(stocktake_id, raw, item_id, counted, result, client_key, user_id) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [st.id, raw, it ? it.id : null, it && it.quantity_item ? counted : null, result, clientKey, userId]);
  } catch (e) {
    if (e.code === '23505' && clientKey) throw new AppError(409, 'RETRY', 'This scan was just saved. Please try again.');
    throw e;
  }
  const out = await describe(c, bizId, { result, item_id: it && it.id, counted });
  const exp = it ? await c.one('SELECT qty FROM stocktake_expected WHERE stocktake_id = $1 AND item_id = $2', [st.id, it.id]) : null;
  return { ...out, needsCount: !!(it && it.quantity_item && exp && result === 'ok'), totals: await totals(c, st.id) };
}

async function describe(c, bizId, s) {
  const it = s.item_id ? await c.one(`SELECT ${ITEM} FROM items i WHERE i.business_id = $1 AND i.id = $2`, [bizId, s.item_id]) : null;
  return { result: s.result, item: it && { id: Number(it.id), code: it.code, name: it.name, place: it.place, quantityItem: it.quantity_item }, message: MSG[s.result](it || {}, Number(s.counted)) };
}

/** Finish: make the mismatch report. With nothing to resolve the stock-take is closed at once. */
async function finish(c, bizId, stId, userId) {
  const st = await load(c, bizId, stId, true);
  if (st.status !== 'open') throw bad('This stock-take is already finished.');
  const expected = await c.many(`SELECT e.item_id, e.qty, e.quantity_item,
      (SELECT count(*) FROM stocktake_scans s WHERE s.stocktake_id = e.stocktake_id AND s.item_id = e.item_id AND s.result IN ('ok', 'again'))::int AS scans,
      (SELECT s.counted FROM stocktake_scans s WHERE s.stocktake_id = e.stocktake_id AND s.item_id = e.item_id AND s.result = 'count' ORDER BY s.id DESC LIMIT 1) AS counted
    FROM stocktake_expected e WHERE e.stocktake_id = $1`, [st.id]);
  const add = (kind, o) => c.q(`INSERT INTO stocktake_lines(stocktake_id, kind, item_id, raw, expected, found, item_place) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [st.id, kind, o.item_id || null, o.raw || '', o.expected ?? null, o.found ?? null, o.place || '']);
  for (const e of expected) {
    const exp = Number(e.qty);
    if (!e.quantity_item) { if (!e.scans) await add('missing', { item_id: e.item_id, expected: exp, found: 0 }); continue; }
    const found = e.counted !== null ? Number(e.counted) : e.scans;
    if (found === 0) await add('missing', { item_id: e.item_id, expected: exp, found: 0 });
    else if (found !== exp) await add('count', { item_id: e.item_id, expected: exp, found });
  }
  const extras = await c.many(`SELECT DISTINCT ON (COALESCE(s.item_id::text, 'raw:' || upper(s.raw))) s.item_id, s.raw, s.result, place_path(i.place_id) AS place,
      (SELECT s2.counted FROM stocktake_scans s2 WHERE s2.stocktake_id = s.stocktake_id AND s2.item_id = s.item_id AND s2.counted IS NOT NULL ORDER BY s2.id DESC LIMIT 1) AS counted
    FROM stocktake_scans s LEFT JOIN items i ON i.id = s.item_id
    WHERE s.stocktake_id = $1 AND s.result IN ('unexpected', 'sold', 'unknown') ORDER BY COALESCE(s.item_id::text, 'raw:' || upper(s.raw)), s.id`, [st.id]);
  for (const x of extras) await add(x.result, { item_id: x.item_id, raw: x.raw, found: x.counted !== null ? Number(x.counted) : 1, place: x.place || '' });
  const n = (await c.one('SELECT count(*)::int AS n FROM stocktake_lines WHERE stocktake_id = $1', [st.id])).n;
  await c.q(`UPDATE stocktakes SET status = $2, finished_by = $3, finished_at = now(), closed_at = CASE WHEN $2 = 'closed' THEN now() END WHERE id = $1`,
    [st.id, n ? 'finished' : 'closed', userId]);
  return { lines: n, status: n ? 'finished' : 'closed' };
}

const ACTIONS = { missing: ['missing', 'note'], count: ['corrected', 'note'], unexpected: ['moved', 'note'], sold: ['found', 'note'], unknown: ['note'] };

async function adjust(c, bizId, itemId, qty, reason, userId) {
  if (!qty) return;
  await c.q('INSERT INTO stock_adjustments(business_id, item_id, qty, reason, date, created_by) VALUES ($1,$2,$3,$4,CURRENT_DATE,$5)', [bizId, itemId, qty, reason, userId]);
  await c.q('UPDATE items SET stock = stock + $3, updated_at = now() WHERE business_id = $1 AND id = $2', [bizId, itemId, qty]);
}

/** Resolve one line. Each action changes only what it says, and names the stock-take. */
async function resolve(c, bizId, stId, lineId, userId, b) {
  const st = await load(c, bizId, stId, true);
  if (st.status !== 'finished') throw bad(st.status === 'open' ? 'Finish the stock-take first.' : 'This stock-take is closed.');
  const line = await c.one('SELECT * FROM stocktake_lines WHERE stocktake_id = $1 AND id = $2 FOR UPDATE', [st.id, lineId]);
  if (!line) throw notFound('Line not found.');
  if (line.resolution) throw conflict('This line was already resolved.');
  const action = v.oneOf(b.action, ACTIONS[line.kind], { field: 'Action' });
  const note = v.str(b.note, { field: 'Note', max: 500 });
  if (action === 'note' && !note) throw bad('Write what you will look into.');
  const tag = `Stock-take #${st.number}${st.place_path ? ` (${st.place_path})` : ''}`;
  const it = line.item_id ? await c.one('SELECT id, stock, quantity_item FROM items WHERE business_id = $1 AND id = $2 FOR UPDATE', [bizId, line.item_id]) : null;
  if (action !== 'note' && !it) throw bad('This product no longer exists. Add a note instead.');
  if (action === 'missing') {
    const out = it.quantity_item ? Math.min(Number(it.stock), Number(line.expected) - Number(line.found || 0)) : Math.min(Number(it.stock), 1);
    await adjust(c, bizId, it.id, -out, `${tag}: missing`, userId);
  } else if (action === 'corrected') {
    await adjust(c, bizId, it.id, Number(line.found) - Number(line.expected), `${tag}: counted ${Number(line.found)}, expected ${Number(line.expected)}`, userId);
  } else if (action === 'found') {
    const back = it.quantity_item ? Number(line.found || 1) : Math.max(0, 1 - Number(it.stock));
    await adjust(c, bizId, it.id, back, `${tag}: found – put back in stock`, userId);
    if (st.place_id) await db.actor.as('stocktake', () => c.q('UPDATE items SET place_id = $3, updated_at = now() WHERE business_id = $1 AND id = $2', [bizId, it.id, st.place_id]));
  } else if (action === 'moved') {
    if (!st.place_id) throw bad('This stock-take covered everything, so there is no place to move it to. Change its place in Edit, or add a note.');
    await db.actor.as('stocktake', () => c.q('UPDATE items SET place_id = $3, updated_at = now() WHERE business_id = $1 AND id = $2', [bizId, it.id, st.place_id]));
  }
  await c.q(`UPDATE stocktake_lines SET resolution = $2, resolution_note = $3, resolved_by = $4, resolved_at = now() WHERE id = $1`, [line.id, action, note, userId]);
  const left = (await c.one('SELECT count(*)::int AS n FROM stocktake_lines WHERE stocktake_id = $1 AND resolution IS NULL', [st.id])).n;
  if (!left) await c.q(`UPDATE stocktakes SET status = 'closed', closed_at = now() WHERE id = $1`, [st.id]);
  return { left, status: left ? 'finished' : 'closed' };
}

async function cancel(c, bizId, stId) {
  const st = await load(c, bizId, stId, true);
  if (st.status !== 'open') throw bad('Only an open stock-take can be cancelled.');
  await c.q(`UPDATE stocktakes SET status = 'cancelled', closed_at = now() WHERE id = $1`, [st.id]);
  return { status: 'cancelled' };
}

const who = (col) => `(SELECT COALESCE(NULLIF(u.name, ''), u.email) FROM users u WHERE u.id = ${col})`;

async function list(c, bizId) {
  return c.many(`SELECT s.id, s.number, s.place_id, s.place_path, s.status, s.note, s.started_at, s.finished_at, s.closed_at, ${who('s.started_by')} AS started_by_name,
      (SELECT count(*)::int FROM stocktake_expected e WHERE e.stocktake_id = s.id) AS expected,
      (SELECT count(*)::int FROM stocktake_lines l WHERE l.stocktake_id = s.id) AS lines,
      (SELECT count(*)::int FROM stocktake_lines l WHERE l.stocktake_id = s.id AND l.resolution IS NULL) AS open_lines
    FROM stocktakes s WHERE s.business_id = $1 ORDER BY s.id DESC LIMIT 200`, [bizId]);
}

async function get(c, bizId, stId) {
  const st = await load(c, bizId, stId);
  // one after another: c may be a single transaction client
  const t = await totals(c, st.id);
  const [expected, scans, lines] = [
    await c.many(`SELECT e.item_id, e.qty, e.quantity_item, i.code, i.name, place_path(e.place_id) AS place,
        EXISTS (SELECT 1 FROM stocktake_scans s WHERE s.stocktake_id = e.stocktake_id AND s.item_id = e.item_id AND s.result IN ('ok', 'again', 'count')) AS found,
        (SELECT s.counted FROM stocktake_scans s WHERE s.stocktake_id = e.stocktake_id AND s.item_id = e.item_id AND s.result = 'count' ORDER BY s.id DESC LIMIT 1) AS counted
      FROM stocktake_expected e JOIN items i ON i.id = e.item_id WHERE e.stocktake_id = $1 ORDER BY found, i.code`, [st.id]),
    await c.many(`SELECT s.id, s.raw, s.item_id, i.code, i.name, s.counted, s.result, s.scanned_at, ${who('s.user_id')} AS by_name
      FROM stocktake_scans s LEFT JOIN items i ON i.id = s.item_id WHERE s.stocktake_id = $1 ORDER BY s.id DESC LIMIT 500`, [st.id]),
    await c.many(`SELECT l.*, i.code, i.name, ${who('l.resolved_by')} AS resolved_by_name FROM stocktake_lines l LEFT JOIN items i ON i.id = l.item_id WHERE l.stocktake_id = $1 ORDER BY l.id`, [st.id])
  ];
  return { ...st, started_by_name: (await c.one(`SELECT ${who('$1::bigint')} AS n`, [st.started_by])).n, totals: t, expected, scans, lines, actions: ACTIONS };
}

const KIND_LABEL = { missing: 'Missing', count: 'Wrong count', unexpected: 'Not expected here', sold: 'Sold but here', unknown: 'Unknown label' };
const RES_LABEL = { moved: 'Moved to this place', missing: 'Marked missing', corrected: 'Stock corrected', found: 'Put back in stock', note: 'Note only' };

/** Report rows: every expected piece (found or not), then extra scans, with the decision taken on each line. */
async function reportRows(c, bizId, stId) {
  const d = await get(c, bizId, stId);
  const byItem = new Map(d.lines.filter((l) => l.item_id).map((l) => [Number(l.item_id), l]));
  const res = (l) => (l ? (l.resolution ? RES_LABEL[l.resolution] + (l.note ? ' – ' + l.note : '') : 'Not decided yet') : '');
  const rows = d.expected.map((e) => {
    const l = byItem.get(Number(e.item_id));
    const found = e.quantity_item ? (e.counted == null ? (e.found ? '' : '0') : String(Number(e.counted))) : (e.found ? '1' : '0');
    return { code: e.code, name: e.name, place: e.place || '', expected: String(Number(e.qty)), found, result: l ? KIND_LABEL[l.kind] : (e.found ? 'Found' : (d.status === 'open' ? 'Not scanned yet' : 'Found')), decision: res(l) };
  });
  for (const l of d.lines.filter((x) => ['unexpected', 'sold', 'unknown'].includes(x.kind))) {
    rows.push({ code: l.code || '', name: l.name || l.note || '', place: l.item_place || '', expected: '0', found: String(Number(l.found || 1)), result: KIND_LABEL[l.kind], decision: res(l) });
  }
  return { st: d, rows };
}

module.exports = { identify, start, scan, finish, resolve, cancel, list, get, totals, reportRows, ACTIONS };
