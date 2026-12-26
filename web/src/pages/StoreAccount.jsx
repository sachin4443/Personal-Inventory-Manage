import React, { useState } from 'react';
import { PH } from '../lib/placeholders';
import { useNavigate } from 'react-router-dom';
import { Download, PencilLine, PauseCircle, PlayCircle, Trash2, Undo2 } from 'lucide-react';
import { get, post, getBlob } from '../api';
import { useApp } from '../store';
import { Layout, TopBar } from '../components';
import { Spinner, ErrorBox, useLoad, useToast, Sheet, Btn, Input } from '../ui';
import { dateTime, date } from '../format';
import { saveFile } from '../native';

const ACTION = { rename: 'Renamed', disable: 'Disabled', reactivate: 'Reactivated', delete: 'Deletion asked for', cancel_delete: 'Deletion cancelled', deleted: 'Deleted' };

/** Settings → Store account (owner): rename, disable, reactivate, delete. Each needs a code emailed to the owner. */
export function StoreAccountPage() {
  const toast = useToast();
  const nav = useNavigate();
  const { me } = useApp();
  const d = useLoad(() => get('/store-account'), []);
  const [act, setAct] = useState(null); // { action, name?, reason?, consent? }
  const [exporting, setExporting] = useState(false);
  const x = d.data;
  async function doExport() {
    setExporting(true);
    try { await saveFile(await getBlob('/store-account/export'), `store-export-${new Date().toISOString().slice(0, 10)}.json`); toast('Export downloaded', 'ok'); d.reload(); }
    catch (e) { toast(e, 'err'); } finally { setExporting(false); }
  }
  return (
    <Layout>
      <TopBar title="Store account" back="/settings" />
      <div className="page narrow">
        <ErrorBox error={d.error} onRetry={d.reload} />
        {!x ? <Spinner /> : (
          <>
            <div className="card pad">
              <div className="small t-muted">Store</div>
              <h2 style={{ margin: '2px 0 6px' }}>{x.name}</h2>
              <span className={'pill ' + (x.status === 'active' ? 'green' : 'orange')}>{x.status === 'active' ? 'Active' : x.status === 'disabled' ? 'Disabled – shop hidden' : x.status === 'deleting' ? `Will be deleted on ${date(x.deleteAfter)}` : x.status}</span>
              <p className="tiny t-muted mt">Every change below asks for a code we email to {me?.email}.</p>
            </div>
            <div className="list mt">
              <button className="row" onClick={() => setAct({ action: 'rename', name: x.name })}><PencilLine size={18} /><span style={{ flex: 1, textAlign: 'left' }}>Rename the store<div className="tiny t-muted">The old name stays in the history below.</div></span></button>
              {x.status === 'active' && <button className="row" onClick={() => setAct({ action: 'disable', reason: '', consent: false })}><PauseCircle size={18} /><span style={{ flex: 1, textAlign: 'left' }}>Disable for now<div className="tiny t-muted">Your shop is hidden from customers. Nothing is deleted; reactivate any time.</div></span></button>}
              {x.status === 'disabled' && <button className="row" onClick={() => setAct({ action: 'reactivate' })}><PlayCircle size={18} /><span style={{ flex: 1, textAlign: 'left' }}>Reactivate<div className="tiny t-muted">Your shop shows again as before.</div></span></button>}
              {x.status === 'deleting' && <button className="row" onClick={() => setAct({ action: 'cancel_delete' })}><Undo2 size={18} /><span style={{ flex: 1, textAlign: 'left' }}>Cancel the deletion<div className="tiny t-muted">Possible until {dateTime(x.deleteAfter)}.</div></span></button>}
            </div>
            {['active', 'disabled'].includes(x.status) && (
              <div className="card pad mt">
                <h3 style={{ marginTop: 0 }}><Trash2 size={17} /> Delete the store</h3>
                <ol className="small" style={{ paddingLeft: 18, margin: '6px 0' }}>
                  <li>Download your store export. {x.exportedAt ? <span className="t-green">Done {dateTime(x.exportedAt)}.</span> : null}</li>
                  <li>Finish open orders and settle bills.{x.open.length ? '' : <span className="t-green"> Nothing open.</span>}</li>
                  <li>Confirm with the emailed code. Your shop is hidden at once; you can cancel for {x.cancelDays} days.</li>
                </ol>
                {x.open.map((o) => <div key={o.key} className="warn-box small mb">{o.text} <button className="linkish" onClick={() => nav(o.link)}>Open</button></div>)}
                <div className="grid two">
                  <Btn className="secondary" busy={exporting} onClick={doExport}><Download size={16} />Download export</Btn>
                  <Btn className="danger" disabled={!!x.open.length || !x.exportedAt} onClick={() => setAct({ action: 'delete', reason: '', consent: false })}>Delete store…</Btn>
                </div>
                <p className="tiny t-muted mt">After {x.cancelDays} days your store's name, contact details and shop are removed. Invoices and tax records are kept as the law requires.</p>
              </div>)}
            <div className="section-title"><h2>History</h2></div>
            <div className="card pad small">
              {!x.history.length ? <span className="t-muted">No changes yet.</span> : x.history.map((h) => (
                <div key={h.id} style={{ padding: '5px 0', borderBottom: '1px solid var(--line)' }}>
                  <b>{ACTION[h.action] || h.action}</b>{h.action === 'rename' ? `: ${h.old_name} → ${h.new_name}` : ''}{h.reason ? ` · ${h.reason}` : ''}
                  <div className="tiny t-muted">{dateTime(h.created_at)}{h.by ? ` · ${h.by}` : ''}</div>
                </div>))}
            </div>
          </>
        )}
      </div>
      {act && <ConfirmSheet act={act} setAct={setAct} consent={x?.consent} onDone={(r) => { d.setData(r); setAct(null); toast('Done', 'ok'); }} />}
    </Layout>
  );
}

const TITLES = { rename: 'Rename the store', disable: 'Disable the store', reactivate: 'Reactivate the store', delete: 'Delete the store', cancel_delete: 'Cancel the deletion' };
const PATHS = { rename: '/store-account/rename', disable: '/store-account/disable', reactivate: '/store-account/reactivate', delete: '/store-account/delete', cancel_delete: '/store-account/delete/cancel' };

function ConfirmSheet({ act, setAct, consent, onDone }) {
  const toast = useToast();
  const [code, setCode] = useState('');
  const [sentAt, setSentAt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [, tick] = useState(0);
  const wait = Math.max(0, 60 - Math.floor((Date.now() - sentAt) / 1000));
  React.useEffect(() => { if (!sentAt) return undefined; const id = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(id); }, [sentAt]);
  const ready = (act.action !== 'rename' || act.name.trim().length >= 2) && (!['disable', 'delete'].includes(act.action) || act.consent);
  async function send() {
    setBusy(true);
    try { await post('/store-account/code', { action: act.action }); setSentAt(Date.now()); toast('Code sent to your email', 'ok'); } catch (e) { toast(e, 'err'); } finally { setBusy(false); }
  }
  async function confirm() {
    setBusy(true);
    try { onDone(await post(PATHS[act.action], { ...act, code })); } catch (e) { toast(e, 'err'); } finally { setBusy(false); }
  }
  return (
    <Sheet title={TITLES[act.action]} onClose={() => setAct(null)} footer={<Btn className={'block ' + (act.action === 'delete' ? 'danger' : '')} busy={busy} disabled={!ready || code.length !== 6} onClick={confirm}>Confirm</Btn>}>
      {act.action === 'rename' && <Input label="New name" value={act.name} onChange={(e) => setAct({ ...act, name: e.target.value })} maxLength={120} />}
      {['disable', 'delete'].includes(act.action) && (
        <>
          <Input label="Reason (optional)" value={act.reason} onChange={(e) => setAct({ ...act, reason: e.target.value })} maxLength={300} />
          <label className="flex gap small" style={{ alignItems: 'flex-start', cursor: 'pointer' }}>
            <input type="checkbox" checked={act.consent} onChange={(e) => setAct({ ...act, consent: e.target.checked })} />
            <span>{act.action === 'delete' ? consent?.delete : consent?.disable}</span>
          </label>
        </>
      )}
      <div className="row2 mt">
        <Input label="Code from your email" inputMode="numeric" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} />
        <Btn className="secondary" busy={busy} disabled={!ready || (sentAt && wait > 0)} onClick={send}>{!sentAt ? 'Send code' : wait > 0 ? `Resend in ${wait}s` : 'Resend code'}</Btn>
      </div>
    </Sheet>
  );
}

/** Public page: ask for an account or store to be deleted without signing in. */
export function DeleteRequestPage() {
  const [f, setF] = useState({ email: '', storeName: '', note: '' });
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState('');
  return (
    <div className="page narrow" style={{ paddingTop: 24 }}>
      <a className="linkish small" href="/">← Back to shop</a>
      <h1>Delete my account or store</h1>
      {done ? <div className="card pad">Thank you. We have your request and will reply by email to confirm it is you before anything is deleted.</div> : (
        <form className="card pad" onSubmit={async (e) => {
          e.preventDefault(); setBusy(true); setErr('');
          try { await post('/deletion-requests', f); setDone(true); } catch (e2) { setErr(e2.message || 'Could not send. Please try again.'); } finally { setBusy(false); }
        }}>
          <p className="small">Use this if you cannot use the app. If you can sign in, a store owner can do it in Settings → Store account, and a customer can ask in the shop chat.</p>
          <Input label="Email of the account *" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value.trim() })} required placeholder={PH.email()} />
          <Input label="Store name (if you are a partner)" value={f.storeName} onChange={(e) => setF({ ...f, storeName: e.target.value })} maxLength={120} />
          <Input label="Anything we should know" as="textarea" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} maxLength={1000} />
          {err && <div className="danger-box small mb" role="alert">{err}</div>}
          <Btn className="block" busy={busy} type="submit" disabled={!f.email.includes('@')}>Send request</Btn>
          <p className="tiny t-muted">Invoices and tax records are kept as the law requires; everything else is deleted or anonymised.</p>
        </form>)}
    </div>
  );
}

/** Admin: requests sent from the public page. */
export function DeletionRequestsPage() {
  const toast = useToast();
  const d = useLoad(() => get('/admin/deletion-requests'), []);
  const mark = async (id, status) => { try { await post('/admin/deletion-requests/' + id, { status }); d.reload(); } catch (e) { toast(e, 'err'); } };
  return (
    <Layout>
      <TopBar title="Deletion requests" back="/admin" />
      <div className="page narrow">
        <ErrorBox error={d.error} onRetry={d.reload} />
        <p className="small t-muted">Sent from the public "Delete my account" page. Check it is really the account holder (reply to the email) before you act. Nothing is deleted automatically.</p>
        {!d.data ? <Spinner /> : !d.data.length ? <div className="card pad small">No requests.</div> : d.data.map((r) => (
          <div key={r.id} className="card pad mt small">
            <b>{r.email}</b>{r.store_name ? ` · ${r.store_name}` : ''} <span className={'pill ' + (r.status === 'new' ? 'orange' : 'gray')}>{r.status}</span>
            <div className="tiny t-muted">{dateTime(r.created_at)}{r.handled_by_name ? ` · handled by ${r.handled_by_name}` : ''}</div>
            {r.note && <div className="mt" style={{ whiteSpace: 'pre-line' }}>{r.note}</div>}
            {r.status === 'new' && <div className="grid two mt"><Btn className="secondary" onClick={() => mark(r.id, 'done')}>Mark done</Btn><Btn className="secondary" onClick={() => mark(r.id, 'rejected')}>Not genuine</Btn></div>}
          </div>))}
      </div>
    </Layout>
  );
}
