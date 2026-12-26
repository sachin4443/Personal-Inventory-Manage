/* Shopper languages: English (default), Hindi (Devanagari) and Hinglish (Hindi in Latin letters).
   Keys are the English text, so a missing translation simply shows the English. Only the shop's own words
   (buttons, menus, filters, cart, checkout, states) are translated; what sellers write about a product
   (title, description, grade, catalogue details) is shown exactly as stored – it is never machine-translated.
   The choice is kept in this browser; on a first visit a Hindi browser starts in Hindi. */

export const LANGS = [
  { id: 'en', label: 'English', short: 'EN', html: 'en' },
  { id: 'hi', label: 'हिंदी', short: 'हि', html: 'hi' },
  { id: 'hl', label: 'Hinglish', short: 'HI-EN', html: 'en' }
];
const KEY = 'sh_lang';

/* [hindi, hinglish] for each English text: in i18n-dict.js, loaded only for Hindi / Hinglish (see loadDict) */
let D = {};
let dictLoad = null;
let dictReady = false;
/** Loads the Hindi / Hinglish words (once). The app waits for it before its first screen when the language is not English. */
export function loadDict() {
  if (!dictLoad) dictLoad = import('./i18n-dict.js').then((m) => { D = m.default; dictReady = true; });
  return dictLoad;
}

let current = 'en';
try {
  const saved = localStorage.getItem(KEY);
  if (saved && LANGS.some((l) => l.id === saved)) current = saved;
  else if (/^hi\b/i.test((navigator.languages && navigator.languages[0]) || navigator.language || '')) current = 'hi';
} catch (e) { /* private mode: English */ }

const listeners = new Set();
export const getLang = () => current;
export function setLang(id) {
  if (!LANGS.some((l) => l.id === id) || id === current) return;
  // Hindi / Hinglish: switch once their words are here (a moment the first time), so nothing shows half-translated
  if (id !== 'en' && !dictReady) { loadDict().then(() => setLang(id), () => {}); return; }
  current = id;
  try { localStorage.setItem(KEY, id); } catch (e) { /* private mode */ }
  applyHtml();
  listeners.forEach((f) => f(id));
}
export const onLangChange = (f) => { listeners.add(f); return () => listeners.delete(f); };
export function applyHtml() {
  const l = LANGS.find((x) => x.id === current) || LANGS[0];
  document.documentElement.lang = l.html;
  document.documentElement.dataset.lang = l.id;
}

/** The text in the chosen language; {name} parts are filled from vars. */
export function t(en, vars) {
  const row = D[en];
  let s = current === 'en' || !row ? en : (current === 'hi' ? row[0] : row[1]) || en;
  if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] === undefined ? m : String(vars[k])));
  return s;
}
/** Dates in the chosen language (numbers keep the Indian grouping everywhere: ₹1,20,000). */
export const dateIn = (d, opts = { day: 'numeric', month: 'short', year: 'numeric' }) => new Date(d).toLocaleDateString(current === 'hi' ? 'hi-IN' : 'en-IN', opts);
export const dictionarySize = () => Object.keys(D).length;
