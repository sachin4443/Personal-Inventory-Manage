'use strict';
/** Coin / banknote lists and item-code prefixes (same as NUMISPRO_ERP_Import_Template.xlsx). */
const CATEGORIES = ['Banknote', 'Coin', 'Set', 'Other'];
const REGIONS = ['Indian', 'British India', 'Princely States', 'Foreign'];
const FANCY = ['None', 'Solid', 'Ladder', 'Radar', 'Repeater', 'Low Number', '786', 'Birthday / Date', 'Star / Replacement', 'Other Fancy'];
const GRADES = ['Ungraded', 'Gem UNC', 'UNC', 'AU', 'XF', 'VF', 'F', 'VG', 'G', 'Poor'];
const GOVERNORS = [
  'Osborne Smith', 'James Taylor', 'C.D. Deshmukh', 'B. Rama Rau', 'K.G. Ambegaonkar', 'H.V.R. Iyengar', 'P.C. Bhattacharya',
  'L.K. Jha', 'B.N. Adarkar', 'S. Jagannathan', 'N.C. Sen Gupta', 'K.R. Puri', 'M. Narasimham', 'I.G. Patel', 'Manmohan Singh',
  'Amitav Ghosh', 'R.N. Malhotra', 'S. Venkitaramanan', 'C. Rangarajan', 'Bimal Jalan', 'Y.V. Reddy', 'D. Subbarao',
  'Raghuram Rajan', 'Urjit Patel', 'Shaktikanta Das', 'Sanjay Malhotra', 'Other / Not applicable'
];
// INPB, INBS and INPS were added in Phase 1 (not in the template) – waiting for the owner to confirm them.
const PREFIXES = {
  'Banknote|Indian': 'IND', 'Banknote|British India': 'INB', 'Banknote|Princely States': 'INPB', 'Banknote|Foreign': 'FOR',
  'Coin|Indian': 'INC', 'Coin|British India': 'INBC', 'Coin|Princely States': 'INPC', 'Coin|Foreign': 'FOC',
  'Set|Indian': 'PIC', 'Set|British India': 'INBS', 'Set|Princely States': 'INPS', 'Set|Foreign': 'FIC',
  'Other|Indian': 'OI', 'Other|British India': 'OBI', 'Other|Princely States': 'OPS', 'Other|Foreign': 'OF'
};

/** Matches a typed value to a list entry, ignoring case/spaces ("gem unc" → "Gem UNC"). Unknown values are kept as typed. */
function canon(list, value) {
  const s = String(value == null ? '' : value).trim();
  if (!s) return '';
  const k = s.toLowerCase().replace(/[^a-z0-9]/g, '');
  return list.find((x) => x.toLowerCase().replace(/[^a-z0-9]/g, '') === k) || s;
}

function prefixFor(category, region) {
  return PREFIXES[`${canon(CATEGORIES, category)}|${canon(REGIONS, region)}`] || '';
}

/** "10 Rupees · India · 1986-1990" style name when no name is given. */
function autoName(o) {
  const parts = [o.denomination, o.country || (o.region && o.region !== 'Foreign' ? o.region : ''), o.year_series].map((x) => String(x || '').trim()).filter(Boolean);
  let n = parts.join(' · ');
  if (n && o.category && !/note|coin|set/i.test(n)) n += ` (${o.category})`;
  return n;
}

const meta = () => ({ categories: CATEGORIES, regions: REGIONS, fancyTypes: FANCY, grades: GRADES, governors: GOVERNORS, prefixes: PREFIXES });

module.exports = { CATEGORIES, REGIONS, FANCY, GRADES, GOVERNORS, PREFIXES, canon, prefixFor, autoName, meta };
