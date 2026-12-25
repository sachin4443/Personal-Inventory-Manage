/* The standard subtitle lines for home tiles: short, benefit-led, in English, Hindi and Hinglish. Titles stay plain
   ("Under ₹500", "Rare coins"); only the small line under them is here. Up to 3 lines per tile take turns slowly.
   A tile's own lines (Admin → Home tiles → Subtitle) win; empty = these. Hindi and Hinglish: drafts for a native
   speaker to check (docs/TILE-COPY.md lists them all). */

const L = (en, hi, hl) => ({ en, hi, hl });

export const TILE_COPY = {
  'bucket:deal': [L('Prices that won’t wait', 'ये दाम ज़्यादा देर नहीं', 'Yeh daam zyada der nahi'), L('Today’s best finds', 'आज की सबसे अच्छी खोज', 'Aaj ki sabse achhi khoj')],
  'bucket:off50': [L('Half the price, all the history', 'आधा दाम, पूरा इतिहास', 'Aadha daam, poora itihaas'), L('Big savings, rare pieces', 'बड़ी बचत, दुर्लभ नग', 'Badi bachat, durlabh pieces')],
  'bucket:under': [L('Start small, collect big', 'छोटे से शुरू, बड़ा संग्रह', 'Chhote se shuru, bada sangrah'), L('Real history, pocket price', 'असली इतिहास, जेब के दाम', 'Asli itihaas, jeb ke daam')],
  'bucket:free': [L('On us, right to your door', 'डिलीवरी हमारी ओर से, सीधे घर तक', 'Delivery humari taraf se, seedhe ghar tak'), L('Delivered free, packed with care', 'मुफ़्त डिलीवरी, सावधानी से पैक', 'Free delivery, dhyaan se pack')],
  'bucket:gifts': [L('A gift with a story', 'कहानी वाला उपहार', 'Kahani wala tohfa'), L('Give a piece of history', 'इतिहास का एक टुकड़ा भेंट करें', 'Itihaas ka ek tukda bhent karein')],
  'bucket:continue': [L('Pick up where you left off', 'जहाँ छोड़ा था, वहीं से', 'Jahan chhoda tha, wahin se'), L('Still thinking about these?', 'अब भी इन्हीं का ख़याल?', 'Ab bhi inhi ka khayal?')],
  'bucket:newest': [L('Just landed — grab them first', 'अभी आए हैं — पहले आप लें', 'Abhi aaye hain — pehle aap lein'), L('Fresh finds, first look', 'नई खोज, पहली झलक', 'Nayi khoj, pehli jhalak')],
  'bucket:toprated': [L('Loved by collectors', 'संग्राहकों की पसंद', 'Collectors ki pasand'), L('Rated four stars and up', 'चार सितारे और ऊपर', 'Chaar star aur upar')],
  'bucket:fresh': [L('New this week — look first', 'इस हफ़्ते नया — पहले देखें', 'Is hafte naya — pehle dekhein'), L('Seven days of new finds', 'सात दिन की नई खोज', 'Saat din ki nayi khoj')],
  'bucket:following': [L('Your hunt, now in stock', 'आपकी तलाश, अब उपलब्ध', 'Aapki talaash, ab available')],
  'bucket:completeset': [L('The pieces your set is missing', 'आपके सेट में जो कम है', 'Aapke set mein jo kam hai')],
  'collection:british': [L('History you can hold', 'इतिहास, आपके हाथ में', 'Itihaas, aapke haath mein'), L('From the Raj, into your hands', 'राज के दौर से, आपके हाथों तक', 'Raj ke daur se, aapke haathon tak')],
  'collection:fancy': [L('Serials worth showing off', 'दिखाने लायक़ नंबर', 'Dikhane laayak numbers'), L('786, solids, ladders and more', '786, सॉलिड, लैडर और भी', '786, solid, ladder aur bhi')],
  'collection:coins': [L('Few exist. Fewer remain.', 'कम बने। और भी कम बचे।', 'Kam bane. Aur bhi kam bache.'), L('Metal that outlived empires', 'साम्राज्यों से पुराने सिक्के', 'Saamrajyon se purane sikke')],
  'collection:notes': [L('Paper that tells a story', 'कहानी कहते नोट', 'Kahani kehte note'), L('Every note, a moment in time', 'हर नोट, समय का एक पल', 'Har note, samay ka ek pal')],
  'collection:foreign': [L('The world in your collection', 'दुनिया, आपके संग्रह में', 'Duniya, aapke collection mein'), L('Currencies from every corner', 'हर कोने की मुद्रा', 'Har kone ki currency')],
  'collection:proof': [L('Mint-fresh, flawless finish', 'टकसाल जैसी चमक, बेदाग़', 'Taksaal jaisi chamak, bedaag')],
  all: [L('Every coin & note, one place', 'हर सिक्का और नोट, एक ही जगह', 'Har sikka aur note, ek hi jagah'), L('Every coin and note, your way', 'हर सिक्का और नोट, आपके हिसाब से', 'Har sikka aur note, aapke hisaab se')],
  app: [L('Collect on the go', 'चलते-फिरते संग्रह करें', 'Chalte-phirte collect karein'), L('Your collection, in your pocket', 'आपका संग्रह, आपकी जेब में', 'Aapka collection, aapki jeb mein')],
  partner: [L('Turn your collection into income', 'अपने संग्रह को कमाई बनाइए', 'Apne collection ko kamaai banaiye'), L('Turn your collection into a shop', 'अपने संग्रह को दुकान बनाइए', 'Apne collection ko dukaan banaiye')],
  category: [L('Browse the full range', 'पूरी रेंज देखें', 'Poori range dekhein')],
  'link:/corner': [L('Know what you collect', 'जानिए, आप क्या सँजोते हैं', 'Jaaniye, aap kya sanjote hain')],
  'link:/learn': [L('Collect smarter', 'समझदारी से संग्रह करें', 'Samajhdaari se collect karein')],
  'link:/help': [L('We’re here to help', 'हम मदद के लिए हैं', 'Hum madad ke liye hain')]
};

/* the plain lines the standard tiles used before: a saved tile that still has one gets the new standard copy */
const OLD = new Set(['Grab the deal', 'Big savings on the list price', 'Start a collection', 'Ships free on its own', 'Picked to give', 'Pick up where you left off', 'Fresh in the shop', '4★ and above',
  'Every coin and note, with filters', 'Android', 'Open your shop', 'Grades, fancy numbers, care', 'Guides for collectors', 'Orders, delivery, payment']);

export const copyKey = (t) => {
  const g = (t && t.target) || {};
  if (g.type === 'bucket' || g.type === 'collection' || g.type === 'link') return `${g.type}:${g.value}`;
  return g.type || '';
};

/** The standard lines for a tile ([] when none). */
export const standardCopy = (t) => TILE_COPY[copyKey(t)] || [];

/** The subtitle lines to show, in the language: the tile's own (≤ 3), else its old single line, else the standard ones. */
export function tileSubs(t, lang, tx = (s) => s) {
  const own = (t.subs || []).map((x) => x[lang] || x.en || x.hl || x.hi || '').filter(Boolean);
  if (own.length) return own.slice(0, 3);
  if (t.sub && !OLD.has(t.sub)) return [tx(t.sub)];
  return standardCopy(t).map((x) => x[lang] || x.en);
}
