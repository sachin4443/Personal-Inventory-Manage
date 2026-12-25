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

/* [hindi, hinglish] for each English text */
const D = {
  // header / navigation
  'Login': ['लॉगिन', 'Login'],
  'Dashboard': ['डैशबोर्ड', 'Dashboard'],
  'My account': ['मेरा खाता', 'Mera account'],
  'My orders': ['मेरे ऑर्डर', 'Mere orders'],
  'Home': ['होम', 'Home'],
  'Back': ['वापस', 'Wapas'],
  'Categories': ['श्रेणियाँ', 'Categories'],
  'Account': ['खाता', 'Account'],
  'Cart': ['कार्ट', 'Cart'],
  'Wishlist': ['पसंदीदा', 'Wishlist'],
  'Search': ['खोजें', 'Search karein'],
  'Search notes, coins, year, serial…': ['नोट, सिक्के, साल, सीरियल खोजें…', 'Notes, coins, saal, serial search karein…'],
  'Sell with us': ['हमारे साथ बेचें', 'Hamare saath bechein'],
  'Become a seller': ['विक्रेता बनें', 'Seller banein'],
  'Language': ['भाषा', 'Bhasha'],
  'Theme': ['थीम', 'Theme'],
  // home sections
  'Shop by category': ['श्रेणी से खरीदें', 'Category se khareedein'],
  'All': ['सभी', 'Sab'],
  'Featured collections': ['खास संग्रह', 'Featured collections'],
  'Newly listed': ['नए आए', 'Naye aaye'],
  'Trending now': ['अभी लोकप्रिय', 'Abhi trending'],
  'Verified partner picks': ['सत्यापित विक्रेताओं की पसंद', 'Verified sellers ki pasand'],
  "Editor's picks": ['हमारी पसंद', 'Hamari pasand'],
  'Recently viewed': ['हाल में देखे', 'Haal mein dekhe'],
  'You may also like': ['आपको यह भी पसंद आ सकता है', 'Aapko ye bhi pasand aa sakta hai'],
  'Explore collection': ['संग्रह देखें', 'Collection dekhein'],
  'See all': ['सब देखें', 'Sab dekhein'],
  'See all products': ['सभी प्रोडक्ट देखें', 'Sab products dekhein'],
  'Show all products': ['सभी प्रोडक्ट दिखाएँ', 'Sab products dikhayein'],
  'Show more': ['और दिखाएँ', 'Aur dikhayein'],
  'Browse products': ['प्रोडक्ट देखें', 'Products dekhein'],
  'Browse a category': ['एक श्रेणी देखें', 'Ek category dekhein'],
  "Collector's Corner": ['संग्राहक कॉर्नर', "Collector's Corner"],
  // trust row
  'Approved sellers': ['मंज़ूर विक्रेता', 'Approved sellers'],
  'Every partner is checked by us': ['हर विक्रेता की हम जाँच करते हैं', 'Har seller ko hum check karte hain'],
  'Pay after invoice': ['इनवॉइस के बाद भुगतान', 'Invoice ke baad payment'],
  'We confirm first, then you pay': ['पहले हम कन्फ़र्म करते हैं, फिर आप भुगतान करते हैं', 'Pehle hum confirm karte hain, phir aap pay karte hain'],
  'Safe delivery': ['सुरक्षित डिलीवरी', 'Safe delivery'],
  'Safe packing and tracked delivery': ['सुरक्षित पैकिंग और ट्रैक की गई डिलीवरी', 'Safe packing aur tracked delivery'],
  'Packed with care': ['ध्यान से पैक', 'Dhyan se pack'],
  'Checked items': ['जाँचे गए आइटम', 'Check kiye items'],
  'Clear photos of every piece': ['हर पीस की साफ़ फ़ोटो', 'Har piece ki saaf photo'],
  'Collector community': ['संग्राहक समुदाय', 'Collector community'],
  'For collectors, by collectors': ['संग्राहकों के लिए, संग्राहकों द्वारा', 'Collectors ke liye, collectors dwara'],
  // filters and sort
  'Filters': ['फ़िल्टर', 'Filters'],
  'Clear all': ['सब हटाएँ', 'Sab hatayein'],
  'Sort': ['क्रम', 'Sort'],
  'Recommended': ['सुझाए गए', 'Recommended'],
  'Newest': ['सबसे नए', 'Sabse naye'],
  'Price: low → high': ['कीमत: कम → ज़्यादा', 'Price: kam → zyada'],
  'Price: high → low': ['कीमत: ज़्यादा → कम', 'Price: zyada → kam'],
  'Price': ['कीमत', 'Price'],
  'Year': ['साल', 'Saal'],
  'Partner': ['विक्रेता', 'Seller'],
  'All partners': ['सभी विक्रेता', 'Sab sellers'],
  'In stock only': ['सिर्फ़ स्टॉक में', 'Sirf stock mein'],
  'Lowest price': ['सबसे कम कीमत', 'Sabse kam price'],
  'Highest price': ['सबसे ज़्यादा कीमत', 'Sabse zyada price'],
  '{n} product': ['{n} प्रोडक्ट', '{n} product'],
  '{n} products': ['{n} प्रोडक्ट', '{n} products'],
  'Close matches': ['मिलते-जुलते', 'Milte-julte'],
  'Try again': ['फिर कोशिश करें', 'Phir try karein'],
  'Nothing found': ['कुछ नहीं मिला', 'Kuch nahi mila'],
  // product
  'Add to cart': ['कार्ट में डालें', 'Cart mein daalein'],
  'Add': ['डालें', 'Add'],
  'Added': ['डाल दिया', 'Add ho gaya'],
  'Buy now': ['अभी खरीदें', 'Abhi khareedein'],
  'In stock': ['स्टॉक में', 'Stock mein'],
  'Sold out': ['बिक गया', 'Bik gaya'],
  'Reserved': ['रुका हुआ', 'Reserved'],
  'Single piece': ['एक ही पीस', 'Single piece'],
  'No photo yet': ['अभी फ़ोटो नहीं', 'Abhi photo nahi'],
  'Front': ['आगे', 'Aage'],
  'Back side': ['पीछे', 'Peeche'],
  'Share': ['शेयर', 'Share'],
  'Copy link': ['लिंक कॉपी करें', 'Link copy karein'],
  'WhatsApp': ['WhatsApp', 'WhatsApp'],
  'Ask on WhatsApp': ['WhatsApp पर पूछें', 'WhatsApp par poochein'],
  'Call': ['कॉल करें', 'Call karein'],
  'Sold by': ['विक्रेता', 'Seller'],
  'See all items from this seller': ['इस विक्रेता के सभी आइटम देखें', 'Is seller ke sab items dekhein'],
  'Previous': ['पिछला', 'Pichla'],
  'Next': ['अगला', 'Agla'],
  'Details': ['विवरण', 'Details'],
  'Description': ['जानकारी', 'Description'],
  // cart and checkout
  'Your cart': ['आपका कार्ट', 'Aapka cart'],
  'Your cart is empty.': ['आपका कार्ट खाली है।', 'Aapka cart khaali hai.'],
  'See products': ['प्रोडक्ट देखें', 'Products dekhein'],
  'Continue shopping': ['खरीदारी जारी रखें', 'Shopping jaari rakhein'],
  'Checkout': ['चेकआउट', 'Checkout'],
  'Place order': ['ऑर्डर करें', 'Order karein'],
  'Subtotal': ['कुल (बिना डिलीवरी)', 'Subtotal'],
  'Total': ['कुल', 'Total'],
  'Remove': ['हटाएँ', 'Hatayein'],
  'Name': ['नाम', 'Naam'],
  'Mobile number': ['मोबाइल नंबर', 'Mobile number'],
  'Email': ['ईमेल', 'Email'],
  'Address': ['पता', 'Pata'],
  'PIN code': ['पिन कोड', 'PIN code'],
  'City': ['शहर', 'Shehar'],
  'State': ['राज्य', 'Rajya'],
  'How buying works': ['खरीदारी कैसे होती है', 'Khareedari kaise hoti hai'],
  '– you pay only after the invoice': ['– भुगतान सिर्फ़ इनवॉइस के बाद', '– payment sirf invoice ke baad'],
  // before you order (trust box)
  'Before you order': ['ऑर्डर से पहले', 'Order se pehle'],
  'Free delivery': ['फ्री डिलीवरी', 'Free delivery'],
  'Delivery & handling {a}': ['डिलीवरी और पैकिंग {a}', 'Delivery & handling {a}'],
  'free above {a}': ['{a} से ऊपर फ्री', '{a} se upar free'],
  'Delivery time: {t}': ['डिलीवरी का समय: {t}', 'Delivery time: {t}'],
  'Pay after {s} confirms and sends the invoice': ['{s} के कन्फ़र्म करके इनवॉइस भेजने के बाद भुगतान करें', '{s} ke confirm karke invoice bhejne ke baad pay karein'],
  'UPI accepted': ['UPI से भुगतान', 'UPI accepted'],
  'Returns only if the item differs from the order or is damaged in transit (unboxing video, within 48 hours)': ['वापसी सिर्फ़ तब, जब आइटम ऑर्डर से अलग हो या रास्ते में खराब हुआ हो (अनबॉक्सिंग वीडियो, 48 घंटे के अंदर)', 'Return sirf tab, jab item order se alag ho ya raaste mein kharab hua ho (unboxing video, 48 ghante ke andar)'],
  'Policy': ['नीति', 'Policy'],
  'Questions? WhatsApp the seller': ['सवाल? विक्रेता को WhatsApp करें', 'Sawal? Seller ko WhatsApp karein'],
  // footer and pages
  'Help & FAQ': ['मदद और सवाल', 'Help & FAQ'],
  'Contact us': ['संपर्क करें', 'Contact karein'],
  'Terms & policies': ['नियम और नीतियाँ', 'Terms & policies'],
  'Android app': ['Android ऐप', 'Android app'],
  'Learn': ['सीखें', 'Seekhein'],
  'WhatsApp support': ['WhatsApp सहायता', 'WhatsApp support'],
  'Loading…': ['लोड हो रहा है…', 'Load ho raha hai…'],
  'Something went wrong. Please try again.': ['कुछ गलत हुआ। कृपया फिर कोशिश करें।', 'Kuch galat hua. Please phir try karein.']
};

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
export const DICTIONARY_SIZE = Object.keys(D).length;
