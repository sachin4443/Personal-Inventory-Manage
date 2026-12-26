/* Collector pages.
   Signed in (/collector/collection, /collector/watches, /collector/offers): My Collection (private, optional share link),
     saved searches & wantlist with alerts, offers made; badges, milestones and loyalty tier from real activity.
   Public: /series/:by/:value (a series: pieces in the shops, the reference list, what you own / miss), /glossary,
     /c/:token (a collection its owner shared: no prices). Seller: /bids (offers received, product questions). */
import React, { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Gem, Bell, BellOff, HandCoins, Trash2, Plus, Share2, Copy, BadgeCheck, Award, Trophy, Layers, Search, Package, Check, X, MessageCircleQuestion, EyeOff, BookOpen } from 'lucide-react';
import { get, post, put, del } from '../api';
import { useApp } from '../store';
import { useLoad, useAction, Btn, Spinner, Switch, Seg, Empty, useToast, useConfirm } from '../ui';
import { PlainTop } from '../components';
import { t as tx } from '../lib/i18n';
import { photoUrl, money } from './Shop';

const day = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const low = (x) => String(x || '').trim().toLowerCase();
const copyLink = async (path) => { try { await navigator.clipboard.writeText(location.origin + path); return true; } catch { return false; } };

const TABS = [['collection', 'My Collection', Gem], ['watches', 'Saved searches & wantlist', Bell], ['offers', 'My offers', HandCoins]];

export function CollectorPage() {
  const { tab = 'collection' } = useParams();
  const st = useLoad(() => get('/collector/me'), []);
  useEffect(() => { document.title = tx(TABS.find((x) => x[0] === tab)?.[1] || 'My Collection'); }, [tab]);
  return (
    <div className="info-page cl-page">
      <PlainTop title={tx('Collector')} back="/account" />
      <nav className="info-tabs" aria-label={tx('Collector')}>
        {TABS.map(([k, l, I]) => <Link key={k} to={`/collector/${k}`} replace className={tab === k ? 'on' : ''} aria-current={tab === k ? 'page' : undefined}><I size={16} aria-hidden="true" />{tx(l)}</Link>)}
      </nav>
      <main className="cl-main">
        {st.data && <StatusCard s={st.data} />}
        {tab === 'watches' ? <WatchesTab /> : tab === 'offers' ? <OffersTab /> : <CollectionTab onChange={st.reload} />}
      </main>
    </div>
  );
}

/** Loyalty tier, verified-collector badge and milestones: real activity only. */
function StatusCard({ s }) {
  const done = s.milestones.filter((m) => m.done).length;
  return (
    <section className="card pad cl-status" aria-label={tx('Your collector status')}>
      <div className="cl-status-top">
        <span className={'cl-tier ' + s.tier}><Award size={18} aria-hidden="true" />{tx(s.tierName)}</span>
        {s.verified && <span className="cl-ver"><BadgeCheck size={16} aria-hidden="true" />{tx('Verified collector')}</span>}
        {s.earlyAccess && <span className="cl-early">{tx('Early access to new pieces')}</span>}
      </div>
      {s.next && <p className="small t-muted">{tx('{name}: {orders} more delivered orders or {spend} more spend.', { name: tx(s.next.name), orders: s.next.orders, spend: money(s.next.spend) })}</p>}
      <details className="cl-miles">
        <summary><Trophy size={16} aria-hidden="true" />{tx('Milestones')} · {done}/{s.milestones.length}</summary>
        <ul>{s.milestones.map((m) => <li key={m.key} className={m.done ? 'on' : ''}>{m.done ? <Check size={14} aria-hidden="true" /> : <span className="dot" aria-hidden="true" />}{tx(m.label)}<span className="sr-only">{m.done ? tx('done') : tx('not yet')}</span></li>)}</ul>
      </details>
    </section>
  );
}

const BLANK = { name: '', status: 'owned', itemType: '', country: '', denomination: '', yearSeries: '', governor: '', ruler: '', catalogRef: '', grade: '', paid: '', estValue: '', note: '' };

function CollectionTab({ onChange }) {
  const d = useLoad(() => get('/collector/collection'), []);
  const toast = useToast();
  const confirm = useConfirm();
  const [f, setF] = useState(null);
  const [busy, run] = useAction();
  const [show, setShow] = useState('owned');
  const data = d.data;
  if (!data) return d.error ? <p className="err">{d.error.message}</p> : <Spinner />;
  const list = data.list.filter((x) => x.status === show);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = (e) => {
    e.preventDefault();
    run(async () => { if (f.id) await put(`/collector/collection/${f.id}`, f); else await post('/collector/collection', f); setF(null); d.reload(); onChange(); }, tx('Saved'));
  };
  const remove = async (x) => { if (await confirm({ title: tx('Remove {name}?', { name: x.name }), ok: tx('Remove') })) run(async () => { await del(`/collector/collection/${x.id}`); d.reload(); onChange(); }); };
  const share = (on) => run(async () => { const r = await put('/collector/collection/share', { on }); d.setData({ ...data, showcase: r.showcase }); });
  const digest = (on) => run(async () => { await put('/collector/digest', { on }); d.setData({ ...data, digest: on }); }, on ? tx('You will get Fresh finds every week.') : tx('Weekly email stopped.'));
  const s = data.stats;
  const series = [...new Set(data.list.filter((x) => x.status === 'owned').flatMap((x) => [x.governor && `governor|${x.governor}`, x.ruler && `ruler|${x.ruler}`]).filter(Boolean))].slice(0, 8);
  return (
    <>
      <section className="cl-stats" aria-label={tx('Collection stats')}>
        <div><b>{s.owned}</b><span>{tx('Pieces owned')}</span></div>
        <div><b>{s.wanted}</b><span>{tx('Wanted')}</span></div>
        <div><b>{money(s.paid)}</b><span>{tx('Paid')}</span></div>
        {s.estValue != null && <div><b>{money(s.estValue)}</b><span>{tx('Your estimate')}</span></div>}
      </section>
      {s.byType.length > 0 && <p className="small t-muted">{s.byType.map(([k, n]) => `${k === '—' ? tx('Other') : tx(k[0].toUpperCase() + k.slice(1))}: ${n}`).join(' · ')}</p>}
      {series.length > 0 && (
        <div className="cl-series-row"><span className="small bold">{tx('Your series')}:</span>
          {series.map((k) => { const [by, v] = k.split('|'); return <Link key={k} className="chip" to={`/series/${by}/${encodeURIComponent(v)}`}><Layers size={14} aria-hidden="true" />{v}</Link>; })}
        </div>
      )}
      <div className="cl-bar">
        <Seg value={show} onChange={setShow} options={[{ value: 'owned', label: tx('Owned') }, { value: 'wanted', label: tx('Wanted') }]} />
        <button type="button" className="btn small" onClick={() => setF({ ...BLANK, status: show })}><Plus size={16} aria-hidden="true" />{tx('Add a piece')}</button>
      </div>
      {f && (
        <form className="card pad cl-form" onSubmit={save} aria-label={tx(f.id ? 'Edit piece' : 'Add a piece')}>
          <div className="grid2">
            <label className="field span2"><span className="label">{tx('Name')} *</span><input value={f.name} onChange={set('name')} maxLength={160} required /></label>
            <label className="field"><span className="label">{tx('Owned or wanted')}</span><select value={f.status} onChange={set('status')}><option value="owned">{tx('Owned')}</option><option value="wanted">{tx('Wanted')}</option></select></label>
            <label className="field"><span className="label">{tx('Type')}</span><select value={f.itemType} onChange={set('itemType')}><option value="">—</option><option value="banknote">{tx('Banknote')}</option><option value="coin">{tx('Coin')}</option><option value="set">{tx('Set')}</option><option value="other">{tx('Other')}</option></select></label>
            {[['country', 'Country'], ['denomination', 'Denomination'], ['yearSeries', 'Year / series'], ['governor', 'Signatory'], ['ruler', 'Ruler'], ['catalogRef', 'Catalogue no. (Pick / KM)'], ['grade', 'Grade']].map(([k, l]) => (
              <label key={k} className="field"><span className="label">{tx(l)}</span><input value={f[k]} onChange={set(k)} maxLength={k === 'catalogRef' ? 160 : 80} /></label>
            ))}
            <label className="field"><span className="label">{tx('Paid (₹)')}</span><input type="number" min="0" inputMode="decimal" value={f.paid ?? ''} onChange={set('paid')} /></label>
            <label className="field"><span className="label">{tx('Your estimate (₹)')}</span><input type="number" min="0" inputMode="decimal" value={f.estValue ?? ''} onChange={set('estValue')} /></label>
            <label className="field span2"><span className="label">{tx('Note')}</span><textarea rows={2} maxLength={400} value={f.note} onChange={set('note')} /></label>
          </div>
          <p className="tiny t-muted">{tx('Your estimate is your own number – we do not value pieces.')}</p>
          <div className="flex gap"><Btn type="submit" busy={busy}>{tx('Save')}</Btn><button type="button" className="btn ghost" onClick={() => setF(null)}>{tx('Cancel')}</button></div>
        </form>
      )}
      {!list.length ? (
        <Empty icon={show === 'owned' ? Gem : Search} title={tx(show === 'owned' ? 'No pieces yet' : 'Nothing on your wanted list')} text={tx(show === 'owned' ? 'Pieces from your delivered orders appear here by themselves. You can add others by hand.' : 'Add the pieces you are looking for. To get told when one is listed, add it to your wantlist alerts too.')} />
      ) : (
        <ul className="cl-list">
          {list.map((x) => (
            <li key={x.id} className="cl-row">
              <span className="img">{x.photo && x.shop ? <img src={photoUrl(x.shop, x.photo, 160)} alt="" loading="lazy" width="64" height="64" /> : <Package size={22} aria-hidden="true" />}</span>
              <span className="cl-row-main">
                <b>{x.itemId && x.shop ? <Link to={`/shop/${x.shop}/p/${x.itemId}`}>{x.name}</Link> : x.name}</b>
                <small className="t-muted">{[x.country, x.denomination, x.yearSeries, x.governor && `${tx('Sign.')} ${x.governor}`, x.ruler, x.catalogRef, x.grade].filter(Boolean).join(' · ')}</small>
                <small className="t-muted">{x.source === 'purchase' ? tx('Bought here') : tx('Added by you')}{x.acquiredOn ? ` · ${day(x.acquiredOn)}` : ''}{x.paid != null ? ` · ${money(x.paid)}` : ''}</small>
              </span>
              <span className="cl-row-act">
                {x.status === 'wanted' && <Link className="btn ghost small" to={`/?q=${encodeURIComponent(x.name)}&view=all`}><Search size={15} aria-hidden="true" />{tx('Find')}</Link>}
                <button type="button" className="btn ghost small" onClick={() => setF({ ...BLANK, ...x, paid: x.paid ?? '', estValue: x.estValue ?? '' })}>{tx('Edit')}</button>
                <button type="button" className="icon-btn" aria-label={tx('Remove {name}', { name: x.name })} onClick={() => remove(x)}><Trash2 size={17} /></button>
              </span>
            </li>
          ))}
        </ul>
      )}
      <section className="card pad cl-share">
        <Switch checked={!!data.showcase} onChange={share} label={tx('Share my collection')} hint={tx('Anyone with the link sees the names, years, grades and photos of the pieces you own – never prices, notes or your details.')} />
        {data.showcase && (
          <div className="flex gap wrap mt">
            <Link className="btn ghost small" to={data.showcase} target="_blank"><Share2 size={15} aria-hidden="true" />{tx('Open')}</Link>
            <button type="button" className="btn ghost small" onClick={async () => toast((await copyLink(data.showcase)) ? tx('Link copied') : location.origin + data.showcase, 'ok')}><Copy size={15} aria-hidden="true" />{tx('Copy link')}</button>
          </div>
        )}
        <div className="mt"><Switch checked={!!data.digest} onChange={digest} label={tx('Weekly “Fresh finds” email')} hint={tx('Up to 8 pieces listed that week, at most 2 per seller. Stop any time.')} /></div>
      </section>
    </>
  );
}

function WatchesTab() {
  const d = useLoad(() => get('/collector/watches'), []);
  const [want, setWant] = useState('');
  const [busy, run] = useAction();
  const list = d.data?.list || [];
  const toggle = (w) => run(async () => { await put(`/collector/watches/${w.id}`, { alert: !w.alert }); d.reload(); });
  const remove = (w) => run(async () => { await del(`/collector/watches/${w.id}`); d.reload(); });
  const addWant = (e) => { e.preventDefault(); run(async () => { await post('/collector/watches', { kind: 'want', query: { q: want }, label: want }); setWant(''); d.reload(); }, tx('Added to your wantlist. We will tell you when it is listed.')); };
  const KIND = { search: 'Saved search', follow: 'Following', want: 'Wantlist', similar: 'Similar pieces' };
  const searchHref = (q) => { const p = new URLSearchParams(); if (q.q) p.set('q', q.q); p.set('view', 'all'); return '/?' + p.toString(); };
  return (
    <>
      <form className="card pad cl-want" onSubmit={addWant}>
        <label className="field"><span className="label">{tx('Add to your wantlist')}</span>
          <input value={want} onChange={(e) => setWant(e.target.value)} maxLength={100} placeholder={tx('e.g. 1 Rupee 1917, Deshmukh 10 rupees')} />
        </label>
        <Btn type="submit" busy={busy} disabled={want.trim().length < 3}><Plus size={16} aria-hidden="true" />{tx('Add')}</Btn>
      </form>
      <p className="small t-muted">{tx('Save a search from the shop (Save this search), follow a series, or tap “Notify me when similar is listed” on a product. We tell you in your account and by email when a new piece matches or a price drops.')}</p>
      {!d.data ? <Spinner /> : !list.length ? <Empty icon={Bell} title={tx('Nothing saved yet')} text={tx('Your saved searches and wantlist will show here.')} /> : (
        <ul className="cl-list">
          {list.map((w) => (
            <li key={w.id} className="cl-row">
              <span className="img">{w.alert ? <Bell size={20} aria-hidden="true" /> : <BellOff size={20} aria-hidden="true" />}</span>
              <span className="cl-row-main">
                <b>{w.label}</b>
                <small className="t-muted">{tx(KIND[w.kind])}{w.hits ? ` · ${tx('{n} alerts sent', { n: w.hits })}` : ''}{w.lastHit ? ` · ${day(w.lastHit)}` : ''}</small>
              </span>
              <span className="cl-row-act">
                {w.query.q && <Link className="btn ghost small" to={searchHref(w.query)}><Search size={15} aria-hidden="true" />{tx('Search')}</Link>}
                <button type="button" className="btn ghost small" aria-pressed={w.alert} onClick={() => toggle(w)}>{w.alert ? tx('Alerts on') : tx('Alerts off')}</button>
                <button type="button" className="icon-btn" aria-label={tx('Remove {name}', { name: w.label })} onClick={() => remove(w)}><Trash2 size={17} /></button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

const OFFER_STATUS = { pending: 'Waiting for the seller', accepted: 'Accepted – order within 2 days', countered: 'Counter offer', declined: 'Not accepted', withdrawn: 'Withdrawn', expired: 'Expired', used: 'Used in an order' };
function OffersTab() {
  const d = useLoad(() => get('/collector/offers'), []);
  const [busy, run] = useAction();
  const act = (o, a) => run(async () => { await post(`/collector/offers/${o.id}/${a}`); d.reload(); }, a === 'accept' ? tx('Counter price accepted. Order within 2 days to get it.') : tx('Offer withdrawn'));
  const list = d.data?.list || [];
  if (!d.data) return <Spinner />;
  if (!list.length) return <Empty icon={HandCoins} title={tx('No offers yet')} text={tx('On pieces where the seller takes offers, tap “Make an offer”.')} />;
  return (
    <ul className="cl-list">
      {list.map((o) => (
        <li key={o.id} className="cl-row">
          <span className="img">{o.photo ? <img src={photoUrl(o.shop, o.photo, 160)} alt="" loading="lazy" width="64" height="64" /> : <Package size={22} aria-hidden="true" />}</span>
          <span className="cl-row-main">
            <b><Link to={`/shop/${o.shop}/p/${o.itemId}`}>{o.item}</Link></b>
            <small>{tx('Your offer')} <b>{money(o.amount)}</b> · {tx('Price')} {money(o.listPrice)}{o.counter != null && o.status === 'countered' ? <> · {tx('Seller can do')} <b>{money(o.counter)}</b></> : null}</small>
            <small className={'cl-st ' + o.status}>{tx(OFFER_STATUS[o.status] || o.status)}{o.reply ? ` – “${o.reply}”` : ''}</small>
          </span>
          <span className="cl-row-act">
            {o.status === 'countered' && <Btn className="small" busy={busy} onClick={() => act(o, 'accept')}>{tx('Accept {price}', { price: money(o.counter) })}</Btn>}
            {o.status === 'accepted' && <Link className="btn small" to={`/shop/${o.shop}/p/${o.itemId}`}>{tx('Order now')}</Link>}
            {['pending', 'countered'].includes(o.status) && <button type="button" className="btn ghost small" disabled={busy} onClick={() => act(o, 'withdraw')}>{tx('Withdraw')}</button>}
          </span>
        </li>
      ))}
    </ul>
  );
}

/* ---------------- public ---------------- */

/** A series: pieces of one signatory / ruler / denomination in the shops, the approved reference list, and (signed in)
    which you own and which you miss. */
export function SeriesPage() {
  const { by, value } = useParams();
  const v = decodeURIComponent(value || '');
  const { me } = useApp();
  const market = useLoad(() => get('/market'), []);
  const ref = useLoad(() => get(`/collector-public/series?by=${encodeURIComponent(by)}&value=${encodeURIComponent(v)}`).catch(() => ({ reference: [] })), [by, v]);
  const coll = useLoad(() => (me?.user ? get('/collector/collection') : Promise.resolve(null)), [me?.user?.id]);
  const [busy, run] = useAction();
  const [followed, setFollowed] = useState(false);
  const field = by === 'governor' ? 'governor' : by === 'ruler' ? 'ruler' : 'denomination';
  const label = by === 'governor' ? 'Signatory' : by === 'ruler' ? 'Ruler' : 'Denomination';
  useEffect(() => { document.title = `${v} – ${tx('series')}`; }, [v]);
  const items = useMemo(() => (market.data?.items || []).filter((i) => i.inStock && low(i[field]) === low(v)), [market.data, field, v]);
  const owned = (coll.data?.list || []).filter((x) => x.status === 'owned' && low(x[by === 'governor' ? 'governor' : by === 'ruler' ? 'ruler' : 'denomination']) === low(v));
  const ownedKeys = new Set(owned.filter((x) => x.itemId).map((x) => `${x.shop}:${x.itemId}`));
  const ownedNames = owned.map((x) => low(x.name));
  const available = items.filter((i) => !ownedKeys.has(`${i.shop}:${i.id}`));
  const reference = ref.data?.reference || [];
  const has = (r) => ownedNames.some((n) => n.includes(low(r.denomination)) && (!r.yearFrom || n.includes(String(r.yearFrom))));
  const missing = me?.user ? reference.filter((r) => !has(r)) : [];
  const follow = () => run(async () => { await post('/collector/watches', { kind: 'follow', query: { [field === 'denomination' ? 'denomination' : field]: v }, label: `${tx(label)}: ${v}` }); setFollowed(true); }, tx('Following. We will tell you about new pieces in this series.'));
  return (
    <div className="info-page cl-page">
      <PlainTop title={`${tx(label)}: ${v}`} />
      <main className="cl-main">
        <section className="card pad cl-series-head">
          <h1>{v}</h1>
          <p className="small t-muted">{tx('{n} pieces in the shops now', { n: items.length })}{me?.user ? ` · ${tx('you own {n}', { n: owned.length })}` : ''}{reference.length ? ` · ${tx('{n} in the reference list', { n: reference.length })}` : ''}</p>
          {me?.user ? (
            <div className="flex gap wrap">
              <Btn className="small" busy={busy} done={followed} disabled={followed} onClick={follow}><Bell size={16} aria-hidden="true" />{tx(followed ? 'Following' : 'Follow this series')}</Btn>
              {available.length > 0 && <a className="btn secondary small" href="#available">{tx('Complete your set')}</a>}
            </div>
          ) : <p className="small"><Link to="/login">{tx('Sign in')}</Link> {tx('to follow this series and see what you own and miss.')}</p>}
        </section>
        {me?.user && missing.length > 0 && <p className="cl-missing" role="status">{tx('You are missing {n} from this series (by the reference list).', { n: missing.length })}</p>}
        <h2 className="rb-sec-title" id="available">{tx('In the shops now')}</h2>
        {!market.data ? <Spinner /> : !available.length ? <p className="small t-muted">{tx('Nothing from this series is for sale right now. Follow it to get told when a piece is listed.')}</p> : (
          <div className="cl-grid">
            {available.slice(0, 60).map((i) => (
              <Link key={`${i.shop}:${i.id}`} className="cl-card" to={`/shop/${i.shop}/p/${i.id}`}>
                <span className="img">{i.photos?.[0] ? <img src={photoUrl(i.shop, i.photos[0], 320)} alt="" loading="lazy" width="160" height="160" /> : <Package size={26} aria-hidden="true" />}</span>
                <span className="clamp2 small">{i.name}</span>
                <small className="t-muted">{[i.year_series, i.grade].filter(Boolean).join(' · ')}</small>
                <b>{money(i.price)}</b>
              </Link>
            ))}
          </div>
        )}
        {reference.length > 0 && (
          <>
            <h2 className="rb-sec-title">{tx('Reference list')}</h2>
            <ul className="cl-ref">
              {reference.map((r, n) => <li key={n} className={me?.user && has(r) ? 'own' : ''}>{me?.user && has(r) ? <Check size={14} aria-label={tx('You own one')} /> : <span className="dot" aria-hidden="true" />}{r.title}{r.yearFrom ? ` (${r.yearFrom}${r.yearTo && r.yearTo !== r.yearFrom ? '–' + r.yearTo : ''})` : ''}</li>)}
            </ul>
            <p className="tiny t-muted">{tx('From the reference library sellers keep. Owned is matched by name and year, so check your own list.')}</p>
          </>
        )}
      </main>
    </div>
  );
}

/** A collection its owner chose to share. */
export function ShowcasePage() {
  const { token } = useParams();
  const d = useLoad(() => get('/collector-public/showcase/' + token), [token]);
  useEffect(() => { if (d.data) document.title = tx("{name}'s collection", { name: d.data.owner }); }, [d.data]);
  return (
    <div className="info-page cl-page">
      <PlainTop title={d.data ? tx("{name}'s collection", { name: d.data.owner }) : tx('Collection')} />
      <main className="cl-main">
        {d.error ? <Empty icon={Gem} title={tx('This collection is not shared')} text={tx('The owner may have turned sharing off.')} action={<Link className="btn" to="/">{tx('Back to shop')}</Link>} /> : !d.data ? <Spinner /> : (
          <>
            <p className="small t-muted">{tx('{n} pieces', { n: d.data.count })}</p>
            <div className="cl-grid">
              {d.data.list.map((x, n) => (
                <div key={n} className="cl-card">
                  <span className="img">{x.photo ? <img src={x.photo} alt="" loading="lazy" width="160" height="160" /> : <Gem size={26} aria-hidden="true" />}</span>
                  <span className="clamp2 small bold">{x.name}</span>
                  <small className="t-muted">{[x.country, x.yearSeries, x.governor, x.ruler, x.catalogRef, x.grade].filter(Boolean).join(' · ')}</small>
                </div>
              ))}
            </div>
          </>
        )}
      </main>
    </div>
  );
}

const GLOSSARY = [
  ['UNC', 'Uncirculated: as issued, never used. No folds, sharp corners, original crispness.'],
  ['aUNC', 'Almost uncirculated: a light handling mark or a corner touch, no real fold.'],
  ['XF / EF', 'Extremely fine: one or two light folds, still crisp.'],
  ['VF', 'Very fine: a few folds, some wear, paper still firm.'],
  ['F', 'Fine: clear wear and folds, all details visible.'],
  ['Proof', 'Struck specially with polished dies for collectors: mirror fields and frosted design.'],
  ['Pick number', 'A banknote’s number in the Standard Catalog of World Paper Money (for example “Pick 60a”).'],
  ['KM number', 'A coin’s number in the Standard Catalog of World Coins (Krause-Mishler, for example “KM 512”).'],
  ['Signatory', 'The governor (or secretary) whose signature is on an Indian banknote; notes are often collected by signatory.'],
  ['Inset letter', 'The small letter printed on a note (A, B, E, L, R…) that marks a printing batch.'],
  ['Star note', 'A replacement note: printed with a star to replace a faulty one in a bundle.'],
  ['Fancy number', 'A serial number collectors look for: solid (777777), radar (123321), repeater (123123), 786 and others.'],
  ['Prefix', 'The letters and numbers before the serial number, for example “1AB”.'],
  ['Mint mark', 'A small mark showing where a coin was struck (for example a dot, diamond or “B” for Bombay).'],
  ['Variety', 'A small, known difference from the usual type (die, date or design) that collectors track separately.'],
  ['Obverse / reverse', 'The front (usually the head or emblem) and the back of a coin or note.'],
  ['Provenance', 'Where a piece has been: earlier owners or collections. A seller writes it only if they know it.'],
  ['One of a kind', 'The seller states this is the only piece of its kind they have. We never show “only 1 left” to rush you.']
];
export function GlossaryPage() {
  useEffect(() => { document.title = tx('Glossary'); }, []);
  return (
    <div className="info-page cl-page">
      <PlainTop title={tx('Glossary')} />
      <nav className="info-tabs" aria-label={tx('Learn')}>
        <Link to="/corner"><BookOpen size={16} aria-hidden="true" />{tx("Collector's Corner")}</Link>
        <Link to="/learn">{tx('Learn')}</Link>
        <Link to="/glossary" className="on" aria-current="page">{tx('Glossary')}</Link>
        <Link to="/library">{tx('Price guides')}</Link>
      </nav>
      <main className="info-body card pad">
        <dl className="cl-gloss">{GLOSSARY.map(([k, v]) => <div key={k} id={k.toLowerCase().replace(/[^a-z0-9]+/g, '-')}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      </main>
      <div className="center mt mb"><Link className="btn secondary" to="/">{tx('Back to shop')}</Link></div>
    </div>
  );
}

/* ---------------- seller ---------------- */

/** Offers received and product questions (shop staff). */
export function BidsPage() {
  const d = useLoad(() => get('/bids'), []);
  const [tab, setTab] = useState('offers');
  const [busy, run] = useAction();
  const [counter, setCounter] = useState({});
  const [answer, setAnswer] = useState({});
  const data = d.data;
  const offer = (o, action) => run(async () => { await post(`/bids/offers/${o.id}`, { action, counter: counter[o.id], reply: '' }); d.reload(); }, tx(action === 'accept' ? 'Offer accepted. The buyer is told.' : action === 'counter' ? 'Counter offer sent.' : 'Offer declined.'));
  const answerQ = (q, hide) => run(async () => { await post(`/bids/questions/${q.id}`, hide ? { hide: true } : { answer: answer[q.id] }); d.reload(); }, tx(hide ? 'Hidden' : 'Answer published'));
  const pendingO = (data?.offers || []).filter((o) => o.status === 'pending').length;
  const pendingQ = (data?.questions || []).filter((q) => q.status === 'pending').length;
  return (
    <div className="page">
      <div className="page-head"><h1>{tx('Offers & questions')}</h1></div>
      <div className="mb"><Seg value={tab} onChange={setTab} options={[{ value: 'offers', label: `${tx('Offers')}${pendingO ? ` (${pendingO})` : ''}` }, { value: 'questions', label: `${tx('Questions')}${pendingQ ? ` (${pendingQ})` : ''}` }]} /></div>
      <p className="small t-muted mb">{tx('Turn on “Takes offers” on a product (Edit product → Collector details) to let buyers make offers. An accepted or countered price can be used for 2 days, for one piece.')}</p>
      {!data ? <Spinner /> : tab === 'offers' ? (
        !data.offers.length ? <Empty icon={HandCoins} title={tx('No offers yet')} /> : (
          <ul className="cl-list">
            {data.offers.map((o) => (
              <li key={o.id} className="cl-row card">
                <span className="cl-row-main">
                  <b>{o.item}</b>
                  <small>{o.buyer} · {tx('Offer')} <b>{money(o.amount)}</b> · {tx('Price')} {money(o.listPrice)} · {day(o.createdAt)}</small>
                  {o.message && <small>“{o.message}”</small>}
                  <small className={'cl-st ' + o.status}>{tx(OFFER_STATUS[o.status] || o.status)}{o.counter != null ? ` · ${tx('Counter')} ${money(o.counter)}` : ''}</small>
                </span>
                {o.status === 'pending' && (
                  <span className="cl-row-act wrap">
                    <Btn className="small" busy={busy} onClick={() => offer(o, 'accept')}><Check size={15} aria-hidden="true" />{tx('Accept')}</Btn>
                    <input className="cl-counter" type="number" min={Math.ceil(o.amount) + 1} max={Math.floor(o.listPrice) - 1} placeholder={tx('Counter ₹')} aria-label={tx('Counter price')} value={counter[o.id] || ''} onChange={(e) => setCounter({ ...counter, [o.id]: e.target.value })} />
                    <button type="button" className="btn ghost small" disabled={busy || !(Number(counter[o.id]) > o.amount && Number(counter[o.id]) < o.listPrice)} onClick={() => offer(o, 'counter')}>{tx('Counter')}</button>
                    <button type="button" className="btn ghost small" disabled={busy} onClick={() => offer(o, 'decline')}><X size={15} aria-hidden="true" />{tx('Decline')}</button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )
      ) : (
        !data.questions.length ? <Empty icon={MessageCircleQuestion} title={tx('No questions yet')} /> : (
          <ul className="cl-list">
            {data.questions.map((q) => (
              <li key={q.id} className="cl-row card">
                <span className="cl-row-main">
                  <b>{q.item}</b>
                  <small>{q.asker || tx('A shopper')} · {day(q.createdAt)} · {tx(q.status === 'pending' ? 'Waiting' : q.status === 'published' ? 'Answered' : 'Hidden')}</small>
                  <p>{q.question}</p>
                  {q.status === 'pending' ? (
                    <div className="flex gap wrap">
                      <textarea rows={2} maxLength={1000} value={answer[q.id] || ''} onChange={(e) => setAnswer({ ...answer, [q.id]: e.target.value })} aria-label={tx('Your answer')} placeholder={tx('Your answer (shown on the product page)')} />
                      <Btn className="small" busy={busy} disabled={!(answer[q.id] || '').trim()} onClick={() => answerQ(q)}>{tx('Publish answer')}</Btn>
                      <button type="button" className="btn ghost small" disabled={busy} onClick={() => answerQ(q, true)}><EyeOff size={15} aria-hidden="true" />{tx('Hide')}</button>
                    </div>
                  ) : q.answer ? <small className="t-muted">{tx('Answer')}: {q.answer}</small> : null}
                </span>
              </li>
            ))}
          </ul>
        )
      )}
    </div>
  );
}

