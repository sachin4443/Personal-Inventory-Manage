/* Text of the user guide (Hinglish). Each section gets img(name, caption) to place a screenshot taken by build-guide.js. */
const two = (img, name, cap, text) => `<div class="two"><div class="text">${text}</div>${img(name, cap)}</div>`;

exports.SECTIONS = [
  {
    title: 'Shuruaat: login – Customer aur Partner',
    html: (img) => `
      ${two(img, 'register', 'Login: Customer / Partner-Staff', `
        <h3>Login page</h3>
        <ul>
          <li>Website ya Android app kholte hi <b>shop</b> dikhti hai. Upar <b>Login</b> dabaiye.</li>
          <li>Login page pehle <b>Collector (customer)</b> ke liye khulta hai: shopping aur apne orders. Neeche <b>"Partner – Dealer &amp; Consignor Login"</b> se partner / staff login khulta hai (stock, bills, khata). Wapas jaane ke liye "Back to Collector Login".</li>
          <li>Dono mein upar <b>Email OTP</b> / <b>PIN</b> chuniye, email (partner: email ya username) likhiye, aur <b>Continue</b> dabaiye. Fingerprint juda ho to <b>Fingerprint Login</b>.</li>
          <li><b>Android app mein fingerprint pehle:</b> fingerprint juda ho to app kholte hi <b>"Welcome Back, Collector"</b> wali fingerprint screen khulti hai (369Numis ka sikka, beech mein sone ka fingerprint) aur phone ka fingerprint popup apne aap aata hai. Ungli lagaiye: sikka chamakta hai, hara ✓ aata hai aur login ho jaata hai. Galat ungli par laal ✕ aata hai; sikke ko chhoo kar dobara koshish kijiye, ya neeche <b>Use PIN instead</b> / <b>Sign in with Email OTP</b>. Ye screen Royal Green mein khulti hai; shop mein Pearl White ya Luxury Black chuna ho to usi rang mein. Browser mein passkey se login kiya ho to agli baar wahan bhi yahi screen aati hai (sikka chhoo kar passkey). Upar baayein ghar ka icon = <b>Back to shop</b>. Popup band kar diya to PIN ya email se login kar sakte hain. Aapne khud <b>Sign out</b> dabaya ho to popup nahi aata; fingerprint button (keypad mein 0 ke right) se login kar sakte hain.</li>
          <li>Email code (OTP) aur PIN, dono ke liye screen par number pad aata hai. PIN bhool gaye to <b>Forgot PIN?</b> → email par code aata hai, phir Sign-in &amp; security mein naya PIN rakhiye.</li>
          <li><b>Login screen ka wallpaper</b>: Admin → <b>Sign-in screen</b> se photo aur glass badal sakte hain, live preview ke saath.</li>
          <li>PIN: More → Sign-in &amp; security. PIN ab <b>6 ank</b> ka hota hai; 6 ank poore hote hi login apne aap ho jaata hai. Purane 4 ank ke PIN se login karne par ek baar naya 6 ank ka PIN rakhne ko kaha jaata hai. Fingerprint: Android app mein wahi se "Turn on".</li>
          <li><b>Username</b>: More → Profile mein apna username rakhiye (jaise sachin369). Login par email ki jagah username bhi likh sakte hain.</li>
          <li><b>Sirf PIN se login</b>: PIN set karne ke baad ye phone / computer aapko yaad rakhta hai. Agli baar login screen par aapki photo aur naam ke saath seedha PIN pad aata hai – email nahi likhna padta. Band karna ho to Sign-in &amp; security → <b>Quick sign-in on this device</b>. Doosra account: "Use another account".</li>
          <li><b>Profile photo</b>: More → Profile → photo par tap karke apni photo lagaiye. Photo na ho to ek default user icon dikhta hai.</li>
          <li><b>Teen gol (⚪ 🟢 ⚫)</b>: Home par bell 🔔 ke paas, aur shop mein upar daayein – <b>Pearl White</b>, <b>Royal Green</b> ya <b>Luxury Black</b> chuniye; poori website / app turant us rang mein. Aapki pasand is phone par aur (login ho to) aapke account mein yaad rehti hai. (Purane themes mein yahan ☀ / 🌙 button aata hai.)</li>
          <li><b>Keep me signed in</b>: login screen par ye tick karenge tabhi login yaad rehta hai. Bina tick ke app / browser band karte hi (aur 30 minute kuch na karne par) logout ho jaata hai. Ye samay Admin → Sign-in mein badal sakte hain.</li>
          <li>Sabse pehle register karne wala <b>Admin</b> banta hai (bina approval).</li>
        </ul>`)}
      ${two(img, 'quick-pin', 'Jaana-pehchana phone: sirf PIN', `<p>PIN set hone ke baad yahi screen aati hai – photo, naam aur PIN pad. Doosra account ho to <b>Use another account</b>.</p><p><b>Profile photo</b> aur <b>username</b>: More → Profile.</p>`)}
      ${two(img, 'login-customer', 'Customer login: email + PIN', `
        <h3>Customer login</h3>
        <ul>
          <li>Email likhiye, <b>PIN</b> chun kar PIN daaliye. PIN nahi hai to <b>Email OTP</b> se code mangaiye.</li>
          <li><b>Create Account</b> → naam, email, mobile (aur chahein to PIN), T&amp;C par ✔. Koi code nahi.</li>
        </ul>`)}
      ${two(img, 'partner-register', 'Naya partner: admin approval ke baad hi business khulta hai', `
        <h3>Naya partner (business) register</h3>
        <ol>
          <li><b>Dealer &amp; Consignor Login</b> → <b>Register as partner</b> → naam, business ka naam, mobile, city, email, plan.</li>
          <li>Neeche <b>Partner consent letter</b> dikhta hai, jismein unka naam aur business ka naam apne aap bhara hota hai. Use padh kar <b>"I have read… and I agree"</b> par ✔ lagaye bina request nahi jaati. Sign kiya hua letter aapko Admin → Partner requests mein <b>Signed consent letter</b> button se dikhta hai.</li>
          <li>Letter ka text aap Admin → <b>Help &amp; T&amp;C</b> → <b>Partner consent</b> mein badal sakte hain ({name}, {business}, {date}, {site} apne aap bhar jaate hain).</li>
          <li>Email ka code daaliye. Account ban jaata hai, <b>lekin business abhi nahi khulta</b>.</li>
          <li>Unhe <b>"Partner request: waiting for approval"</b> dikhta hai. Tab tak woh sirf customer ki tarah shopping kar sakte hain – stock, bills, khata, admin kuch nahi.</li>
          <li>Aap (Admin) approve karenge tab business khulega – section "Partner requests" dekhiye.</li>
        </ol>
        <div class="box">Aapke business mein invite kiya hua <b>staff</b> (More → Team) seedha aapke business mein judta hai – usko approval nahi chahiye.</div>`)}
      <div class="box">Android app: More → <b>Android app</b> se APK download karke install karein. App aur website mein data ek hi hai.</div>`
  },
  {
    title: 'Partner requests: naye business ko approve karna',
    html: (img) => `
      <div class="pics">${img('admin-partners', 'Admin → Partner requests')}${img('partner-waiting', 'Partner ko approval tak yeh dikhta hai')}</div>
      <ol>
        <li>Naya partner register kare to aapko <b>notification 🔔</b> aur <b>email</b> aata hai.</li>
        <li>More → <b>Admin</b> → <b>Partner requests</b> (kitne waiting hain, wahin dikhta hai).</li>
        <li>Naam, email, mobile, city aur note dekh kar <b>Approve</b> (business ka naam badal bhi sakte hain) ya <b>Reject</b> (reason likh sakte hain).</li>
        <li>Approve karte hi unka business khul jaata hai, woh <b>owner</b> bante hain aur unhe email jaata hai. Reject par bhi email jaata hai; woh dobara request bhej sakte hain.</li>
        <li>Unka data aapke business se bilkul alag rehta hai.</li>
      </ol>
      <div class="box">Customer bhi apne account → Profile → <b>Become a partner</b> se request bhej sakta hai.</div>`
  },
  {
    title: 'Home (Dashboard)',
    html: (img) => two(img, 'home', 'Home', `
      <p>Home par ek nazar mein poora hisaab:</p>
      <ul>
        <li><b>Total items</b>, <b>stock value</b>, is mahine ki <b>sale</b> aur <b>purchase</b>.</li>
        <li><b>Profit this month</b> (kharche ghata kar).</li>
        <li><b>To receive / To pay</b> – khata ka bakaya.</li>
        <li><b>Quick Actions</b> – nayi sale, purchase, item, payment, kharcha, reminder.</li>
        <li>Online shop se <b>naya order</b> aaye to sabse upar hara box dikhega – us par tap karke order dekhiye.</li>
      </ul>
      <p>Neeche menu: <b>Home · Items · Bills · Khata · More</b>.</p>`)
  },
  {
    title: 'Items: add, edit, active / inactive, delete',
    html: (img) => `
      ${two(img, 'item-form', 'Add item – coin / note details', `
        <h3>Naya item (haath se)</h3>
        <ol>
          <li>Items → neeche <b>+</b> button.</li>
          <li>Category chuniye (Banknote, Coin, Set, Other). Pehli baar "Add categories Banknote, Coin, Set, Other" par tap karke chaaron bana lijiye.</li>
          <li><b>Coin / note details</b> kholiye: Region, Country, Denomination, Year / series, Governor, Serial no., Fancy number, Grade.</li>
          <li><b>Item name</b> khaali chhod sakte hain – naam details se apne aap banega (jaise "10 Rupees · India · 1986-1990").</li>
          <li><b>Item code</b> khaali chhodiye – apne aap banega, aapki sheet ke niyam se: Banknote+Indian = <b>IND-000001</b>, Coin+Indian = <b>INC-000001</b>, Foreign note = <b>FOR-…</b>, Foreign coin = <b>FOC-…</b>, British India = <b>INB / INBC</b>, Princely coin = <b>INPC</b>, Set = <b>PIC / FIC</b>, Other = <b>OI / OBI / OPS / OF</b>.</li>
          <li>Cost price, sale price, opening stock (qty) aur location (Album 3, Page 2) bhariye.</li>
          <li>Neeche <b>Photos</b> mein ek saath kai photo chuniye (2–5 ya 10 tak), phir <b>Save item</b>.</li>
        </ol>
        <p><b>📷 Photo aur ✨ 369numis AI Smart Listing</b> (Add Item ke sabse upar <b>Photo</b> button, ya item page par <b>Add → Camera</b>):</p>
        <ol>
          <li>Phone ka <b>apna camera</b> khulta hai, poori quality mein. Item ko saade (plain) background par, achhi roshni mein rakh kar photo lijiye.</li>
          <li>Photo <b>bilkul waisi hi save hoti hai jaisi phone ne li</b>: koi crop, rang badalna ya AI editing nahi. Sirf size check hota hai (kam se kam <b>400×400 px</b>); chhoti photo par saaf message aata hai.</li>
          <li>Photo <b>apne aap upload</b> ho jaati hai. Net toot jaaye to app khud dobara bhejta hai, aur ek hi photo do baar nahi banti.</li>
          <li>Item page par photo kholkar <b>Main photo</b> dabaiye to wahi pehli (shop wali) photo ban jaati hai.</li>
          <li><b>AI Smart Listing</b>: photo lete hi AI photo dekh kar <b>naam, category, sub category, region, country, denomination, year, governor, serial no., grade aur description</b> bhar deta hai. Sirf khaali boxes bharta hai. Price AI nahi bharta. Save se pehle zaroor check kariye.</li>
          <li>AI Smart Listing aur "Check with AI" sirf un users ko dikhte hain jinke liye admin ne AI on kiya hai (neeche "AI kis user ko milega" dekhiye).</li>
        </ol>`)}
      ${two(img, 'item-detail', 'Item page', `
        <h3>Item page</h3>
        <ul>
          <li>Upar photos – <b>Add</b> se camera / gallery (gallery mein <b>ek saath kai photo</b> select hoti hain).</li>
          <li>Coin / note details, stock, sale price, cost price.</li>
          <li><b>Sell</b>, <b>Purchase</b>, <b>Adjust stock</b>, <b>WhatsApp</b>, <b>Copy shop link</b>, <b>Reminder</b>.</li>
          <li>Upar <b>pencil</b> = edit. Neeche <b>Delete item</b>.</li>
        </ul>`)}
      ${two(img, 'item-detail-2', 'Active aur shop switch', `
        <h3>Active / Inactive</h3>
        <ul>
          <li><b>Active</b> switch band = item chhup jaata hai (list, bill aur online shop se), <b>delete nahi hota</b>. Wapas chalu karte hi sab wapas.</li>
          <li><b>Published on website</b> band = item <b>Private</b> – app mein rahega, bas website / shop par nahi dikhega. Naye items by default <b>Published</b> hote hain.</li>
          <li>Items list mein upar ki chips (<b>No photo</b>, <b>Private</b>, <b>Inactive</b>…) ya <b>Filters</b> button se chhaantiye – agla section dekhiye.</li>
          <li>Kai items ek saath: <b>☑ Select</b> → 🌐 (Publish) ya 🔒 (Private).</li>
          <li>Website ka home page kaunsi shop dikhaye: Admin → <b>Website home page</b>.</li>
        </ul>
        <div class="box"><b>Delete ek tap mein:</b> Delete item (ya table mein 🗑) dabaate hi item hat jaata hai, koi sawaal nahi. Neeche 5 second ke liye <b>Undo</b> button aata hai, galti se hua ho to wahi dabaiye. Bill mein laga item bhi delete hota hai (bill waise hi rahega), isliye bill wale item ko delete ki jagah <b>Inactive</b> karna behtar hai.</div>
        <div class="box"><b>✨ Check with AI (item edit mein):</b> Description ke neeche <b>Check with AI</b> dabaiye (description khaali ho to <b>Write with AI</b>). AI spelling aur galtiyan theek karke sujhav deta hai, badle shabd rang se dikhte hain, aur jo details mel nahi khaati (jaise year aur governor) unki list deta hai. Kuch apne aap nahi badalta: <b>Use this</b> dabaiye, phir <b>Save changes</b>. Na chahiye to <b>Keep mine</b>.</div>`)}
      ${two(img, 'items-select', 'Ek saath kai items select', `
        <h3>Ek saath kai items</h3>
        <ol>
          <li>Items par upar <b>☑ (Select)</b> dabaiye.</li>
          <li>Items par tap karke chuniye, ya <b>All</b>.</li>
          <li>Upar ki patti: <b>✏ Edit</b> (sabki category / price / grade ek saath badlein), <b>🔗 link</b>, <b>🌐 Publish</b>, <b>🔒 Private</b>, <b>👁 Activate</b>, <b>🚫 Deactivate</b>, <b>🗑 Delete</b>.</li>
        </ol>`)}`
  },
  {
    title: 'Product manager: filter, table mein edit, category / sub category',
    html: (img) => `
      ${two(img, 'items-filter', 'Items → Filters', `
        <h3>Filter menu</h3>
        <p>Items par search ke paas <b>Filters</b> button dabaiye. Jo chunenge, list turant badal jaati hai:</p>
        <ul>
          <li><b>Status:</b> Active / Inactive / All, aur Website: Published / Private.</li>
          <li><b>Photos:</b> No photo, 1 photo, 2+ photos, With photo (har ek ki ginti saath mein).</li>
          <li><b>Price:</b> No price, With price, Below cost (ghaate wale), No cost price; tayyar range (Under ₹100, ₹100–500, ₹500–2,000…) ya apna <b>Min – Max</b>.</li>
        </ul>`)}
      ${two(img, 'items-filter-2', 'Aur filter aur sort', `
        <ul>
          <li><b>Category / Sub category</b> – ya "No category" wale items.</li>
          <li><b>Details:</b> Region, Country, Grade, Year / series.</li>
          <li><b>Stock:</b> In stock, Low stock, Out of stock.</li>
          <li><b>Date added:</b> Today, Last 7 / 30 days, This month, ya apni date se date tak.</li>
          <li><b>Sort:</b> naya / purana, naam, code, price, stock, value, photo, category.</li>
        </ul>
        <p>Neeche <b>Show N items</b> dabaiye. Lage hue filter list ke upar chhote chips mein dikhte hain – ✕ se ek hatayein ya <b>Clear all</b>. Upar ki chips (No photo, 1 photo, No price, No category, Private, Low stock, Added this week, Inactive) ek tap mein lagti hain.</p>`)}
      ${two(img, 'items-table', 'Table view – seedha edit', `
        <h3>Table mein edit</h3>
        <p>Search ke paas <b>▦ (table)</b> button dabaiye. Computer par table apne aap khulta hai.</p>
        <ul>
          <li><b>Photo</b> box par tap → us item ki photos add / hatayein.</li>
          <li><b>Naam, Sale price, Cost, Country, Year</b> par click karke likhiye – Enter ya bahar click karte hi save (✓ dikhta hai).</li>
          <li><b>Category / Sub category</b> dropdown se badlein. Jo nahi hai uske liye dropdown mein <b>+ New category…</b> / <b>+ New sub category…</b> – wahin ban jaati hai aur item par lag jaati hai.</li>
          <li>Grade, Website (Published / Private) aur Active switch bhi wahin.</li>
          <li>Row ke aakhir mein <b>Open</b> aur <b>🗑 Delete</b> (ek baar poochta hai).</li>
          <li>Kai rows ke ☑ lagakar <b>Edit</b>: category, sale price, <b>price % se badhana / ghatana</b> (+10 ya −5), cost, grade, region, country, website, status – sab ek saath.</li>
        </ul>`)}
      ${two(img, 'categories', 'More → Categories', `
        <h3>Category aur Sub category</h3>
        <ul>
          <li>More → <b>Categories</b>: har category ke neeche uski sub categories (jaise Banknote → Republic India, Fancy number).</li>
          <li><b>+ Sub</b> se nayi sub category, pencil se naam badlein, 🗑 se hatayein (items delete nahi hote, bas category khaali ho jaati hai).</li>
          <li>Naam par tap → us category ke saare items.</li>
          <li>Sub category har jagah chalti hai: item form, filter, table, Excel import / export (<b>sub_category</b> column) aur online shop (category chunne par sub category ki chips).</li>
        </ul>`)}`
  },
  {
    title: 'Excel / CSV se import',
    html: (img) => `
      ${two(img, 'import-menu', 'Items → Import / photos', `
        <p>Items, Khata (customers / vendors) aur Expenses – teeno jagah Excel (.xlsx) ya CSV se import hota hai. <b>Backup &amp; data</b> page par bhi sab import / export hain.</p>
        <h3>Items import</h3>
        <ol>
          <li>Items → upar <b>⬆ (Import / photos)</b> → <b>Import items from Excel / CSV</b>.</li>
          <li><b>Excel template</b> download karein – yeh wahi <b>NUMISPRO template</b> hai jo aapne diya tha (Inventory sheet, dropdowns, Lists).</li>
          <li>Inventory sheet bhariye. <b>item_id khaali</b> chhod sakte hain – code apne aap banega. Template ke Lists sheet mein prefix badle to import bhi wahi prefix lega.</li>
          <li>File chuniye → <b>Check file</b>.</li>
        </ol>`)}
      ${two(img, 'import-preview', 'Check file – preview', `
        <h3>Pehle check, phir import</h3>
        <ul>
          <li>Check file ke baad dikhta hai: kitne <b>new</b>, kitne <b>update</b>, kitne <b>skip</b>, aur kis row mein galti hai.</li>
          <li>Banknote ka serial_no khaali ho to <b>"Check these"</b> mein chetavni aati hai.</li>
          <li><b>Agar row pehle se hai</b>: <b>Skip it</b> (purana jaisa rahe) ya <b>Update it</b> (price, grade, qty wagairah badle; qty badle to stock adjust entry banti hai).</li>
          <li>Sab theek ho to <b>Import</b>. Tab tak kuch save nahi hota.</li>
        </ul>
        <div class="box">Columns ke naam thode alag hon tab bhi chalta hai (jaise "Item ID", "Selling Price / Unit (₹)", "Storage Location"). Purani "Currency & Coin Inventory" sheet bhi import ho jaati hai. Sirf .xls (purana Excel) nahi chalta – Save As → .xlsx karein.</div>`)}
      <h3>Khata aur Expenses import</h3>
      <table><tr><th>Kahan</th><th>Columns</th></tr>
        <tr><td>Khata → upar 📄 icon</td><td>name, type (customer / vendor / both), phone, email, address, gstin, opening_balance, notes</td></tr>
        <tr><td>Expenses → upar 📄 icon</td><td>date (DD-MM-YYYY), category, amount, mode, note</td></tr></table>
      <p>Dono ke Excel aur CSV template wahin se download hote hain.</p>`
  },
  {
    title: 'Photos: ek saath kai photo, aur file naam se photo',
    html: (img) => two(img, 'photo-match', 'Add many photos at once', `
      <h3>Ek item mein kai photo</h3>
      <p>Item page → photos ke paas <b>Add</b> → <b>Gallery</b> → 2, 3, 5… jitni chahiye select karein (ek baar mein 10 tak). Upload hote waqt "2/5" jaisa dikhega.</p>
      <h3>Jin items mein photo nahi hai</h3>
      <ul>
        <li>Items → <b>No photo</b> filter. Har item ke aage <b>📷 Photo</b> button – seedha upload.</li>
      </ul>
      <h3>Sab items ki photo ek saath (file naam se)</h3>
      <ol>
        <li>Photo ka naam item code jaisa rakhiye: <b>IND-000001.jpg</b>; doosri photo <b>IND-000001_2.jpg</b>. Ya Excel ke <b>image</b> column wala naam.</li>
        <li>Items → ⬆ → <b>Add many photos at once</b> → <b>Choose photos</b> → saari photos select.</li>
        <li>List mein dikhta hai kaunsi photo kis item par jaayegi (<b>match</b> / <b>no match</b>).</li>
        <li><b>Upload</b> dabaiye.</li>
      </ol>
      <div class="box">Photos apne aap chhoti (compress) ho kar upload hoti hain, isliye jaldi aur kam data mein.</div>`)
  },
  {
    title: 'WhatsApp par product share (photo + link)',
    html: (img) => `
      ${two(img, 'product', 'Customer ko dikhne wala product page', `
        <ol>
          <li>Item page → <b>WhatsApp</b>.</li>
          <li>Android app mein: WhatsApp seedha khulta hai – <b>photo ke saath</b> naam, grade, price aur <b>product ka link</b> caption mein jaata hai.</li>
          <li>Mobile browser (Chrome) mein: share sheet khulti hai, WhatsApp chuniye – photo + text + link.</li>
          <li>Computer par: photo download hoti hai aur WhatsApp Web khulta hai.</li>
        </ol>
        <p>Link par click karne par customer ko <b>product page</b> dikhta hai: photos, details, price, stock, <b>Add to cart</b> aur <b>Buy now</b>.</p>
        <div class="box">Sirf link bhejein tab bhi WhatsApp mein <b>photo wala preview</b> aata hai (naam aur price ke saath).</div>
        <p><b>Copy shop link</b> se sirf link copy hota hai. Poori shop ka link: More → <b>Share my shop</b>.</p>`)}`
  },
  {
    title: 'Online shop: customer kaise order karta hai',
    html: (img) => `
      ${two(img, 'shop', 'Website ka home page = aapki online shop', `
        <h3>Website kholte hi shop</h3>
        <ul>
          <li>Aapki website (<b>369numis.shop</b>) kholte hi <b>online shop</b> dikhti hai – saare published items, photo, price ke saath.</li>
          <li>Upar <b>search</b>, category, "In stock" aur sort (naye / sasta / mehenga).</li>
          <li>Upar right mein <b>Login</b> – aap (owner/staff) yahin se login karte hain, customer apne orders dekhta hai.</li>
          <li>Android app bhi isi shop se khulta hai (login ho to seedha dashboard).</li>
        </ul>`)}
      ${two(img, 'product', 'Product link: ek photo poori, swipe karke agli', `
        <h3>Product link</h3>
        <ul>
          <li>WhatsApp wala link kholne par customer <b>aapki shop par</b> aata hai aur wahi product saamne <b>bada khulta hai</b>.</li>
          <li>Ek baar mein <b>ek photo poori</b> dikhti hai (kati nahi, scroll nahi). Ungli se <b>swipe</b> ya ‹ › se agli photo (Front / Back). Photo dabane par full-screen zoom.</li>
          <li>Price, details, <b>Add to cart</b> / <b>Buy now</b>, WhatsApp, share. Neeche "You may also like".</li>
          <li>Peeche (←) dabane par poori shop. Computer par ← → tir se agla / pichhla product.</li>
        </ul>`)}
      ${two(img, 'more-products', 'Kai products cart mein, aur ♡ wishlist', `
        <h3>Kai products ek saath</h3>
        <ul>
          <li>Har product ke neeche <b>cart button</b> se jitne chahein utne products cart mein daaliye, phir neeche ki patti se <b>cart</b> kholkar ek saath order.</li>
          <li>Photo par <b>♡</b> dabane se product <b>wishlist</b> mein (isi phone/browser mein) save hota hai; upar ♡ se wishlist khulti hai.</li>
        </ul>`)}
      <div class="pics">${img('cart-login', 'Checkout: account + order ek hi form mein')}${img('checkout', 'Dobara order: details pehle se bhari')}</div>
      <ol>
        <li>Cart mein quantity badal sakte hain.</li>
        <li><b>Checkout</b> par naya customer ek hi form bharta hai: <b>naam, mobile, email, address</b> (aur chahe to PIN) → <b>Create account &amp; place order</b>. Email se account ban jaata hai, <b>koi OTP nahi</b>.</li>
        <li>Unki details account mein <b>save</b> ho jaati hain – agli baar checkout par naam, mobile, address pehle se bhare milte hain.</li>
        <li>Purana customer <b>"I have an account"</b> → email + <b>PIN</b> (ya email par code). Cart waisa hi rehta hai.</li>
        <li>Order <b>"Waiting for confirmation"</b> mein jaata hai – <b>abhi invoice nahi banta</b>.</li>
        <li>Customer ko "order mil gaya, confirm hone ka intezaar" ka email aata hai. Aapko <b>notification</b> 🔔 aur <b>email</b> aata hai.</li>
        <li>Order ke baad customer ko <b>"Set a PIN"</b> dikhta hai – PIN se woh baad mein app ya website par dobara login kar sakta hai.</li>
      </ol>
      <div class="box">Order aate hi stock kam <b>nahi</b> hota. Stock tab kam hota hai jab aap invoice banate hain.</div>`
  },
  {
    title: 'Order approve karna aur invoice banana',
    html: (img) => `
      ${two(img, 'orders', 'More → Online orders', `
        <ul>
          <li>More → <b>Online orders</b>. Naye order par <b>"New – needs invoice"</b> likha hota hai. Upar <b>Needs invoice</b> filter.</li>
          <li>Home par bhi "new online order" ka hara box aata hai.</li>
        </ul>`)}
      ${two(img, 'order-new', 'Invoice banana – GST aur delivery charge', `
        <ol>
          <li>Order kholiye – <b>"Waiting for your confirmation"</b>.</li>
          <li>Items check kariye: <b>Qty</b> aur <b>Rate</b> badal sakte hain, 🗑 se hata sakte hain, <b>Add another item</b> se jod sakte hain.</li>
          <li><b>Add GST</b> chalu karein → <b>CGST + SGST</b> (same state) / <b>IGST</b> (doosra state) / <b>Tax</b> → <b>3 / 5 / 12 / 18 / 28%</b> ya apna %.</li>
          <li><b>Delivery charge</b> chalu karein → ₹50 / 80 / 100 / 150 ya apni raqam.</li>
          <li>Chahein to <b>Discount</b> (₹ ya %) aur invoice par note.</li>
          <li>Neeche total turant dikhta hai.</li>
          <li><b>Preview</b> – PDF dikhta hai ("PREVIEW" likha hua). Galat ho to wapas badliye aur phir Preview.</li>
          <li>Sab theek ho to <b>Generate invoice</b>.</li>
        </ol>`)}
      ${two(img, 'order-detail', 'Invoice publish ho gaya', `
        <h3>Publish</h3>
        <ul>
          <li>Generate ke baad: <b>"Invoice ready – not sent yet"</b>. Customer ko abhi kuch nahi dikhta.</li>
          <li><b>Publish to customer</b> dabate hi: customer ke account (<b>My orders</b>) mein invoice dikhta hai, <b>email par PDF</b> jaata hai, order <b>Confirmed</b> ho jaata hai.</li>
          <li><b>Share / PDF</b>: WhatsApp par bhejein, Share, View, <b>Download</b>.</li>
          <li><b>Edit</b>: invoice badliye → Save → <b>dobara Publish</b> (tab tak customer ko purana nahi, kuch nahi dikhta).</li>
          <li><b>Delete invoice</b>: bill hat jaata hai, stock wapas, order phir "needs invoice". (Sirf manager / owner.)</li>
          <li><b>Payment</b>: paisa aane par bill par payment record karein.</li>
          <li>Publish ke baad <b>Shipped → Delivered</b>. Har badlaav par customer ko email + notification.</li>
          <li><b>Reject / cancel order</b>: agle section mein.</li>
        </ul>`)}
      ${two(img, 'order-cancel', 'Deal nahi hui – order cancel', `
        <h3>Deal nahi hui? Order cancel kariye</h3>
        <ol>
          <li>More → <b>Online orders</b> mein order ke aage laal <b>Cancel</b> button dabaiye, ya order kholkar <b>"Deal not done? Cancel this order"</b>.</li>
          <li><b>Reason</b> chuniye: Customer cancelled, Payment not received, Item not available, Could not deliver, Customer not reachable, Duplicate order – ya apna likhiye.</li>
          <li><b>Cancel order</b> dabaiye.</li>
        </ol>
        <ul>
          <li>Invoice ban chuka ho to woh <b>Bills aur Khata se hat jaata hai</b> aur <b>stock wapas</b> aa jaata hai.</li>
          <li>Customer ke account mein <b>"Cancelled"</b> aur reason dikhta hai, aur use email + notification jaata hai (chahein to email band kar sakte hain).</li>
          <li>Customer ne paise de diye the to cancel karte waqt yaad dilaya jaata hai – paisa aapko khud wapas karna hai.</li>
          <li>Galti se cancel ho gaya? Order kholiye → <b>Reopen order</b>. Order phir "needs invoice" mein aa jaata hai.</li>
          <li>Upar <b>Cancelled</b> filter se saare cancel orders aur unke reason dikhte hain. Cancel / reopen sirf manager ya owner kar sakte hain.</li>
        </ul>`)}
      ${two(img, 'invoice-pdf', 'Invoice PDF – CGST / SGST aur delivery ke saath', `
        <p>Invoice mein aapka logo, business details, customer ka naam-address, items, <b>CGST + SGST</b> (ya IGST), <b>Delivery charges</b>, total aur total shabdon mein aata hai.</p>
        <p>Yeh bill <b>Bills</b> mein bhi dikhta hai aur customer ke <b>Khata</b> mein baaki raqam judti hai.</p>
        <div class="box">Normal bill (Bills → +) mein bhi ab "Show tax as" (Tax / CGST + SGST / IGST) aur <b>Delivery charge</b> hai.</div>`)}`
  },
  {
    title: 'Customer portal (My account)',
    html: (img) => `
      <div class="pics">${img('customer-waiting', 'Orders: invoice se pehle waiting')}${img('customer-home', 'Publish ke baad: invoice, download, pay')}${img('portal-invoices', 'Invoices: saare bill ek jagah')}</div>
      <ul>
        <li>Customer shop mein upar <b>My account</b> dabata hai. Upar naam, kitne orders, kitne waiting aur kitna dena baaki hai. Menu teen hisson mein: <b>Shopping</b> · <b>Account</b> · <b>Support</b>.</li>
        <li><b>My orders</b>: All / Active / Completed. Publish tak <b>"Waiting for confirmation"</b>; uske baad GST, delivery ke saath poora hisaab, <b>Invoice</b>, <b>Download</b>, <b>Pay</b> (UPI). Delivered ya cancelled order par <b>Order again</b>.</li>
        <li><b>Order tracking</b>: chalte orders ka status aur courier tracking. <b>Billing & invoices</b>: saare published invoices – View / Download.</li>
        <li><b>Recently viewed</b>, <b>Recommended for you</b>, <b>Newly added</b>, <b>Great value</b>: sirf sign in karne par dikhte hain, account par save hote hain.</li>
        <li><b>Profile</b>: photo (na ho to naam ke initials), naam, mobile, bhasha. <b>Addresses</b>: 10 tak address, ek default; PIN code dalte hi city aur state apne aap. Checkout mein saved address chips se chunein.</li>
        <li><b>Security</b>: PIN set / change, doosre phones se sign out. <b>Delete account</b>: DELETE likh kar; login, photo, address, wishlist sab hat jaate hain, orders seller ke paas rehte hain (naam se jude nahi).</li>
        <li>Cart aur account mein <b>"Spend ₹X more for free delivery"</b> – amount Admin → Marketplace → <b>Free delivery above</b> se (default ₹5,000; seller apna amount rakhe to wahi).</li>
      </ul>
      <div class="pics">${img('portal-menu', 'My account: menu aur aapke liye')}${img('portal-profile', 'Profile: photo aur details')}${img('portal-addresses', 'Addresses: PIN se city / state')}</div>`
  },
  {
    title: 'Shop settings (link, UPI, message)',
    html: (img) => two(img, 'business-shop', 'More → Business details → Online shop', `
      <ol>
        <li>More → <b>Business details</b> → neeche <b>Online shop</b>.</li>
        <li><b>Shop is open</b> – band karne par shop aur product links band.</li>
        <li><b>Shop link</b> – jaise <code>/shop/seetaram</code> (chhote angrezi akshar, number, "-").</li>
        <li><b>Message</b> – shop page par dikhta hai (delivery, payment ki jaankari).</li>
        <li><b>UPI ID</b> – order ke baad customer ko Pay button milta hai.</li>
        <li><b>Delivery &amp; handling (shown before ordering)</b> – apna charge (0 = hamesha free), <b>Free delivery above</b> aur <b>Delivery time</b> (jaise "Dispatched in 2 days, delivered in 4–7 days"). Charge khaali chhodo to site ka default lagta hai – <b>₹100</b> (Admin → Marketplace → <b>Default delivery &amp; handling</b>; wahan bhi khaali karo to "confirmed on the invoice"). Ye har product par aur cart mein dikhte hain: Items + GST + Delivery &amp; handling = <b>Total to pay</b>, customer ke details bharne se pehle.</li>
        <li><b>GST (shown before ordering)</b> – <b>I charge GST</b> band ho to cart mein "No GST is charged". Chalu karke GST % daalo; <b>My prices already include GST</b> chalu ho to cart mein "incl. GST" likha aata hai aur kuch nahi judta, warna items par GST judta hai (delivery par nahi, jaisa invoice mein). Naya invoice isi GST aur delivery se shuru hota hai; har invoice par badal sakte hain.</li>
        <li>Business ka phone / WhatsApp / address bhi shop par dikhta hai.</li>
        <li><b>Save</b>.</li>
      </ol>`)
  },
  {
    title: 'AI Agent: Facebook / Instagram post (AI se, schedule, approval)',
    html: (img) => `
      ${two(img, 'agent-home', 'Side menu / More → AI Agent', `
        <p>AI Agent aapke products ki <b>sundar post</b> banata hai, caption likhta hai, aur aapke chune hue <b>din aur time</b> par Facebook page aur Instagram par daal deta hai – lekin <b>sirf aapke Approve karne ke baad</b>.</p>
        <ul>
          <li>Kahan: computer par side menu mein <b>AI Agent</b>, phone par <b>More → AI Agent</b>. (Manager / owner ke liye.)</li>
          <li><b>Make one for me</b>: agent khud ek product (photo wala, jo haal mein post nahi hua) chunta hai, post banata hai, caption likhta hai aur agla khaali shaam 7 baje ka time rakh deta hai. Aap bas check karke Schedule dabaiye.</li>
          <li><b>New post</b>: khud product chun kar banaiye.</li>
          <li>Tabs: <b>Upcoming</b>, <b>Needs approval</b>, <b>Published</b>, <b>Problems</b> (failed / missed), <b>Drafts</b>.</li>
        </ul>
        <p><b>Check product descriptions</b> (AI Agent page par): AI aapke saare products ke description padh kar galtiyan dhoondhta hai – spelling, grammar, aur aisi baatein jo item ki details se mel nahi khaati (year, denomination, governor…).</p>
        <ul>
          <li><b>Check all descriptions</b> dabaiye. Chahein to "Also write a description for items that have none" bhi chuniye.</li>
          <li>AI <b>kuch bhi khud nahi badalta</b>. Har sujhav "To review" mein aata hai: purana aur naya text, badle hue shabd rang se dikhte hain.</li>
          <li>Har ek par <b>Approve</b>, <b>Edit</b> (apne hisaab se sudhaar kar approve) ya <b>Reject</b>. Kai ek saath: ☑ lagakar <b>Approve</b>.</li>
          <li><b>History</b> mein har approve kiya badlaav, kisne aur kab kiya, dikhta hai. Galat lage to <b>Undo</b> – purana description wapas aa jaata hai.</li>
          <li>Agar check ke baad aapne woh description khud badal diya tha, to approve karne par aapka likha nahi mitta ("Not applied – edited meanwhile").</li>
        </ul>
        <p><b>📈 Market prices</b> (side menu ya More → <b>Market prices</b>): AI internet par search karke dekhta hai ki aapka wahi item doosre portals (eBay, Mintage World, Coinbazzar, Numista, auctions…) par kitne mein bik raha hai.</p>
        <ul>
          <li><b>Check all</b> dabaiye. AI ek-ek item dhoondhta hai, upar progress dikhti hai. Beech mein <b>Stop</b> kar sakte hain; agli baar "Check unchecked" se wahin se aage.</li>
          <li>Har item par aapka price aur market ka range (kam se kam – zyada se zyada) dikhta hai. Laal patti = aapka price market se <b>kam</b>, narangi = <b>zyada</b>, hari = range mein.</li>
          <li>Item par tap karke listings dekhiye: site, price, condition aur link. 🛡 nishaan = woh site search mein sach mein mili; <b>not verified</b> = AI ne bataya par search mein nahi mili, us par bharosa kam kariye.</li>
          <li>Upar filter: Below market, Above market, In range, No price, No match found, Not checked. Sabse upar aapke aur market ke kul daam ka farak.</li>
          <li><b>Aapka price khud nahi badalta.</b> Badalna ho to <b>Set price</b> dabaiye (ek baar poochta hai).</li>
          <li>Ye <b>andaza</b> hai: AI galat item ya purana daam bhi utha sakta hai. Faisla lene se pehle link khol kar dekhiye.</li>
          <li>Web search ke liye Gemini (Google Search), Claude (web search) ya ChatGPT (web search) mein se kisi ek ki key chahiye. Gemini ke free plan mein search ki roz ki limit kam hoti hai; zyada items ke liye billing chalu karni pad sakti hai. Claude mein har search ka thoda alag kharcha lagta hai.</li>
        </ul>`)}
      ${two(img, 'agent-editor', 'Post designer', `
        <ul>
          <li>Upar post ki <b>tasveer (preview)</b> – jo Facebook / Instagram par jaayegi.</li>
          <li><b>Products</b>: 1 se 4 product. <b>Photos on the post</b>: kaunsi photo lagani hai, tap karke chuniye (4 tak).</li>
          <li><b>Headline</b> tasveer par aati hai. <b>Caption</b> post ke neeche likha jaata hai – isme shop ka link aur hashtags apne aap judte hain. Aap kuch bhi badal sakte hain.</li>
          <li><b>Button text</b> (jaise "Order on WhatsApp"), <b>Badge</b> (NEW / RARE / SALE) aur <b>price dikhana ya nahi</b>.</li>
          <li><b>Make another for me</b>: doosra product, doosri design.</li>
        </ul>`)}
      ${two(img, 'agent-themes', 'Theme aur size', `
        <p><b>6 theme</b>: Royal (maroon-gold), Classic white, Dark luxe, Festive, Emerald, Minimal. Tap karte hi preview badal jaata hai.</p>
        <p>Size: <b>Square 1:1</b> (dono ke liye best) ya <b>Portrait 4:5</b> (Instagram par badi dikhti hai).</p>`)}
      ${two(img, 'agent-ai', '✨ Write with AI', `
        <ul>
          <li><b>Style</b>: Premium, Festive, Offer / sale, Story / history, Short.</li>
          <li><b>Language</b>: Hinglish, English, हिंदी.</li>
          <li><b>Occasion</b>: Diwali, Independence Day, weekend sale… aur <b>kuch aur likhna</b> ho to (jaise "sirf 1 piece").</li>
          <li><b>Write it</b> → headline, caption aur hashtags ban jaate hain. AI sirf product ki di hui jaankari use karta hai, kuch jhootha nahi jodta.</li>
          <li>Claude API key na ho to <b>ready-made caption</b> aata hai (neeche Admin wala hissa dekhiye).</li>
        </ul>`)}
      ${two(img, 'agent-when', 'Kahan aur kab', `
        <ul>
          <li><b>Facebook page</b> / <b>Instagram</b> – dono ya ek.</li>
          <li><b>Publish on</b>: din aur time.</li>
          <li><b>Schedule</b> – time par jaayega (approval ke baad). <b>Save draft</b> – baad mein. <b>Publish now</b> – abhi turant (connect hone ke baad dikhta hai).</li>
        </ul>`)}
      ${two(img, 'agent-detail', 'Approval: 1 ghanta pehle', `
        <ol>
          <li>Post ke time se <b>1 ghanta pehle</b> aapko <b>email</b> (post ki tasveer ke saath) aur app mein <b>notification</b> aata hai.</li>
          <li>Email mein <b>Approve</b> dabaiye – ya app mein post kholkar <b>Approve</b>.</li>
          <li>Approve hone par post <b>usi time par</b> apne aap publish hoti hai.</li>
          <li>Time tak approve nahi kiya to post <b>nahi jaati</b> – "Missed" ho jaati hai. Baad mein <b>Approve &amp; post now</b> se daal sakte hain.</li>
          <li>Approve ke baad post <b>Edit</b> ki to dobara approval chahiye.</li>
          <li>Aur buttons: <b>Change time</b>, <b>Publish now</b>, <b>Copy</b> (dobara post karne ke liye), <b>Unschedule</b>, <b>Delete</b>.</li>
          <li>Kuch gadbad ho (jaise Facebook ne mana kiya) to <b>Problems</b> tab mein reason dikhta hai, aur <b>Try again</b>.</li>
        </ol>`)}
      ${two(img, 'agent-approve', 'Email wala Approve page (login nahi chahiye)', `
        <p>Email ka link phone par bhi khulta hai. Tasveer, caption aur time dekhiye aur <b>Approve</b> dabaiye. Text badalna ho to app mein AI Agent kholiye.</p>`)}
      ${two(img, 'agent-connect', 'Facebook & Instagram connect', `
        <h3>Connect kaise karein</h3>
        <ol>
          <li>AI Agent → Facebook &amp; Instagram card → <b>Continue with Facebook</b>.</li>
          <li>Facebook ka apna page khulta hai – wahan login karke apna <b>Page</b> aur <b>Instagram</b> allow kariye.</li>
          <li>Wapas aakar <b>Your pages</b> mein se page chuniye. Ho gaya.</li>
          <li><b>Mobile app mein</b>: Facebook phone ke browser (Chrome) mein khulta hai. Wahan allow karne ke baad "Facebook connected" dikhega – browser band karke app mein wapas aaiye, page apne aap dikh jaayega.</li>
        </ol>
        <div class="box"><b>Password kyun nahi?</b> Facebook / Instagram kisi bhi app ko password se login karke post karne ki ijazat nahi dete – aisa karne par account lock ho sakta hai. "Continue with Facebook" mein password sirf Facebook ke page par jaata hai, is app mein kabhi nahi.</div>
        <ul>
          <li>Instagram ke liye: Instagram ko <b>Professional (Business)</b> account banaiye aur Facebook page se <b>link</b> kariye.</li>
          <li>Doosra tareeka: <b>Page ID aur Page access token</b> paste kariye (Meta Business Suite se).</li>
          <li><b>Check</b> se pata chalta hai connection chal raha hai ya nahi. <b>Disconnect</b> se hata sakte hain.</li>
        </ul>`)}
      ${two(img, 'admin-agent', 'Admin → AI Agent (ek baar setup)', `
        <h3>1. AI service (caption ke liye) – Claude, Gemini ya ChatGPT</h3>
        <ul>
          <li>Teeno mein se <b>koi bhi ek ya zyada</b> ki API key daal sakte hain. Koi key na ho tab bhi sab chalta hai – <b>ready-made caption</b> banta hai.</li>
          <li><b>Claude</b>: console.anthropic.com → API keys (prepaid credit).</li>
          <li><b>Google Gemini</b>: aistudio.google.com → <b>Get API key</b>. Isme roz ki <b>free limit</b> hoti hai – backup ke liye achha. Key <b>AIza…</b> ya <b>AQ.…</b> dono chalti hain. Google purana model band kar de ("model not found") to app khud naya chalne wala model (jaise gemini-4-hydrogen) chun kar save kar leta hai.</li>
          <li><b>ChatGPT (OpenAI)</b>: platform.openai.com → API keys (prepaid credit). ChatGPT Plus ka subscription API mein kaam nahi aata.</li>
          <li><b>↑ ↓</b> se kram (order) badaliye. Pehla fail ho (credit khatam, key galat, internet) to <b>agla apne aap</b> try hota hai; sab fail hon to ready-made caption. Post kabhi nahi rukti.</li>
          <li>Har service ke neeche <b>Test</b> button – turant pata chalta hai key chal rahi hai ya nahi.</li>
          <li><b>Gemini + ChatGPT dono saath:</b> Gemini ke ek model ki limit khatam ho to <b>turant</b> usi key ka doosra model lag jaata hai; saare Gemini models khatam hon to <b>ChatGPT</b> kaam kar deta hai. Kuch rukta nahi, aur user ko koi switch ka message nahi dikhta.</li>
          <li>ChatGPT ka model kabhi band ho jaaye ("model not found") to app khud naya chalne wala model chun kar save kar leta hai.</li>
          <li><b>Gemini Model: "Auto – try every model"</b> (sujhaav). Auto aapki key ke saare models ek-ek karke aazmata hai. List mein key ke models dikhte hain; chahein to ek model khud chun sakte hain. Kisi ek model ki limit khatam ho to agla turant.</li>
          <li><b>"credit / no credit" error:</b> ChatGPT aur Claude ki API ka bill unke subscription (ChatGPT Plus/Pro, Claude Pro) se <b>alag</b> hota hai. API mein free plan nahi hai: platform.openai.com → Settings → Billing (ya console.anthropic.com → Billing) mein credit daalna padta hai. Gemini ki API mein roz ki free limit hai.</li>
          <li>Ek hi Google (Gemini) key rakhiye. Key <b>chat ya WhatsApp mein kabhi mat bhejiye</b>, seedha yahin paste kariye.</li>
        </ul>
        <h3>AI kis user ko milega</h3>
        <ul>
          <li><b>Admin → Users</b> mein har user ke neeche <b>AI features</b> ka switch hai. Naye users ke liye ye <b>Off</b> rehta hai; aap (admin) ke liye hamesha On.</li>
          <li>Off hone par us user ko AI Agent, Market prices, AI Smart Listing aur "Check with AI" nahi dikhte, aur server bhi unhe AI chalane nahi deta.</li>
        </ul>
        <h3>2. Facebook app ("Continue with Facebook" ke liye) – sirf ek baar</h3>
        <p>AI Agent → <b>Connections</b> (Facebook &amp; Instagram) kholiye. Admin ko wahin 3 step dikhte hain:</p>
        <ol>
          <li><b>Open Meta for Developers</b> dabaiye → <b>Create app</b> → use case "Manage everything on your Page" (ya type Business) → naam 369numis.</li>
          <li>App mein Facebook Login → Settings → <b>Valid OAuth Redirect URIs</b> mein page par dikhaya link (tap karke copy) paste kariye; App settings → Basic → <b>App domains</b> mein <b>369numis.shop</b>.</li>
          <li>App settings → Basic se <b>App ID</b> aur <b>App secret</b> wahin paste karke <b>Save</b>. Ab <b>Continue with Facebook</b> button aa jaata hai.</li>
        </ol>
        <p>Continue with Facebook → Facebook ka apna page khulta hai → login karke apna page aur Instagram allow kariye → page chuniye. Bas, ab scheduled posts apne aap jaayengi.</p>
        <div class="box"><b>Post "Failed" – "permission(s) must be granted before impersonating a user's page"?</b> Facebook ne page ki permissions nahi di. (1) Facebook app ki Login configuration mein ye permissions tick kariye: <b>pages_show_list, pages_read_engagement, pages_manage_posts</b> (Instagram ke liye <b>instagram_basic, instagram_content_publish</b>). (2) AI Agent → Connections → <b>Connect again</b>; Facebook par "Edit previous settings" se 369Numis page chuniye aur saari permissions <b>Allow</b> kariye. (3) <b>Check</b> dabaiye – koi permission chhooti ho to uska naam dikhta hai. Phir post par <b>Try again</b>.</div>
        <div class="box">App ko <b>Development</b> mode mein hi rehne dijiye: app ke admin (aap) apne page par bina App Review ke post kar sakte hain. Business-type app mein "Login for Business" configuration banayi ho to uska ID Admin → AI Agent mein daal sakte hain (optional). Paid ads (boost) abhi automatic nahi hain – sirf posts.</div>
        <div class="box">Keys aur secret encrypted rakhe jaate hain aur kabhi wapas screen par nahi dikhte.</div>`)}`
  },
  {
    title: 'Bills: sale aur purchase',
    html: (img) => `
      ${two(img, 'bill-new', 'Nayi sale', `
        <ol>
          <li>Bills → <b>+</b> (ya Home → New sale / New purchase).</li>
          <li>Customer / vendor chuniye ya naya naam likhiye.</li>
          <li>Items jodiye, qty aur rate. Discount, tax, aur kitna paid hua.</li>
          <li><b>Save</b> – stock aur khata apne aap update.</li>
        </ol>`)}
      ${two(img, 'bill-detail', 'Bill – PDF, WhatsApp, payment', `
        <ul>
          <li><b>Invoice PDF</b> – dekhiye, save, ya WhatsApp par bhejiye.</li>
          <li>Baaki paisa aaye to <b>Add payment</b>.</li>
          <li>Bill ki photo / PDF bhi jod sakte hain.</li>
          <li>Edit / delete manager aur owner kar sakte hain (delete par stock wapas).</li>
        </ul>`)}`
  },
  {
    title: 'Khata (customers aur vendors)',
    html: (img) => two(img, 'khata', 'Khata', `
      <ul>
        <li><b>You will get</b> / <b>You will give</b> – kul bakaya.</li>
        <li>Naam par tap → poora ledger, <b>Got money</b> / <b>Gave money</b>, WhatsApp reminder, call.</li>
        <li><b>Active / Inactive / Everyone</b> filter. Edit mein <b>Active</b> switch.</li>
        <li>Upar ☑ se ek saath kai log: activate, deactivate, delete.</li>
        <li>Upar 📄 se <b>Excel / CSV import</b>.</li>
      </ul>`)
  },
  {
    title: 'Kharche, reminders aur reports',
    html: (img) => `
      <div class="pics">${img('expenses', 'Expenses')}${img('reminders', 'Reminders')}${img('reports', 'Reports')}</div>
      <ul>
        <li><b>Expenses</b> (More → Expenses): rent, packing, courier… Upar 📄 se Excel import.</li>
        <li><b>Reminders</b>: ek baar ya har din / hafte / mahine. Phone notification, email aur app ki ghanti mein aata hai. Snooze bhi.</li>
        <li><b>Reports</b>: stock value, low stock, sales, purchases, profit &amp; loss, item-wise sale, khata, kharche, day book – <b>PDF</b> ya <b>Excel / CSV</b>.</li>
      </ul>`
  },
  {
    title: 'Website analytics (kitne log aaye)',
    html: (img) => two(img, 'analytics', 'Admin → Website analytics', `
      <p>More → <b>Admin</b> → <b>Website analytics</b> (sirf admin):</p>
      <ul>
        <li><b>Visitors</b> – kitne alag log (phone / browser) aaye. <b>Online now</b> – abhi kitne.</li>
        <li><b>Visits</b> – har din ka ek visit; <b>page views</b> – kul pages.</li>
        <li><b>Registrations</b> – kitne naye account bane (customers aur business alag).</li>
        <li><b>Shop orders</b> – kitne order, kitni raqam.</li>
        <li>Roz ka graph, kahan se aaye (Facebook, Google, Instagram, WhatsApp…), device, sabse zyada dekhe gaye products.</li>
        <li>Today / 7 / 30 / 90 din / 1 saal chuniye.</li>
      </ul>
      <div class="box">Koi personal data save nahi hota – sirf ek random id. Google aur WhatsApp ke bots gine nahi jaate.</div>`)
  },
  {
    title: 'Partners & plans: sab partners ke products, order, plan, report',
    html: (img) => `
      ${two(img, 'market-admin', 'Admin → Partners & plans → Home page', `
        <p>Website ke home page par ab <b>sab partners ke products</b> ek saath dikhte hain. Har product par partner ka <b>logo aur shop ka naam</b> hota hai. Upar partners ki patti hai: kisi partner par tap karne se sirf uske products dikhte hain. <b>Filters</b> mein partner, price (jaise ₹500 – 2,000 ya apni range) aur "In stock only" hai.</p>
        <h3>Partners ka order (admin)</h3>
        <ul>
          <li>More → <b>Partners &amp; plans</b> → <b>Home page</b>.</li>
          <li><b>↑ ↓</b> se partner upar-neeche kariye. 👁 se partner ko home page par dikhaiye ya chhupaiye.</li>
          <li>Teen tareeke: <b>Partner order</b> (pehle partner ke saare products, phir agla), <b>Mixed</b> (har partner ka ek-ek product baari-baari), <b>Newest first</b>.</li>
          <li>Right side mein <b>Preview</b> turant badalta hai. Theek lage to <b>Save home page</b>.</li>
        </ul>
        <div class="box">Customer ek saath do shops ke product cart mein daal sakta hai. Cart mein har shop alag dikhti hai aur har shop ka alag order banta hai, kyunki invoice har partner khud bhejta hai.</div>`)}
      ${two(img, 'market-plans', 'Partners & plans → Plans', `
        <h3>Plans (subscription)</h3>
        <ul>
          <li><b>New plan</b>: naam, price, kitne din, <b>product limit</b> (0 = koi limit nahi), services (har line ek service), "Popular" nishaan.</li>
          <li>Plans website par <b>Sell with us / Become a partner</b> page par dikhte hain. Naya partner register karte waqt plan chun sakta hai.</li>
          <li>Partner approve karte waqt plan chuniye aur "Payment received" lagaiye. Ya baad mein partner ke aage 👑 dabakar plan dijiye: start date, din, limit aur price badal sakte hain, "current plan ke baad shuru" bhi kar sakte hain.</li>
          <li>Partner limit se zyada product nahi daal sakta. Aapke apne business par koi limit nahi.</li>
          <li>Plan khatam hone par products chhupane hon to "Hide products when a partner’s plan ends" on kariye.</li>
          <li>Partner app mein <b>More → My plan</b> mein apna plan, bache din aur kitne products bache dekhta hai, aur bada plan maang sakta hai. Aapko notification aur email aata hai.</li>
        </ul>`)}
      ${two(img, 'market-report', 'Partners & plans → Report', `
        <h3>Report</h3>
        <ul>
          <li>Tareekh chuniye. Upar: kitne partners, kiske plan 7 din mein khatam, plan ki payment (kitni baaki), online orders, products, plan requests.</li>
          <li>Table: har partner ke products (limit ke saath), orders, online sale, kul sale, plan aur uski aakhri tareekh.</li>
          <li>Neeche mahine ke hisaab se diye gaye plans aur payment.</li>
        </ul>`)}
      ${two(img, 'become-partner', 'Website → Sell with us', `
        <h3>Partner ka logo</h3>
        <p>Partner <b>More → Business details → Shop logo</b> mein apna logo daalta hai. Logo na ho to naam ke pehle akshar rangeen gol mein dikhte hain.</p>`)}`
  },
  {
    title: 'Offers aur festival offer',
    html: (img) => `
      ${two(img, 'offers', 'More → Offers', `
        <h3>Product par offer</h3>
        <ul>
          <li>Item kholiye → <b>Edit</b> → <b>Offer % off</b> (jaise 10). Ya 5 / 10 / 15 / 20% chip dabaiye.</li>
          <li>Website par product ke upar laal <b>10% OFF</b>, purana price kata hua aur naya price dikhta hai.</li>
          <li>Kai products ek saath: Items → <b>☑ Select</b> → <b>Edit</b> → <b>Offer % off</b>. 0 likhne se offer hat jaata hai.</li>
          <li><b>More → Offers</b> mein product dhoondh kar seedha offer de sakte hain, aur saare offer wale products ki list dekh sakte hain.</li>
        </ul>
        <h3>Poori shop par sale</h3>
        <ul>
          <li>More → Offers → <b>Sale on all products</b> on kariye. % chuniye, naam (jaise "Diwali sale") aur aakhri din (optional).</li>
          <li>Har product par ye sale lagti hai. Jis product ka apna offer hai, us par uska apna offer lagta hai.</li>
          <li>Aakhri din ke baad sale apne aap band ho jaati hai.</li>
        </ul>
        <div class="box">Customer jo price dekhta hai wahi order mein lagta hai. Invoice banate waqt aap rate badal bhi sakte hain.</div>`)}
      ${two(img, 'festival-home', 'Website: festival offer', `
        <h3>Festival offer (admin)</h3>
        <ul>
          <li><b>Admin → Festival offer</b>: poster (photo), title, text, button, coupon code (optional), button ka link (optional).</li>
          <li><b>Starts / Ends</b>: kab se kab tak chalega. Khaali = abhi se / jab tak band na karein.</li>
          <li>"Show this offer on the home page" on karke <b>Save offer</b> dabaiye.</li>
          <li>Har visitor ko home page par ye ek baar <b>bada</b> dikhta hai. Band karne ke baad kone mein <b>chhota card</b> rehta hai, jis par tap karke dobara dekh sakte hain.</li>
          <li>Offer badalne par sabko phir se ek baar bada dikhta hai.</li>
        </ul>`)}
      ${two(img, 'festival-admin', 'Admin → Festival offer', `
        <h3>Theme</h3>
        <p>Naya <b>Royal Glass</b> theme logo ke rang (gehra purple + gold) mein hai, sheeshe jaisa (glass) look ke saath. <b>Admin → Theme</b> mein dusre themes, apna rang aur "Glass look" on/off kar sakte hain.</p>
        <h3>Help aur T&amp;C</h3>
        <p><b>Android app download</b>: website par <b>369numis.shop/app</b> page hai – app ka version, size, Download button aur install karne ke 3 steps. Iska link shop ke neeche (Android app), Login page par (Get the Android app), More → Android app aur Admin → Android app mein hai. Android phone ke browser mein shop ke upar ek chhoti "Get the app" patti aati hai – pehli baar aane par nahi, <b>doosri visit se</b>; × se band karo to <b>30 din</b> tak nahi aati. App mein website ke saare features hain, aur naye features app mein apne aap aa jaate hain.</p>
        <p><b>Contact us</b> (website ke neeche aur app mein More → Help &amp; contact us): aapka WhatsApp, phone, email aur address (Business details se), aur ek form – naam, email, mobile, subject, message. Bheja gaya sandesh admin ko notification mein aur (Email set ho to) email par milta hai. Ek jagah se ek ghante mein 5 se zyada sandesh nahi ja sakte.</p>
        <p>Website ke neeche <b>Help</b> aur <b>T&amp;C</b> ke link hain. Inka text <b>Admin → Help &amp; T&amp;C pages</b> mein badal sakte hain: "# " se heading, "- " se point, khaali line se naya paragraph. <b>Default text</b> button se pehle wala text wapas aa jaata hai.</p>`)}`
  },
  {
    title: 'Team, backup aur admin settings',
    html: (img) => `
      ${two(img, 'data', 'More → Backup & data', `
        <h3>Backup &amp; data (owner)</h3>
        <ul>
          <li>Har raat apne aap backup. <b>Backup now</b> se abhi.</li>
          <li>Backup download / restore (restore se pehle safety backup).</li>
          <li>Import: items, customers &amp; vendors, expenses. Export: Excel / CSV.</li>
          <li><b>Clear data</b>: chuna hua data hatana (pehle backup banta hai).</li>
        </ul>
        <h3>Team</h3>
        <p>More → Team → email se invite: <b>manager</b> (sab kuch, settings chhod kar), <b>staff</b> (entry), <b>viewer</b> (sirf dekhna).</p>`)}
      ${two(img, 'admin', 'Admin', `
        <h3>Admin</h3>
        <p>Admin kholte hi chhote <b>icon cards</b> dikhte hain (Business, Look, Website, System). Jis card par tap karenge sirf wahi setting khulti hai; peeche (←) dabane par wapas cards.</p>
        <ul>
          <li><b>Logo aur naam</b> – naya logo daalte hi icon aur favicon apne aap.</li>
          <li><b>Sign-in screen</b> – login screen ka wallpaper (built-in notes &amp; coins wali photo, ya apni photo upload), <b>Glass fill</b>, <b>Glass blur</b> aur <b>Darken wallpaper</b> sliders. Bagal mein phone jaisa live preview badalta rehta hai; <b>Save</b> ke baad sabko dikhta hai.</li>
          <li><b>Theme</b> – rang.</li>
          <li><b>Theme → 369Numis Glass</b> (ab default): ek hi master theme, teen look – <b>Pearl White</b> (pearl white, royal green, gold; pehli baar aane wale ko yahi dikhta hai), <b>Royal Green</b> (gehra royal green, pearl white text, gold) aur <b>Luxury Black</b> (glossy black, pearl white, gold). Har visitor upar daayein teen gol se chunta hai; uski pasand yaad rehti hai. Header, neeche ka menu, side menu aur pop-up frosted glass jaise (blur); cards halke paardarshi, patli safed / gold kinaar ke saath. Layout, buttons ki jagah aur saare features wahi rehte hain; product photo kabhi nahi badalti (saaf studio background par). Pehli baar kaun sa look dikhe: <b>Admin → Theme → Look for first-time visitors</b>. Home page style <b>369Numis Glass</b> chuna hua hai (Admin → Home page). App mein bhi wahi teen gol: shop mein sabse upar ki patli patti mein, aur Home par bell ke paas.</li>
          <li><b>Theme → 369Numis Royal Black &amp; Gold</b> (pehle default tha): hamesha dark – royal black page (#080808), charcoal cards (#171717), champagne gold buttons aur headings (#D4AF62), soft gold-white text (#F0E4C5). Is theme mein ☀/🌙 button nahi dikhta. Home page style <b>Royal Black &amp; Gold</b>: upar sikkon aur noton ki photo wala chauda header, "Every note and coin holds a memory." aur <b>Explore collection</b> / <b>Become a seller</b>. Product photo dark background par dikhti hai; photo khud kabhi nahi badalti.</li>
          <li><b>Theme → 369Numis Signature</b>: royal pearl white page (#FDFBF7), deep royal navy header aur buttons (#10243A), champagne gold sirf patli lines, chune hue icon aur premium tag par (#C6A45C). Saath ka home page style: <b>Signature</b>. Iska dark mode gehra navy hai, gold buttons ke saath.</li>
          <li><b>Online shop (home page)</b>: upar sirf chhota logo, search, ♡ wishlist, cart aur login/account; tagline wali patti mein <b>WhatsApp us</b>. Bada naam, "Shop now" button, partner tabs aur product photo par "+" hata diye; partner chunna ho to <b>Filters → Partner</b>. Product count sirf ek jagah (Filters ke paas). App ke andar (3.2.3) shop saaf aur halka dikhta hai: upar ki patti aur trust patti nahi, chhota hero, aur phone ki font-size thodi hi maani jaati hai taaki screen bhari na lage. Phone par header mein Sell button nahi (hero mein Become a seller hai); computer par Sell rehta hai. Logo ke paas naam ab gold <b>369</b> + <b>NUMIS</b> likha aata hai. Royal Black &amp; Gold home page par upar ki patti mein "Discover rare collectibles · Join the 369numis collector community", header mein hara <b>WhatsApp</b> icon (dabane par aapke WhatsApp number par chat), profile icon ke saath <b>Login</b>. Hero ke neeche chhoti trust patti (Approved sellers – sirf jab kai partner hon, Pay after invoice, Collector community, Packed with care). Phir <b>Recently viewed</b> (is phone/browser par dekhe gaye products), <b>Newly listed</b> (naye 12 products, 8 se zyada products hon tab), <b>Featured collections</b> (British India, Fancy numbers, Rare coins, Historical banknotes, Foreign currency, Proof &amp; UNC sets – products ki category / country / naam se apne aap; jis collection mein product na ho wo nahi dikhta). Neeche <b>Collector's Corner</b> page (<code>/corner</code>): note padhna, grades, fancy numbers, sikkon ki dekhbhal – text <b>Admin → Help &amp; T&amp;C → Collector's Corner</b> mein badal sakte hain. Product card par chhota naam: <b>Country Denomination · Year · khaas baat</b> (jaise "India 10 Rupees · 1969 · Gandhi Centenary"; fancy note par fancy type), uske neeche <b>Serial …</b> (taaki ek jaise note alag pehchane jaayen), phir grade. Ye product ke Country / Denomination / Year / Serial fields se banta hai; Denomination khaali ho to poora naam hi dikhta hai. Product page par aur link mein poora naam hi rehta hai. <b>Featured collections</b> par tap karne se collection ka apna page khulta hai (<code>/collection/…</code>): upar <b>Home › collection</b>, collection ka naam (H1), ek line, kitne pieces, phir products – home ka hero, trust patti aur categories nahi. Har collection page ka apna title aur description hai. Search ke upar <b>Shop by category</b>: har category ka chhota gol icon (us category ke product ki photo, ya Coins / Banknotes / Fancy number jaisa icon) aur <b>All</b>; tap karte hi sirf us category ke products, dobara tap se sab. Phone par <b>Login</b> button par likha bhi aata hai. Product card par ♡ (wishlist), aur sirf asli data se label: <b>Single piece</b> (stock 1; jaldi karo wala dabaav nahi) aur <b>New arrival</b> (pichhle 7 din mein jude; agar zyaadatar products naye hain to ye label nahi aata). Product page par <b>Front / Back</b> button, aur photo par tap karke <b>zoom</b> (phir tap karke zoom out). Neeche "Checked items / Safe delivery / Pay after invoice" wali patti, aur footer mein <b>Help &amp; support</b>, <b>Terms &amp; Conditions</b>, <b>Wishlist</b>, WhatsApp support. <b>Wishlist</b> isi phone/browser mein save hoti hai (account mein nahi), <code>/wishlist</code> par dikhti hai.</li>
          <li><b>Phone par shop (320–430 px)</b>: upar ki alag patti (theme ke teen gol) phone par nahi – header seedha status bar ke neeche se shuru. Theme badalne ke gol ab <b>footer</b> mein (<b>Theme</b>). Product card: photo 1:1 dabbe mein poori (kabhi kati nahi), chhota naam 2 line tak, serial, condition, moti keemat, <b>Add to cart</b> button aur ♡. Card par sirf <b>ek</b> label, asli data se (Sold out → % OFF → fancy number → Single piece → New arrival). Lambi list mein scroll karte waqt daayein patli scrollbar aati hai; uska sone ka hissa pakad kar kheencho to seedha upar/neeche (scroll rukne ke thodi der baad chhup jaati hai). Do screen neeche jaane par <b>Back to top</b> button. Products 40-40 karke aate hain, photos zarurat par; product kholke wapas aao to wahi filter aur wahi jagah.</li>
          <li><b>Tez shop aur sabke liye aasaan (phase 4)</b>: photos ab sahi size mein aati hain – card par chhoti (160–480 px), product page par 720–1600 px, aur zoom karne par wahi photo jo upload hui thi (poori detail). Browser jo samjhe us format mein: AVIF, WebP ya JPEG; photo ki baarik likhaawat kharab na ho is hisaab se quality rakhi hai. Asli photo kabhi badli nahi jaati. Home ka banner aur product ki pehli photo page ke saath hi aana shuru ho jaati hai. Login, account, cart, help, Learn aur app page alag hisson mein hain, isliye shop pehli baar kam download karke khulta hai. Phone par har button kam se kam 44 × 44 px, har icon button ka naam (screen reader ke liye), keyboard se chalane par saaf ring dikhti hai; product, photo zoom aur offer pop-up mein Tab andar hi rehta hai, Esc band karta hai, aur band hone par wapas usi product par focus aata hai.</li>
          <li><b>Search</b>: phone par search box header mein hi (scroll nahi karna). Saare shabd kisi bhi kram mein ("1943 india" = "india 1943"), chhoti-badi ABCD aur , . ka fark nahi, shabd mein chhoti galti chal jaati hai ("gandi" → Gandhi), par saal, number aur serial bilkul wahi chahiye. Naam, saal, value, desh, governor, serial/prefix, grade aur category sab mein dhoondhta hai; poora naam milne wale product sabse upar. Kuch na mile to milte-julte products, categories aur <b>Ask on WhatsApp</b>.</li>
          <li><b>Collections</b> ab product ke <b>Country</b>, <b>Year</b> aur <b>Category</b> (note / coin / set) se bante hain: British India = India, saal 1947 tak (ya Country/Region "British India"); Historical banknotes = 1970 tak ke note; Foreign = India ke bahar ke; Fancy numbers = jinka <b>Fancy type</b> bhara hai; Rare coins = saare coins. Jinka data adhoora hai unki list: <b>Admin → Data check</b> (sirf dikhata hai, kuch badalta nahi; CSV bhi). Theek Products mein karo.</li>
          <li><b>Filters</b> (phone par neeche se khulne wali sheet, computer par list ke upar): Partner, Price, In stock, <b>Grade</b>, <b>Country</b>, <b>Denomination</b>, <b>Signatory</b> (governor), <b>Fancy number</b> (Solid, Radar, Repeater, 786, Other fancy) aur <b>Year</b> (se – tak). Har option ke saath ginti; jis option mein koi product nahi wo nahi dikhta. Chune hue filter list ke upar ✕ wale chips ban jaate hain. Filters link mein rehte hain (jaise <code>/?grade=UNC&amp;country=India</code>), isliye Back dabane par aur link share karne par wahi filter khulte hain. Ye product ke Grade / Country / Denomination / Governor / Fancy type fields se chalte hain – <b>Admin → Data check</b> se adhoore products theek kijiye.</li>
          <li><b>My account → Profile</b> mein bhi address checkout jaise alag boxes mein (PIN code se City / State). Purana ek-line address PIN code se apne aap bhar jaata hai – ek baar dekh kar Save kijiye.</li>
          <li><b>Checkout</b>: pehle <b>PIN code</b> – City aur State apne aap bhar jaate hain (India Post ki PIN code list, aapke hi server se, sirf checkout par load hoti hai). PIN na mile to City likhiye aur State chuniye. Phir House / street aur Landmark (optional). Galat ya khaali box laal mein, uske neeche kya theek karna hai; bhara hua data mitta nahi. Button par poori rakam: <b>Place order · ₹X</b> (delivery set na ho to "+ delivery"). Order par address ek line mein save hota hai (jaise "12, MG Road, Near City Mall, Jaipur, Rajasthan - 302001").</li>
          <li><b>Order ke kadam</b> – checkout par ("How buying works"), order ke baad aur <b>My orders</b> mein: Order placed › Seller confirms › Invoice sent › You pay › Shipped › Delivered. "You pay" tab poora hota hai jab invoice par kuch baaki na ho.</li>
          <li><b>Product page par</b>: Grade ka seedha matlab (UNC, AU, XF/EF, VF, F, Gem UNC, Proof…), Seller ka naam aur us seller ke saare items, aur <b>Returns</b>: "sirf tab jab item order se alag ho ya raaste mein toota ho; unboxing video ke saath 48 ghante mein batayein". Koi guarantee tab tak nahi dikhti jab tak aap uska text nahi dete.</li>
          <li><b>Galat link</b> par "Page not found" (search, collections, Home) aur asli 404; hataya/bika product kholne par "This item is no longer available" aur dusre products.</li>
          <li><b>Login tez</b>: PIN daalte hi "Signing in…" aur keypad band (do baar dabne se bachav); home screen turant khulti hai aur numbers ki jagah shimmer, data peeche se aata hai. Email OTP: "Continue" dabate hi code wali screen (email jaate waqt "Sending the code…"; na ja paaye to wapas login par wajah ke saath). Server ek hi mail connection baar-baar use karta hai. Windows server par <code>install-server.bat</code> IIS app pool ko hamesha chalu rakhta hai (20 minute khaali rehne par band nahi).</li>
          <li><b>Theme → 369Numis Black &amp; Gold</b>: light mode mein safed page, kaala header aur side menu (gold icons), kaale main buttons, gold premium buttons; dark mode mein poora kaala (obsidian) page, charcoal cards aur gold buttons (kaale text ke saath). Saath ka home page style: <b>Black &amp; Gold</b> (Admin → Home page).</li>
          <li><b>Android app 3.2.0</b>: app ka icon naya 369 NUMIS coin logo hai, aur app khulte waqt kaali screen par yahi logo aur gold mein "KEEP YESTERDAY ALIVE" dikhta hai.</li>
          <li><b>Theme → 369Numis Royal Luxury</b>: pearl-white page, midnight navy header aur buttons, champagne gold sirf khaas jagah (premium tag, chune hue icon). Badi headings Cormorant Garamond (serif) mein, baaki sab Inter mein. <b>369Numis Royal Heritage</b>: navy header, heritage gold main buttons (navy text), antique ivory page; iska dark mode alag se bana hai (gehra navy, gold accent). <b>Professional Blue</b>: saaf neela aur safed, bilkul gold nahi. Teeno ka light aur dark mode, phone aur computer par har page par ek jaisa lagta hai. Saath ke home page style: <b>Royal Luxury</b>, <b>Royal Heritage</b>, <b>Professional Blue</b> (Admin → Home page). Page khulte hi chuna hua theme aata hai, pehle doosra rang nahi chamakta.</li>
          <li><b>Theme → 369Numis Royal Pearl</b>: pearl-white header aur page (halki silk jaisi texture), champagne gold icons aur patli gold lines, navy text, navy buttons. <b>369Numis Royal White</b>: safed header, halke kagaz jaisa page, navy buttons aur headings, computer par navy side menu, gold detail. Dono mein phone ka status bar bhi safed rehta hai.</li>
          <li><b>Theme → 369Numis Navy &amp; Gold</b>: poore app ka brand theme – navy header (gold icons), ivory background, safed cards, navy buttons, gold doosre buttons, hara (success) aur laal (error). Saare rang ek hi jagah (theme tokens) se aate hain. Product photos ke rang nahi badalte. Home page ke liye "Navy &amp; Gold" style bhi chuniye.</li>
          <li><b>Home page</b> – kaunsi shop khule, aur <b>Home page style</b>: <b>Aurora</b> (default: safed glass, chamakte logo rang), Classic, Vault (notes &amp; coins photo), Sunrise (logo gradient), Midnight (dark glass), Ivory (cream-gold, royal), Heritage (purana kagaz, maroon), Emerald (hara-gold), Ocean (neela-teal) Rose (gulabi), <b>Royal Pearl</b> (pearl white, champagne gold, serif headings), <b>Royal White</b> (safed page, navy patti, gold) ya <b>Navy &amp; Gold</b> (369Numis brand: navy header, ivory page, safed cards, gold line). Har style ke saath rang, cards aur layout apne aap badal jaate hain. "Preview this style" se bina save kiye dekh sakte hain.</li>
          <li><b>Email (SMTP)</b> – Gmail aur app password; <b>Test</b> se check.</li>
          <li><b>Sign-in rules</b>, users, businesses, system info.</li>
          <li><b>System → Speed</b>: har page / data kitni der mein khulta hai (aam samay aur sabse dheeme 5%), dheemi database queries, disk mein kitni jagah bachi, memory aur CPU. 2 second se dheemi request aur 0.5 second se dheemi query server log mein likhi jaati hai. Site dheemi ho, errors badhein ya disk 90% bhar jaaye to admin ko email aata hai (6 ghante mein ek baar). Product photos ki chhoti copies (phone ki screen ke hisaab se) apne aap banti hain; asli photo kabhi nahi badalti aur zoom par wahi khulti hai.</li>
        </ul>`)}`
  },
  {
    title: 'Server par update / publish karna',
    html: () => `
      <ol>
        <li>Server (103.14.120.208) par project folder mein naya code laiye: <code>git pull</code> (branch <code>claude/sleepy-cray-ht1ie1</code>) ya ZIP download karke unzip.</li>
        <li><b>install-server.bat</b> par right-click → <b>Run as administrator</b>.</li>
        <li>Yeh apne aap: files copy, <code>npm ci</code>, database update (naye tables – orders, analytics, item fields – khud ban jaate hain), app restart, IIS aur SSL check.</li>
        <li>Purana data aur settings (<code>C:\\SeetaramHisab\\config.env</code>) waise hi rehte hain.</li>
        <li>Browser mein site kholiye. Android app ko update ki zaroorat nahi – woh website hi kholta hai.</li>
      </ol>
      <div class="box warn">Gmail app password aur database password kabhi git mein ya chat mein na daalein. Agar pehle share hua tha to naya bana lijiye aur <code>install-server.bat -Reconfigure</code> chalaiye.</div>
      <h3>Dikkat ho to</h3>
      <table><tr><th>Problem</th><th>Kya karein</th></tr>
        <tr><td>Email / OTP nahi aata</td><td>Admin → Email (SMTP) → Test. Spam folder dekhein. Gmail app password sahi ho.</td></tr>
        <tr><td>Excel import mein "No column…"</td><td>Pehli row mein column ke naam hon. Template download karke dekhein.</td></tr>
        <tr><td>Photo match nahi hui</td><td>File ka naam item code jaisa ho (IND-000001.jpg) ya Excel ke image column jaisa.</td></tr>
        <tr><td>Product link "not available"</td><td>Item Active ho, "Published on website" chalu ho, aur shop open ho.</td></tr>
        <tr><td>WhatsApp mein photo nahi gayi</td><td>Android app ya mobile Chrome se share karein; computer par photo download ho kar WhatsApp Web khulta hai.</td></tr>
        <tr><td>502 error</td><td>Server par <code>schtasks /Run /TN SeetaramHisab</code>, log: <code>C:\\SeetaramHisab\\data\\logs\\server.log</code>.</td></tr></table>`
  }
];
