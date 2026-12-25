/* In-app user guide: every topic in English, Hindi (Devanagari) and Hinglish (Hindi in Latin letters).
   Each topic: id, to (the screen it explains), title{en,hi,hl}, steps{en,hi,hl}[]. */
export const GUIDE_LANGS = [
  { id: 'en', label: 'English' },
  { id: 'hi', label: 'हिंदी' },
  { id: 'hl', label: 'Hinglish' }
];

export const GUIDE = [
  {
    id: 'find', to: '/site-map',
    title: { en: 'Finding anything quickly', hi: 'कुछ भी जल्दी ढूँढें', hl: 'Kuch bhi jaldi dhoondhein' },
    steps: {
      en: ['Press Ctrl + K (⌘ + K on a Mac) or tap the search icon at the top.', 'Type a page, an action ("new bill"), a product, an order number or a customer. Small typing mistakes are fine.', 'Use ↑ ↓ and Enter to open it. Help → Site map shows every screen as a tree.'],
      hi: ['Ctrl + K (Mac पर ⌘ + K) दबाएँ या ऊपर खोज वाला आइकन दबाएँ।', 'पेज, काम ("नया बिल"), प्रोडक्ट, ऑर्डर नंबर या ग्राहक का नाम लिखें। छोटी स्पेलिंग गलती चलेगी।', '↑ ↓ और Enter से खोलें। Help → Site map में हर स्क्रीन पेड़ की तरह दिखती है।'],
      hl: ['Ctrl + K (Mac par ⌘ + K) dabayein ya upar search icon dabayein.', 'Page, kaam ("new bill"), product, order number ya customer ka naam likhein. Chhoti spelling galti chalegi.', '↑ ↓ aur Enter se kholein. Help → Site map mein har screen tree ki tarah dikhti hai.']
    }
  },
  {
    id: 'add-product', to: '/items/new',
    title: { en: 'Add a product', hi: 'प्रोडक्ट जोड़ें', hl: 'Product add karein' },
    steps: {
      en: ['Catalog → Add product (or the + button on Products).', 'Take or upload the front and back photos. The original photo is kept as it is.', 'Fill in name, year, country, denomination, governor or mint, grade and price. AI can suggest details; you approve each one in Catalog → AI review.', 'Turn on "Show in shop" to list it. A product needs photos, grade, year and price to appear in the home page sections.'],
      hi: ['Catalog → Add product (या Products पर + बटन)।', 'आगे और पीछे की फोटो लें या अपलोड करें। असली फोटो जैसी है वैसी रखी जाती है।', 'नाम, साल, देश, मूल्य (denomination), गवर्नर या टकसाल, ग्रेड और कीमत भरें। AI सुझाव दे सकता है; हर सुझाव आप Catalog → AI review में मंज़ूर करते हैं।', 'बेचने के लिए "Show in shop" चालू करें। होम पेज के सेक्शन में आने के लिए फोटो, ग्रेड, साल और कीमत ज़रूरी है।'],
      hl: ['Catalog → Add product (ya Products par + button).', 'Aage aur peeche ki photo lein ya upload karein. Original photo jaisi hai waisi rakhi jaati hai.', 'Naam, saal, desh, denomination, governor ya mint, grade aur price bharein. AI suggest kar sakta hai; har suggestion aap Catalog → AI review mein approve karte hain.', 'Bechne ke liye "Show in shop" on karein. Home page sections mein aane ke liye photo, grade, saal aur price zaroori hain.']
    }
  },
  {
    id: 'confirm-order', to: '/orders',
    title: { en: 'Confirm an online order', hi: 'ऑनलाइन ऑर्डर कन्फ़र्म करें', hl: 'Online order confirm karein' },
    steps: {
      en: ['Sales → Online orders. New orders show "Waiting for confirmation".', 'Open the order and check the pieces. A single piece is held for this order for a few days, so nobody else can buy it.', 'Confirm, or cancel with a reason. The customer is told either way.'],
      hi: ['Sales → Online orders। नए ऑर्डर पर "Waiting for confirmation" लिखा होता है।', 'ऑर्डर खोलें और पीस देखें। एक अकेला पीस कुछ दिन इसी ऑर्डर के लिए रोका जाता है, ताकि कोई और न खरीद सके।', 'कन्फ़र्म करें, या कारण लिखकर कैंसल करें। दोनों में ग्राहक को बताया जाता है।'],
      hl: ['Sales → Online orders. Naye order par "Waiting for confirmation" likha hota hai.', 'Order kholein aur pieces dekhein. Ek single piece kuch din isi order ke liye hold hota hai, taaki koi aur na khareed sake.', 'Confirm karein, ya reason likh kar cancel karein. Dono mein customer ko bataya jaata hai.']
    }
  },
  {
    id: 'invoice', to: '/orders',
    title: { en: 'Send the invoice', hi: 'इनवॉइस भेजें', hl: 'Invoice bhejein' },
    steps: {
      en: ['In the order, tap Generate invoice. Choose GST (if any) and the delivery charge.', 'Check the preview, edit if something is wrong, then Publish.', 'The customer sees the invoice in their account and pays by UPI. Share or download the PDF from the order.'],
      hi: ['ऑर्डर में Generate invoice दबाएँ। GST (अगर हो) और डिलीवरी चार्ज चुनें।', 'प्रीव्यू देखें, कुछ गलत हो तो बदलें, फिर Publish करें।', 'ग्राहक अपने अकाउंट में इनवॉइस देखता है और UPI से भुगतान करता है। ऑर्डर से PDF शेयर या डाउनलोड करें।'],
      hl: ['Order mein Generate invoice dabayein. GST (agar ho) aur delivery charge chunein.', 'Preview dekhein, kuch galat ho to edit karein, phir Publish karein.', 'Customer apne account mein invoice dekhta hai aur UPI se pay karta hai. Order se PDF share ya download karein.']
    }
  },
  {
    id: 'stock', to: '/items/alerts',
    title: { en: 'Manage stock', hi: 'स्टॉक संभालें', hl: 'Stock manage karein' },
    steps: {
      en: ['Catalog → Stock alerts shows low stock, pieces in stock for long, photos not listed and holds about to end.', 'Catalog → Stock-take: scan the QR labels of one place; the report lists missing and extra pieces. Nothing changes until you decide each line.', 'A single piece can be sold only once; for many identical pieces turn on "Quantity item".'],
      hi: ['Catalog → Stock alerts में कम स्टॉक, लंबे समय से पड़े पीस, बिना लिस्ट की फोटो और खत्म होते होल्ड दिखते हैं।', 'Catalog → Stock-take: एक जगह के QR लेबल स्कैन करें; रिपोर्ट में गायब और ज़्यादा पीस दिखते हैं। हर लाइन पर आपके फ़ैसले तक कुछ नहीं बदलता।', 'एक अकेला पीस सिर्फ़ एक बार बिक सकता है; एक जैसे कई पीस के लिए "Quantity item" चालू करें।'],
      hl: ['Catalog → Stock alerts mein low stock, lambe samay se pade pieces, bina list ki photos aur khatam hote holds dikhte hain.', 'Catalog → Stock-take: ek jagah ke QR labels scan karein; report mein missing aur extra pieces dikhte hain. Har line par aapke decision tak kuch nahi badalta.', 'Single piece sirf ek baar bik sakta hai; ek jaise kai pieces ke liye "Quantity item" on karein.']
    }
  },
  {
    id: 'shop-settings', to: '/settings/business',
    title: { en: 'Shop, delivery and UPI', hi: 'शॉप, डिलीवरी और UPI', hl: 'Shop, delivery aur UPI' },
    steps: {
      en: ['Settings → Business details.', 'Set the shop name and address, WhatsApp number, delivery charge, free delivery above an amount and delivery time.', 'Add your UPI ID so customers can pay after the invoice. These details show on the product and cart pages before checkout.'],
      hi: ['Settings → Business details।', 'शॉप का नाम और पता, WhatsApp नंबर, डिलीवरी चार्ज, कितने रुपये से ऊपर डिलीवरी फ्री और डिलीवरी का समय भरें।', 'अपनी UPI ID डालें ताकि ग्राहक इनवॉइस के बाद भुगतान कर सके। ये जानकारी चेकआउट से पहले प्रोडक्ट और कार्ट पेज पर दिखती है।'],
      hl: ['Settings → Business details.', 'Shop ka naam aur address, WhatsApp number, delivery charge, kitne rupaye se upar free delivery aur delivery time bharein.', 'Apni UPI ID daalein taaki customer invoice ke baad pay kar sake. Ye details checkout se pehle product aur cart page par dikhti hain.']
    }
  },
  {
    id: 'plans', to: '/admin/market/plans',
    title: { en: 'Partner plans (admin)', hi: 'पार्टनर प्लान (एडमिन)', hl: 'Partner plans (admin)' },
    steps: {
      en: ['Platform admin → Plans. "Add the 4 standard plans" adds Fine, Very Fine, Uncirculated and Proof with monthly and yearly prices and a free trial.', 'Edit any plan: prices, listing limit, photos per product, featured slots, home page boost, commission, support.', 'Partners → open a partner → Give plan: choose monthly, yearly or free trial. Limits apply at once; new products over the limit are blocked.'],
      hi: ['Platform admin → Plans। "Add the 4 standard plans" से Fine, Very Fine, Uncirculated और Proof प्लान मासिक और सालाना कीमत और फ्री ट्रायल के साथ जुड़ जाते हैं।', 'कोई भी प्लान बदलें: कीमत, लिस्टिंग की सीमा, हर प्रोडक्ट की फोटो, फ़ीचर्ड स्लॉट, होम पेज बूस्ट, कमीशन, सपोर्ट।', 'Partners → पार्टनर खोलें → Give plan: मासिक, सालाना या फ्री ट्रायल चुनें। सीमाएँ तुरंत लागू होती हैं; सीमा से ज़्यादा नए प्रोडक्ट नहीं जुड़ते।'],
      hl: ['Platform admin → Plans. "Add the 4 standard plans" se Fine, Very Fine, Uncirculated aur Proof plans monthly aur yearly price aur free trial ke saath add ho jaate hain.', 'Koi bhi plan edit karein: price, listing limit, photos per product, featured slots, home page boost, commission, support.', 'Partners → partner kholein → Give plan: monthly, yearly ya free trial chunein. Limits turant lagti hain; limit se zyada naye products add nahi hote.']
    }
  },
  {
    id: 'mix', to: '/admin/market/mix',
    title: { en: 'Home page mix (admin)', hi: 'होम पेज मिक्स (एडमिन)', hl: 'Home page mix (admin)' },
    steps: {
      en: ['Platform admin → Home page mix. Sections are filled fairly from all sellers: only complete, in-stock listings, a cap per seller, a slot for new sellers.', 'Move the weight sliders (quality, trust, freshness, engagement, plan) and Save. The plan boost is always capped.', 'Pick products for Editor\'s picks, exclude a product or a seller, and read "Why each product ranks" to see the score of every product.'],
      hi: ['Platform admin → Home page mix। सेक्शन सभी सेलर्स से बराबरी से भरते हैं: सिर्फ़ पूरी और स्टॉक वाली लिस्टिंग, हर सेलर की सीमा, नए सेलर के लिए एक जगह।', 'वज़न के स्लाइडर (quality, trust, freshness, engagement, plan) बदलें और Save करें। प्लान का बूस्ट हमेशा सीमित रहता है।', 'Editor\'s picks के लिए प्रोडक्ट चुनें, किसी प्रोडक्ट या सेलर को हटाएँ, और "Why each product ranks" में हर प्रोडक्ट का स्कोर देखें।'],
      hl: ['Platform admin → Home page mix. Sections sabhi sellers se barabari se bharte hain: sirf complete aur in-stock listings, har seller ki limit, naye seller ke liye ek jagah.', 'Weight sliders (quality, trust, freshness, engagement, plan) badlein aur Save karein. Plan ka boost hamesha capped rehta hai.', 'Editor\'s picks ke liye products chunein, kisi product ya seller ko exclude karein, aur "Why each product ranks" mein har product ka score dekhein.']
    }
  },
  {
    id: 'backup', to: '/settings/data',
    title: { en: 'Backups', hi: 'बैकअप', hl: 'Backup' },
    steps: {
      en: ['Settings → Backup & data → Backup now. A backup is also made every night.', 'Test latest backup checks that it really restores, without touching your live data.'],
      hi: ['Settings → Backup & data → Backup now। हर रात अपने आप भी बैकअप बनता है।', 'Test latest backup जाँचता है कि बैकअप सच में वापस आता है, आपके असली डेटा को छुए बिना।'],
      hl: ['Settings → Backup & data → Backup now. Har raat apne aap bhi backup banta hai.', 'Test latest backup check karta hai ki backup sach mein restore hota hai, aapke live data ko chhue bina.']
    }
  },
  {
    id: 'tiles', to: '/admin/tiles',
    title: { en: 'Home page tiles and deals', hi: 'होम पेज टाइल और डील', hl: 'Home page tiles aur deals' },
    steps: {
      en: ['Platform admin → Home tiles & deals.', 'Choose the layout (Tiles or the older long list), the line under the logo, the "Under ₹…" amount and the "…% off" amount.', 'Add a tile: title, style, size (small, wide, tall, big), icon, badge and what it opens (a deal group, a collection, a category, a search, one product or a page). Set dates to show it only for a festival.', 'Use the arrows to change the order and the eye to hide a tile. The preview shows the grid with today’s products. Press Save tiles.', 'A tile with no products hides by itself; empty places are filled with products automatically.', 'Subtitle: the small line under a tile title. Up to 3 lines (they take turns slowly), each in English, Hindi and Hinglish. Empty = the standard line, shown greyed in the box.', 'Footer & contact (same page): phone, WhatsApp, email, address and your Instagram / Facebook / YouTube / X pages. Empty fields are hidden. The page links in the footer are added by themselves.', 'Picture: "Product photos" shows the tile’s own products, changing slowly (a different order each visit); "My own pictures" lets you upload up to 6; "Icon only" shows no photos. Choose the seconds per picture, or switch the movement off. Visitors who ask their phone for less motion always see one still picture.'],
      hi: ['Platform admin → Home tiles & deals।', 'लेआउट (टाइल या पुरानी लंबी लिस्ट), लोगो के नीचे की लाइन, "₹… से कम" की रकम और "…% छूट" चुनें।', 'टाइल जोड़ें: नाम, स्टाइल, साइज़ (छोटी, चौड़ी, लंबी, बड़ी), आइकन, बैज और वह क्या खोलेगी (डील, संग्रह, श्रेणी, खोज, एक प्रोडक्ट या पेज)। त्योहार के लिए तारीखें डालें।', 'तीर से क्रम बदलें, आँख वाले बटन से छिपाएँ। प्रीव्यू में आज के प्रोडक्ट के साथ ग्रिड दिखता है। Save tiles दबाएँ।', 'जिस टाइल में प्रोडक्ट नहीं, वह अपने आप छिप जाती है; खाली जगह प्रोडक्ट से भर जाती है।', 'Subtitle: टाइल के नाम के नीचे की छोटी लाइन। 3 तक लाइनें (धीरे-धीरे बारी-बारी), हर एक अंग्रेज़ी, हिंदी और Hinglish में। खाली = तय लाइन, जो बॉक्स में हल्के रंग में दिखती है।', 'Footer & contact (इसी पेज पर): फ़ोन, WhatsApp, ईमेल, पता और आपके Instagram / Facebook / YouTube / X पेज। खाली खाने नहीं दिखते। फ़ुटर के पेज लिंक अपने आप जुड़ते हैं।', 'तस्वीर: "Product photos" उसी टाइल के प्रोडक्ट की फोटो धीरे-धीरे बदलकर दिखाता है; "My own pictures" से 6 तक अपनी तस्वीरें डालें; "Icon only" में फोटो नहीं। हर तस्वीर कितने सेकंड दिखे चुनें या हलचल बंद करें। जिन लोगों ने फ़ोन में कम हलचल चुनी है, उन्हें एक ही स्थिर तस्वीर दिखती है।'],
      hl: ['Platform admin → Home tiles & deals.', 'Layout (Tiles ya purani lambi list), logo ke neeche ki line, "₹… se kam" ki rakam aur "…% off" chunein.', 'Tile add karein: naam, style, size (chhoti, chaudi, lambi, badi), icon, badge aur wo kya kholegi (deal, collection, category, search, ek product ya page). Tyohaar ke liye dates daalein.', 'Arrows se order badlein, aankh wale button se chhupayein. Preview mein aaj ke products ke saath grid dikhta hai. Save tiles dabayein.', 'Jis tile mein product nahi, wo apne aap chhup jaati hai; khaali jagah products se bhar jaati hai.', 'Subtitle: tile ke naam ke neeche ki chhoti line. 3 tak lines (dheere-dheere baari-baari), har ek English, Hindi aur Hinglish mein. Khaali = standard line, jo box mein halke rang mein dikhti hai.', 'Footer & contact (isi page par): phone, WhatsApp, email, address aur aapke Instagram / Facebook / YouTube / X pages. Khaali fields nahi dikhte. Footer ke page links apne aap judte hain.', 'Picture: "Product photos" usi tile ke products ki photo dheere-dheere badal kar dikhata hai; "My own pictures" se 6 tak apni photo daalein; "Icon only" mein photo nahi. Har photo kitne second dikhe chunein ya movement band karein. Jinhone phone mein kam movement chuna hai, unhe ek hi still photo dikhti hai.']
    }
  },
  {
    id: 'reviews', to: '/reviews',
    title: { en: 'Customer reviews', hi: 'ग्राहक समीक्षाएँ', hl: 'Customer reviews' },
    steps: {
      en: ['Marketing → Reviews. "Waiting" shows reviews from people who did not buy the piece here; a buyer’s review shows at once with "Verified purchase".', 'Tap a row to read it, set Shown / Hidden / Flagged and reply as the shop. Tick several rows to show or hide them together.', 'Hide a review only if it breaks the rules (abuse, personal details, spam) — not because it is negative. Never write reviews for your own products.'],
      hi: ['Marketing → Reviews। "Waiting" में उन लोगों की समीक्षा है जिन्होंने यहाँ से नहीं खरीदा; खरीदार की समीक्षा "पक्की खरीद" के साथ तुरंत दिखती है।', 'पंक्ति दबाकर पढ़ें, Shown / Hidden / Flagged चुनें और दुकान की ओर से जवाब दें। कई पंक्तियाँ टिक करके एक साथ दिखाएँ या छिपाएँ।', 'समीक्षा तभी छिपाएँ जब वह नियम तोड़े (गाली, निजी जानकारी, स्पैम) — बुरी होने पर नहीं। अपने प्रोडक्ट की समीक्षा खुद कभी न लिखें।'],
      hl: ['Marketing → Reviews. "Waiting" mein un logon ke review hain jinhone yahan se nahi kharida; buyer ka review "Verified" ke saath turant dikhta hai.', 'Row dabakar padhein, Shown / Hidden / Flagged chunein aur shop ki taraf se reply karein. Kai rows tick karke ek saath dikhayein ya chhupayein.', 'Review tabhi chhupayein jab wo niyam tode (gaali, personal details, spam) — kharab hone par nahi. Apne product ka review khud kabhi na likhein.']
    }
  }
];
