import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Package, IndianRupee, ShoppingCart, Tag, Plus, ReceiptText, BarChart3, AlarmClock, Wallet, BookUser, AlertTriangle, Fingerprint, X, ArrowDownLeft, ArrowUpRight, Upload, ShoppingBag } from 'lucide-react';
import { get } from '../api';
import { useApp } from '../store';
import { Layout, TopBar } from '../components';
import { ErrorBox, useLoad } from '../ui';
import { money, moneyShort, qty, date, relTime } from '../format';
import { scheduleReminders } from '../native';
import { ALERT } from './ItemTools';
const ALERT_KINDS = ['ageing', 'unlisted', 'low', 'holds'];

export default function Dashboard() {
  const { me, settings, can } = useApp();
  const nav = useNavigate();
  const { data: d, error, reload } = useLoad(() => get('/dashboard'), [me?.business?.id]);
  const [hideTip, setHideTip] = useState(() => { try { return localStorage.getItem('sh_tip_security') === '1'; } catch (e) { return false; } });
  // phone reminders: asked for at the same time as the numbers, not after them
  useEffect(() => { get('/reminders?status=pending').then(scheduleReminders).catch(() => {}); }, [me?.business?.id]);
  // the screen is usable at once: the numbers fill in when they arrive (a shimmer until then)
  const sk = <span className="skeleton dash-sk" aria-hidden="true" />;
  const val = (f) => (d ? f(d) : sk);
  const first = (me?.user?.name || '').split(' ')[0];
  const needsSecurity = !me?.user?.has_pin && !(me?.devices || []).length && !hideTip;
  const max = d ? Math.max(1, ...d.chart.map((c) => Math.max(c.sales, c.purchases))) : 1;
  const qa = [
    { label: 'Add Item', icon: Plus, c: 'c-blue', to: '/items/new' },
    { label: 'Purchase', icon: ShoppingCart, c: 'c-orange', to: '/bills/new?type=purchase' },
    { label: 'Sale', icon: Tag, c: 'c-green', to: '/bills/new?type=sale' },
    { label: 'Khata', icon: BookUser, c: 'c-purple', to: '/khata' },
    { label: 'Reminders', icon: AlarmClock, c: 'c-red', to: '/reminders' },
    { label: 'Reports', icon: BarChart3, c: 'c-teal', to: '/reports' }
  ];
  return (
    <Layout>
      <TopBar title={settings?.branding?.appName || 'Home'} home />
      <div className="page">
        <div className="hello">Hi, {first || 'there'} 👋</div>
        {needsSecurity && (
          <div className="banner mb">
            <div className="icon-circle c-green"><Fingerprint size={22} /></div>
            <div style={{ flex: 1 }}><b>Sign in faster</b><div className="small t-muted">Add a PIN or fingerprint for next time.</div></div>
            <button className="btn small" onClick={() => nav('/settings/security')}>Set up</button>
            <button className="icon-btn" aria-label="Hide" onClick={() => { setHideTip(true); try { localStorage.setItem('sh_tip_security', '1'); } catch (e) { /* ignore */ } }}><X size={16} /></button>
          </div>
        )}
        <ErrorBox error={error} onRetry={reload} />
        {d && d.newOrders > 0 && (
              <button className="card pad flex gap mb" style={{ width: '100%', textAlign: 'left', alignItems: 'center', borderColor: 'var(--green)' }} onClick={() => nav('/orders?status=new')}>
                <div className="icon-circle c-green"><ShoppingBag size={20} /></div>
                <div style={{ flex: 1 }}><b>{d.newOrders} new online order{d.newOrders > 1 ? 's' : ''}</b><div className="small t-muted">Tap to see and confirm</div></div>
              </button>
        )}
            <div className="grid two four-wide">
              <button className="stat blue" onClick={() => nav('/items')}><div className="icon-circle c-blue" style={{ background: 'transparent' }}><Package size={24} /></div><div style={{ minWidth: 0 }}><div className="lbl">Total Items</div><div className="val">{val((x) => x.items)}</div></div></button>
              <button className="stat green" onClick={() => nav('/reports/stock')}><div className="icon-circle c-green" style={{ background: 'transparent' }}><IndianRupee size={24} /></div><div style={{ minWidth: 0 }}><div className="lbl">Stock Value</div><div className="val">{val((x) => moneyShort(x.stockValue))}</div></div></button>
              <button className="stat orange" onClick={() => nav('/bills?tab=purchase')}><div className="icon-circle c-orange" style={{ background: 'transparent' }}><ShoppingCart size={24} /></div><div style={{ minWidth: 0 }}><div className="lbl">Purchases <span className="tiny">(month)</span></div><div className="val">{val((x) => moneyShort(x.monthPurchases))}</div></div></button>
              <button className="stat purple" onClick={() => nav('/bills?tab=sale')}><div className="icon-circle c-purple" style={{ background: 'transparent' }}><Tag size={24} /></div><div style={{ minWidth: 0 }}><div className="lbl">Sales <span className="tiny">(month)</span></div><div className="val">{val((x) => moneyShort(x.monthSales))}</div></div></button>
            </div>
            <div className="kpi-row mt" role="group" aria-label="Stock and orders at a glance">
              {[
                { l: 'In stock', v: (x) => x.inStock, to: '/items?stock=in', c: 't-green' },
                { l: 'Low stock', v: (x) => x.alerts?.low ?? (x.lowStock || []).length, to: '/items?alert=low', c: 't-orange' },
                { l: 'Out of stock', v: (x) => x.outOfStock, to: '/items?stock=out', c: 't-red' },
                { l: 'To confirm', v: (x) => x.orderCounts?.new ?? x.newOrders, to: '/orders?status=new', c: 't-primary' },
                { l: 'Confirmed', v: (x) => x.orderCounts?.confirmed ?? 0, to: '/orders?status=confirmed' },
                { l: 'Shipped', v: (x) => x.orderCounts?.shipped ?? 0, to: '/orders?status=shipped' },
                { l: 'Delivered (month)', v: (x) => x.orderCounts?.delivered ?? 0, to: '/orders?status=delivered' },
                { l: 'Buyers (30 days)', v: (x) => x.buyers30 ?? 0, to: '/orders' }
              ].map((k) => (
                <button key={k.l} type="button" className="kpi" onClick={() => nav(k.to)}><span className={'kpi-v ' + (k.c || '')}>{val(k.v)}</span><span className="kpi-l">{k.l}</span></button>
              ))}
            </div>
            <div className="profit-bar"><span>Profit this month {d ? <b className={d.monthProfit >= 0 ? 't-green' : 't-red'}>{money(d.monthProfit)}</b> : sk}</span><span className="t-muted small">Expenses {val((x) => money(x.monthExpenses))}</span></div>
            <div className="grid two mt">
              <button className="stat teal" onClick={() => nav('/khata?f=receive')}><div className="icon-circle c-teal" style={{ background: 'transparent' }}><ArrowDownLeft size={22} /></div><div style={{ minWidth: 0 }}><div className="lbl">To receive</div><div className="val">{val((x) => moneyShort(x.receivable))}</div></div></button>
              <button className="stat red" onClick={() => nav('/khata?f=pay')}><div className="icon-circle c-red" style={{ background: 'transparent' }}><ArrowUpRight size={22} /></div><div style={{ minWidth: 0 }}><div className="lbl">To pay</div><div className="val">{val((x) => moneyShort(x.payable))}</div></div></button>
            </div>

            <div className="section-title"><h2>Quick Actions</h2></div>
            <div className="grid three six-wide">
              {qa.map((a) => <button key={a.label} className="qa" onClick={() => nav(a.to)}><div className={'icon-circle ' + a.c}><a.icon size={22} /></div>{a.label}</button>)}
            </div>

            {!d && !error && <div className="grid md-two dash-sk-cards" aria-busy="true"><div className="skeleton" /><div className="skeleton" /></div>}
            {d && (
            <div className="grid md-two" style={{ alignItems: 'start' }}>
              <div>
                <div className="section-title"><h2>Reminders</h2><a onClick={() => nav('/reminders')} href="/reminders" onClickCapture={(e) => e.preventDefault()}>See all</a></div>
                {d.reminders.length ? (
                  <div className="list">
                    {d.reminders.map((r) => {
                      const overdue = new Date(r.due_at) < new Date();
                      return (
                        <button key={r.id} className="row" onClick={() => nav('/reminders')}>
                          <div className={'icon-circle ' + (overdue ? 'c-red' : 'c-orange')}><AlarmClock size={20} /></div>
                          <div className="grow"><div className="title">{r.title}</div><div className={'sub ' + (overdue ? 't-red' : '')}>{relTime(r.due_at)}{r.party_name ? ' · ' + r.party_name : ''}</div></div>
                          {r.amount ? <div className="end bold small">{money(r.amount)}</div> : null}
                        </button>
                      );
                    })}
                  </div>
                ) : <div className="card pad small t-muted">No reminders. <a href="/reminders" onClick={(e) => { e.preventDefault(); nav('/reminders?new=1'); }}>Add one</a></div>}

                {d.alerts && Object.values(d.alerts).some(Boolean) && (
                  <>
                    <div className="section-title"><h2>Inventory alerts</h2>{can('manager') && <a href="/items/alerts" onClick={(e) => { e.preventDefault(); nav('/items/alerts'); }}>Settings</a>}</div>
                    <div className="list">
                      {ALERT_KINDS.filter((k) => d.alerts[k]).map((k) => (
                        <button key={k} className="row" onClick={() => nav('/items?alert=' + k)}>
                          <div className="icon-circle c-orange"><AlertTriangle size={20} /></div>
                          <div className="grow"><div className="title">{ALERT[k]}</div></div>
                          <div className="end bold">{d.alerts[k]}</div>
                        </button>
                      ))}
                    </div>
                  </>
                )}
                {d.lowStock.length > 0 && (
                  <>
                    <div className="section-title"><h2>Low stock</h2><a href="/items?stock=low" onClick={(e) => { e.preventDefault(); nav('/items?stock=low'); }}>See all</a></div>
                    <div className="list">
                      {d.lowStock.map((i) => (
                        <button key={i.id} className="row" onClick={() => nav('/items/' + i.id)}>
                          <div className="icon-circle c-orange"><AlertTriangle size={20} /></div>
                          <div className="grow"><div className="title">{i.name}</div><div className="sub">Alert at {qty(i.min_stock)} {i.unit}</div></div>
                          <div className="end bold t-red">{qty(i.stock)} {i.unit}</div>
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
              <div>
                <div className="section-title"><h2>Last 6 months</h2><div className="legend"><span><i style={{ background: 'var(--primary)' }} />Sales</span><span><i style={{ background: 'var(--accent)' }} />Purchases</span></div></div>
                <div className="card pad">
                  <div className="chart">
                    {d.chart.map((c) => (
                      <div className="col" key={c.month}>
                        <div className="bars">
                          <div className="bar s" style={{ height: `${(c.sales / max) * 100}%` }} title={`Sales ${money(c.sales)}`} />
                          <div className="bar p" style={{ height: `${(c.purchases / max) * 100}%` }} title={`Purchases ${money(c.purchases)}`} />
                        </div>
                        <div className="lbl">{['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(c.month.slice(5)) - 1]}</div>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="section-title"><h2>Recent bills</h2><a href="/bills" onClick={(e) => { e.preventDefault(); nav('/bills'); }}>See all</a></div>
                {d.recent.length ? (
                  <div className="list">
                    {d.recent.map((t) => (
                      <button key={t.id} className="row" onClick={() => nav('/bills/' + t.id)}>
                        <div className={'icon-circle ' + (t.type === 'sale' ? 'c-green' : 'c-orange')}>{t.type === 'sale' ? <Tag size={20} /> : <ShoppingCart size={20} />}</div>
                        <div className="grow"><div className="title">{t.party_name || (t.type === 'sale' ? 'Cash sale' : 'Cash purchase')}</div><div className="sub">{t.number} · {date(t.date)}</div></div>
                        <div className="end"><div className="amt">{money(t.total)}</div>{t.due > 0.004 && <div className="tiny t-red">Due {money(t.due)}</div>}</div>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="card pad">
                    <div className="small t-muted mb">No bills yet. Start by adding items or importing them.</div>
                    <div className="flex gap wrap">
                      <button className="btn small" onClick={() => nav('/items/new')}><Plus size={16} />Add item</button>
                      <button className="btn small secondary" onClick={() => nav('/settings/data?import=1')}><Upload size={16} />Import CSV</button>
                    </div>
                  </div>
                )}
              </div>
            </div>
            )}
            <div className="grid two mt2 hide-desktop">
              <button className="qa" onClick={() => nav('/expenses')}><div className="icon-circle c-orange"><Wallet size={22} /></div>Expenses</button>
              <button className="qa" onClick={() => nav('/bills')}><div className="icon-circle c-blue"><ReceiptText size={22} /></div>All bills</button>
            </div>
      </div>
    </Layout>
  );
}
