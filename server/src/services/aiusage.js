'use strict';
/**
 * AI usage log and monthly budget (Phase 1 step 1).
 * - Every AI call is recorded in ai_usage: feature, prompt version, service, model, tokens, cost (₹) and the user.
 * - Cost in ₹ is worked out only from the prices the owner enters in Admin → AI usage (₹ per 1 million tokens,
 *   copied from each service's price page). Without a price the cost stays empty: no price is ever guessed.
 * - When this month's cost reaches the cap, AI calls stop until the owner raises the cap or the month ends.
 */
const { AsyncLocalStorage } = require('async_hooks');
const db = require('../db');
const settings = require('./settings');

/** Prompt versions: change the version whenever a prompt's text changes, so results can be compared. */
const PROMPTS = {
  caption: 'caption-v1',
  listing: 'listing-v1',
  desc_check: 'desc-check-v1',
  photo_hd: 'photo-hd-v1',
  price_check: 'price-check-v1',
  item_read: 'item-read-v1',
  ai_eval: 'item-read-v1',
  test: 'caption-v1',
  assistant: 'assistant-v1'
};
const FEATURES = {
  caption: 'Social post text', listing: 'Smart listing (photo)', desc_check: 'Description check',
  photo_hd: 'Photo HD', price_check: 'Market price check', item_read: 'Product read (review queue)', ai_eval: 'AI accuracy test', test: 'Admin test', assistant: 'Shop assistant', other: 'Other'
};

const store = new AsyncLocalStorage();
/** Runs fn with who is asking (userId, businessId) and, optionally, the feature. */
const run = (ctx, fn) => store.run({ ...(store.getStore() || {}), ...(ctx || {}) }, fn);
/** Names the feature for the AI calls made from here on in this request. */
function feature(name) { const s = store.getStore(); if (s) s.feature = name; }
const current = () => store.getStore() || {};

/** Month start in India time, as a timestamp. */
const MONTH = `date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata'`;

async function budget() { return settings.get('aiBudget'); }

function costOf(b, provider, tin, tout) {
  const r = (b.rates || {})[provider] || {};
  const pin = Number(r.in); const pout = Number(r.out);
  if (!(pin > 0) && !(pout > 0)) return null; // price not entered: unknown, never guessed
  return ((tin || 0) * (pin || 0) + (tout || 0) * (pout || 0)) / 1e6;
}

async function monthSpend() {
  const r = await db.one(`SELECT COALESCE(sum(cost_inr),0)::float AS cost, count(*)::int AS calls,
      count(*) FILTER (WHERE ok AND cost_inr IS NULL)::int AS unpriced FROM ai_usage WHERE at >= ${MONTH}`);
  return r;
}

function budgetError(cap) {
  const e = new Error(`This month's AI budget of ₹${Number(cap).toLocaleString('en-IN')} is used up. AI features start again next month, or the admin can raise the budget in Admin → AI usage.`);
  e.status = 402; e.budget = true; e.expose = true;
  return e;
}

/** Throws when this month's budget is used up. Cheap enough to call before every AI request. */
async function checkBudget() {
  const b = await budget();
  const cap = Number(b.capInr) || 0;
  if (!(cap > 0)) return;
  const { cost } = await monthSpend();
  if (cost >= cap) throw budgetError(cap);
}

/** Reads token counts from any of the services' answers (Gemini, Gemini Interactions, OpenAI, Claude). */
function tokensFrom(j) {
  if (!j || typeof j !== 'object') return { tin: 0, tout: 0 };
  const g = j.usageMetadata; // Gemini generateContent
  if (g) return { tin: Number(g.promptTokenCount) || 0, tout: (Number(g.candidatesTokenCount) || 0) + (Number(g.thoughtsTokenCount) || 0) };
  const u = j.usage || {};
  const tin = Number(u.prompt_tokens ?? u.input_tokens ?? u.total_input_tokens) || 0;
  const tout = Number(u.completion_tokens ?? u.output_tokens ?? u.total_output_tokens) || 0;
  return { tin, tout };
}

let warnedFor = '';
/** Records one AI call. Never throws (a broken log must not break the feature). */
async function record({ provider, model, answer, ok = true, error = '' }) {
  try {
    const ctx = current();
    const b = await budget();
    const { tin, tout } = ok ? tokensFrom(answer) : { tin: 0, tout: 0 };
    const cost = ok ? costOf(b, provider, tin, tout) : null;
    const f = FEATURES[ctx.feature] ? ctx.feature : 'other';
    await db.q(`INSERT INTO ai_usage(user_id, business_id, feature, prompt_version, provider, model, ok, tokens_in, tokens_out, cost_inr, error)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [ctx.userId || null, ctx.businessId || null, f, PROMPTS[f] || '', provider, String(model || '').slice(0, 80), ok, tin, tout, cost, String(error || '').slice(0, 300)]);
    await maybeWarn(b);
  } catch (e) { /* logging only */ }
}

/** Once a month, tells the admins when the cost passes the warning level. */
async function maybeWarn(b) {
  const cap = Number(b.capInr) || 0; const pct = Math.min(100, Math.max(1, Number(b.warnPct) || 80));
  if (!(cap > 0)) return;
  const month = (await db.one(`SELECT to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM') AS m`)).m;
  if (warnedFor === month || b.warnedMonth === month) return;
  const { cost } = await monthSpend();
  if (cost < cap * pct / 100) return;
  warnedFor = month;
  await settings.set('aiBudget', { warnedMonth: month });
  const used = Math.round(cost);
  await db.q(`INSERT INTO notifications(user_id, title, body, link)
    SELECT id, $1, $2, '/admin/ai-usage' FROM users WHERE is_admin AND status = 'active'`,
  [`AI budget ${pct}% used`, `₹${used.toLocaleString('en-IN')} of ₹${cap.toLocaleString('en-IN')} used this month. AI stops at the budget.`]);
}

/** Summary for Admin → AI usage. */
async function report() {
  const b = await budget();
  const m = await monthSpend();
  const byFeature = await db.many(`SELECT feature, provider, model, count(*)::int AS calls, count(*) FILTER (WHERE NOT ok)::int AS failed,
      sum(tokens_in)::bigint AS tokens_in, sum(tokens_out)::bigint AS tokens_out, sum(cost_inr)::float AS cost
    FROM ai_usage WHERE at >= ${MONTH} GROUP BY 1,2,3 ORDER BY calls DESC`);
  const recent = await db.many(`SELECT a.at, a.feature, a.provider, a.model, a.ok, a.tokens_in, a.tokens_out, a.cost_inr::float AS cost, a.error, a.prompt_version,
      COALESCE(u.name, u.email, '') AS who
    FROM ai_usage a LEFT JOIN users u ON u.id = a.user_id ORDER BY a.id DESC LIMIT 50`);
  const months = await db.many(`SELECT to_char(at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM') AS month, count(*)::int AS calls, sum(cost_inr)::float AS cost
    FROM ai_usage WHERE at > now() - interval '13 months' GROUP BY 1 ORDER BY 1 DESC`);
  return {
    budget: { capInr: Number(b.capInr) || 0, warnPct: Number(b.warnPct) || 80, rates: b.rates || {} },
    month: { cost: m.cost, calls: m.calls, unpriced: m.unpriced },
    features: FEATURES,
    byFeature, recent, months
  };
}

module.exports = { budget, PROMPTS, FEATURES, run, feature, current, checkBudget, record, tokensFrom, costOf, report, budgetError };
/** Who is asking, from a request (for the usage log). */
module.exports.who = (req) => ({ userId: req.user && req.user.id, businessId: req.biz && req.biz.id });
