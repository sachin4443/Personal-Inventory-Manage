'use strict';
/** CSV for Excel: UTF-8 with BOM, CRLF, and cells that would start a formula are made plain text. */
const esc = (s) => {
  const t = String(s == null ? '' : s);
  return /[",\n\r]/.test(t) || /^[=+\-@]/.test(t) ? '"' + t.replace(/^([=+\-@])/, "'$1").replace(/"/g, '""') + '"' : t;
};
const csv = (head, rows) => '\uFEFF' + [head.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\r\n');
function send(res, name, head, rows) {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
  res.end(csv(head, rows));
}
module.exports = { esc, csv, send };
