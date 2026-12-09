/* Text of the user guide (Hinglish). Each section gets img(name, caption) to place a screenshot taken by build-guide.js. */
const two = (img, name, cap, text) => `<div class="two"><div class="text">${text}</div>${img(name, cap)}</div>`;

exports.SECTIONS = [
  {
    title: 'Shuruaat: register aur login',
    html: (img) => two(img, 'register', 'Login / register screen', `
      <h3>Pehli baar (register)</h3>
      <ol>
        <li>Browser mein <b>seetaramhisab.panditbazar.com</b> kholiye, ya Android app kholiye.</li>
        <li><b>Create account</b> par apna naam, business ka naam aur email daaliye.</li>
        <li>Email par aaya <b>6 ankon ka code</b> daaliye. Bas — account ban gaya.</li>
        <li>Sabse pehle register karne wala <b>Admin</b> banta hai (logo, naam, theme, email settings).</li>
      </ol>
      <h3>Login ke tareeke</h3>
      <ul>
        <li><b>Email code (OTP)</b> – hamesha chalta hai.</li>
        <li><b>PIN</b> – More → Sign-in &amp; security → PIN set karein.</li>
        <li><b>Fingerprint</b> – Android app mein More → Sign-in &amp; security → Fingerprint on this phone → Turn on.</li>
      </ul>
      <div class="box">Android app: More → <b>Android app</b> se APK download karke install karein. App aur website mein data ek hi hai.</div>`)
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
          <li>Items list mein upar <b>Active / Inactive / Published / Private / No photo / All</b> se filter karein.</li>
          <li>Kai items ek saath: <b>☑ Select</b> → 🌐 (Publish) ya 🔒 (Private).</li>
          <li>Website ka home page kaunsi shop dikhaye: Admin → <b>Website home page</b>.</li>
        </ul>
        <div class="box">Item bill mein use ho chuka ho to delete karte waqt poochha jaata hai. Behtar hai <b>Inactive</b> kar dein.</div>`)}
      ${two(img, 'items-select', 'Ek saath kai items select', `
        <h3>Ek saath kai items</h3>
        <ol>
          <li>Items par upar <b>☑ (Select)</b> dabaiye.</li>
          <li>Items par tap karke chuniye, ya <b>All</b>.</li>
          <li>Upar ki patti: <b>🔗 link</b>, <b>👁 Activate</b>, <b>🚫 Deactivate</b>, <b>🗑 Delete</b>.</li>
        </ol>`)}`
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
          <li>Aapki website (<b>seetaramhisab.panditbazar.com</b>) kholte hi <b>online shop</b> dikhti hai – saare published items, photo, price ke saath.</li>
          <li>Upar <b>search</b>, category, "In stock" aur sort (naye / sasta / mehenga).</li>
          <li>Upar right mein <b>Login</b> – aap (owner/staff) yahin se login karte hain, customer apne orders dekhta hai.</li>
          <li>Android app pehle ki tarah seedha login / dashboard kholta hai.</li>
        </ul>`)}
      ${two(img, 'product', 'Product link: puri photo, bina scroll', `
        <h3>Product link</h3>
        <ul>
          <li>WhatsApp wala link kholne par customer <b>aapki shop par</b> aata hai aur wahi product saamne <b>bada khulta hai</b>.</li>
          <li>1–2 photo hon to <b>dono poori</b> ek saath dikhti hain – na swipe, na scroll. Photo dabane par full-screen zoom.</li>
          <li>Price, details, <b>Add to cart</b> / <b>Buy now</b>, WhatsApp, share. Neeche "You may also like".</li>
          <li>Peeche (←) dabane par poori shop. Computer par ← → tir se agla / pichhla product.</li>
        </ul>`)}
      ${two(img, 'more-products', 'Kai products select karke ek saath order', `
        <h3>Kai products ek saath</h3>
        <ul>
          <li>Har product ki photo par <b>gol (+) button</b> dabakar <b>kai products select</b> karein.</li>
          <li>Neeche nili patti: <b>Add</b> (cart mein) ya <b>Buy all</b> (seedha cart).</li>
        </ul>`)}
      <div class="pics">${img('cart-login', '2. Naya customer: naam, mobile, email – bas')}${img('checkout', '3. Address → Place order')}</div>
      <ol>
        <li>Cart mein quantity badal sakte hain.</li>
        <li><b>Bina account order nahi hota.</b> Naya customer sirf <b>naam, mobile aur email</b> bharta hai → <b>Continue</b>. <b>Koi OTP / code nahi.</b></li>
        <li>Purana customer <b>"I have an account"</b> → email + <b>PIN</b> (ya email par code).</li>
        <li>Address bhar kar <b>Place order</b>. Order <b>"Waiting for confirmation"</b> mein jaata hai – <b>abhi invoice nahi banta</b>.</li>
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
          <li><b>Reject / cancel order</b>: stock wapas, customer ko email.</li>
        </ul>`)}
      ${two(img, 'invoice-pdf', 'Invoice PDF – CGST / SGST aur delivery ke saath', `
        <p>Invoice mein aapka logo, business details, customer ka naam-address, items, <b>CGST + SGST</b> (ya IGST), <b>Delivery charges</b>, total aur total shabdon mein aata hai.</p>
        <p>Yeh bill <b>Bills</b> mein bhi dikhta hai aur customer ke <b>Khata</b> mein baaki raqam judti hai.</p>
        <div class="box">Normal bill (Bills → +) mein bhi ab "Show tax as" (Tax / CGST + SGST / IGST) aur <b>Delivery charge</b> hai.</div>`)}`
  },
  {
    title: 'Customer ka "My orders"',
    html: (img) => `
      <div class="pics">${img('customer-waiting', 'Invoice se pehle: waiting for confirmation')}${img('customer-home', 'Publish ke baad: invoice, download, pay')}</div>
      <ul>
        <li>Invoice publish hone tak customer ko <b>"Waiting for confirmation"</b> aur items ka total dikhta hai – invoice nahi.</li>
        <li>Publish ke baad: GST, delivery ke saath poora hisaab, <b>Invoice</b> (dekhna), <b>Download</b>, <b>Pay</b> (UPI) aur order ki steps (Placed → Invoice → Shipped → Delivered).</li>
        <li>Customer app ya website par <b>email + PIN</b> se login karke apne orders dekh sakta hai.</li>
      </ul>`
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
        <li>Business ka phone / WhatsApp / address bhi shop par dikhta hai.</li>
        <li><b>Save</b>.</li>
      </ol>`)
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
        <ul>
          <li><b>Logo aur naam</b> – naya logo daalte hi icon aur favicon apne aap.</li>
          <li><b>Theme</b> – rang.</li>
          <li><b>Email (SMTP)</b> – Gmail aur app password; <b>Test</b> se check.</li>
          <li><b>Sign-in rules</b>, users, businesses, system info.</li>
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
