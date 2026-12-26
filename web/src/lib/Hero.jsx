/* The compact home hero: one unit – a short headline and ONE button ("Explore collection") over an art-directed banner
   (separate phone and computer crops, AVIF / WebP), with a scrim so the words stay readable in every look.
   ~160 px tall on phones so the first tiles show above the fold. One button only: "Sell with us" lives once, as a quiet link in the header (and a tile / the footer).
   Admin → Home tiles & deals → Home banner can switch it to an offer banner (own pictures, words, button, dates). */
import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, BadgeCheck, ShieldCheck, Truck, Users, UserPlus } from 'lucide-react';
import { t as tx, getLang } from './i18n';

const DEF = { kicker: 'Every note and coin holds a memory.', title: 'Own a piece of history', text: 'Rare banknotes, historic coins and collectibles from trusted sellers.', cta: 'Explore collection' };

const pickLang = (o) => { const l = getLang(); return (o && (o[l] || o.en)) || ''; };

export function CompactHero({ hero, market, seller }) {
  const h = hero || {};
  const kicker = h.promo ? pickLang(h.kicker) : (pickLang(h.kicker) || tx(DEF.kicker));
  const title = pickLang(h.title) || tx(DEF.title);
  const text = pickLang(h.text) || tx(DEF.text);
  const cta = pickLang(h.cta) || tx(DEF.cta);
  const link = h.link || '/?view=all';
  const ext = /^https:/.test(link);
  const pos = `${h.posX ?? 50}% ${h.posY ?? 55}%`;
  const Btn = ext ? 'a' : Link;
  const btnProps = ext ? { href: link, target: '_blank', rel: 'noreferrer' } : { to: link };
  return (
    <section className={'hero2' + (h.promo ? ' promo' : '')} aria-label={h.promo ? tx('Offer') : tx('Welcome')}>
      <picture className="hero2-pic" aria-hidden="true">
        {h.promo ? (
          <>
            <source media="(max-width: 760px)" srcSet={`/api/tile-art/${h.imageMobile}?w=480 480w, /api/tile-art/${h.imageMobile}?w=720 720w`} sizes="100vw" />
            <source srcSet={`/api/tile-art/${h.image}?w=720 720w, /api/tile-art/${h.image}?w=1080 1080w, /api/tile-art/${h.image}?w=1600 1600w`} sizes="(max-width: 1280px) 64vw, 820px" />
            <img src={`/api/tile-art/${h.image}?w=1080`} alt="" width="1080" height="320" fetchPriority="high" decoding="async" style={{ objectPosition: pos }} />
          </>
        ) : (
          <>
            <source type="image/avif" media="(max-width: 760px)" srcSet="/img/hero/m-480.avif 480w, /img/hero/m-756.avif 756w" sizes="100vw" />
            <source type="image/webp" media="(max-width: 760px)" srcSet="/img/hero/m-480.webp 480w, /img/hero/m-756.webp 756w" sizes="100vw" />
            <source type="image/avif" srcSet="/img/hero/d-756.avif 756w" sizes="(max-width: 1280px) 64vw, 820px" />
            <img src="/img/hero/d-756.webp" alt="" width="756" height="214" fetchPriority="high" decoding="async" />
          </>
        )}
      </picture>
      <div className="hero2-in">
        {kicker && <p className="hero2-kicker">{kicker}</p>}
        <h1>{title}</h1>
        {text && <p className="hero2-text">{text}</p>}
        <div className="hero2-act">
          <Btn className="btn hero2-cta" {...btnProps}>{cta}<ArrowRight size={17} aria-hidden="true" /></Btn>
        </div>
      </div>
    </section>
  );
}

/** The trust facts as one slim line (scrolls sideways on narrow phones, with an edge fade). */
export function TrustStrip({ many }) {
  return (
    <section className="trust-strip" aria-label={tx('Why buy here')}>
      <ul>
        <li><ShieldCheck size={15} aria-hidden="true" />{tx('Pay after invoice')}</li>
        {many && <li><BadgeCheck size={15} aria-hidden="true" />{tx('Approved sellers')}</li>}
        <li><Truck size={15} aria-hidden="true" />{tx('Packed with care')}</li>
        <li><Users size={15} aria-hidden="true" />{tx('Collector community')}</li>
      </ul>
    </section>
  );
}

/** Fallback for home styles without the top banner: a slim "create a free account" bar for visitors who are not signed in.
   (With the banner, sign-up is the banner's "Sign up free" button, and the gold Sign up tab in the phone bottom menu.) */
export function SignupBar() {
  return (
    <section className="signup-bar" aria-label={tx('Create a free account')}>
      <span className="signup-ic" aria-hidden="true"><UserPlus size={19} /></span>
      <div className="signup-txt">
        <b>{tx('New here? Create a free account')}</b>
        <small>{tx('Save your wishlist, track your orders and get price-drop alerts.')}</small>
      </div>
      <Link to="/login?signup=1" className="btn signup-go">{tx('Sign up')}</Link>
    </section>
  );
}
