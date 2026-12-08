let currency = '₹';
export function setCurrency(c) { currency = c || '₹'; }

export function money(n, opts = {}) {
  const v = Number(n) || 0;
  const s = Math.abs(v).toLocaleString('en-IN', { minimumFractionDigits: opts.decimals === 0 ? 0 : 2, maximumFractionDigits: 2 });
  return (v < 0 ? '-' : '') + currency + s;
}
export function moneyShort(n) {
  const v = Number(n) || 0; const a = Math.abs(v);
  const sign = v < 0 ? '-' : '';
  if (a >= 1e7) return `${sign}${currency}${(a / 1e7).toFixed(a >= 1e8 ? 0 : 1)}Cr`;
  if (a >= 1e5) return `${sign}${currency}${(a / 1e5).toFixed(a >= 1e6 ? 0 : 1)}L`;
  if (a >= 1e4) return `${sign}${currency}${(a / 1e3).toFixed(0)}K`;
  return money(v, { decimals: Number.isInteger(v) ? 0 : 2 });
}
export const qty = (n) => (Number(n) || 0).toLocaleString('en-IN', { maximumFractionDigits: 3 });
export const today = () => {
  const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 10);
};
export function date(d) {
  if (!d) return '';
  const s = String(d).slice(0, 10);
  const [y, m, dd] = s.split('-');
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m) - 1];
  return `${Number(dd)} ${mon} ${y}`;
}
export function dateTime(d) {
  if (!d) return '';
  return new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}
export function relTime(d) {
  const t = new Date(d).getTime(); const diff = t - Date.now(); const a = Math.abs(diff);
  const f = (n, u) => (diff < 0 ? `${n} ${u}${n > 1 ? 's' : ''} ago` : `in ${n} ${u}${n > 1 ? 's' : ''}`);
  if (a < 60e3) return diff < 0 ? 'just now' : 'in a moment';
  if (a < 3600e3) return f(Math.round(a / 60e3), 'min');
  if (a < 86400e3) return f(Math.round(a / 3600e3), 'hour');
  if (a < 30 * 86400e3) return f(Math.round(a / 86400e3), 'day');
  return dateTime(d);
}
/** <input type="datetime-local"> value for a Date in local time. */
export function toLocalInput(d) {
  const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset());
  return x.toISOString().slice(0, 16);
}
export const monthStart = () => today().slice(0, 8) + '01';
export function initials(name) {
  return String(name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';
}
