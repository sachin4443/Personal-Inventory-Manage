'use strict';
/* The built-in knowledge base of the "Ask anything" assistant: general collector guidance (and a few "how the store
   works" answers that do not depend on a seller's own settings). It is general guidance, not store data: replies
   built from it are labelled "Collector's guide". It never gives a price, a valuation or an authenticity verdict.
   The admin's own entries (table assistant_kb, Admin → Assistant) are read first and can override these.
   Hindi and Hinglish texts were written for this app and should be read once by a native speaker.
   keywords: words and short phrases (English, Hinglish, Hindi) that point to the entry; longer phrases count more. */
const KB = [
  {
    id: 'grading', topic: 'learn', link: '/corner#grades-from-best-to-worn',
    q: 'How does grading work?',
    keywords: ['grade', 'grading', 'grades', 'condition', 'unc', 'aunc', 'au', 'xf', 'ef', 'vf', 'fine', 'very fine', 'extremely fine', 'uncirculated', 'almost uncirculated', 'gem', 'gem unc', 'what does unc mean', 'unc matlab', 'unc kya hai', 'ग्रेड', 'हालत', 'अनसर्कुलेटेड'],
    en: 'Grade describes condition, from best to most worn: UNC (uncirculated: as issued, never used, no folds) → aUNC/AU (almost uncirculated: a light handling mark) → XF/EF (extremely fine: one or two light folds, still crisp) → VF (very fine: a few folds, some wear) → F (fine: clear wear, all details visible). "Gem UNC" is a top UNC piece with perfect centring and no marks. Each listing shows the grade the seller gave it, with photos of both sides.',
    hi: 'ग्रेड बताता है कि नोट या सिक्का कितनी अच्छी हालत में है, सबसे अच्छे से सबसे घिसे तक: UNC (अनसर्कुलेटेड: जैसा छपा था, कभी इस्तेमाल नहीं हुआ, कोई मोड़ नहीं) → aUNC/AU (लगभग अनसर्कुलेटेड: हल्का सा निशान) → XF/EF (एक-दो हल्के मोड़, फिर भी कड़क) → VF (कुछ मोड़, थोड़ा घिसाव) → F (साफ़ घिसाव, पर सब डिज़ाइन दिखता है)। "Gem UNC" बिल्कुल बेदाग़ UNC होता है। हर लिस्टिंग में विक्रेता का दिया ग्रेड और दोनों तरफ़ की फ़ोटो होती है।',
    hl: 'Grade batata hai ki note ya sikka kitni achhi haalat mein hai, best se sabse ghise tak: UNC (uncirculated: jaisa chhapa tha, kabhi use nahi hua, koi fold nahi) → aUNC/AU (almost UNC: halka sa mark) → XF/EF (ek-do halke fold, phir bhi crisp) → VF (kuch fold, thoda wear) → F (saaf wear, par saare details dikhte hain). "Gem UNC" ek perfect UNC hota hai. Har listing mein seller ka diya grade aur dono side ki photo hoti hai.'
  },
  {
    id: 'proof', topic: 'learn', link: '/glossary#proof',
    q: 'What is a proof coin?',
    keywords: ['proof', 'proof coin', 'proof set', 'proof and unc', 'unc set', 'mint set', 'mirror', 'प्रूफ़', 'प्रूफ'],
    en: 'A proof coin is struck specially for collectors, with polished dies and usually more than once, so it has mirror-like fields and a frosted design. A UNC (uncirculated) coin is a normal coin that was never used. Proof and UNC sets are sold by the mints in their original packing; keep them in it.',
    hi: 'प्रूफ़ सिक्का संग्राहकों के लिए ख़ास तौर पर पॉलिश किए गए डाई से बनाया जाता है, इसलिए उसकी ज़मीन शीशे जैसी चमकती है और डिज़ाइन पाले जैसा दिखता है। UNC सिक्का एक साधारण सिक्का है जो कभी इस्तेमाल नहीं हुआ। प्रूफ़ और UNC सेट टकसाल अपनी पैकिंग में बेचती है; उन्हें उसी में रखें।',
    hl: 'Proof sikka collectors ke liye khaas polished dies se banaya jaata hai, isliye uski zameen sheeshe jaisi chamakti hai aur design frosted dikhta hai. UNC sikka ek normal sikka hai jo kabhi use nahi hua. Proof aur UNC sets mint apni original packing mein bechti hai; unhe usi mein rakhein.'
  },
  {
    id: 'fancy', topic: 'learn', link: '/corner#fancy-numbers',
    q: 'What is a fancy number?',
    keywords: ['fancy', 'fancy number', 'fancy numbers', 'fancy note', 'solid', 'solid number', 'radar', 'radar number', 'repeater', 'ladder', 'binary', '786', 'special number', 'serial number', 'lucky number', 'fancy number kya hai', 'फैंसी', 'फैंसी नंबर', 'सीरियल'],
    en: 'A fancy number is a serial number collectors look for. Common kinds: solid (777777, every digit the same), radar (123321, reads the same both ways), repeater (123123), ladder (123456 or 654321), binary (only two digits, e.g. 101101), low numbers (000001) and 786, popular for its meaning. The type is written on each fancy-number listing; the serial is in the photos.',
    hi: 'फैंसी नंबर वह सीरियल नंबर है जिसे संग्राहक ढूँढते हैं। आम प्रकार: सॉलिड (777777, सारे अंक एक जैसे), रडार (123321, दोनों तरफ़ से एक जैसा), रिपीटर (123123), लैडर (123456 या 654321), बाइनरी (सिर्फ़ दो अंक, जैसे 101101), छोटे नंबर (000001) और 786। हर फैंसी-नंबर लिस्टिंग पर उसका प्रकार लिखा होता है; सीरियल फ़ोटो में दिखता है।',
    hl: 'Fancy number woh serial number hai jo collectors dhoondhte hain. Aam types: solid (777777, saare digit same), radar (123321, dono taraf se same), repeater (123123), ladder (123456 ya 654321), binary (sirf do digit, jaise 101101), low numbers (000001) aur 786. Har fancy-number listing par uska type likha hota hai; serial photo mein dikhta hai.'
  },
  {
    id: 'star', topic: 'learn', link: '/glossary#star-note',
    q: 'What is a star note?',
    keywords: ['star note', 'star', 'replacement note', 'replacement', 'star series', 'स्टार नोट', 'स्टार'],
    en: 'A star note is a replacement note: when a note in a bundle is printed badly, it is replaced by one with a star (★) in the number panel. They are printed in smaller numbers, so many collectors look for them.',
    hi: 'स्टार नोट एक बदला हुआ नोट है: जब किसी बंडल का कोई नोट ख़राब छपता है, तो उसकी जगह नंबर पैनल में स्टार (★) वाला नोट रखा जाता है। ये कम छपते हैं, इसलिए कई संग्राहक इन्हें ढूँढते हैं।',
    hl: 'Star note ek replacement note hai: jab bundle ka koi note kharab chhapta hai, to uski jagah number panel mein star (★) wala note rakha jaata hai. Ye kam chhapte hain, isliye kai collectors inhe dhoondhte hain.'
  },
  {
    id: 'read_note', topic: 'learn', link: '/glossary',
    q: 'How do I read a banknote?',
    keywords: ['read a note', 'read a banknote', 'reading a banknote', 'prefix', 'inset letter', 'inset', 'watermark', 'security thread', 'year on note', 'note details', 'note kaise padhe', 'नोट कैसे पढ़ें', 'प्रीफ़िक्स', 'वॉटरमार्क'],
    en: 'On an Indian note look for: the prefix and serial number (e.g. 1AB 123456), the inset letter (a small letter such as A, E, L or R marking a print batch), the signature of the RBI Governor (₹2 and above) or the Finance Secretary (₹1), the watermark and security thread when held to the light, and on newer notes the year of printing on the back. Collectors often list notes by signatory, inset letter and prefix.',
    hi: 'भारतीय नोट पर देखें: प्रीफ़िक्स और सीरियल नंबर (जैसे 1AB 123456), इनसेट अक्षर (A, E, L, R जैसा छोटा अक्षर जो छपाई का बैच बताता है), RBI गवर्नर (₹2 और ऊपर) या वित्त सचिव (₹1) के हस्ताक्षर, रोशनी में वॉटरमार्क और सुरक्षा धागा, और नए नोटों पर पीछे छपाई का साल। संग्राहक अक्सर नोटों को हस्ताक्षर, इनसेट अक्षर और प्रीफ़िक्स से पहचानते हैं।',
    hl: 'Indian note par dekhein: prefix aur serial number (jaise 1AB 123456), inset letter (A, E, L, R jaisa chhota letter jo print batch batata hai), RBI Governor (₹2 aur upar) ya Finance Secretary (₹1) ka signature, roshni mein watermark aur security thread, aur naye notes par peeche printing ka saal. Collectors aksar notes ko signatory, inset letter aur prefix se list karte hain.'
  },
  {
    id: 'signatory', topic: 'learn', link: '/glossary#signatory',
    q: 'What is a signatory?',
    keywords: ['signatory', 'signature', 'governor', 'governors', 'rbi governor', 'finance secretary', 'signed by', 'sign', 'hastakshar', 'हस्ताक्षर', 'गवर्नर'],
    en: 'The signatory is the official whose signature is printed on a note. Notes of ₹2 and above are signed by the Governor of the Reserve Bank of India; ₹1 notes are issued by the Government of India and signed by the Finance Secretary. The same note design can exist with several signatures, so collectors often collect "by signatory". Ask me for notes of a governor, e.g. "Deshmukh notes".',
    hi: 'हस्ताक्षरकर्ता वह अधिकारी है जिसके हस्ताक्षर नोट पर छपे होते हैं। ₹2 और ऊपर के नोटों पर भारतीय रिज़र्व बैंक के गवर्नर के हस्ताक्षर होते हैं; ₹1 का नोट भारत सरकार जारी करती है और उस पर वित्त सचिव के हस्ताक्षर होते हैं। एक ही डिज़ाइन कई हस्ताक्षरों के साथ आता है, इसलिए संग्राहक "हस्ताक्षर के हिसाब से" जमा करते हैं। किसी गवर्नर के नोट पूछें, जैसे "Deshmukh notes"।',
    hl: 'Signatory woh officer hai jiska signature note par chhapa hota hai. ₹2 aur upar ke notes par Reserve Bank of India ke Governor ka sign hota hai; ₹1 ka note Government of India jaari karti hai aur us par Finance Secretary ka sign hota hai. Ek hi design kai signatures ke saath aata hai, isliye collectors "signatory wise" collect karte hain. Kisi governor ke notes poochhiye, jaise "Deshmukh notes".'
  },
  {
    id: 'mint', topic: 'learn', link: '/glossary#mint-mark',
    q: 'What do mint marks mean?',
    keywords: ['mint', 'mint mark', 'mintmark', 'mint marks', 'which mint', 'mumbai mint', 'bombay mint', 'kolkata mint', 'calcutta mint', 'hyderabad mint', 'noida mint', 'diamond mark', 'star mark', 'dot mark', 'taksal', 'टकसाल', 'मिंट'],
    en: 'Indian coins carry a small mark under the date showing where they were struck: Mumbai (Bombay) – a diamond (◆), and "B" on some older coins; Hyderabad – a star (★), or a split diamond / dot in a diamond on some years; Noida – a round dot (●); Kolkata (Calcutta) – no mark. The same coin from a different mint can be a separate variety for collectors.',
    hi: 'भारतीय सिक्कों पर साल के नीचे एक छोटा निशान होता है जो बताता है कि सिक्का कहाँ बना: मुंबई – हीरा (◆), कुछ पुराने सिक्कों पर "B"; हैदराबाद – तारा (★), कुछ सालों में टूटा हीरा या हीरे में बिंदु; नोएडा – गोल बिंदु (●); कोलकाता – कोई निशान नहीं। अलग टकसाल का वही सिक्का संग्राहकों के लिए अलग वैरायटी हो सकता है।',
    hl: 'Indian sikkon par saal ke neeche ek chhota mark hota hai jo batata hai ki sikka kahan bana: Mumbai – diamond (◆), kuch purane sikkon par "B"; Hyderabad – star (★), kuch saalon mein split diamond ya diamond mein dot; Noida – gol dot (●); Kolkata – koi mark nahi. Alag mint ka wahi sikka collectors ke liye alag variety ho sakta hai.'
  },
  {
    id: 'care', topic: 'learn', link: '/learn',
    q: 'How should I store and care for coins and notes?',
    keywords: ['store', 'storage', 'care', 'keep', 'preserve', 'protect', 'album', 'holder', 'sleeve', 'humidity', 'how to keep', 'kaise rakhe', 'kaise rakhein', 'sambhal', 'संभाल', 'कैसे रखें', 'रखरखाव'],
    en: 'Handle coins by the edges and notes by the margins, with clean dry hands. Store them in acid-free, PVC-free holders, sleeves or albums, away from sunlight, damp and heat (a dry cupboard with a silica-gel pack works well). Do not fold, iron, tape or write on notes, and keep proof and UNC sets in their original packing.',
    hi: 'सिक्कों को किनारों से और नोटों को हाशिये से, साफ़ सूखे हाथों से पकड़ें। इन्हें एसिड-फ़्री और PVC-फ़्री होल्डर, स्लीव या एल्बम में रखें, धूप, नमी और गर्मी से दूर (सिलिका-जेल के पैकेट के साथ सूखी अलमारी अच्छी है)। नोटों को मोड़ें, प्रेस करें, टेप लगाएँ या उन पर लिखें नहीं, और प्रूफ़/UNC सेट उनकी असली पैकिंग में रखें।',
    hl: 'Sikkon ko edges se aur notes ko margin se, saaf sookhe haathon se pakdein. Inhe acid-free aur PVC-free holder, sleeve ya album mein rakhein, dhoop, nami aur garmi se door (silica-gel packet ke saath sookhi almari achhi hai). Notes ko fold, press, tape ya un par likhein nahi, aur proof/UNC sets unki original packing mein rakhein.'
  },
  {
    id: 'cleaning', topic: 'learn', link: '/learn',
    q: 'Should I clean old coins?',
    keywords: ['clean', 'cleaning', 'polish', 'shine', 'wash', 'remove rust', 'saaf', 'saaf karna', 'chamkana', 'साफ़', 'चमकाना'],
    en: 'Please do not clean, polish or wash coins or notes. Cleaning leaves fine scratches and removes the natural toning, and collectors value an untouched piece much more than a shiny cleaned one. If a piece has dirt or green spots, store it dry and ask an experienced collector before doing anything.',
    hi: 'कृपया सिक्कों या नोटों को साफ़, पॉलिश या धोएँ नहीं। सफ़ाई से बारीक खरोंचें पड़ती हैं और प्राकृतिक रंगत चली जाती है, और संग्राहक बिना छुए टुकड़े को चमकाए हुए से कहीं ज़्यादा पसंद करते हैं। अगर गंदगी या हरे धब्बे हों, तो उसे सूखा रखें और कुछ करने से पहले किसी अनुभवी संग्राहक से पूछें।',
    hl: 'Please sikkon ya notes ko saaf, polish ya wash na karein. Safai se baareek scratches padte hain aur natural toning chali jaati hai, aur collectors untouched piece ko chamkaye hue se kahin zyada value karte hain. Agar gandagi ya hare dhabbe hon, to use sookha rakhein aur kuch karne se pehle kisi experienced collector se poochhein.'
  },
  {
    id: 'start', topic: 'learn', link: '/learn',
    q: 'How do I start collecting?',
    keywords: ['start collecting', 'how to start', 'begin', 'beginner', 'new collector', 'start a collection', 'collection shuru', 'shuru kaise', 'kaise shuru', 'collecting tips', 'शुरू', 'शुरुआत', 'संग्रह'],
    en: 'Start with one theme you enjoy: notes of one signatory, coins of your birth year, British India, a country, or fancy numbers. Set a monthly budget, learn the grades, and buy the best condition you can afford rather than many worn pieces. Keep a list of what you own and what you want (My Collection and the wantlist do this for you). Pieces under ₹500 are a good way to begin.',
    hi: 'एक विषय चुनें जो आपको पसंद हो: एक हस्ताक्षर के नोट, अपने जन्म-वर्ष के सिक्के, ब्रिटिश इंडिया, कोई देश या फैंसी नंबर। महीने का बजट तय करें, ग्रेड समझें, और कई घिसे टुकड़ों की जगह जितनी अच्छी हालत ले सकें वह लें। जो आपके पास है और जो चाहिए उसकी सूची रखें (My Collection और wantlist यह काम करते हैं)। ₹500 से कम के टुकड़ों से शुरू करना अच्छा है।',
    hl: 'Ek theme chuniye jo aapko pasand ho: ek signatory ke notes, apne birth year ke sikke, British India, koi country ya fancy numbers. Monthly budget set kariye, grades samjhiye, aur kai ghise pieces ki jagah jitni achhi condition le sakein woh lijiye. Jo aapke paas hai aur jo chahiye uski list rakhiye (My Collection aur wantlist ye kaam karte hain). ₹500 se kam ke pieces se shuru karna achha hai.'
  },
  {
    id: 'british_india', topic: 'learn', link: '/collection/british-india',
    q: 'Tell me about British India coins and notes',
    keywords: ['british india', 'british raj', 'east india company', 'victoria', 'george v', 'george vi', 'edward vii', 'william iv', 'king', 'queen', 'pre independence', 'angrez', 'angrezon', 'ब्रिटिश', 'अंग्रेज़'],
    en: 'British India coins and notes cover the years up to 1947. Early coins were issued by the East India Company; from 1835 uniform coins carried the ruler\'s portrait – William IV, then Victoria, Edward VII, George V and George VI. The Reserve Bank of India was set up in 1935 and its first notes (₹5, with George VI) came out in 1938. Pieces are collected by ruler, year, mint and denomination.',
    hi: 'ब्रिटिश इंडिया के सिक्के और नोट 1947 तक के हैं। शुरुआती सिक्के ईस्ट इंडिया कंपनी ने जारी किए; 1835 से एक जैसे सिक्कों पर शासक की तस्वीर आई – विलियम IV, फिर विक्टोरिया, एडवर्ड VII, जॉर्ज V और जॉर्ज VI। भारतीय रिज़र्व बैंक 1935 में बना और उसके पहले नोट (₹5, जॉर्ज VI वाले) 1938 में आए। इन्हें शासक, साल, टकसाल और मूल्य के हिसाब से जमा किया जाता है।',
    hl: 'British India ke sikke aur notes 1947 tak ke hain. Shuru ke sikke East India Company ne jaari kiye; 1835 se ek jaise sikkon par ruler ki photo aayi – William IV, phir Victoria, Edward VII, George V aur George VI. Reserve Bank of India 1935 mein bana aur uske pehle notes (₹5, George VI wale) 1938 mein aaye. Inhe ruler, saal, mint aur denomination ke hisaab se collect kiya jaata hai.'
  },
  {
    id: 'republic', topic: 'learn', link: '/learn',
    q: 'Tell me about Republic India coins and notes',
    keywords: ['republic india', 'after independence', 'naye paise', 'naya paisa', 'decimal', 'anna', 'annas', 'lion capital', 'ashoka', 'mahatma gandhi series', 'gandhi series', 'demonetisation', 'demonetization', 'notebandi', 'old 500', 'old 1000', '2000 note', 'नोटबंदी', 'आना', 'पैसे'],
    en: 'Republic India\'s first coins (1950) still used annas; decimal coins came in 1957 as "naye paise", and "naye" was dropped in 1964. Early notes carried the Ashoka Lion Capital; the Mahatma Gandhi series began in 1996. The Gandhi-series ₹500 and ₹1000 notes were withdrawn in November 2016, and the ₹2000 note issued that year was withdrawn from circulation in 2023. Withdrawn notes are collected as history; they are not legal tender for shopping.',
    hi: 'गणतंत्र भारत के पहले सिक्के (1950) आने में थे; दशमलव सिक्के 1957 में "नए पैसे" के नाम से आए और 1964 में "नए" हटा दिया गया। शुरुआती नोटों पर अशोक का सिंह-स्तंभ था; महात्मा गांधी सीरीज़ 1996 में शुरू हुई। गांधी सीरीज़ के ₹500 और ₹1000 नोट नवंबर 2016 में वापस लिए गए, और उसी साल आया ₹2000 का नोट 2023 में चलन से वापस लिया गया। वापस लिए गए नोट इतिहास के तौर पर जमा होते हैं; ख़रीदारी में नहीं चलते।',
    hl: 'Republic India ke pehle sikke (1950) anna mein the; decimal sikke 1957 mein "naye paise" naam se aaye aur 1964 mein "naye" hata diya gaya. Shuru ke notes par Ashoka Lion Capital tha; Mahatma Gandhi series 1996 mein shuru hui. Gandhi series ke ₹500 aur ₹1000 notes November 2016 mein wapas liye gaye, aur usi saal aaya ₹2000 ka note 2023 mein circulation se wapas liya gaya. Wapas liye gaye notes history ke taur par collect hote hain; shopping mein nahi chalte.'
  },
  {
    id: 'catalog', topic: 'learn', link: '/glossary#pick-number',
    q: 'What are Pick and KM numbers?',
    keywords: ['pick number', 'pick', 'km number', 'krause', 'catalog number', 'catalogue number', 'catalog ref', 'reference number', 'कैटलॉग'],
    en: 'Pick numbers identify banknotes in the Standard Catalog of World Paper Money (e.g. "Pick 60a"); KM (Krause-Mishler) numbers identify coins in the Standard Catalog of World Coins (e.g. "KM 512"). Sellers add them when they know them, so you can compare a piece with the catalogue.',
    hi: 'Pick नंबर Standard Catalog of World Paper Money में नोट की पहचान है (जैसे "Pick 60a"); KM (Krause-Mishler) नंबर Standard Catalog of World Coins में सिक्के की पहचान है (जैसे "KM 512")। विक्रेता इन्हें जानते हों तो जोड़ते हैं, ताकि आप टुकड़े को कैटलॉग से मिला सकें।',
    hl: 'Pick number Standard Catalog of World Paper Money mein note ki pehchaan hai (jaise "Pick 60a"); KM (Krause-Mishler) number Standard Catalog of World Coins mein sikke ki pehchaan hai (jaise "KM 512"). Seller inhe jaante hon to add karte hain, taaki aap piece ko catalogue se mila sakein.'
  },
  {
    id: 'error', topic: 'learn', link: '/glossary#variety',
    q: 'What are error notes and coins?',
    keywords: ['error', 'error note', 'error coin', 'misprint', 'mis print', 'off centre', 'off center', 'double print', 'cutting error', 'variety', 'galti', 'गलती', 'एरर'],
    en: 'Error pieces left the press with a mistake: a misprint, missing or shifted print, a cutting or folding error on notes, or an off-centre or double strike on coins. A variety is a small, known difference in the design or die. Genuine errors are scarce and collected separately; the listing\'s photos and description show what the error is.',
    hi: 'एरर टुकड़े छपाई या ढलाई में गलती के साथ निकलते हैं: गलत छपाई, छपाई ग़ायब या खिसकी हुई, नोट पर कटाई या मोड़ की गलती, या सिक्के पर बीच से हटकर या दो बार ढलाई। वैरायटी डिज़ाइन या डाई में छोटा, जाना-पहचाना अंतर है। असली एरर कम मिलते हैं और अलग जमा किए जाते हैं; लिस्टिंग की फ़ोटो और विवरण में गलती दिखती है।',
    hl: 'Error pieces printing ya minting mein galti ke saath nikalte hain: misprint, print missing ya shift, note par cutting ya folding error, ya sikke par off-centre ya double strike. Variety design ya die mein chhota, jaana-pehchana farak hai. Asli errors kam milte hain aur alag collect kiye jaate hain; listing ki photo aur description mein galti dikhti hai.'
  },
  {
    id: 'valuation', topic: 'learn', link: '/learn',
    q: 'How much is my coin or note worth?',
    keywords: ['worth', 'value', 'valuation', 'appraise', 'appraisal', 'how much is my', 'what is my', 'price of my', 'kitne ka', 'kitne ki', 'kitna milega', 'kya keemat', 'keemat', 'kimat', 'value kya', 'कीमत', 'कितने का', 'मूल्य'],
    en: 'I cannot give a valuation – the value of a piece depends on its exact grade, rarity, variety, demand and provenance, and needs an expert to see it. What helps: compare with similar pieces listed in the shops (search by year, denomination and grade), and ask the team or a seller for an opinion. Any price we show is the seller\'s asking price, not an appraisal.',
    hi: 'मैं मूल्यांकन नहीं दे सकता – किसी टुकड़े की कीमत उसके सही ग्रेड, दुर्लभता, वैरायटी, माँग और इतिहास पर निर्भर करती है, और किसी जानकार को उसे देखना होता है। मदद के लिए: दुकानों में मिलते-जुलते टुकड़े देखें (साल, मूल्य और ग्रेड से खोजें), और टीम या किसी विक्रेता से राय लें। हमारी दिखाई कीमत विक्रेता की माँगी कीमत है, मूल्यांकन नहीं।',
    hl: 'Main valuation nahi de sakta – kisi piece ki value uske exact grade, rarity, variety, demand aur provenance par depend karti hai, aur kisi expert ko use dekhna padta hai. Madad ke liye: shops mein milte-julte pieces dekhiye (saal, denomination aur grade se search kariye), aur team ya kisi seller se raay lijiye. Hamari dikhayi price seller ki asking price hai, appraisal nahi.'
  },
  {
    id: 'authenticity', topic: 'learn', link: '/corner#buying-wisely',
    q: 'Is this genuine or fake?',
    keywords: ['genuine', 'fake', 'real', 'original', 'authentic', 'authenticity', 'counterfeit', 'replica', 'duplicate', 'certified', 'certificate', 'asli', 'nakli', 'asli hai', 'nakli hai', 'असली', 'नकली'],
    en: 'I cannot confirm whether a piece is genuine – that needs an expert to examine it. Each listing shows the seller\'s own description and photos of both sides; a "Verified seller" badge means the seller\'s identity was checked, not that a piece is certified. If you are unsure, ask the team before ordering, and send an unboxing video if something is not as described.',
    hi: 'मैं पक्का नहीं कह सकता कि कोई टुकड़ा असली है – इसके लिए जानकार को उसे जाँचना होता है। हर लिस्टिंग में विक्रेता का अपना विवरण और दोनों तरफ़ की फ़ोटो होती है; "Verified seller" का मतलब है विक्रेता की पहचान जाँची गई, यह नहीं कि टुकड़ा प्रमाणित है। शक हो तो ऑर्डर से पहले टीम से पूछें, और कुछ विवरण से अलग हो तो अनबॉक्सिंग वीडियो भेजें।',
    hl: 'Main confirm nahi kar sakta ki koi piece asli hai – iske liye expert ko use check karna padta hai. Har listing mein seller ka apna description aur dono side ki photo hoti hai; "Verified seller" ka matlab hai seller ki identity check hui, ye nahi ki piece certified hai. Doubt ho to order se pehle team se poochhiye, aur kuch description se alag ho to unboxing video bhejiye.'
  },
  {
    id: 'order_how', topic: 'store', link: '/help',
    q: 'How do I place an order?',
    keywords: ['how to order', 'how do i order', 'place an order', 'how to buy', 'buy', 'purchase', 'checkout', 'order kaise', 'kaise kharide', 'kharidna', 'ऑर्डर कैसे', 'ख़रीदें'],
    en: 'Add pieces to your cart and place the order – you do not pay yet. Each seller checks and confirms their part, then sends an invoice; you pay only to the details on that invoice (UPI is accepted). You can follow every step in My orders.',
    hi: 'टुकड़े कार्ट में डालें और ऑर्डर करें – अभी पैसे नहीं देने। हर विक्रेता अपना हिस्सा जाँचकर पक्का करता है और इनवॉइस भेजता है; आप सिर्फ़ उसी इनवॉइस पर दिए विवरण पर पैसे दें (UPI चलता है)। हर कदम My orders में दिखता है।',
    hl: 'Pieces cart mein daaliye aur order kariye – abhi payment nahi karna. Har seller apna hissa check karke confirm karta hai aur invoice bhejta hai; aap sirf usi invoice ke details par pay karein (UPI chalta hai). Har step My orders mein dikhta hai.'
  },
  {
    id: 'sell', topic: 'store', link: '/partner',
    q: 'How can I sell here?',
    keywords: ['sell', 'sell my', 'become a seller', 'seller', 'dealer', 'partner', 'open a shop', 'list my', 'bechna', 'bechna hai', 'kaise beche', 'बेचना', 'विक्रेता'],
    en: 'Dealers and collectors can open their own shop here: tap "Become a seller", pick a plan and send your details. Once approved you can list pieces with photos, take orders and send invoices. If you only want to sell one piece, the team can advise you.',
    hi: 'डीलर और संग्राहक यहाँ अपनी दुकान खोल सकते हैं: "Become a seller" दबाएँ, प्लान चुनें और अपना विवरण भेजें। मंज़ूरी के बाद आप फ़ोटो के साथ टुकड़े लिस्ट कर सकते हैं, ऑर्डर ले सकते हैं और इनवॉइस भेज सकते हैं। सिर्फ़ एक टुकड़ा बेचना हो तो टीम सलाह दे सकती है।',
    hl: 'Dealers aur collectors yahan apni shop khol sakte hain: "Become a seller" dabaiye, plan chuniye aur apne details bhejiye. Approval ke baad aap photo ke saath pieces list kar sakte hain, orders le sakte hain aur invoice bhej sakte hain. Sirf ek piece bechna ho to team salaah de sakti hai.'
  },
  {
    id: 'wishlist', topic: 'store', link: '/wishlist',
    q: 'Can I get an alert when a piece is back?',
    keywords: ['wishlist', 'wantlist', 'alert', 'notify', 'notification', 'back in stock', 'price drop', 'save', 'saved', 'follow', 'remind', 'yaad', 'सूचना', 'अलर्ट'],
    en: 'Yes. Tap the heart to save a piece to your wishlist, or add what you are looking for to your wantlist. Signed in, you get a note when a saved piece is back in stock or its price drops, and when a new listing matches your wantlist.',
    hi: 'हाँ। किसी टुकड़े को wishlist में रखने के लिए दिल दबाएँ, या जो ढूँढ रहे हैं उसे wantlist में जोड़ें। साइन-इन रहने पर, रखा हुआ टुकड़ा वापस आने या उसकी कीमत घटने पर, और wantlist से मिलती नई लिस्टिंग आने पर आपको सूचना मिलती है।',
    hl: 'Haan. Kisi piece ko wishlist mein rakhne ke liye heart dabaiye, ya jo dhoondh rahe hain use wantlist mein add kariye. Sign-in rehne par, saved piece wapas aane ya price ghatne par, aur wantlist se milti nayi listing aane par aapko notification milta hai.'
  }
];

module.exports = { KB };
