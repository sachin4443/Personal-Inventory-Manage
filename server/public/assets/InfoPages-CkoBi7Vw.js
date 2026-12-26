import{G as N,u as g,g as x,j as e,a8 as w,a as v,bw as p,r as y,c3 as T,bj as A,bl as k,az as L,l as S,o as R,I as b,B as P,a4 as F,R as z,cm as D,Z as E,aK as M,aX as q,ay as U,p as B}from"./index-DIoLAWPY.js";import{P as j}from"./placeholders-BYGheU9w.js";import{C as W}from"./circle-check-CwO38HR-.js";import{S as G}from"./send-BHzf0q9g.js";const f={corner:`# Collector's Corner
Short guides for new and experienced collectors. They are general information, not a valuation or a certificate.

# Reading a banknote
- **Governor's signature** – every Indian note carries the signature of the RBI Governor of its time. The same note with a different signature is a different variety.
- **Serial number** – a prefix (numbers and letters) and a running number. Collectors look for special numbers (see Fancy numbers below).
- **Inset letter** – some notes have a letter (A, B, C, E, L, R…) in the number panel; it shows the press series.
- **Star notes** – notes with a ★ in the number panel are replacement notes, printed in place of faulty ones. They are made in smaller numbers.
- **Year** – newer Indian notes print the year on the back; older ones are dated by the governor and design.

# Grades, from best to worn
- **UNC** (uncirculated) – as issued: sharp corners, no folds, original crispness.
- **aUNC** (almost UNC) – a light handling mark or a corner touch, no real fold.
- **XF / EF** (extremely fine) – one or two light folds, still crisp and bright.
- **VF** (very fine) – a few folds, some softness, clean.
- **F** (fine) – clearly used, several folds, design all visible.
- **VG / G** – heavy wear; collected mainly for rare dates or varieties.
- A pinhole, tear, stain, tape or writing lowers the grade. Ask the seller for close-up photos when in doubt.

# Fancy numbers
- **786** – the number 786 anywhere in the serial, popular as a lucky number.
- **Solid** – all digits the same, like 777777.
- **Ladder** – digits in order, like 123456 or 654321.
- **Radar** – the same read from both ends, like 123321.
- **Repeater** – a block repeated, like 123123.
- **Low number** – 000001 to 000100.
- **Round** – ends in many zeros, like 500000.
- Open the **Fancy numbers** collection on the home page to see notes with special serial numbers.

# Coins: what to look at
- **Metal** – silver, copper, nickel, aluminium and others; old silver coins are often weighed to check them.
- **Mint mark** – a small mark (for example a dot, diamond or letter) shows where the coin was struck.
- **Year and variety** – some years and die varieties were struck in small numbers.
- **Never clean a coin.** Cleaning removes the original surface (patina) and lowers its value.

# Caring for your collection
- Hold notes and coins by the edges, with clean dry hands.
- Keep notes flat in acid-free sleeves or albums; do not use rubber bands, clips or tape.
- Keep coins in holders or flips meant for coins.
- Store away from damp, heat and direct sunlight.

# Buying wisely
- Look at both sides – every product here can show the front and the back.
- Compare grade and price, and ask the seller on WhatsApp if anything is unclear.
- Keep your invoice; it is your record of the purchase.`,help:`# How to buy
- Open a product and tap **Buy now**, or tap the cart button on any product to add it. Add as many as you like.
- Open the cart and tap **Checkout**. Enter your name, mobile and address. Your account is made with your email.
- The shop checks your order and sends the invoice with delivery charge. You see it in **My account → Orders**.
- Pay by UPI after you get the invoice. Then the shop sends your order.

# Payment
- You pay only after the shop confirms the order and sends the invoice.
- Pay by UPI from the invoice page, or as the shop tells you on WhatsApp / phone.

# Delivery
- Items are packed with care and sent by post / courier. The delivery charge is shown on the invoice.
- You can see the order status (Confirmed, Shipped, Delivered) in My account.

# My account
- Sign in with your email and PIN (or the code sent to your email).
- See your orders and invoices, download invoices, and change your address in **My account**.

# Need help?
- Message the shop on WhatsApp from any product page, or call the number on the shop page.`,terms:`# Terms & Conditions
By using this website and placing an order you agree to these terms.

# Products
- Notes and coins are collectibles. Photos show the actual piece or a piece of the same kind; small differences in colour can happen.
- Grades (like UNC, XF, VF) are the seller's honest opinion.

# Orders and prices
- An order is a request. It is final only when the shop confirms it and sends the invoice.
- The shop may cancel an order if the item is not available, the price is wrong, or payment is not received. Any money paid is returned.
- Prices are in Indian Rupees. Offers are valid only for the time shown.

# Payment
- Pay only to the UPI ID / account shown on the invoice.

# Delivery
- Delivery time depends on the courier and your location. The shop is not responsible for delays by the courier.
- Please check the parcel when you receive it and tell the shop within 48 hours if something is wrong.

# Returns
- Collectibles are returned only if the item is different from the one ordered or damaged in transit. Send an unboxing video within 48 hours.

# Partners
- Products are sold by partner shops. Each partner sends its own invoice and is responsible for its products.

# Privacy
- We keep your name, email, mobile and address only to deliver your orders. We do not sell your data.

# Contact
- For any question, message the shop on WhatsApp or email us.`};function C({text:s}){const t=String(s||"").replace(/\r/g,"").split(/\n{2,}|\n(?=# )/),a=l=>l.split(/(\*\*[^*]+\*\*)/g).map((d,i)=>/^\*\*.+\*\*$/.test(d)?e.jsx("b",{children:d.slice(2,-2)},i):d);return e.jsx("div",{className:"rich",children:t.map((l,d)=>{const i=l.split(`
`).filter(n=>n.trim()),r=[];let c=[];const o=()=>{c.length&&(r.push(e.jsx("ul",{children:c.map((n,h)=>e.jsx("li",{children:a(n)},h))},"u"+r.length)),c=[])};for(const n of i)if(/^#\s/.test(n)){o();{const h=n.replace(/^#\s+/,"");r.push(e.jsx("h2",{id:D(h),children:a(h)},"h"+r.length))}}else/^[-•]\s/.test(n)?c.push(n.replace(/^[-•]\s+/,"")):(o(),r.push(e.jsx("p",{children:a(n)},"p"+r.length)));return o(),e.jsx(E.Fragment,{children:r},d)})})}function V({kind:s}){var r,c;const{settings:t}=N(),a=g(()=>s==="contact"?Promise.resolve({}):x("/pages/"+s),[s]),l=s==="help"?"Help":s==="contact"?"Contact us":s==="corner"?"Collector's Corner":"Terms & Conditions",d=((r=t==null?void 0:t.branding)==null?void 0:r.appName)||"";y.useEffect(()=>{document.title=`${l} – ${d}`,window.location.hash||window.scrollTo(0,0)},[l,d]);const i=!!(a.data||a.error);return y.useEffect(()=>{const o=decodeURIComponent((window.location.hash||"").slice(1));!o||!i||requestAnimationFrame(()=>{const n=document.getElementById(o);n&&(n.scrollIntoView({block:"start"}),n.setAttribute("tabindex","-1"),n.focus({preventScroll:!0}))})},[i,s]),e.jsxs("div",{className:"info-page",children:[e.jsx(T,{title:l}),e.jsxs("div",{className:"info-tabs",children:[e.jsxs(p,{to:"/help",replace:!0,className:s==="help"?"on":"",children:[e.jsx(A,{size:16}),"Help"]}),e.jsxs(p,{to:"/contact",replace:!0,className:s==="contact"?"on":"",children:[e.jsx(k,{size:16}),"Contact us"]}),e.jsxs(p,{to:"/corner",replace:!0,className:s==="corner"?"on":"",children:[e.jsx(L,{size:16}),"Collector's Corner"]}),e.jsxs(p,{to:"/terms",replace:!0,className:s==="terms"?"on":"",children:[e.jsx(w,{size:16}),"Terms"]})]}),s==="contact"?e.jsx(H,{}):e.jsxs("main",{className:"info-body card pad",children:[!a.data&&!a.error?e.jsx(v,{}):e.jsx(C,{text:a.data&&a.data.text||f[s]}),s==="terms"&&e.jsxs("div",{className:"small mt2",children:["Want your account or store deleted? ",e.jsx(p,{to:"/delete-account",children:"Ask here"}),"."]}),((c=a.data)==null?void 0:c.updatedAt)&&e.jsxs("div",{className:"tiny t-muted mt2",children:["Last updated ",new Date(a.data.updatedAt).toLocaleDateString("en-IN",{day:"numeric",month:"short",year:"numeric"})]})]}),e.jsx("div",{className:"center mt mb",children:e.jsx(p,{className:"btn secondary",to:"/",children:"Back to shop"})})]})}function H(){var u;const s=g(()=>x("/shop").then(m=>m&&m.slug?x("/shop/"+m.slug):{}).catch(()=>({})),[]),t=((u=s.data)==null?void 0:u.shop)||{},[a,l]=y.useState({name:"",email:"",phone:"",subject:"",message:"",website:""}),[d,i]=y.useState(!1),[r,c]=S(),o=m=>I=>l({...a,[m]:I.target.value}),n=m=>{m.preventDefault(),c(async()=>{await B("/contact",a),i(!0)})},h=t.whatsapp?String(t.whatsapp).replace(/[^\d]/g,""):"";return e.jsxs("main",{className:"info-body contact-wrap",children:[e.jsxs("section",{className:"card pad contact-ways",children:[e.jsx("h2",{children:"Talk to us"}),e.jsx("p",{className:"t-muted small",children:"Questions about a coin or note, an order, delivery, or selling with us – we are happy to help."}),h&&e.jsxs("a",{className:"contact-way",href:`https://wa.me/${h}?text=${encodeURIComponent("Namaste, I have a question.")}`,target:"_blank",rel:"noreferrer",children:[e.jsx(M,{size:20}),e.jsxs("span",{children:[e.jsx("b",{children:"WhatsApp"}),e.jsx("small",{children:"Fastest reply"})]})]}),t.phone&&e.jsxs("a",{className:"contact-way",href:`tel:${t.phone}`,children:[e.jsx(q,{size:20}),e.jsxs("span",{children:[e.jsx("b",{children:t.phone}),e.jsx("small",{children:"Call us"})]})]}),t.email&&e.jsxs("a",{className:"contact-way",href:`mailto:${t.email}`,children:[e.jsx(k,{size:20}),e.jsxs("span",{children:[e.jsx("b",{children:t.email}),e.jsx("small",{children:"Email"})]})]}),t.address&&e.jsxs("div",{className:"contact-way",children:[e.jsx(U,{size:20}),e.jsxs("span",{children:[e.jsx("b",{children:"Address"}),e.jsx("small",{children:t.address})]})]}),!h&&!t.phone&&!t.email&&!s.loading&&e.jsx("p",{className:"small t-muted",children:"Send us a message with the form."}),e.jsxs("p",{className:"small t-muted mt",children:["Answers to common questions are on the ",e.jsx(p,{to:"/help",children:"Help"})," page."]})]}),e.jsx("section",{className:"card pad",children:d?e.jsxs("div",{className:"center contact-sent",children:[e.jsx(W,{size:40}),e.jsx("h2",{children:"Message sent"}),e.jsxs("p",{className:"t-muted",children:["Thank you. We will reply to ",e.jsx("b",{children:a.email})," soon."]}),e.jsx("button",{type:"button",className:"btn secondary mt",onClick:()=>{i(!1),l({...a,subject:"",message:""})},children:"Send another message"})]}):e.jsxs("form",{onSubmit:n,noValidate:!0,children:[e.jsx("h2",{children:"Send a message"}),e.jsx(b,{label:"Your name",value:a.name,onChange:o("name"),autoComplete:"name",required:!0,maxLength:80,placeholder:j.name()}),e.jsx(b,{label:"Email",type:"email",value:a.email,onChange:o("email"),autoComplete:"email",required:!0,maxLength:120,placeholder:j.email()}),e.jsx(b,{label:"Mobile (optional)",type:"tel",value:a.phone,onChange:o("phone"),autoComplete:"tel",maxLength:20,placeholder:j.phone()}),e.jsx(b,{label:"Subject",value:a.subject,onChange:o("subject"),required:!0,maxLength:120}),e.jsx(b,{as:"textarea",rows:5,label:"Message",value:a.message,onChange:o("message"),required:!0,maxLength:3e3}),e.jsx("input",{className:"hp-field",tabIndex:-1,autoComplete:"off","aria-hidden":"true",value:a.website,onChange:o("website"),name:"website"}),e.jsxs(P,{type:"submit",busy:r,className:"block",children:[e.jsx(G,{size:16}),"Send message"]})]})})]})}function _(){var u;const[s,t]=y.useState("help"),[a,l]=y.useState({help:null,terms:null,consent:null,corner:null}),[d,i]=S(),r=g(()=>x("/pages/help"),[]),c=g(()=>x("/pages/terms"),[]),o=g(()=>x("/pages/consent"),[]),n=g(()=>x("/pages/corner"),[]),h={...f,consent:((u=o.data)==null?void 0:u.defaultText)||""};return y.useEffect(()=>{r.data&&c.data&&o.data&&n.data&&a.help===null&&l({help:r.data.text||f.help,terms:c.data.text||f.terms,consent:o.data.text||o.data.defaultText,corner:n.data.text||f.corner})},[r.data,c.data,o.data,n.data]),a.help===null?e.jsx(v,{}):e.jsxs("div",{children:[e.jsx(R,{value:s,onChange:t,options:[{value:"help",label:"Help"},{value:"terms",label:"T&C"},{value:"corner",label:"Collector's Corner"},{value:"consent",label:"Partner consent"}]}),s==="consent"&&e.jsxs("p",{className:"small t-muted",children:["New partners must tick “I agree” under this letter when they register. The signed copy is kept with their request (Admin → Partner requests). ",e.jsx("b",{children:"{name}"}),", ",e.jsx("b",{children:"{business}"}),", ",e.jsx("b",{children:"{date}"})," and ",e.jsx("b",{children:"{site}"})," are filled in automatically."]}),e.jsx(b,{as:"textarea",rows:14,className:"mono-area mt",label:s==="help"?"Help page":s==="terms"?"Terms & Conditions page":s==="corner"?"Collector's Corner page":"Partner consent letter",value:a[s],onChange:m=>l({...a,[s]:m.target.value}),hint:'"# " at the start = heading, "- " = point, **word** = bold, empty line = new paragraph.'}),s==="consent"&&e.jsxs("div",{className:"consent mb",children:[e.jsxs("div",{className:"consent-head",children:[e.jsx(w,{size:15}),"Preview"]}),e.jsx("div",{className:"consent-body",children:e.jsx(C,{text:a.consent.replace(/\{name\}/g,"Ravi Kumar").replace(/\{business\}/g,"Ravi Coins").replace(/\{site\}/g,"369numis").replace(/\{date\}/g,new Date().toLocaleDateString("en-IN",{day:"numeric",month:"long",year:"numeric"}))})})]}),e.jsxs("div",{className:"flex gap wrap",children:[e.jsx(P,{busy:d,onClick:()=>i(()=>F("/admin/pages",a),"Pages saved"),children:"Save pages"}),s!=="consent"&&e.jsx("a",{className:"btn secondary",href:"/"+s,target:"_blank",rel:"noreferrer",children:"Open page"}),e.jsxs("button",{type:"button",className:"btn ghost",onClick:()=>l({...a,[s]:h[s]}),children:[e.jsx(z,{size:16}),"Default text"]})]})]})}function X({name:s,business:t,checked:a,onChange:l,dark:d}){var u;const{settings:i}=N(),r=g(()=>x("/pages/consent"),[]),c=((u=i==null?void 0:i.branding)==null?void 0:u.appName)||"369numis",o=r.data&&(r.data.text||r.data.defaultText)||"",n=new Date().toLocaleDateString("en-IN",{day:"numeric",month:"long",year:"numeric"}),h=o.replace(/\{name\}/g,s||"(your name)").replace(/\{business\}/g,t||"(your business)").replace(/\{site\}/g,c).replace(/\{date\}/g,n);return e.jsxs("div",{className:"consent"+(d?" dark":""),children:[e.jsxs("div",{className:"consent-head",children:[e.jsx(w,{size:15}),"Partner consent letter ",e.jsx("small",{children:"please read"})]}),e.jsx("div",{className:"consent-body",tabIndex:0,children:r.data?e.jsx(C,{text:h}):e.jsx(v,{})}),e.jsxs("label",{className:"consent-ok",children:[e.jsx("input",{type:"checkbox",checked:!!a,onChange:m=>l(m.target.checked)}),e.jsxs("span",{children:["I have read this consent letter and the ",e.jsx(p,{to:"/terms",target:"_blank",children:"Terms & Conditions"}),", and I agree."]})]})]})}export{X as ConsentLetter,f as DEFAULT_PAGES,V as InfoPage,_ as PagesAdmin,C as RichText};
