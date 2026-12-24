'use strict';
/* Phase 1 step 6: "Scan all stock" – the AI reads every product in the chosen scope, one at a time, in the background.
   Pause, resume, cancel. Everything is kept in the database, so after a restart it goes on with the products it had not
   finished (a product read to the end is never read again). It stops by itself when the monthly AI budget is used up. */
const db = require('../db');
const usage = require('./aiusage');
const { bad, conflict, notFound } = require('../lib/errors');

const MAX_TRIES = 3;
let delayMs = 1500; let idleMs = 15000; let timer = null; let busy = false; let stopped = true;

function scopeSql(scope) {
  const p = []; const w = [];
  if (scope.categoryId) { p.push(Number(scope.categoryId)); w.push(`(i.category_id = $${p.length + 1} OR i.subcategory_id = $${p.length + 1})`); }
  if (scope.itemIds) { p.push(scope.itemIds); w.push(`i.id = ANY($${p.length + 1}::bigint[])`); }
  if (scope.notReadDays) { p.push(Number(scope.notReadDays)); w.push(`NOT EXISTS (SELECT 1 FROM ai_runs r WHERE r.item_id = i.id AND r.status = 'done' AND r.created_at > now() - make_interval(days => $${p.length + 1}))`); }
  return { p, w: w.length ? ' AND ' + w.join(' AND ') : '' };
}
const HAS_PHOTO = `EXISTS (SELECT 1 FROM files f WHERE f.business_id = i.business_id AND f.owner_type = 'item' AND f.owner_id = i.id AND f.kind = 'photo')`;
const NO_PENDING = `NOT EXISTS (SELECT 1 FROM ai_proposals x WHERE x.item_id = i.id AND x.status = 'pending')`;

function cleanScope(s = {}) {
  const out = {};
  if (Array.isArray(s.itemIds)) out.itemIds = s.itemIds.map(Number).filter((x) => Number.isInteger(x) && x > 0).slice(0, 20000);
  if (s.categoryId) out.categoryId = Number(s.categoryId) || null;
  if (s.notReadDays !== undefined && s.notReadDays !== null && s.notReadDays !== '') {
    const d = Number(s.notReadDays);
    if (!(d >= 1 && d <= 3650)) throw bad('"Not read in the last … days" must be from 1 to 3650.');
    out.notReadDays = Math.round(d);
  }
  return out;
}

/** How many products, roughly how long and what it may cost (cost only when prices are entered in Admin → AI usage). */
async function estimate(bizId, rawScope) {
  const scope = cleanScope(rawScope);
  const { p, w } = scopeSql(scope);
  const r = await db.one(`SELECT count(*) FILTER (WHERE ${HAS_PHOTO} AND ${NO_PENDING})::int AS items,
      count(*) FILTER (WHERE NOT ${HAS_PHOTO})::int AS no_photo,
      count(*) FILTER (WHERE ${HAS_PHOTO} AND NOT ${NO_PENDING})::int AS waiting
    FROM items i WHERE i.business_id = $1 AND i.active${w}`, [bizId, ...p]);
  const per = await db.one(`SELECT avg(cost_inr)::float AS cost, count(*)::int AS n FROM ai_usage
    WHERE feature = 'item_read' AND ok AND cost_inr IS NOT NULL AND at > now() - interval '90 days'`);
  const secs = await db.one(`SELECT avg(EXTRACT(EPOCH FROM finished_at - started_at))::float AS s FROM ai_batch_items
    WHERE status = 'done' AND finished_at > now() - interval '30 days'`);
  const perSec = (secs && secs.s) || 10;
  const b = await usage.budget();
  const spent = (await db.one(`SELECT COALESCE(sum(cost_inr),0)::float AS c FROM ai_usage WHERE at >= date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata'`)).c;
  return {
    scope, items: r.items, noPhoto: r.no_photo, waitingReview: r.waiting,
    minutes: Math.ceil((r.items * (perSec + delayMs / 1000)) / 60),
    costInr: per && per.n >= 3 ? Math.round(per.cost * r.items * 100) / 100 : null, // need a few priced reads to say
    budgetLeftInr: Number(b.capInr) > 0 ? Math.max(0, Math.round((Number(b.capInr) - spent) * 100) / 100) : null
  };
}

async function create(bizId, userId, rawScope) {
  const scope = cleanScope(rawScope);
  const out = await db.tx(async (c) => {
    await c.q('SELECT pg_advisory_xact_lock(hashtext($1))', ['aibatch:' + bizId]);
    if (await c.one(`SELECT 1 FROM ai_batches WHERE business_id = $1 AND status IN ('running', 'paused')`, [bizId])) throw conflict('A scan is already running or paused. Finish or cancel it first.');
    const { p, w } = scopeSql(scope);
    const ids = (await c.many(`SELECT i.id FROM items i WHERE i.business_id = $1 AND i.active AND ${HAS_PHOTO} AND ${NO_PENDING}${w} ORDER BY i.id`, [bizId, ...p])).map((x) => x.id);
    if (!ids.length) throw bad('No products to read in this choice (they need a photo, and none waiting for review).');
    const b = await c.one(`INSERT INTO ai_batches(business_id, created_by, scope, total) VALUES ($1,$2,$3,$4) RETURNING id`, [bizId, userId, JSON.stringify(scope), ids.length]);
    await c.q(`INSERT INTO ai_batch_items(batch_id, item_id) SELECT $1, unnest($2::bigint[])`, [b.id, ids]);
    return { id: Number(b.id), total: ids.length };
  });
  kick();
  return out;
}

async function list(bizId) {
  return (await db.many(`SELECT b.id, b.status, b.total, b.scope, b.last_error, b.created_at, b.updated_at, b.finished_at, u.name AS by_name,
      count(*) FILTER (WHERE x.status = 'done')::int AS done, count(*) FILTER (WHERE x.status = 'failed')::int AS failed,
      count(*) FILTER (WHERE x.status = 'skipped')::int AS skipped
    FROM ai_batches b LEFT JOIN users u ON u.id = b.created_by LEFT JOIN ai_batch_items x ON x.batch_id = b.id
    WHERE b.business_id = $1 GROUP BY b.id, u.name ORDER BY b.id DESC LIMIT 10`, [bizId])).map((x) => ({ ...x, id: Number(x.id) }));
}

const MOVES = { pause: [['running'], 'paused'], resume: [['paused', 'budget_stop', 'stopped'], 'running'], cancel: [['running', 'paused', 'budget_stop', 'stopped'], 'cancelled'] };
async function control(bizId, id, action) {
  const m = MOVES[action];
  if (!m) throw bad('Choose pause, resume or cancel.');
  const b = await db.one('SELECT status FROM ai_batches WHERE business_id = $1 AND id = $2', [bizId, id]);
  if (!b) throw notFound('Scan not found.');
  if (!m[0].includes(b.status)) throw conflict(`This scan is ${b.status.replace('_', ' ')}; it cannot ${action}.`);
  if (action === 'resume') await usage.checkBudget().catch((e) => { throw bad(e.message); });
  await db.q(`UPDATE ai_batches SET status = $3, last_error = CASE WHEN $3 = 'running' THEN '' ELSE last_error END, updated_at = now(),
    finished_at = CASE WHEN $3 = 'cancelled' THEN now() ELSE finished_at END WHERE business_id = $1 AND id = $2`, [bizId, id, m[1]]);
  if (action === 'resume') kick();
  return { status: m[1] };
}

/** Reads the next product of a running scan. Returns false when there is nothing to do. */
async function runOne() {
  const job = await db.tx(async (c) => {
    const b = await c.one(`SELECT * FROM ai_batches WHERE status = 'running' ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED`);
    if (!b) return null;
    const it = await c.one(`SELECT item_id, tries FROM ai_batch_items WHERE batch_id = $1 AND status = 'pending' ORDER BY tries, item_id LIMIT 1 FOR UPDATE SKIP LOCKED`, [b.id]);
    if (!it) {
      await c.q(`UPDATE ai_batches SET status = 'done', finished_at = now(), updated_at = now() WHERE id = $1`, [b.id]);
      await c.q(`INSERT INTO notifications(user_id, business_id, title, body, link) SELECT $1::bigint, $2::bigint, 'AI scan finished', $3, '/items/review' WHERE $1::bigint IS NOT NULL`,
        [b.created_by, b.business_id, `${b.total} products read. Review the suggestions.`]);
      return { finished: true };
    }
    await c.q(`UPDATE ai_batch_items SET status = 'working', started_at = now(), tries = tries + 1 WHERE batch_id = $1 AND item_id = $2`, [b.id, it.item_id]);
    return { b, itemId: Number(it.item_id), tries: it.tries + 1 };
  });
  if (!job) return false;
  if (job.finished) return true;
  const { b, itemId, tries } = job;
  const agent = require('./agent');
  // 'requeue' = put back without counting a try (budget or key problem, not the product's fault)
  const set = (status, extra = {}) => db.q(`UPDATE ai_batch_items SET status = $3, run_id = $4, error = $5, finished_at = now()${status === 'requeue' ? ', tries = tries - 1' : ''}
    WHERE batch_id = $1 AND item_id = $2`, [b.id, itemId, status === 'requeue' ? 'pending' : status, extra.runId || null, String(extra.error || '').slice(0, 500)]);
  const stopBatch = (status, msg) => db.q(`UPDATE ai_batches SET status = $2, last_error = $3, updated_at = now() WHERE id = $1 AND status = 'running'`, [b.id, status, String(msg).slice(0, 500)]);
  try {
    const out = await agent.withDeadline(110_000, () => require('./airead').readItem(Number(b.business_id), itemId, b.created_by, { batchId: Number(b.id) }),
      { userId: b.created_by, businessId: Number(b.business_id) });
    await set('done', { runId: out.runId });
  } catch (e) {
    if (e.budget || e.status === 402) { await set('requeue'); await stopBatch('budget_stop', e.message); }
    else if (e.noKey) { await set('requeue'); await stopBatch('stopped', e.message); }
    else if (e.status === 400 || e.status === 404) await set('skipped', { error: e.message }); // no photo any more, product deleted
    else if (tries >= MAX_TRIES) await set('failed', { error: e.message });
    else await set('pending', { error: e.message });
  }
  await db.q('UPDATE ai_batches SET updated_at = now() WHERE id = $1', [b.id]);
  return true;
}

/** After a restart: a product that was being read when the server stopped is read again; finished ones are not. */
async function recover() {
  const r = await db.q(`UPDATE ai_batch_items SET status = 'pending', tries = GREATEST(tries - 1, 0) WHERE status = 'working'`);
  return r.rowCount;
}

async function loop() {
  timer = null;
  if (stopped) return;
  let didWork = false;
  if (!busy) {
    busy = true;
    try { didWork = await runOne(); } catch (e) { console.error('[ai-scan]', e.message); } finally { busy = false; }
  }
  if (!stopped) timer = setTimeout(loop, didWork ? delayMs : idleMs);
}
function kick() { if (stopped || busy) return; if (timer) clearTimeout(timer); timer = setTimeout(loop, 50); }
async function start(opts = {}) {
  if (opts.delayMs !== undefined) delayMs = opts.delayMs;
  if (opts.idleMs !== undefined) idleMs = opts.idleMs;
  stopped = false;
  await recover().catch((e) => console.error('[ai-scan] recover', e.message));
  kick();
}
function stop() { stopped = true; if (timer) clearTimeout(timer); timer = null; }

module.exports = { estimate, create, list, control, runOne, recover, start, stop, kick };
