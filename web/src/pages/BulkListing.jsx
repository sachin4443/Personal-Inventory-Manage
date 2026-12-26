/* 369numis AI Bulk Smart Listing: 20–100 photos at once → one draft product per item, details read by the AI.
   Photos are grouped in the order picked (1 per item, or front + back). Each draft is private (status "under review")
   and the seller opens and checks every one before publishing – the AI never publishes. Failed items can be retried;
   nothing is made twice (each group remembers the product it created). */
import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Images, Sparkles, Check, RotateCcw, AlertTriangle, Play, Pause, ExternalLink } from 'lucide-react';
import { Layout, TopBar, uploadSmart, resizeImage } from '../components';
import { post, get } from '../api';
import { useApp } from '../store';
import { useToast, Btn, Seg } from '../ui';
import { t } from '../lib/i18n';
import { plainShot, releaseShot } from '../smartphoto';
import { withWatermark } from '../lib/PhotoStudio';

const MAX = 100;
const b64 = (blob) => new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1]); fr.onerror = rej; fr.readAsDataURL(blob); });

export function BulkListingPage() {
  const nav = useNavigate();
  const toast = useToast();
  const { me } = useApp();
  const aiOn = !!me?.user?.ai;
  const pickRef = useRef(null);
  const [shots, setShots] = useState([]);
  const [per, setPer] = useState('2');
  const [groups, setGroups] = useState([]); // { n, shots, state: ready|working|done|error, msg, itemId, name }
  const [running, setRunning] = useState(false);
  const stop = useRef(false);
  const conf = useRef({ watermark: 'on', watermarkText: '369NUMIS' });
  useEffect(() => { get('/items/ai-listing-config').then((c) => { conf.current = c; }).catch(() => {}); }, []);
  useEffect(() => () => shots.forEach(releaseShot), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const warn = (e) => { if (running) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', warn); return () => window.removeEventListener('beforeunload', warn);
  }, [running]);
  async function pick(files) {
    const list = Array.from(files || []).slice(0, MAX - shots.length);
    if (files.length > list.length) toast(t('Up to {n} photos at a time.', { n: MAX }), 'err');
    const out = [];
    for (const f of list) { try { out.push(await plainShot(f)); } catch (e) { toast(`${f.name}: ${e.message}`, 'err'); } }
    const all = [...shots, ...out]; setShots(all); regroup(all, per);
  }
  function regroup(all, p) {
    const k = Number(p); const g = [];
    for (let i = 0; i < all.length; i += k) g.push({ n: g.length + 1, shots: all.slice(i, i + k), state: 'ready', msg: '', itemId: null, name: '' });
    setGroups(g);
  }
  const upd = (n, ch) => setGroups((gs) => gs.map((x) => (x.n === n ? { ...x, ...ch } : x)));
  async function one(g) {
    upd(g.n, { state: 'working', msg: aiOn ? t('AI is reading…') : t('Saving…') });
    try {
      let fields = {}; let name = '';
      if (aiOn && !g.itemId) {
        const images = [];
        for (const [k, s] of g.shots.entries()) images.push({ mime: 'image/jpeg', image: await b64(await resizeImage(s.display, 1280, 0.86)), role: g.shots.length > 1 ? (k === 0 ? 'front' : 'back') : 'front' });
        try { const r = await post('/items/ai-listing', { images }); fields = r.fields || {}; } catch (e) { if (/limit|turned off|budget/i.test(e.message)) throw e; fields = {}; }
      }
      let itemId = g.itemId;
      if (!itemId) {
        name = fields.name || t('Draft {n} – check the details', { n: g.n });
        const body = { ...fields, name, inShop: false, active: true, status: 'under_review', unit: 'pcs' };
        const item = await post('/items', body);
        itemId = item.id; upd(g.n, { itemId, name });
      }
      upd(g.n, { msg: t('Uploading photos…') });
      for (const s of g.shots) {
        const shot = conf.current.watermark !== 'off' ? await withWatermark(s, conf.current.watermarkText).then((m) => { m.key = s.key; return m; }) : s;
        await uploadSmart({ ownerType: 'item', ownerId: itemId, shot });
      }
      upd(g.n, { state: 'done', msg: fields.name ? t('Draft ready – review it') : t('Draft saved – fill in the details') });
    } catch (e) { upd(g.n, { state: 'error', msg: e.message || String(e) }); }
  }
  async function start() {
    setRunning(true); stop.current = false;
    for (const g of groups) {
      if (stop.current) break;
      const now = await new Promise((res) => setGroups((gs) => { res(gs.find((x) => x.n === g.n)); return gs; }));
      if (now.state === 'done') continue;
      await one(now);
    }
    setRunning(false);
  }
  const doneN = groups.filter((g) => g.state === 'done').length;
  return (
    <Layout>
      <TopBar title={t('AI Bulk Smart Listing')} back />
      <div className="page narrow">
        <div className="card pad ai-smart">
          <div className="ai-smart-row"><div className="ai-smart-ico"><Sparkles size={22} /></div>
            <div className="ai-smart-txt"><b>{t('AI Bulk Smart Listing')}</b><small>{t('Add up to 100 photos. Each item becomes a private draft with AI-suggested details; you review every draft before publishing.')}</small></div></div>
          <div className="flex gap wrap mt">
            <button type="button" className="btn secondary" disabled={running || shots.length >= MAX} onClick={() => pickRef.current.click()}><Images size={16} aria-hidden="true" />{t('Choose photos')}</button>
            <Seg value={per} onChange={(v) => { setPer(v); regroup(shots, v); }} options={[{ value: '1', label: t('1 photo per item') }, { value: '2', label: t('Front + back') }]} />
          </div>
          <input ref={pickRef} type="file" accept="image/*" multiple hidden onChange={(e) => { const f = e.target.files; pick(f).finally(() => { e.target.value = ''; }); }} />
          <p className="small t-muted">{t('{p} photos → {n} items, in the order you picked them.', { p: shots.length, n: groups.length })} {!aiOn && t('AI is off for your account: drafts are made with the photos only.')}</p>
        </div>
        {groups.length > 0 && (
          <div className="card pad mt">
            <div className="flex gap" style={{ alignItems: 'center', justifyContent: 'space-between' }}>
              <b role="status">{t('{d} of {n} drafts ready', { d: doneN, n: groups.length })}</b>
              {running ? <button type="button" className="btn small secondary" onClick={() => { stop.current = true; }}><Pause size={16} aria-hidden="true" />{t('Pause')}</button>
                : <Btn onClick={start} disabled={doneN === groups.length}><Play size={16} aria-hidden="true" />{doneN ? t('Continue') : t('Start')}</Btn>}
            </div>
            <div className="sl-progress mt" role="progressbar" aria-label={t('Bulk listing progress')} aria-valuemin="0" aria-valuemax={groups.length} aria-valuenow={doneN}><i style={{ transform: `scaleX(${groups.length ? doneN / groups.length : 0})` }} /></div>
            <ol className="bl-list">
              {groups.map((g) => (
                <li key={g.n} className={'bl-row ' + g.state}>
                  <span className="bl-pics">{g.shots.map((s) => <img key={s.key} src={s.url} alt="" width="48" height="48" />)}</span>
                  <span className="bl-txt"><b>{g.name || t('Item {n}', { n: g.n })}</b><small>{g.msg || t('Waiting')}</small></span>
                  {g.state === 'done' && g.itemId && <button type="button" className="mini-btn" onClick={() => nav(`/items/${g.itemId}/edit`)}><ExternalLink size={13} aria-hidden="true" />{t('Review')}</button>}
                  {g.state === 'error' && !running && <button type="button" className="mini-btn" onClick={() => one(g)}><RotateCcw size={13} aria-hidden="true" />{t('Retry')}</button>}
                  {g.state === 'done' && <Check size={16} className="sl-ok" aria-label={t('done')} />}
                  {g.state === 'error' && <AlertTriangle size={16} aria-hidden="true" />}
                  {g.state === 'working' && <span className="spin sm" aria-hidden="true" />}
                </li>
              ))}
            </ol>
            {doneN > 0 && <button type="button" className="btn secondary mt" onClick={() => nav('/items?status=under_review')}>{t('Open drafts to review')}</button>}
          </div>
        )}
      </div>
    </Layout>
  );
}
