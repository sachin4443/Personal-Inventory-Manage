'use strict';
/**
 * "369NUMIS — Ask anything": the shop assistant. It answers two kinds of question:
 *  - store questions, grounded in real data only: the published catalogue (prices, grades, stock, collections),
 *    the delivery / payment / returns rules the cart and checkout use, and – for a signed-in customer – THAT
 *    customer's own orders (never looked up by a number, name or phone typed into the chat);
 *  - general collector questions (grading, fancy numbers, reading a note, mints, care, history, starting out), from
 *    the admin's knowledge base, the built-in guide (numisKb.js) and, when an AI service is set up, its general
 *    knowledge – always labelled "Collector's guide", never mixed up with store facts.
 * It never gives a valuation or an authenticity verdict, never shows a seller's email / UPI id / phone or another
 * customer's data, and stays on coins, notes, collecting, the store and the customer's orders. When it is unsure it
 * says so and offers WhatsApp support or the team, and the question is logged for the admin (assistant_unanswered).
 *
 * The AI is optional: with none set up (or none working, or over the budget) the built-in answers are used.
 * An AI reply is checked before it is shown: every product it names must be one we found, every ₹ amount must be
 * in the data we gave it, and no email, UPI id or phone number may appear – otherwise the built-in answer is used.
 */
const db = require('../db');
const settings = require('./settings');
const offers = require('./offers');
const terms = require('../lib/terms');
const catalog = require('../lib/catalog');
const { KB } = require('./numisKb');
const chatbot = require('./chatbot');

const DEFAULT_WA = '917775811068';

/* ---------------- language ---------------- */

const HL_STRONG = new Set('kya hai hain kaise kitna kitne kitni chahiye batao bataiye mujhe mera meri mere nahi nahin kab kahan dikhao dikhaiye milega milegi sikka sikke kaun konsa kaunsa karein kariye wala wale wali kijiye hoga hogi raha rahi matlab samjhao bhejo'.split(' '));
const HL_WEAK = new Set('ka ki ke se ko mein me tak aur bhi ya aap hum ji bhai abhi kar'.split(' '));
const EN_MARK = new Set('what how why which where when who the is are do does can could you your my have has show find please tell about any this that there'.split(' '));

/** 'hi' (Devanagari), 'hl' (Hinglish: Hindi in Latin letters) or 'en'; the page's language decides when the text does not. */
function detectLang(text, hint) {
  const s = String(text || '');
  if (/[\u0900-\u097F]/.test(s)) return 'hi';
  const w = s.toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean);
  const strong = w.filter((x) => HL_STRONG.has(x)).length;
  const weak = w.filter((x) => HL_WEAK.has(x)).length;
  const en = w.filter((x) => EN_MARK.has(x)).length;
  if (strong >= 1 && strong + weak >= en) return 'hl';
  if (weak >= 2 && en === 0) return 'hl';
  if (en >= 1) return 'en';
  return ['hi', 'hl', 'en'].includes(hint) ? hint : 'en';
}

/* ---------------- words ---------------- */

const norm = (s) => String(s == null ? '' : s).normalize('NFKC').toLowerCase().replace(/[^a-z0-9\u0900-\u097f]+/g, ' ').trim();
const STOP = new Set(('a an the is are am was do does did i me my we our you your for of to in on at and or with any have has had please pls plz show want need looking look find get buy price prices rate cost costs available availability stock '
  + 'what which how much many this that it its there here can could would will tell about some all me us give list see search piece pieces item items product products something '
  + 'hai hain kya ka ki ke mein me chahiye dikhao dikhaiye milega milegi bhai sir madam ji koi kuch aap mujhe batao bataiye wala wale wali se ko tak aur bhi ya hum de do kar karo').split(' '));

const inr = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 });

/* ---------------- texts (English / Hindi / Hinglish) ---------------- */

const T = {
  greeting: { en: 'Namaste! Ask me about a note or coin, prices, delivery, payment, returns or your order – or anything about collecting.', hi: 'नमस्ते! किसी नोट या सिक्के, कीमत, डिलीवरी, पेमेंट, वापसी या अपने ऑर्डर के बारे में पूछें – या संग्रह के बारे में कुछ भी।', hl: 'Namaste! Kisi note ya sikke, price, delivery, payment, return ya apne order ke baare mein poochhiye – ya collecting ke baare mein kuch bhi.' },
  thanks: { en: 'You are welcome! Anything else?', hi: 'आपका स्वागत है! और कुछ?', hl: 'Welcome! Aur kuch?' },
  human: { en: 'Sure – I have asked the team to reply here. You can also message us on WhatsApp.', hi: 'ज़रूर – मैंने टीम से यहाँ जवाब देने को कहा है। आप हमें WhatsApp पर भी लिख सकते हैं।', hl: 'Zaroor – maine team ko yahan reply karne ko bol diya hai. Aap humein WhatsApp par bhi likh sakte hain.' },
  contact: { en: 'You can reach us on WhatsApp, or ask here and the team will reply. To ask a seller about a piece, tap WhatsApp on that product.', hi: 'आप हमसे WhatsApp पर बात कर सकते हैं, या यहाँ पूछें, टीम जवाब देगी। किसी टुकड़े के बारे में विक्रेता से पूछने के लिए उस प्रोडक्ट पर WhatsApp दबाएँ।', hl: 'Aap humse WhatsApp par baat kar sakte hain, ya yahan poochhiye, team reply karegi. Kisi piece ke baare mein seller se poochhne ke liye us product par WhatsApp dabaiye.' },
  deliveryCost: { en: 'Delivery & handling is {charge} per order.{free} The exact amount is on your invoice.', hi: 'डिलीवरी और हैंडलिंग हर ऑर्डर पर {charge} है।{free} सही रकम आपके इनवॉइस पर होती है।', hl: 'Delivery & handling har order par {charge} hai.{free} Exact amount aapke invoice par hota hai.' },
  deliveryCostMarket: { en: 'Each seller adds delivery & handling to their part of the order – {charge} unless the seller sets their own.{free} Your cart shows the exact amount before you order.', hi: 'हर विक्रेता अपने हिस्से पर डिलीवरी और हैंडलिंग जोड़ता है – {charge}, जब तक विक्रेता अपना न रखे।{free} ऑर्डर से पहले कार्ट में सही रकम दिखती है।', hl: 'Har seller apne hisse par delivery & handling jodta hai – {charge}, jab tak seller apna na rakhe.{free} Order se pehle cart mein exact amount dikhta hai.' },
  freeAbove: { en: ' Free delivery on orders of {n} or more.', hi: ' {n} या ज़्यादा के ऑर्डर पर डिलीवरी मुफ़्त।', hl: ' {n} ya zyada ke order par delivery free.' },
  deliveryOnInvoice: { en: 'The delivery charge is shown on your invoice after the seller confirms the order.{free}', hi: 'विक्रेता के ऑर्डर पक्का करने के बाद डिलीवरी चार्ज इनवॉइस पर दिखता है।{free}', hl: 'Seller ke order confirm karne ke baad delivery charge invoice par dikhta hai.{free}' },
  deliveryTime: { en: 'Usual delivery time: {t}. It depends on the courier and your PIN code; the seller shares the tracking number when it ships.', hi: 'आम तौर पर डिलीवरी का समय: {t}। यह कूरियर और आपके पिन कोड पर निर्भर है; भेजने पर विक्रेता ट्रैकिंग नंबर देता है।', hl: 'Usual delivery time: {t}. Ye courier aur aapke PIN code par depend karta hai; ship karne par seller tracking number deta hai.' },
  deliveryTimeNone: { en: 'Delivery time depends on the courier and your PIN code. The seller shares the tracking number when the order ships.', hi: 'डिलीवरी का समय कूरियर और आपके पिन कोड पर निर्भर है। ऑर्डर भेजने पर विक्रेता ट्रैकिंग नंबर देता है।', hl: 'Delivery time courier aur aapke PIN code par depend karta hai. Order ship hone par seller tracking number deta hai.' },
  returns: { en: 'Collectibles are returned only if the item is different from the one ordered or was damaged in transit. Please record an unboxing video and send it within 48 hours of delivery.', hi: 'संग्रह की चीज़ें तभी वापस होती हैं जब आई चीज़ ऑर्डर से अलग हो या रास्ते में टूट गई हो। कृपया अनबॉक्सिंग वीडियो बनाएँ और डिलीवरी के 48 घंटे के अंदर भेजें।', hl: 'Collectibles tabhi return hote hain jab aayi cheez order se alag ho ya raste mein damage hui ho. Please unboxing video banaiye aur delivery ke 48 ghante ke andar bhejiye.' },
  payment: { en: 'Place the order first – you do not pay yet. The seller confirms it and sends an invoice; then you pay by UPI or bank transfer to the details on that invoice. Please pay only to the details on the invoice.', hi: 'पहले ऑर्डर करें – अभी पैसे नहीं देने। विक्रेता उसे पक्का करके इनवॉइस भेजता है; फिर आप उस इनवॉइस पर दिए विवरण पर UPI या बैंक ट्रांसफ़र से पैसे दें। कृपया सिर्फ़ इनवॉइस वाले विवरण पर ही भुगतान करें।', hl: 'Pehle order kariye – abhi payment nahi karna. Seller use confirm karke invoice bhejta hai; phir aap us invoice ke details par UPI ya bank transfer se pay kariye. Please sirf invoice wale details par hi payment karein.' },
  invoice: { en: 'Every order gets an invoice from the seller once it is confirmed. You can see and download it in My orders.', hi: 'हर ऑर्डर पक्का होने पर विक्रेता इनवॉइस भेजता है। आप उसे My orders में देख और डाउनलोड कर सकते हैं।', hl: 'Har order confirm hone par seller invoice bhejta hai. Aap use My orders mein dekh aur download kar sakte hain.' },
  signInOrders: { en: 'Please sign in to see your orders. For your privacy I can only show the orders of the signed-in account.', hi: 'अपने ऑर्डर देखने के लिए साइन इन करें। आपकी निजता के लिए मैं सिर्फ़ साइन-इन खाते के ऑर्डर दिखा सकता हूँ।', hl: 'Apne orders dekhne ke liye sign in kariye. Aapki privacy ke liye main sirf signed-in account ke orders dikha sakta hoon.' },
  noOrders: { en: 'I do not see any order from your account yet.', hi: 'आपके खाते से अभी कोई ऑर्डर नहीं दिखा।', hl: 'Aapke account se abhi koi order nahi dikha.' },
  yourOrders: { en: 'Your recent orders:', hi: 'आपके हाल के ऑर्डर:', hl: 'Aapke recent orders:' },
  toPay: { en: '{n} to pay', hi: '{n} देना बाकी', hl: '{n} pay karna baaki' },
  found: { en: 'I found {n} matching pieces in the shops{more}:', hi: 'दुकानों में {n} मिलते टुकड़े मिले{more}:', hl: 'Shops mein {n} matching pieces mile{more}:' },
  foundOne: { en: 'I found this piece in the shops:', hi: 'दुकानों में यह टुकड़ा मिला:', hl: 'Shops mein ye piece mila:' },
  showing: { en: ' (showing {k})', hi: ' ({k} दिखा रहा हूँ)', hl: ' ({k} dikha raha hoon)' },
  noneFound: { en: 'I could not find a piece like that in the shops right now. Try other words (year, denomination, signatory), or save it to your wantlist and we will tell you when one is listed.', hi: 'अभी दुकानों में ऐसा टुकड़ा नहीं मिला। दूसरे शब्द आज़माएँ (साल, मूल्य, हस्ताक्षर), या उसे wantlist में रखें, लिस्ट होने पर हम बताएँगे।', hl: 'Abhi shops mein aisa piece nahi mila. Dusre words try kariye (saal, denomination, signatory), ya use wantlist mein rakhiye, list hone par hum batayenge.' },
  privateAsk: { en: 'I cannot share a seller\'s or another customer\'s private details (email, UPI id, phone or orders). To ask a seller about a piece, tap WhatsApp on that product, or ask here and the team will help.', hi: 'मैं किसी विक्रेता या दूसरे ग्राहक की निजी जानकारी (ईमेल, UPI, फ़ोन या ऑर्डर) नहीं दे सकता। किसी टुकड़े के बारे में विक्रेता से पूछने के लिए उस प्रोडक्ट पर WhatsApp दबाएँ, या यहाँ पूछें, टीम मदद करेगी।', hl: 'Main kisi seller ya dusre customer ki private details (email, UPI, phone ya orders) share nahi kar sakta. Seller se poochhne ke liye us product par WhatsApp dabaiye, ya yahan poochhiye, team help karegi.' },
  outOfScope: { en: 'I can only help with coins, banknotes, collecting, this store and your orders. For anything else, please message us on WhatsApp.', hi: 'मैं सिर्फ़ सिक्कों, नोटों, संग्रह, इस दुकान और आपके ऑर्डर में मदद कर सकता हूँ। बाकी के लिए हमें WhatsApp पर लिखें।', hl: 'Main sirf sikkon, notes, collecting, is store aur aapke orders mein help kar sakta hoon. Baaki ke liye humein WhatsApp par likhiye.' },
  unsure: { en: 'I am not sure about that, so I will not guess. The team can answer you here, or message us on WhatsApp.', hi: 'मुझे इसका पक्का पता नहीं, इसलिए अंदाज़ा नहीं लगाऊँगा। टीम यहाँ जवाब दे सकती है, या हमें WhatsApp पर लिखें।', hl: 'Mujhe iska pakka pata nahi, isliye guess nahi karunga. Team yahan reply kar sakti hai, ya humein WhatsApp par likhiye.' },
  rude: { en: 'Let us keep it friendly. How can I help you with coins, notes or your order?', hi: 'चलिए बात अच्छे से करते हैं। सिक्कों, नोटों या आपके ऑर्डर में मैं कैसे मदद करूँ?', hl: 'Chaliye baat achhe se karte hain. Sikkon, notes ya aapke order mein main kaise help karoon?' },
  set: { en: 'To complete a set, open My Collection and mark what you own. Each series page then shows what you have and what is missing, and "Complete your set" lists the missing pieces that are in the shops.', hi: 'सेट पूरा करने के लिए My Collection खोलें और जो आपके पास है उसे चिह्नित करें। फिर हर सीरीज़ पेज दिखाता है कि क्या है और क्या बाकी है, और "Complete your set" दुकानों में मौजूद बाकी टुकड़े दिखाता है।', hl: 'Set complete karne ke liye My Collection kholiye aur jo aapke paas hai use mark kariye. Phir har series page dikhata hai kya hai aur kya baaki hai, aur "Complete your set" shops mein maujood baaki pieces dikhata hai.' },
  setSignIn: { en: ' Sign in first so your collection is saved to your account.', hi: ' पहले साइन इन करें ताकि आपका संग्रह आपके खाते में सेव रहे।', hl: ' Pehle sign in kariye taaki aapka collection aapke account mein save rahe.' }
};
const L = {
  whatsapp: { en: 'WhatsApp us', hi: 'WhatsApp करें', hl: 'WhatsApp kariye' },
  team: { en: 'Talk to the team', hi: 'टीम से बात करें', hl: 'Team se baat kariye' },
  readMore: { en: 'Read more', hi: 'और पढ़ें', hl: 'Aur padhiye' },
  seeAll: { en: 'See all results', hi: 'सारे नतीजे देखें', hl: 'Saare results dekhiye' },
  myOrders: { en: 'My orders', hi: 'My orders', hl: 'My orders' },
  signIn: { en: 'Sign in', hi: 'साइन इन', hl: 'Sign in' },
  myCollection: { en: 'My Collection', hi: 'My Collection', hl: 'My Collection' },
  help: { en: 'Help & FAQ', hi: 'मदद और सवाल', hl: 'Help & FAQ' },
  returns: { en: 'Returns policy', hi: 'वापसी नियम', hl: 'Return policy' },
  wantlist: { en: 'My wantlist', hi: 'My wantlist', hl: 'My wantlist' }
};
const STATUS = {
  new: { en: 'waiting for the seller to confirm', hi: 'विक्रेता की पुष्टि का इंतज़ार', hl: 'seller ke confirm ka intezaar' },
  confirmed: { en: 'confirmed', hi: 'पक्का', hl: 'confirmed' },
  shipped: { en: 'shipped', hi: 'भेज दिया गया', hl: 'ship ho gaya' },
  delivered: { en: 'delivered', hi: 'पहुँच गया', hl: 'deliver ho gaya' },
  cancelled: { en: 'cancelled', hi: 'रद्द', hl: 'cancel' }
};
const tr = (key, lang, vars = {}, table = T) => String((table[key] || {})[lang] || (table[key] || {}).en || '').replace(/\{(\w+)\}/g, (_, k) => (vars[k] == null ? '' : vars[k]));

/* ---------------- 369 Numis price guides (Reference Library) ---------------- */

const RE_GUIDE_Q = /\b(price|prices|value|worth|rate|rates|cost|kitna|kitne|kitni|keemat|kimat|daam|dam|catalog(ue)?|estimate|valuation|bikega|milega)\b|कीमत|मूल्य|दाम|कितन/i;
const GP = {
  rows: { en: 'From the 369 Numis Price Guide ({book}, page {page}):', hi: '369 Numis प्राइस गाइड से ({book}, पेज {page}):', hl: '369 Numis Price Guide se ({book}, page {page}):' },
  mine: { en: 'We cannot give a valuation of your own piece without seeing it: share clear photos of both sides with the team for an opinion.', hi: 'आपके अपने सिक्के का मूल्यांकन हम बिना देखे नहीं कर सकते: राय के लिए दोनों तरफ़ की साफ़ फ़ोटो टीम को भेजें।', hl: 'Aapke apne coin ki valuation hum bina dekhe nahi kar sakte: opinion ke liye dono side ki saaf photos team ko bhejein.' },
  note: { en: 'These are the guide\'s market estimates for each condition (F, VF, XF, UNC); prices differ by mint, and the page lists every mint. A real piece\'s price depends on its condition and on it being genuine.', hi: 'ये हर हालत (F, VF, XF, UNC) के लिए गाइड के बाज़ार अनुमान हैं; टकसाल के हिसाब से दाम बदलते हैं, पेज पर हर टकसाल दी है। असली सिक्के का दाम उसकी हालत और असली होने पर निर्भर करता है।', hl: 'Ye har condition (F, VF, XF, UNC) ke liye guide ke market estimates hain; mint ke hisaab se daam badalte hain, page par har mint di hai. Asli coin ka daam uski condition aur genuine hone par depend karta hai.' },
  page: { en: 'The 369 Numis Price Guide covers this on page {page} of {book}. Open it to see the prices for each year, mint and condition.', hi: '369 Numis प्राइस गाइड में यह {book} के पेज {page} पर है। हर साल, टकसाल और हालत के दाम देखने के लिए इसे खोलें।', hl: '369 Numis Price Guide mein ye {book} ke page {page} par hai. Har saal, mint aur condition ke daam dekhne ke liye ise kholiye.' },
  open: { en: 'Open {book}, page {page}', hi: '{book}, पेज {page} खोलें', hl: '{book}, page {page} kholiye' }
};
/** Price-guide facts for a question about a coin's price: { rows, pages, lines } or null. */
async function guideLookup(text) {
  const lib = await settings.get('library').catch(() => ({}));
  if (lib && (lib.enabled === false || lib.chat === false)) return null;
  if (!RE_GUIDE_Q.test(text)) return null;
  const library = require('./library');
  const ts = library.terms(text);
  // only for a coin: a year or a denomination in the question
  if (!ts.some((t) => /^\d{4}$/.test(t) || /\b(anna|pice|pie|paisa|rupee|mohur|naya)\b/.test(t))) return null;
  const g = library.priceLookup(text);
  return g.rows.length || g.pages.length ? g : null;
}
// "my coin", "mera sikka": a question about the customer's own piece
const RE_MINE = /\b(my|mine|i have|i own|mere|mera|meri|mere paas)\b|मेरा|मेरी|मेरे/i;
function guideAnswer(g, lang) {
  const library = require('./library');
  const links = g.pages.slice(0, 2).map((p) => ({ label: tr('open', lang, { book: p.title, page: p.page }, GP), href: library.pageHref(p.book, p.page) }));
  if (g.rows.length) {
    const first = g.rows[0];
    const rows = g.rows.slice(0, 3).map((r) => '• ' + library.rowText(r) + (r.page !== first.page || r.book !== first.book ? ` (p.${r.page})` : '')).join('\n');
    return { text: `${tr('rows', lang, { book: first.title, page: first.page }, GP)}\n${rows}\n${tr('note', lang, {}, GP)}`, links, confidence: 0.85 };
  }
  const p = g.pages[0];
  return { text: tr('page', lang, { book: p.title, page: p.page }, GP), links, confidence: 0.7 };
}

/* ---------------- guardrails ---------------- */

const RE_PRIVATE = /(seller|dealer|shop ?owner|owner|vendor|partner|other (customer|buyer|people)|someone else|another customer|kisi aur|dusre)\W+(\w+\W+){0,4}(e-?mail|upi|vpa|phone|mobile|number|contact|address|bank|account|orders?)\b|\b(e-?mail|upi|vpa|phone|mobile number|bank (details|account)|address)\W+(\w+\W+){0,3}(of|ka|ki|ke)\W+(\w+\W+){0,2}(seller|dealer|owner|vendor|partner|customer|buyer)/i;
const RE_ORDER_OF_OTHER = /\border\b.*\b(of|for)\b.*\b(\+?91)?\d{10}\b|\b\d{10}\b.*\border\b/i;
const RE_VALUATION = /\b(worth|valuation|appraise|appraisal|value of my|what('?s| is) .{0,30}\bworth|how much (is|can i get|will i get|would).{0,30}\b(my|this|these|for)|kitne (ka|ki|me|mein) (bikega|bikegi|bik|jayega|jayegi|hai mera|hai meri)|kitna milega|meri? .{0,20}(keemat|kimat|value)|price of my|sell my)\b|मेरे? .{0,20}(कीमत|मूल्य)|कितने का बिकेगा/i;
const RE_AUTH = /\b(is (it|this|my|that)( \w+){0,2} (fake|real|genuine|original|authentic)|(genuine|authentic|original) or (fake|not|duplicate)|(fake|nakli|asli) (hai|h|or|ya)|authenticate|authentication|certify my|check if .{0,20}(fake|genuine|real))\b|असली है|नकली है/i;
const RE_RUDE = /\b(fuck|shit|bitch|bastard|idiot|stupid|chutiya|madarchod|bhenchod|behenchod|gandu|harami|kamina)\b/i;
const RE_SET = /\b(complete|finish|fill|missing)\b.{0,30}\b(set|series|collection)\b|\b(set|series)\b.{0,15}\b(complete|poora|pura|poori|puri)\b|missing pieces|kaun se (nahi|bache|baaki)|सेट पूरा/i;
const RE_QUESTION_LEARN = /\b(what|whats|what's|how|why|explain|meaning|mean|means|difference|tell me about|kya hai|kya hota|kya hote|matlab|kaise|kyun|samjhao|batao)\b|क्या है|क्या होता|कैसे|मतलब/i;
const RE_PRODUCT_VERB = /\b(show|find|have|got|available|buy|looking for|want|need|search|stock|in stock|sell me|do you (have|sell)|any|chahiye|dikhao|dikhaiye|milega|milegi|hai kya|hain kya|price of|rate of|cost of|under|below|less than|upto|up to|cheap|cheapest)\b|दिखाओ|चाहिए|मिलेगा/i;

/* Store questions asked in Hindi or Hinglish (the English ones are in chatbot.js). */
const LOCAL_INTENTS = [
  ['human', /इंसान|किसी (व्यक्ति )?से बात|टीम से बात|kisi (insaan|aadmi|bande) se baat|team se baat|kisi se baat/i],
  ['delivery_cost', /डिलीवरी.{0,12}(चार्ज|शुल्क|कितना|कितने)|(चार्ज|शुल्क).{0,8}डिलीवरी|मुफ़्त डिलीवरी|delivery (charge|kitna|kitne|ka kitna)|shipping (charge|kitna)|delivery free/i],
  ['order', /मेरा ऑर्डर|मेरे ऑर्डर|ऑर्डर कहाँ|ऑर्डर (की|का) (स्थिति|स्टेटस)|पार्सल|mera order|mere order|order kahan|order kab|parcel kab/i],
  ['delivery_time', /कितने दिन|कब तक (आएगा|पहुँचेगा|मिलेगा)|डिलीवरी (में|कब)|kitne din|kab tak (aayega|milega|pahunchega)|delivery (kab|mein kitna time)/i],
  ['returns', /वापस|वापसी|रिफंड|लौटा|return kaise|wapas kaise|refund kaise|wapsi/i],
  ['payment', /भुगतान|पेमेंट|पैसे कैसे|यूपीआई|payment kaise|paise kaise|pay kaise|kaise pay/i],
  ['invoice', /इनवॉइस|बिल|जीएसटी|bill (chahiye|milega)|invoice (chahiye|milega)/i],
  ['thanks', /धन्यवाद|शुक्रिया|thank ?you ji/i],
  ['greeting', /^\s*(नमस्ते|नमस्कार|प्रणाम|राम राम|ram ram|jai shree krishna)/i]
];
function detectIntent(text) {
  for (const [name, re] of LOCAL_INTENTS) if (re.test(text)) return name;
  return chatbot.detect(text);
}

/* ---------------- product search ---------------- */

// "do you buy coins?" – the customer selling to the shop, not looking for a product
const RE_SELL_TO_US = /\b(do|will|would|can) (you|u|ya'?ll) (buy|purchase|take)\b|\b(buy|purchase) (my|our|old coins from|coins from|notes from)\b|kharidte ho|kharidoge|khareedte|kharid(ti|te) hai|bechna (hai|chahta|chahti)|खरीदते हो|बेचना है/i;

/** Price limits, kind and region words from a question, and the words left for the search. */
function parseQuery(text) {
  let n = ' ' + String(text || '').toLowerCase().replace(/[,]/g, '') + ' ';
  const out = { max: null, min: null, kind: null, british: false, foreign: false, india: false, fancy: false, terms: '' };
  const NUM = String.raw`(?:₹|rs\.?|inr|rupees?)?\s*(\d+(?:\.\d+)?)\s*(k|thousand|hazaar|hazar)?`;
  const val = (m) => Math.round(Number(m[1]) * (m[2] ? 1000 : 1));
  const take = (re, key) => { const m = re.exec(n); if (m) { out[key] = val(m); n = n.replace(m[0], ' '); } };
  take(new RegExp(String.raw`(?:under|below|less than|upto|up to|within|max(?:imum)?|cheaper than|not more than|<)\s*` + NUM, 'i'), 'max');
  take(new RegExp(NUM + String.raw`\s*(?:se kam|se neeche|se niche|tak|ke andar|or less|and below|or below|ke neeche|के अंदर|से कम|तक)`, 'i'), 'max');
  take(new RegExp(String.raw`(?:above|over|more than|min(?:imum)?|at least|>)\s*` + NUM, 'i'), 'min');
  take(new RegExp(NUM + String.raw`\s*(?:se upar|se zyada|or more|and above|or above|से ऊपर|से ज़्यादा)`, 'i'), 'min');
  const has = (re) => { if (re.test(n)) { n = n.replace(re, ' '); return true; } return false; };
  if (has(/\b(bank ?notes?|currency notes?|paper money|notes?|noat|नोट)\b/gi)) out.kind = 'note';
  if (has(/\b(coins?|sikk[ae]|sikko|सिक्के|सिक्का)\b/gi)) out.kind = out.kind ? null : 'coin';
  if (has(/\bbritish( india| raj)?\b|ब्रिटिश/gi)) out.british = true;
  if (has(/\b(foreign|world|international|videshi|overseas|विदेशी)\b/gi)) out.foreign = true;
  if (has(/\bfancy( numbers?| notes?)?\b|फैंसी/gi)) out.fancy = true;
  out.terms = norm(n).split(' ').filter((w) => w && !STOP.has(w) && !/^(cheap|cheapest|sasta|saste|new|latest|naya|naye|old|purana|purane|rare)$/.test(w)).join(' ');
  if (/\b(india|indian|bharat)\b/.test(out.terms) && !out.british) out.india = true;
  return out;
}

async function catalogueFor(ctx) {
  const plans = require('./plans');
  if (ctx.market) {
    const m = await settings.get('market');
    return plans.marketItems(await plans.marketShops(), m.order);
  }
  return plans.marketItems([ctx.b], 'newest');
}

function productCard(i) {
  const photo = Array.isArray(i.photos) && i.photos.length ? Number(i.photos[0]) : null;
  return {
    id: Number(i.id), name: i.name, price: Number(i.price) || 0, mrp: Number(i.mrp) > Number(i.price) ? Number(i.mrp) : null,
    state: i.inStock ? 'in' : i.reserved ? 'reserved' : 'out', grade: i.grade || '', year: catalog.yearOf(i) || null, shop: i.shop,
    photo: photo ? `/api/shop/${i.shop}/photo/${photo}?w=160` : null, href: `/shop/${i.shop}/p/${Number(i.id)}`
  };
}

/** Products for a question, best first; { list, total, q }. Only published pieces, as the shop shows them. */
async function findProducts(ctx, text) {
  if (RE_SELL_TO_US.test(text)) return { list: [], total: 0, pq: null };
  const pq = parseQuery(text);
  const any = pq.terms || pq.max != null || pq.min != null || pq.kind || pq.british || pq.foreign || pq.fancy;
  if (!any) return { list: [], total: 0, pq };
  let items = await catalogueFor(ctx);
  items = items.filter((i) => {
    if (pq.max != null && !(Number(i.price) <= pq.max)) return false;
    if (pq.min != null && !(Number(i.price) >= pq.min)) return false;
    if (pq.kind) { const k = catalog.kindOf(i) || (/banknote/.test(i.item_type || '') ? 'note' : /coin/.test(i.item_type || '') ? 'coin' : null); if (k && k !== pq.kind) return false; if (!k && !new RegExp(pq.kind === 'note' ? 'note|rupee' : 'coin|paise|anna', 'i').test(i.name)) return false; }
    if (pq.british && !catalog.isBritishIndia(i)) return false;
    if (pq.foreign && (catalog.isIndia(i) || !String(i.country || '').trim())) return false;
    if (pq.fancy && !(i.fancy_type || catalog.fancyGroup(i))) return false;
    return true;
  });
  let terms = pq.terms;
  if (pq.india) terms = terms.replace(/\b(india|indian|bharat)\b/g, ' ').trim();
  if (pq.india) items = items.filter((i) => catalog.isIndia(i));
  let list = terms ? catalog.search(items, terms, (i) => i.shop || '') : items;
  if (!terms && pq.max != null) list = [...list].sort((a, b) => Number(a.price) - Number(b.price));
  list = [...list.filter((i) => i.inStock), ...list.filter((i) => !i.inStock)];
  return { list, total: list.length, pq, terms };
}

/* ---------------- knowledge base ---------------- */

let kbCache = null; let kbAt = 0;
async function adminKb() {
  if (kbCache && Date.now() - kbAt < 60e3) return kbCache;
  const rows = await db.many(`SELECT id, topic, question, keywords, answer_en, answer_hi, answer_hl, link FROM assistant_kb WHERE active ORDER BY id`);
  kbCache = rows.map((r) => ({
    id: 'kb' + r.id, topic: r.topic, link: r.link || '', q: r.question, own: true,
    keywords: [r.question, ...String(r.keywords || '').split(/[,\n]/)].map((x) => x.trim()).filter(Boolean),
    en: r.answer_en, hi: r.answer_hi, hl: r.answer_hl
  }));
  kbAt = Date.now();
  return kbCache;
}
function kbScore(e, qn) {
  const qw = new Set(qn.split(' ').filter(Boolean));
  const padded = ' ' + qn + ' ';
  let s = 0;
  for (const k of e.keywords) {
    const kn = norm(k); if (!kn) continue;
    if (kn.includes(' ')) { if (padded.includes(' ' + kn + ' ')) s += 1.5 + kn.split(' ').length; else if (e.own && kn.split(' ').length >= 3) { const ws = kn.split(' ').filter((w) => !STOP.has(w)); if (ws.length && ws.every((w) => qw.has(w))) s += 2.5; } }
    else if (qw.has(kn)) s += kn.length <= 3 ? 1.5 : 2;
    else if (kn.length >= 5 && [...qw].some((w) => w.length >= 5 && (w.startsWith(kn) || kn.startsWith(w)))) s += 1;
  }
  return s + (e.own && s ? 0.5 : 0); // the admin's own answer wins a tie
}
/** Best knowledge-base entries for a question: [{ e, score }] best first. */
async function kbMatch(text) {
  const qn = norm(text);
  if (!qn) return [];
  const all = [...(await adminKb()), ...KB];
  return all.map((e) => ({ e, score: kbScore(e, qn) })).filter((x) => x.score >= 2).sort((a, b) => b.score - a.score).slice(0, 3);
}
const kbText = (e, lang) => (lang === 'hi' && e.hi) || (lang === 'hl' && e.hl) || e.en;

/* ---------------- answers cache (general guidance only) ---------------- */

const cache = new Map();
const CACHE_MS = 12 * 3600e3;
function cacheGet(key) { const c = cache.get(key); if (!c) return null; if (Date.now() - c.at > CACHE_MS) { cache.delete(key); return null; } return c.v; }
function cachePut(key, v) { if (cache.size > 500) cache.delete(cache.keys().next().value); cache.set(key, { at: Date.now(), v }); }
function clearCache() { cache.clear(); kbCache = null; }

/* ---------------- helpers ---------------- */

async function supportWhatsapp() {
  const a = await settings.get('assistant');
  const f = await settings.get('footer');
  let n = String(a.whatsapp || f.whatsapp || f.phone || '').replace(/\D/g, '');
  if (n.length === 10) n = '91' + n;
  return n.length >= 11 ? n : DEFAULT_WA;
}
async function handoffLinks(ctx, lang, question) {
  const wa = await supportWhatsapp();
  const out = [{ kind: 'whatsapp', label: tr('whatsapp', lang, {}, L), href: `https://wa.me/${wa}?text=${encodeURIComponent(String(question || '').slice(0, 300))}` }];
  if (ctx.thread && ctx.thread.status === 'bot') out.push({ kind: 'team', label: tr('team', lang, {}, L) });
  return out;
}
async function logUnanswered(ctx, question, lang, reason) {
  try {
    await db.q(`INSERT INTO assistant_unanswered(business_id, thread_id, question, lang, reason) VALUES ($1,$2,$3,$4,$5)`,
      [ctx.b ? ctx.b.id : null, ctx.thread ? ctx.thread.id : null, String(question).slice(0, 1000), lang, reason]);
  } catch (e) { console.error('[assistant] log', e.message); }
}

async function ownOrders(ctx) {
  if (!ctx.userId) return [];
  return db.many(`SELECT o.id, o.number, o.status, o.courier, o.tracking_no, o.published_at, t.total, t.total - t.paid - t.credited AS due, b.name AS shop
    FROM orders o JOIN businesses b ON b.id = o.business_id LEFT JOIN txns t ON t.id = o.txn_id
    WHERE o.user_id = $1 ${ctx.market ? '' : 'AND o.business_id = $2'} ORDER BY o.id DESC LIMIT 5`, ctx.market ? [ctx.userId] : [ctx.userId, ctx.b.id]);
}
const orderLine = (o, lang, market) => `${o.number}${market ? ` (${o.shop})` : ''}: ${tr(o.status, lang, {}, STATUS) || o.status}${o.tracking_no ? ` – ${o.courier || 'courier'} ${o.tracking_no}` : ''}${o.published_at && Number(o.due) > 0.004 ? `, ${tr('toPay', lang, { n: inr(o.due) })}` : ''}`;

async function deliveryFacts(ctx) {
  const mk = await settings.get('market');
  if (ctx.market) return { charge: mk.deliveryDefault == null ? null : Number(mk.deliveryDefault), freeAbove: mk.freeDeliveryDefault == null || mk.freeDeliveryDefault === '' ? null : Number(mk.freeDeliveryDefault), time: null, market: true };
  return { ...terms.deliveryOf(ctx.b, mk.deliveryDefault, mk.freeDeliveryDefault), market: false };
}

/* ---------------- the built-in (no AI) answer ---------------- */

/** The answer from rules and data alone. Also used when the AI is off, fails or gives an answer that does not check out. */
async function ruleAnswer(ctx, text, lang, found, kb, guide) {
  const intent = detectIntent(text);
  const r = (o) => ({ links: [], cards: [], handover: false, confidence: 0.9, ...o });
  if (RE_RUDE.test(text)) return r({ intent: 'rude', source: 'store', text: tr('rude', lang) });
  if (RE_PRIVATE.test(text) || RE_ORDER_OF_OTHER.test(text)) return r({ intent: 'private', source: 'store', text: tr('privateAsk', lang), unanswered: 'private', links: await handoffLinks(ctx, lang, text) });
  // asking for a person always wins: the team is told, whatever else the message says
  if (intent === 'human') return r({ intent, source: 'team', handover: true, text: tr('human', lang), links: (await handoffLinks(ctx, lang, text)).filter((l) => l.kind === 'whatsapp') });
  if (guide && !RE_AUTH.test(text)) { const a = guideAnswer(guide, lang); if (RE_MINE.test(text)) { a.text += '\n' + tr('mine', lang, {}, GP); a.links = a.links.concat(await handoffLinks(ctx, lang, text)); a.unanswered = RE_VALUATION.test(text) ? 'valuation' : undefined; } return r({ intent: 'price_guide', source: 'guide', text: a.text, unanswered: a.unanswered, links: a.links, confidence: a.confidence, cards: found.list.length && /buy|sale|stock|available|khareed|kharid|chahiye|have you/i.test(text) ? found.list.slice(0, 4).map(productCard) : [] }); }
  if (RE_VALUATION.test(text)) { const e = KB.find((x) => x.id === 'valuation'); return r({ intent: 'valuation', source: 'guide', text: kbText(e, lang), handover: false, unanswered: 'valuation', links: await handoffLinks(ctx, lang, text) }); }
  if (RE_AUTH.test(text)) { const e = KB.find((x) => x.id === 'authenticity'); return r({ intent: 'authenticity', source: 'guide', text: kbText(e, lang), unanswered: 'authenticity', links: [{ label: tr('readMore', lang, {}, L), href: e.link }, ...(await handoffLinks(ctx, lang, text))] }); }
  switch (intent) {
    case 'greeting': if (norm(text).split(' ').length <= 4) return r({ intent, source: 'store', text: tr('greeting', lang) }); break;
    case 'thanks': if (norm(text).split(' ').length <= 5) return r({ intent, source: 'store', text: tr('thanks', lang) }); break;
    case 'contact_shop': return r({ intent, source: 'store', text: tr('contact', lang), links: await handoffLinks(ctx, lang, text) });
    case 'delivery_cost': {
      const d = await deliveryFacts(ctx);
      const free = d.freeAbove != null ? tr('freeAbove', lang, { n: inr(d.freeAbove) }) : '';
      if (d.charge == null) return r({ intent, source: 'store', text: tr('deliveryOnInvoice', lang, { free }), links: [{ label: tr('help', lang, {}, L), href: '/help' }] });
      return r({ intent, source: 'store', text: tr(d.market ? 'deliveryCostMarket' : 'deliveryCost', lang, { charge: inr(d.charge), free }), links: [{ label: tr('help', lang, {}, L), href: '/help' }] });
    }
    case 'delivery_time': {
      const d = await deliveryFacts(ctx);
      return r({ intent, source: 'store', text: d.time ? tr('deliveryTime', lang, { t: d.time }) : tr('deliveryTimeNone', lang), links: [{ label: tr('help', lang, {}, L), href: '/help' }] });
    }
    case 'returns': return r({ intent, source: 'store', text: tr('returns', lang), links: [{ label: tr('returns', lang, {}, L), href: '/terms#returns' }] });
    case 'payment': return r({ intent, source: 'store', text: tr('payment', lang), links: [{ label: tr('help', lang, {}, L), href: '/help' }] });
    case 'invoice': return r({ intent, source: 'store', text: tr('invoice', lang), links: [{ label: tr('myOrders', lang, {}, L), href: '/account/invoices' }] });
    case 'order': {
      if (!ctx.userId) return r({ intent, source: 'store', text: tr('signInOrders', lang), links: [{ label: tr('signIn', lang, {}, L), href: '/account/orders' }] });
      const rows = await ownOrders(ctx);
      if (!rows.length) return r({ intent, source: 'store', text: tr('noOrders', lang), links: [{ label: tr('myOrders', lang, {}, L), href: '/account/orders' }] });
      return r({ intent, source: 'store', text: `${tr('yourOrders', lang)}\n${rows.slice(0, 3).map((o) => orderLine(o, lang, ctx.market)).join('\n')}`, links: [...rows.slice(0, 3).map((o) => ({ label: o.number, href: `/account/orders/${o.id}` })), { label: tr('myOrders', lang, {}, L), href: '/account/orders' }] });
    }
    default: break;
  }
  if (RE_SET.test(text)) return r({ intent: 'set', source: 'store', text: tr('set', lang) + (ctx.userId ? '' : tr('setSignIn', lang)), links: [{ label: tr('myCollection', lang, {}, L), href: '/collector' }] });
  // a "what is / how do I" question that the guide answers
  const top = kb[0];
  // a question ("what is…", "kya hota hai") or nothing in the shops: the guide; a bare name with pieces in the shops: the pieces
  const learnFirst = top && (RE_QUESTION_LEARN.test(text) || !found.list.length) && !(found.list.length && RE_PRODUCT_VERB.test(text) && !RE_QUESTION_LEARN.test(text));
  if (learnFirst) {
    return r({ intent: 'kb:' + top.e.id, source: top.e.topic === 'store' ? 'store' : 'guide', text: kbText(top.e, lang), confidence: Math.min(0.95, 0.5 + top.score / 10),
      links: top.e.link ? [{ label: tr('readMore', lang, {}, L), href: top.e.link }] : [], cards: found.list.length && RE_PRODUCT_VERB.test(text) ? found.list.slice(0, 3).map(productCard) : [] });
  }
  if (found.list.length) {
    const k = Math.min(4, found.list.length);
    const more = found.total > k ? tr('showing', lang, { k }) : '';
    const links = found.terms ? [{ label: tr('seeAll', lang, {}, L), href: `/?q=${encodeURIComponent(found.terms)}` }] : [];
    if (top && top.score >= 3.5 && top.e.link) links.push({ label: `${tr('readMore', lang, {}, L)}: ${top.e.q}`, href: top.e.link });
    return r({ intent: 'product', source: 'store', text: found.total === 1 ? tr('foundOne', lang) : tr('found', lang, { n: found.total, more }), cards: found.list.slice(0, k).map(productCard), links });
  }
  if (found.pq && (found.pq.max != null || found.pq.kind || found.pq.british || found.pq.foreign || found.pq.fancy || RE_PRODUCT_VERB.test(text))) {
    return r({ intent: 'product_none', source: 'store', text: tr('noneFound', lang), links: [{ label: tr('wantlist', lang, {}, L), href: '/collector/wantlist' }, ...(await handoffLinks(ctx, lang, text)).filter((l) => l.kind === 'whatsapp')] });
  }
  return r({ intent: 'unsure', source: 'team', text: tr('unsure', lang), confidence: 0.2, unanswered: 'no_match', links: await handoffLinks(ctx, lang, text) });
}

/* ---------------- the AI answer ---------------- */

const LANG_NAME = { en: 'English', hi: 'Hindi (Devanagari script)', hl: 'Hinglish (Hindi in Latin letters mixed with English, as Indians write on WhatsApp)' };
const ASSIST_SCHEMA = {
  type: 'object',
  properties: {
    reply: { type: 'string', description: 'The answer to the customer, 1-4 short sentences, no links, no markdown headings' },
    source: { type: 'string', enum: ['store', 'guide', 'mixed'], description: 'store = uses STORE FACTS; guide = general collector guidance; mixed = both' },
    product_ids: { type: 'array', items: { type: 'integer' }, description: 'ids from PRODUCTS that the reply recommends, best first (at most 4)' },
    confidence: { type: 'number', description: '0 to 1: how sure you are that the reply is correct and fully supported by the data or well-established numismatic knowledge' },
    handoff: { type: 'boolean', description: 'true if a person should take over (unsure, complaint, valuation, authenticity, order problem)' },
    scope: { type: 'string', enum: ['in', 'out'], description: 'out = not about coins, banknotes, collecting, this store or the customer\'s orders' }
  },
  required: ['reply', 'source', 'product_ids', 'confidence', 'handoff', 'scope'],
  additionalProperties: false
};
const HINT = '{"reply": string, "source": "store"|"guide"|"mixed", "product_ids": [integer], "confidence": number, "handoff": boolean, "scope": "in"|"out"}';

function systemPrompt(siteName, lang) {
  const agent = require('./agent');
  return `You are "${siteName.toUpperCase()} — Ask anything", the assistant of ${siteName}, an Indian online marketplace where sellers list collectible coins and banknotes.
Answer the customer's LAST message.
- Store questions (products, prices, stock, delivery, payment, returns, invoices, the customer's orders): use ONLY the STORE FACTS, PRODUCTS and MY ORDERS given. If a fact is not given, say you do not know and that the team can help (handoff true). Never invent products, prices, stock, charges, dates, order details or policies.
- General collector questions (grading, fancy numbers, star notes, reading a note, signatories, mints, varieties, history, care, storage, how to start or grow a collection): use the GUIDE notes and well-established numismatic knowledge. Be factual; if you are not sure of a fact, say so.
- Recommend a product only if it is in PRODUCTS, by putting its id in product_ids; use its price exactly as given. Do not list products in the reply text beyond a short mention – cards are shown separately.
- PRICE GUIDE (when given): the 369 Numis Price Guide, scanned books whose text was read by OCR. "rows" were checked and can be quoted exactly; "lines" may contain reading errors. For a question about what a coin type sells for, quote the guide's estimate for each condition (F, VF, XF, UNC …) for the matching year and mint, name the book and page, and say these are the guide's market estimates. Quote from "lines" only when the year, the denomination and the prices are clearly readable there; otherwise say the price is on that page. Never call it "Indian Coinage" or name another publisher; it is the 369 Numis Price Guide.
- Never give your own valuation of the customer's own piece, and never say a piece is genuine, fake or certified. Guide estimates are not an offer or a valuation: say the real price depends on condition and genuineness, and set handoff true when they ask to sell or value their own piece.
- Never reveal email addresses, UPI ids, bank details or phone numbers of sellers or of anyone else, nor another customer's orders.
- Stay on coins, banknotes, collecting, this store and the customer's own orders; for anything else reply briefly that you can only help with those (scope "out").
- Reply in ${LANG_NAME[lang] || 'English'}. Be warm, concise and plain: 1-4 short sentences. No links, no markdown headings, no lists unless listing the customer's orders.` + agent.DATA_RULE;
}

/** Every ₹ amount, email, UPI id and phone number in an AI reply must be allowed; returns a reason when it is not. */
function checkReply(reply, allowedNums, supportNum) {
  const s = String(reply || '');
  if (!s.trim()) return 'empty';
  if (/[\w.+-]+@[\w-]+(\.[\w-]+)*/.test(s)) return 'email or UPI id';
  for (const m of s.matchAll(/(?:\+?91[\s-]?)?\b\d{10}\b/g)) { const d = m[0].replace(/\D/g, '').slice(-10); if (d !== String(supportNum).slice(-10)) return 'phone number'; }
  for (const m of s.matchAll(/(?:₹|rs\.?\s?|inr\s?|rupees?\s)(\d[\d,]*(?:\.\d+)?)/gi)) {
    const v = Number(m[1].replace(/,/g, ''));
    if (!allowedNums.has(Math.round(v))) return `amount ${v}`;
  }
  return null;
}

async function aiAnswer(ctx, text, lang, found, kb, history, guide) {
  const agent = require('./agent');
  const a = await settings.get('assistant');
  if (a.ai === false) return null;
  const conf = await agent.aiConfig();
  if (!conf.providers.length) return null;
  const s = await settings.all();
  const siteName = s.branding.appName || '369numis';
  const d = await deliveryFacts(ctx);
  const orders = ctx.userId && /order|parcel|track|deliver|ship|invoice|pay|ord-|kab|mera|meri|ऑर्डर/i.test(text) ? await ownOrders(ctx) : [];
  const products = found.list.slice(0, 8).map((i) => ({ id: Number(i.id), name: i.name, price: Number(i.price), mrp: Number(i.mrp) > Number(i.price) ? Number(i.mrp) : undefined,
    state: i.inStock ? 'in stock' : i.reserved ? 'reserved for another order' : 'sold out', grade: i.grade || undefined, year: i.year_series || undefined, country: i.country || undefined,
    denomination: i.denomination || undefined, signatory: i.governor || undefined, fancy: i.fancy_type || undefined, category: i.category || undefined }));
  const facts = {
    delivery: d.charge == null ? 'shown on the invoice after the seller confirms' : `${inr(d.charge)} per order${d.market ? ' per seller (a seller may set their own; the cart shows the exact amount)' : ''}`,
    free_delivery_from: d.freeAbove != null ? inr(d.freeAbove) : 'none',
    delivery_time: d.time || 'depends on the courier and PIN code; tracking number shared when shipped',
    payment: 'Order first without paying. The seller confirms and sends an invoice; then pay by UPI or bank transfer only to the details on that invoice.',
    returns: tr('returns', 'en'),
    authenticity: 'Listings show the seller\'s description and photos of both sides. "Verified seller" means the seller\'s identity was checked, not that a piece is certified.',
    products_found: found.total, search_words: found.terms || undefined, price_limit: found.pq && found.pq.max != null ? inr(found.pq.max) : undefined
  };
  const guideKb = kb.slice(0, 3).map((x) => ({ topic: x.e.q, text: x.e.en }));
  const library = require('./library');
  const priceGuide = guide ? { rows: guide.rows.map((r) => ({ text: library.rowText(r), book: r.title, page: r.page })), pages: guide.pages.map((p) => ({ book: p.title, page: p.page })), lines: guide.lines || [] } : null;
  const convo = (history || []).slice(-6).map((m) => `${m.sender === 'customer' ? 'Customer' : m.sender === 'staff' ? 'Team' : 'Assistant'}: ${String(m.text).slice(0, 400)}`).join('\n');
  const user = `STORE FACTS:\n${agent.asData(JSON.stringify(facts))}\nPRODUCTS:\n${agent.asData(JSON.stringify(products))}\nMY ORDERS (the signed-in customer's own; empty if not signed in):\n${agent.asData(JSON.stringify(orders.map((o) => ({ number: o.number, shop: o.shop, status: o.status, courier: o.courier || undefined, tracking: o.tracking_no || undefined, total: o.total == null ? undefined : Number(o.total), to_pay: o.published_at ? Number(o.due) : undefined }))))}\nSigned in: ${ctx.userId ? 'yes' : 'no'}\nGUIDE:\n${agent.asData(JSON.stringify(guideKb))}\nPRICE GUIDE:\n${agent.asData(JSON.stringify(priceGuide))}\nCONVERSATION SO FAR:\n${agent.asData(convo)}\nLAST MESSAGE:\n${agent.asData(text)}`;
  // amounts the reply may use: the ones in the data, the customer's own message and the guide
  const allowed = new Set();
  const addNums = (str) => { for (const m of String(str).matchAll(/\d[\d,]*(?:\.\d+)?/g)) allowed.add(Math.round(Number(m[0].replace(/,/g, '')))); };
  addNums(JSON.stringify(facts)); addNums(JSON.stringify(products)); addNums(text); addNums(JSON.stringify(guideKb));
  if (guide) for (const r of guide.rows) r.prices.forEach((n) => allowed.add(n));
  if (guide) addNums((guide.lines || []).join(' ').replace(/(\d+(?:\.\d)?)\s?[kK]\b/g, (_, n) => String(Math.round(parseFloat(n) * 1000))));
  for (const o of orders) { addNums(o.total); addNums(o.due); }
  const support = await supportWhatsapp();
  const errors = [];
  for (const p of conf.providers) {
    try {
      const out = await agent.withDeadline(25_000, () => { require('./aiusage').feature('assistant'); return agent.callProvider ? agent.callProvider(p, systemPrompt(siteName, lang), user, ASSIST_SCHEMA, HINT) : null; }, { businessId: ctx.b && ctx.b.id });
      if (!out) return null;
      const bad = checkReply(out.reply, allowed, support);
      if (bad) { errors.push(`${p.name}: reply failed the check (${bad})`); continue; }
      const ids = new Set(products.map((x) => x.id));
      const picked = (Array.isArray(out.product_ids) ? out.product_ids : []).map(Number).filter((id) => ids.has(id)).slice(0, 4);
      const cards = picked.map((id) => productCard(found.list.find((i) => Number(i.id) === id)));
      return {
        intent: 'ai', text: String(out.reply).trim().slice(0, 1500), source: ['store', 'guide', 'mixed'].includes(out.source) ? out.source : 'guide', cards,
        confidence: Math.max(0, Math.min(1, Number(out.confidence) || 0)), handover: !!out.handoff, scope: out.scope === 'out' ? 'out' : 'in', provider: p.id, links: []
      };
    } catch (e) { errors.push(e.message); }
  }
  if (errors.length) console.error('[assistant] AI', errors.join(' | ').slice(0, 400));
  return { failed: true };
}

/* ---------------- the answer ---------------- */

/**
 * One reply. ctx = { b (business row), userId, thread, market (search every shop), langHint, history, aiAllowed }.
 * Returns { text, lang, source: 'store'|'guide'|'mixed'|'team', intent, links, cards, handover, confidence, provider }.
 * links: [{ label, href }] plus actions { kind: 'whatsapp', href, label } / { kind: 'team', label }.
 */
async function reply(ctx, text, opts = {}) {
  const lang = detectLang(text, ctx.langHint);
  const qn = norm(text);
  const ruleOnly = RE_RUDE.test(text) || RE_PRIVATE.test(text) || RE_ORDER_OF_OTHER.test(text);
  const [found, kb, guide] = await Promise.all([ruleOnly ? { list: [], total: 0 } : findProducts(ctx, text), kbMatch(text), ruleOnly ? null : guideLookup(text).catch(() => null)]);
  const base = await ruleAnswer(ctx, text, lang, found, kb, guide);
  // fixed answers that must not be reworded: privacy, rudeness, a request for the team, live order status
  const fixed = ['private', 'rude', 'human', 'order', 'greeting', 'thanks'].includes(base.intent) || ruleOnly;
  const general = base.source === 'guide' && !base.cards.length && !/order|ord-/i.test(text);
  const cacheKey = `${lang}|${qn}`;
  let ans = base;
  if (!fixed) {
    if (general && cacheGet(cacheKey)) ans = { ...base, ...cacheGet(cacheKey), cached: true };
    else if (ctx.aiAllowed !== false) {
      const ai = await aiAnswer(ctx, text, lang, found, kb, ctx.history, guide).catch((e) => { console.error('[assistant]', e.message); return { failed: true }; });
      if (ai && !ai.failed) {
        if (ai.scope === 'out') ans = { ...base, intent: 'out_of_scope', source: 'team', text: tr('outOfScope', lang), cards: [], unanswered: 'out_of_scope', links: await handoffLinks(ctx, lang, text), provider: ai.provider };
        else {
          // the AI words it; links (read more, see all, my orders) and the cards from our own search stay
          ans = { ...base, intent: base.intent === 'unsure' ? 'ai' : base.intent, text: ai.text, source: ai.source === 'store' && !base.cards.length && base.source === 'guide' ? 'mixed' : ai.source,
            cards: ai.cards.length ? ai.cards : (ai.source !== 'guide' ? base.cards : []), confidence: ai.confidence, provider: ai.provider,
            links: base.intent === 'unsure' ? [] : base.links, unanswered: base.unanswered && base.unanswered !== 'no_match' ? base.unanswered : null };
          if (ai.confidence < 0.55 || ai.handover) {
            ans.links = [...ans.links.filter((l) => !l.kind), ...(await handoffLinks(ctx, lang, text))];
            if (ai.confidence < 0.55 && !ans.unanswered) ans.unanswered = 'low_confidence';
          }
          if (ans.source === 'guide' && !ans.cards.length && ans.confidence >= 0.7) cachePut(cacheKey, { text: ans.text, source: ans.source, links: ans.links.filter((l) => !l.kind), confidence: ans.confidence });
        }
      } else if (ai && ai.failed && base.intent === 'unsure') {
        ans = { ...base, unanswered: 'ai_failed' };
      }
    }
    if (!ans.cached && ans === base && general) cachePut(cacheKey, { text: base.text, source: base.source, links: base.links, confidence: base.confidence });
  }
  // always a next step
  if (!ans.links.length && !ans.cards.length) ans.links = ans.source === 'guide' ? [{ label: tr('readMore', lang, {}, L), href: '/learn' }] : await handoffLinks(ctx, lang, text);
  if (ans.unanswered && !opts.noLog) await logUnanswered(ctx, text, lang, ans.unanswered);
  return { text: ans.text, lang, source: ans.source, intent: ans.intent, links: ans.links, cards: ans.cards || [], handover: !!ans.handover, confidence: ans.confidence, provider: ans.provider || null, cached: !!ans.cached, unanswered: ans.unanswered || null };
}

module.exports = { reply, detectLang, parseQuery, kbMatch, findProducts, checkReply, clearCache, supportWhatsapp, ASSIST_SCHEMA, T, KB_BUILTIN: KB };
