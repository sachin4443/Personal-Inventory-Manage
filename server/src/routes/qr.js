'use strict';
/**
 * A scanned QR label: /q/<token> in the web app asks GET /api/q/<token> where to go.
 *  - signed in and a member of the product's business (any role that may see products) → the staff product page
 *  - anyone else → the product in the shop, only if it is published there; otherwise "not available"
 * The answer never says more than that about an unpublished product.
 */
const express = require('express');
const db = require('../db');
const { h } = require('../lib/http');
const { notFound } = require('../lib/errors');
const { limit } = require('../middleware');
const { allowed } = require('../lib/roles');

module.exports = function qrRoutes() {
  const r = express.Router();
  r.get('/:token', h(async (req) => {
    limit(req, 'qr:' + req.ip, 120, 60e3);
    const token = String(req.params.token || '').toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 20);
    const it = token.length >= 8 ? await db.one(`SELECT i.id, i.business_id, i.active, i.in_shop, b.shop_slug, b.shop_enabled
      FROM items i JOIN businesses b ON b.id = i.business_id WHERE i.qr_token = $1`, [token]) : null;
    if (it && req.user) {
      const m = await db.one('SELECT role FROM memberships WHERE business_id = $1 AND user_id = $2', [it.business_id, req.user.id]);
      if (m && allowed(m.role, 'viewer', 'items')) return { to: `/items/${it.id}`, businessId: Number(it.business_id), staff: true };
    }
    if (it && it.active && it.in_shop && it.shop_slug && it.shop_enabled !== false) return { to: `/shop/${it.shop_slug}/p/${it.id}` };
    throw notFound('This product is not available.');
  }));
  return r;
};
