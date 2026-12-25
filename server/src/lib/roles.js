'use strict';
/* MADE FROM web/src/lib/roles.js by scripts/sync-catalog.js – do not edit here. */
/* Who may do what in a business. The server checks every request with this table (server/src/lib/roles.js is made
   from this file by scripts/sync-catalog.js); the web app uses it only to hide buttons.

   The original four roles are ranked: viewer < staff < manager < owner. Each route asks for a minimum rank.
   The Phase 1 roles act at a set rank in some areas only, and are refused everywhere else (fail closed). */

const RANK = { viewer: 1, staff: 2, manager: 3, owner: 4 };

/** Areas: the part of the API a request belongs to (see areaOf). */
const ROLES = {
  owner: { label: 'Owner', text: 'Everything, including team, backups and the business settings.' },
  manager: { label: 'Manager', text: 'Products, bills, customers, orders and AI tools. Not team or backups.' },
  staff: { label: 'Staff', text: 'Add products and bills, take orders. No deleting, no settings.' },
  viewer: { label: 'Viewer (read only)', text: 'Sees everything, changes nothing.' },
  scanner: {
    label: 'Scanner', text: 'Photographs and adds products, stock-take. Does not see cost prices, bills or customers.',
    areas: { items: 'staff', files: 'staff', categories: 'viewer', business: 'viewer' }, cost: false
  },
  editor: {
    label: 'Catalog editor', text: 'Checks and corrects product records, AI review. No bills, customers or orders.',
    areas: { items: 'manager', files: 'staff', categories: 'manager', agent: 'manager', business: 'viewer', export: 'viewer', 'import-items': 'staff' }, cost: true
  },
  sales: {
    label: 'Sales', text: 'Customers, orders, bills and invoices, reminders. Sees products but does not edit them.',
    areas: { items: 'viewer', files: 'viewer', categories: 'viewer', txns: 'staff', parties: 'manager', shop: 'manager', orders: 'manager', reminders: 'staff', links: 'staff', reports: 'viewer', business: 'viewer', 'import-parties': 'staff' }, cost: true
  },
  accountant: {
    label: 'Accountant (read only)', text: 'Reads bills, invoices, payments, expenses and reports; can download them. Changes nothing.',
    areas: { items: 'viewer', files: 'viewer', categories: 'viewer', txns: 'viewer', parties: 'viewer', shop: 'viewer', orders: 'viewer', expenses: 'viewer', reports: 'viewer', business: 'viewer', export: 'viewer' }, cost: true
  }
};
const ROLE_IDS = Object.keys(ROLES);
const INVITE_ROLES = ROLE_IDS.filter((r) => r !== 'owner');

/** May this role act at minRole in this area? Unknown roles and areas are refused. */
function allowed(role, minRole, area) {
  const need = RANK[minRole] || 9;
  if (RANK[role]) return RANK[role] >= need;
  const r = ROLES[role];
  const at = r && r.areas && r.areas[area];
  return !!at && RANK[at] >= need;
}

/** May this role see cost prices and margins? */
function seesCost(role) { return RANK[role] ? true : !!(ROLES[role] && ROLES[role].cost); }

/** The area of an API path such as /api/items/5 → items. Paths of the business routes are grouped. */
function areaOf(path) {
  const seg = String(path || '').replace(/^\/api\//, '/').split('/').filter(Boolean);
  const a = seg[0] || '';
  if (a === 'dashboard') return 'reports';
  if (a === 'data') return seg[1] === 'export' || seg[1] === 'template' ? 'export' : seg[1] === 'import' ? 'import-' + (seg[2] || '') : 'data';
  if (['business', 'plan', 'team'].includes(a)) return 'business';
  if (a === 'documents') return 'txns';
  if (a === 'bids') return 'orders'; // offers received and product questions
  return a;
}

/** The API area behind a screen of the web app (to hide menu entries a role cannot use). '' = always shown. */
const PAGE_AREAS = [['/items', 'items'], ['/bills', 'txns'], ['/documents', 'txns'], ['/khata', 'parties'], ['/orders', 'orders'], ['/bids', 'orders'], ['/expenses', 'expenses'],
  ['/reminders', 'reminders'], ['/reports', 'reports'], ['/agent', 'agent'], ['/prices', 'agent'], ['/categories', 'categories'], ['/links', 'links'],
  ['/settings/business', 'business'], ['/settings/team', 'business'], ['/settings/offers', 'business'], ['/settings/plan', 'business'],
  ['/settings/data', 'data'], ['/activity', 'activity']];
function pageArea(path) {
  const p = String(path || '/');
  if (p === '/' || p === '/dashboard') return 'reports';
  const hit = PAGE_AREAS.find(([pre]) => p === pre || p.startsWith(pre + '/'));
  return hit ? hit[1] : '';
}
/** May this role open this screen at all? */
function seesPage(role, path) { const a = pageArea(path); return !a || allowed(role, 'viewer', a); }

module.exports = { RANK, ROLES, ROLE_IDS, INVITE_ROLES, allowed, seesCost, areaOf, pageArea, seesPage };
