import React, { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ShoppingBag, Phone, MessageCircle, FileText, Copy, Share2, Store, Users, Eye, IndianRupee, Package, Truck, CheckCircle2, XCircle, ThumbsUp, MapPin } from 'lucide-react';
import { get, put, fileUrl } from '../api';
import { useApp } from '../store';
import { Layout, TopBar } from '../components';
import { Spinner, Empty, ErrorBox, useLoad, useToast, useConfirm, Chips, Btn, useAction } from '../ui';
import { money, dateTime } from '../format';
import { copyText, share } from '../native';
import { StatusBadge } from './Shop';

/** Online orders of this business + shop visitors. */
export function OrdersPage() {
  const nav = useNavigate();
  const toast = useToast();
  const [sp] = useSearchParams();
  const [status, setStatus] = useState(sp.get('status') || '');
  const list = useLoad(() => get('/orders' + (status ? '?status=' + status : '')), [status]);
  const stats = useLoad(() => get('/orders/stats?days=30'), []);
  const st = stats.data;
  return (
    <Layout>
      <TopBar title="Online orders" back="/more" />
      <div className="page">
        {st && (
          <>
            <div className="card pad">
              <div className="flex gap" style={{ alignItems: 'center' }}>
                <Store size={20} className="t-primary" />
                <div style={{ flex: 1, minWidth: 0 }}><b>Your shop link</b><div className="small t-muted" style={{ wordBreak: 'break-all' }}>{st.shopUrl}</div></div>
              </div>
              {!st.shopEnabled && <div className="warn-box small mt">The shop is closed. Open it in More → Business details → Online shop.</div>}
              <div className="grid three mt">
                <button className="btn secondary small" onClick={async () => { await copyText(st.shopUrl); toast('Link copied', 'ok'); }}><Copy size={14} />Copy</button>
                <button className="btn wa small" onClick={() => share({ text: `Shop online:\n${st.shopUrl}`, target: 'whatsapp' })}><Share2 size={14} />WhatsApp</button>
                <a className="btn ghost small" href={st.shopUrl} target="_blank" rel="noreferrer"><Eye size={14} />Open</a>
              </div>
            </div>
            <div className="grid two mt">
              <div className="stat blue" style={{ display: 'block' }}><div className="lbl"><Users size={13} /> Shop visitors (30 days)</div><div className="val">{st.visitors}</div><div className="tiny t-muted">{st.views} page views</div></div>
              <div className="stat green" style={{ display: 'block' }}><div className="lbl"><ShoppingBag size={13} /> Orders (30 days)</div><div className="val">{st.orders}</div><div className="tiny t-muted">{money(st.amount)} · {st.customers} customer(s)</div></div>
            </div>
            {st.topItems.length > 0 && (
              <div className="card pad mt small">
                <b>Most viewed products</b>
                {st.topItems.slice(0, 5).map((t) => <div key={t.item_id} className="flex" style={{ justifyContent: 'space-between' }}><span>{t.code} · {t.name}</span><b>{t.views}</b></div>)}
              </div>
            )}
          </>
        )}
        <div className="mt"><Chips value={status} onChange={setStatus} options={[{ value: '', label: 'All' }, { value: 'new', label: 'New' }, { value: 'confirmed', label: 'Confirmed' }, { value: 'shipped', label: 'Shipped' }, { value: 'delivered', label: 'Delivered' }, { value: 'cancelled', label: 'Cancelled' }]} /></div>
        <ErrorBox error={list.error} onRetry={list.reload} />
        {!list.data ? <Spinner /> : list.data.length ? (
          <div className="list">
            {list.data.map((o) => (
              <button key={o.id} className="row" onClick={() => nav('/orders/' + o.id)}>
                <div className={'icon-circle ' + (o.status === 'new' ? 'c-orange' : 'c-blue')}><ShoppingBag size={18} /></div>
                <div className="grow"><div className="title">{o.number} · {o.name}</div><div className="sub">{o.items || '—'}</div><div className="tiny t-muted">{dateTime(o.created_at)}</div></div>
                <div className="end"><div className="amt">{money(o.total)}</div><StatusBadge s={o.status} /></div>
              </button>
            ))}
          </div>
        ) : <Empty icon={ShoppingBag} title="No online orders yet" text="Share your shop link or a product on WhatsApp. Orders appear here, and you get a notification and an email." />}
      </div>
    </Layout>
  );
}

const NEXT = [['confirmed', 'Confirm', ThumbsUp], ['shipped', 'Shipped', Truck], ['delivered', 'Delivered', CheckCircle2]];

export function OrderDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const confirm = useConfirm();
  const { can, biz } = useApp();
  const o = useLoad(() => get('/orders/' + id), [id]);
  const [busy, run] = useAction();
  const x = o.data;
  async function setStatus(status) {
    if (status === 'cancelled' && !await confirm({ title: `Cancel order ${x.number}?`, message: 'The sale bill is deleted and the stock is put back. The customer is told by email.', ok: 'Cancel order', danger: true })) return;
    if (await run(() => put(`/orders/${id}/status`, { status }), 'Updated')) o.reload();
  }
  const phone = x ? x.phone.replace(/\D/g, '') : '';
  const waNum = phone.length === 10 ? '91' + phone : phone;
  return (
    <Layout>
      <TopBar title={x ? `Order ${x.number}` : 'Order'} back="/orders" />
      <div className="page narrow">
        <ErrorBox error={o.error} onRetry={o.reload} />
        {!x ? <Spinner /> : (
          <>
            <div className="card pad">
              <div className="flex gap" style={{ alignItems: 'center' }}><h2 style={{ margin: 0, flex: 1 }}>{x.name}</h2><StatusBadge s={x.status} /></div>
              <div className="small t-muted">{dateTime(x.created_at)} · {x.email}</div>
              <div className="small mt"><MapPin size={13} /> {x.address}</div>
              {x.note && <div className="muted-box small mt">Note: {x.note}</div>}
              <div className="grid two mt">
                <a className="btn secondary" href={`tel:${x.phone}`}><Phone size={16} />{x.phone}</a>
                <a className="btn wa" href={`https://wa.me/${waNum}?text=${encodeURIComponent(`Namaste ${x.name}, thank you for your order ${x.number} at ${biz?.name || ''}. Total ${money(x.total)}.`)}`} target="_blank" rel="noreferrer"><MessageCircle size={16} />WhatsApp</a>
              </div>
            </div>
            <div className="list mt">
              {x.lines.map((l) => (
                <button key={l.item_id + l.item_name} className="row" onClick={() => l.item_id && nav('/items/' + l.item_id)}>
                  <div className="thumb">{l.photo ? <img src={fileUrl(l.photo, true)} alt="" /> : <Package size={20} />}</div>
                  <div className="grow"><div className="title">{l.item_name}</div><div className="sub">{l.code} · {Number(l.qty)} × {money(l.rate)}</div></div>
                  <div className="end amt">{money(l.amount)}</div>
                </button>
              ))}
            </div>
            <div className="card pad mt flex" style={{ justifyContent: 'space-between' }}><b>Total</b><b style={{ fontSize: 20 }}>{money(x.total)}</b></div>
            {x.txn_id && (
              <button className="row card mt" style={{ width: '100%' }} onClick={() => nav('/bills/' + x.txn_id)}>
                <div className="icon-circle c-green"><FileText size={18} /></div>
                <div className="grow"><div className="title">Sale bill {x.invoice_number}</div><div className="sub">{x.due > 0.004 ? `${money(x.due)} not paid yet — record the payment on the bill` : 'Paid'}</div></div>
                {x.due > 0.004 ? <IndianRupee size={18} className="t-orange" /> : <CheckCircle2 size={18} className="t-green" />}
              </button>
            )}
            {x.status !== 'cancelled' && can('staff') && (
              <>
                <div className="section-title"><h2>Update status</h2></div>
                <div className="grid three">
                  {NEXT.map(([s, label, Icon]) => (
                    <Btn key={s} className={x.status === s ? '' : 'secondary'} busy={busy} disabled={x.status === s} onClick={() => setStatus(s)}><Icon size={16} />{label}</Btn>
                  ))}
                </div>
                <p className="tiny t-muted">The customer gets an email and a notification for every change.</p>
                {can('manager') && <button className="btn danger secondary block mt" onClick={() => setStatus('cancelled')}><XCircle size={18} />Cancel order</button>}
              </>
            )}
          </>
        )}
      </div>
    </Layout>
  );
}
