/* The compact home hero: one unit – a short headline and ONE button ("Explore collection") over an art-directed banner
   (separate phone and computer crops, AVIF / WebP), with a scrim so the words stay readable in every look.
   ~160 px tall on phones so the first tiles show above the fold. One button only: "Sell with us" lives once, as a quiet link in the header (and a tile / the footer).
   Admin → Home tiles & deals → Home banner can switch it to an offer banner (own pictures, words, button, dates). */
import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, BadgeCheck, ShieldCheck, Truck, Users, UserPlus, Heart, Package, BellRing, X } from 'lucide-react';
import { t as tx, getLang } from './i18n';

const DEF = { kicker: 'Every note and coin holds a memory.', title: 'Own a piece of history', text: 'Rare banknotes, historic coins and collectibles from trusted sellers.', cta: 'Explore collection' };

const pickLang = (o) => { const l = getLang(); return (o && (o[l] || o.en)) || ''; };

export function CompactHero({ hero, market, seller, signup = false }) {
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
          {signup && signupStyle() === 'hero' && <Link to="/login?signup=1" className="btn hero2-signup"><UserPlus size={17} aria-hidden="true" />{tx('Sign up free')}</Link>}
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

/* Sign-up style (preview switch while choosing): bar | header | card | sticky | hero | tab | sheet | chip */
export const signupStyle = () => { try { return localStorage.getItem('sh_su_style') || 'bar'; } catch (e) { return 'bar'; } };

/** For visitors who are not signed in: a clear way to create an account straight from the home page (web and app).
   It opens the sign-up form directly. */
export function SignupBar() {
  const v = signupStyle();
  const [hide, setHide] = React.useState(false);
  const [sheet, setSheet] = React.useState(false);
  React.useEffect(() => {
    if (v !== 'sheet') return undefined;
    let seen = false; try { seen = localStorage.getItem('sh_su_seen') === '1'; } catch (e) { /* private mode */ }
    if (seen) return undefined;
    const id = setTimeout(() => setSheet(true), 2500);
    return () => clearTimeout(id);
  }, [v]);
  const closeSheet = () => { setSheet(false); try { localStorage.setItem('sh_su_seen', '1'); } catch (e) { /* private mode */ } };
  if (v === 'sheet') {
    if (!sheet) return null;
    return (
      <div className="su-sheet-back" onMouseDown={(e) => { if (e.target === e.currentTarget) closeSheet(); }}>
        <div className="su-sheet" role="dialog" aria-modal="true" aria-labelledby="su-sheet-h">
          <button type="button" className="signup-x su-sheet-x" aria-label={tx('Close')} onClick={closeSheet}><X size={18} /></button>
          <img src="/img/numis-coin-logo-280.webp" alt="" width="64" height="64" />
          <h2 id="su-sheet-h">{tx('Welcome to 369NUMIS')}</h2>
          <p>{tx('Create a free account to save your wishlist, track your orders and get price-drop alerts.')}</p>
          <Link to="/login?signup=1" className="btn signup-go block" onClick={closeSheet}>{tx('Sign up free')}</Link>
          <button type="button" className="btn ghost block" onClick={closeSheet}>{tx('Maybe later')}</button>
        </div>
      </div>
    );
  }
  if (v === 'chip') {
    if (hide) return null;
    return <Link to="/login?signup=1" className="su-chip"><UserPlus size={17} aria-hidden="true" />{tx('Sign up free')}</Link>;
  }
  if (v === 'header' || v === 'hero' || v === 'tab' || hide) return null;
  if (v === 'card') {
    return (
      <section className="signup-card" aria-label={tx('Create a free account')}>
        <img src="/img/numis-coin-logo-280.webp" alt="" width="56" height="56" />
        <h2>{tx('Join 369NUMIS. It\'s free')}</h2>
        <ul>
          <li><Heart size={15} aria-hidden="true" />{tx('Save a wishlist')}</li>
          <li><Package size={15} aria-hidden="true" />{tx('Track orders')}</li>
          <li><BellRing size={15} aria-hidden="true" />{tx('Price-drop alerts')}</li>
        </ul>
        <div className="signup-card-btns">
          <Link to="/login?signup=1" className="btn signup-go">{tx('Sign up free')}</Link>
          <Link to="/login" className="btn ghost">{tx('Login')}</Link>
        </div>
      </section>
    );
  }
  if (v === 'sticky') {
    return (
      <div className="signup-sticky" role="region" aria-label={tx('Create a free account')}>
        <UserPlus size={18} aria-hidden="true" />
        <span>{tx('New here? Create a free account')}</span>
        <Link to="/login?signup=1" className="btn signup-go">{tx('Sign up')}</Link>
        <button type="button" className="signup-x" aria-label={tx('Close')} onClick={() => setHide(true)}><X size={18} /></button>
      </div>
    );
  }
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
