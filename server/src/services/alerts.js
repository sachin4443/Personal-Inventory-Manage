'use strict';
/** Inventory alerts (Phase 2 step 7): ageing, unlisted, low stock, order holds about to run out. */
const db = require('../db');

const KINDS = ['ageing', 'unlisted', 'low', 'holds'];
const LABEL = {
  ageing: 'In stock a long time', unlisted: 'Has a photo, not in the shop', low: 'Low stock', holds: 'Order holds ending within 24 hours'
};

/** SQL condition (on items i) for one alert; $1 = business id. */
function where(kind, biz) {
  switch (kind) {
    case 'ageing': return `i.active AND i.stock > 0 AND COALESCE(i.acquired_on::timestamptz, i.created_at) < now() - make_interval(days => ${Number(biz.alert_ageing_days) || 180})`;
    case 'unlisted': return `i.active AND i.stock > 0 AND NOT i.in_shop AND i.created_at < now() - make_interval(days => ${Number(biz.alert_unlisted_days) || 14})
      AND EXISTS (SELECT 1 FROM files f WHERE f.owner_type = 'item' AND f.owner_id = i.id)`;
    case 'low': return 'i.active AND i.min_stock > 0 AND i.stock <= i.min_stock';
    case 'holds': return `EXISTS (SELECT 1 FROM order_holds h WHERE h.item_id = i.id AND h.released_at IS NULL AND h.until > now() AND h.until <= now() + interval '24 hours')`;
    default: return null;
  }
}

async function bizRow(bizId) {
  return db.one('SELECT id, alert_ageing_days, alert_unlisted_days, alert_daily, alert_summary_on FROM businesses WHERE id = $1', [bizId]);
}

async function counts(bizId) {
  const b = await bizRow(bizId);
  const row = await db.one(`SELECT ${KINDS.map((k) => `count(*) FILTER (WHERE ${where(k, b)})::int AS ${k}`).join(', ')} FROM items i WHERE i.business_id = $1`, [bizId]);
  return { counts: row, total: KINDS.reduce((s, k) => s + row[k], 0), labels: LABEL,
    settings: { ageingDays: b.alert_ageing_days, unlistedDays: b.alert_unlisted_days, daily: b.alert_daily } };
}

/** Once a day (from 9 AM) owners and managers get one notification with the counts – only when there is something. */
async function dailySummary(now = new Date()) {
  if (now.getHours() < 9) return 0;
  const list = await db.many(`SELECT id FROM businesses WHERE alert_daily AND (alert_summary_on IS NULL OR alert_summary_on < CURRENT_DATE)`);
  let sent = 0;
  for (const { id } of list) {
    // claim the day first, so two servers or a restart never send it twice
    const claimed = await db.one(`UPDATE businesses SET alert_summary_on = CURRENT_DATE WHERE id = $1 AND (alert_summary_on IS NULL OR alert_summary_on < CURRENT_DATE) RETURNING id`, [id]);
    if (!claimed) continue;
    const c = await counts(id);
    if (!c.total) continue;
    const body = KINDS.filter((k) => c.counts[k]).map((k) => `${LABEL[k]}: ${c.counts[k]}`).join(' · ');
    await db.q(`INSERT INTO notifications(user_id, business_id, title, body, link) SELECT m.user_id, $1::bigint, 'Inventory alerts', $2, '/items?alert=' || $3
      FROM memberships m WHERE m.business_id = $1::bigint AND m.role IN ('owner', 'manager')`, [id, body, KINDS.find((k) => c.counts[k])]);
    sent++;
  }
  return sent;
}

module.exports = { KINDS, LABEL, where, counts, bizRow, dailySummary };
