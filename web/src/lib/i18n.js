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
  // home tiles, deal groups, reviews
  'Sign in': ['साइन इन करें', 'Sign in karein'],
  'Edit': ['बदलें', 'Edit karein'],
  'Delete': ['हटाएँ', 'Delete karein'],
  'Shop': ['दुकान', 'Shop'],
  'Cancel': ['रद्द करें', 'Cancel'],
  'Deal for you': ['आपके लिए डील', 'Aapke liye deal'],
  'Grab the deal': ['डील पाएँ', 'Deal le lijiye'],
  '{off}% off': ['{off}% छूट', '{off}% off'],
  'Big savings on the list price': ['लिस्ट कीमत पर बड़ी बचत', 'List price par badi bachat'],
  'Under ₹{under}': ['₹{under} से कम', '₹{under} se kam'],
  'Start a collection': ['संग्रह शुरू करें', 'Collection shuru karein'],
  'Ships free on its own': ['अकेले भी मुफ़्त डिलीवरी', 'Akele bhi free delivery'],
  'Gifts for your well-wishers': ['अपनों के लिए उपहार', 'Apno ke liye gifts'],
  'Picked to give': ['देने के लिए चुने हुए', 'Dene ke liye chune hue'],
  'Pick up where you left off': ['जहाँ छोड़ा था वहीं से', 'Jahan chhoda tha wahin se'],
  'Newly added': ['नए आए', 'Naye aaye'],
  'Fresh in the shop': ['दुकान में नया', 'Shop mein naya'],
  'Top rated': ['सबसे अच्छी रेटिंग', 'Top rated'],
  '4★ and above': ['4★ और ऊपर', '4★ aur upar'],
  'Every coin and note, with filters': ['हर सिक्का और नोट, फ़िल्टर के साथ', 'Har coin aur note, filters ke saath'],
  'Get the app': ['ऐप पाएँ', 'App lijiye'],
  'Open your shop': ['अपनी दुकान खोलें', 'Apni shop kholein'],
  '{n} piece': ['{n} पीस', '{n} piece'],
  '{n} pieces': ['{n} पीस', '{n} pieces'],
  'Ratings & reviews': ['रेटिंग और समीक्षाएँ', 'Ratings aur reviews'],
  '{n} review': ['{n} समीक्षा', '{n} review'],
  '{n} reviews': ['{n} समीक्षाएँ', '{n} reviews'],
  'No reviews yet.': ['अभी कोई समीक्षा नहीं।', 'Abhi koi review nahi.'],
  'Write a review': ['समीक्षा लिखें', 'Review likhein'],
  'Verified purchase': ['पक्की खरीद', 'Verified kharid'],
  'Seller reply': ['विक्रेता का जवाब', 'Seller ka jawab'],
  'Your review': ['आपकी समीक्षा', 'Aapka review'],
  'Your rating': ['आपकी रेटिंग', 'Aapki rating'],
  'Save review': ['समीक्षा सेव करें', 'Review save karein'],
  'to write a review.': ['समीक्षा लिखने के लिए।', 'review likhne ke liye.'],
  'to see the pieces you looked at.': ['देखे हुए पीस देखने के लिए।', 'dekhe hue pieces dekhne ke liye.'],
  'Thank you! Your review is saved.': ['धन्यवाद! आपकी समीक्षा सेव हो गई।', 'Dhanyavaad! Aapka review save ho gaya.'],
  'Review deleted': ['समीक्षा हटाई गई', 'Review hata diya'],
  'Waiting for the seller': ['विक्रेता की मंज़ूरी बाकी', 'Seller ki manzoori baaki'],
  'Not shown': ['नहीं दिखाई गई', 'Nahi dikhaya'],
  'edited': ['बदली गई', 'edit kiya'],
  'No links, please.': ['कृपया लिंक न डालें।', 'Kripya link na daalein.'],
  'What did you like? How was the condition and the packing?': ['क्या अच्छा लगा? हालत और पैकिंग कैसी थी?', 'Kya achha laga? Condition aur packing kaisi thi?'],
  'You bought this piece: your review shows with "Verified purchase".': ['आपने यह पीस खरीदा है: आपकी समीक्षा "पक्की खरीद" के साथ दिखेगी।', 'Aapne ye piece kharida hai: review "Verified kharid" ke saath dikhega.'],
  "You haven't bought this piece here, so the seller checks your review before it shows.": ['आपने यह पीस यहाँ नहीं खरीदा, इसलिए विक्रेता दिखाने से पहले समीक्षा देखेगा।', 'Aapne ye piece yahan nahi kharida, isliye seller pehle review check karega.'],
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
  // customer account (grouped menu, addresses, picks, delete)
  "Shopping": ["खरीदारी", "Shopping"],
  "Order tracking": ["ऑर्डर ट्रैकिंग", "Order tracking"],
  "Billing & invoices": ["बिल और इनवॉइस", "Bill aur invoice"],
  "Recommended for you": ["आपके लिए सुझाव", "Aapke liye suggestions"],
  "Newly added": ["नए जोड़े गए", "Naye add hue"],
  "Great value": ["बढ़िया दाम", "Badhiya daam"],
  "Profile": ["प्रोफ़ाइल", "Profile"],
  "Addresses": ["पते", "Address"],
  "Security & sign-in": ["सुरक्षा और लॉगिन", "Security aur login"],
  "Delete account": ["खाता हटाएँ", "Account delete karein"],
  "Delete my account": ["मेरा खाता हटाएँ", "Mera account delete karein"],
  "Support": ["सहायता", "Support"],
  "Help": ["मदद", "Help"],
  "Site map": ["साइट मैप", "Site map"],
  "Terms & Conditions": ["नियम और शर्तें", "Terms aur conditions"],
  "Sign out": ["साइन आउट", "Sign out"],
  "Sign out?": ["साइन आउट करें?", "Sign out karein?"],
  "Account menu": ["खाता मेनू", "Account menu"],
  "Notifications": ["सूचनाएँ", "Notifications"],
  "Shop": ["दुकान", "Shop"],
  "Namaste": ["नमस्ते", "Namaste"],
  "Orders": ["ऑर्डर", "Orders"],
  "Waiting": ["इंतज़ार में", "Waiting"],
  "To pay": ["भुगतान बाकी", "Pay karna hai"],
  "Change photo": ["फ़ोटो बदलें", "Photo badlein"],
  "Complete your profile": ["अपनी प्रोफ़ाइल पूरी करें", "Apni profile poori karein"],
  "A complete profile makes checkout faster.": ["पूरी प्रोफ़ाइल से चेकआउट जल्दी होता है।", "Poori profile se checkout jaldi hota hai."],
  "Your name": ["आपका नाम", "Aapka naam"],
  "Delivery address": ["डिलीवरी का पता", "Delivery address"],
  "Profile photo": ["प्रोफ़ाइल फ़ोटो", "Profile photo"],
  "In your cart": ["आपके कार्ट में", "Aapke cart mein"],
  "Go to cart": ["कार्ट पर जाएँ", "Cart par jaayein"],
  "items": ["आइटम", "items"],
  "Spend {amount} more for free delivery": ["{amount} और खरीदें, डिलीवरी मुफ़्त पाएँ", "{amount} aur ki shopping par delivery free"],
  "{n} added to the cart. Not available now: {list}": ["{n} कार्ट में जोड़े। अभी उपलब्ध नहीं: {list}", "{n} cart mein add hue. Abhi available nahi: {list}"],
  "You get free delivery": ["आपको डिलीवरी मुफ़्त मिलेगी", "Aapko delivery free milegi"],
  "Active": ["चालू", "Active"],
  "Completed": ["पूरे हुए", "Poore hue"],
  "Orders on the way. When the shop sends your parcel, the courier and tracking number show here.": ["रास्ते में ऑर्डर। दुकान पार्सल भेजे तो कूरियर और ट्रैकिंग नंबर यहाँ दिखेगा।", "Raaste mein orders. Shop parcel bheje to courier aur tracking number yahan dikhega."],
  "Only you can see this list. It is kept with your account, on every device.": ["यह सूची सिर्फ़ आप देख सकते हैं। यह आपके खाते के साथ हर डिवाइस पर रहती है।", "Ye list sirf aap dekh sakte hain. Ye aapke account ke saath har device par rehti hai."],
  "Clear recently viewed?": ["हाल में देखे हटाएँ?", "Recently viewed clear karein?"],
  "Clear": ["हटाएँ", "Clear"],
  "Cleared": ["हटा दिया", "Clear ho gaya"],
  "Products you open will show here.": ["आप जो उत्पाद खोलेंगे वे यहाँ दिखेंगे।", "Aap jo products kholenge wo yahan dikhenge."],
  "Start shopping": ["खरीदारी शुरू करें", "Shopping shuru karein"],
  "These fill the checkout for your next order.": ["ये अगले ऑर्डर का चेकआउट भर देंगे।", "Ye agle order ka checkout bhar denge."],
  "Save": ["सेव करें", "Save karein"],
  "Saved": ["सेव हो गया", "Save ho gaya"],
  "Default address": ["डिफ़ॉल्ट पता", "Default address"],
  "Add a delivery address": ["डिलीवरी का पता जोड़ें", "Delivery address add karein"],
  "Add an address": ["पता जोड़ें", "Address add karein"],
  "Edit address": ["पता बदलें", "Address edit karein"],
  "Save address": ["पता सेव करें", "Address save karein"],
  "Save as": ["इस नाम से सेव करें", "Is naam se save"],
  "Office": ["ऑफ़िस", "Office"],
  "Other": ["अन्य", "Other"],
  "Default": ["डिफ़ॉल्ट", "Default"],
  "Edit": ["बदलें", "Edit"],
  "Make default": ["डिफ़ॉल्ट बनाएँ", "Default banayein"],
  "Delete": ["हटाएँ", "Delete"],
  "Deleted": ["हटा दिया", "Delete ho gaya"],
  "Delete this address?": ["यह पता हटाएँ?", "Ye address delete karein?"],
  "Default address changed": ["डिफ़ॉल्ट पता बदल गया", "Default address badal gaya"],
  "Name of the person": ["व्यक्ति का नाम", "Vyakti ka naam"],
  "Use as my default address": ["इसे मेरा डिफ़ॉल्ट पता बनाएँ", "Ise mera default address banayein"],
  "Saved addresses": ["सेव किए पते", "Saved address"],
  "Manage": ["बदलें", "Manage"],
  "Order again": ["फिर से ऑर्डर करें", "Phir se order karein"],
  "Added to the cart": ["कार्ट में जोड़ दिया", "Cart mein add ho gaya"],
  "These pieces are no longer available.": ["ये पीस अब उपलब्ध नहीं हैं।", "Ye pieces ab available nahi hain."],
  "Type DELETE to confirm": ["पक्का करने के लिए DELETE लिखें", "Confirm karne ke liye DELETE likhein"],
  "This cannot be undone. When you delete your account:": ["यह वापस नहीं होगा। खाता हटाने पर:", "Ye wapas nahi hoga. Account delete karne par:"],
  "You cannot delete your account yet:": ["आप अभी खाता नहीं हटा सकते:", "Aap abhi account delete nahi kar sakte:"],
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
