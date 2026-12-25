/* Phase 1 step 4: names and labels of the banknote / coin fields, used by the item form, item page and shop. */
export const HIGHLIGHTS = [['star', 'Star / replacement'], ['error', 'Error'], ['fancy_serial', 'Fancy serial'], ['rare_signature', 'Rare signature'],
  ['rare_variety', 'Rare variety'], ['commemorative', 'Commemorative']];
export const HIGHLIGHT_LABEL = Object.fromEntries(HIGHLIGHTS);
export const STATUS_LABEL = { incoming: 'Incoming', under_review: 'Under review', reserved: 'Reserved', returned: 'Returned', listed: 'Listed', sold: 'Sold' };
export const EXPERT_LABEL = { doubtful: 'Doubtful – check needed', sent: 'Sent to an expert', cleared: 'Checked and cleared' };
/** [label, column, form key, shown for type] */
export const NOTE_FIELDS = [['Issuer', 'issuer', 'issuer'], ['Printer / press', 'printer', 'printer'], ['Prefix', 'prefix', 'prefix'],
  ['Inset letter', 'inset_letter', 'insetLetter'], ['Signatory title', 'signatory_title', 'signatoryTitle']];
export const COIN_FIELDS = [['Ruler / authority', 'ruler', 'ruler'], ['Mint mark', 'mint_mark', 'mintMark'], ['Metal', 'metal', 'metal'], ['Variety', 'variety', 'variety']];
export const typeOf = (itemType, category) => itemType || (['banknote', 'coin', 'set', 'other'].includes(String(category || '').toLowerCase()) ? String(category).toLowerCase() : '');
/** Filled detail rows for a product (only what has a value). */
export function catalogRows(i) {
  const rows = [['Catalogue no.', i.catalog_ref], ...[...NOTE_FIELDS, ...COIN_FIELDS].map(([l, col]) => [l, i[col]])];
  if (i.weight_g != null && i.weight_g !== '') rows.push(['Weight', `${Number(i.weight_g)} g`]);
  if (i.diameter_mm != null && i.diameter_mm !== '') rows.push(['Diameter', `${Number(i.diameter_mm)} mm`]);
  return rows.filter(([, x]) => x !== undefined && x !== null && String(x).trim() !== '');
}
