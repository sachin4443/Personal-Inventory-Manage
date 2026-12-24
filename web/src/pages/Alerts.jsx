import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle } from 'lucide-react';
import { get, put } from '../api';
import { useApp } from '../store';
import { Layout, TopBar } from '../components';
import { Btn, ErrorBox, Input, Spinner, useLoad, useAction } from '../ui';
import { ALERT } from './ItemTools';

const KINDS = ['ageing', 'unlisted', 'low', 'holds'];

/** Inventory alerts: counts (tap to see the products) and settings (owner / manager). */
export default function Alerts() {
  const nav = useNavigate();
  const { can } = useApp();
  const a = useLoad(() => get('/items/alerts'), []);
  const [f, setF] = useState(null);
  useEffect(() => { if (a.data && !f) setF({ ageingDays: String(a.data.settings.ageingDays), unlistedDays: String(a.data.settings.unlistedDays), daily: a.data.settings.daily }); }, [a.data]);
  const [busy, run] = useAction();
  const save = () => run(async () => { a.setData(await put('/items/alerts', f)); }, 'Alert settings saved');
  return (
    <Layout>
      <TopBar title="Inventory alerts" back="/items" />
      <div className="page narrow">
        <ErrorBox error={a.error} onRetry={a.reload} />
        {!a.data ? <Spinner /> : (
          <>
            <div className="list mt">
              {KINDS.map((k) => (
                <button key={k} className="row" onClick={() => nav('/items?alert=' + k)}>
                  <div className={'icon-circle ' + (a.data.counts[k] ? 'c-orange' : 'c-green')}><AlertTriangle size={20} /></div>
                  <div className="grow"><div className="title">{ALERT[k]}</div>
                    <div className="sub">{k === 'ageing' ? `In stock for more than ${a.data.settings.ageingDays} days` : k === 'unlisted' ? `Added more than ${a.data.settings.unlistedDays} days ago` : k === 'low' ? 'At or below the product\'s alert level' : 'A shop order holds the piece; confirm or cancel the order'}</div></div>
                  <div className="end bold">{a.data.counts[k]}</div>
                </button>
              ))}
            </div>
            {can('manager') && f && (
              <form className="card pad mt" onSubmit={(e) => { e.preventDefault(); save(); }}>
                <h2>Settings</h2>
                <Input label="In stock a long time after (days)" inputMode="numeric" value={f.ageingDays} onChange={(e) => setF({ ...f, ageingDays: e.target.value })} />
                <Input label="Not in the shop after (days)" inputMode="numeric" value={f.unlistedDays} onChange={(e) => setF({ ...f, unlistedDays: e.target.value })} />
                <label className="check-row"><input type="checkbox" checked={f.daily} onChange={(e) => setF({ ...f, daily: e.target.checked })} /> One notification a day with the counts (owners and managers)</label>
                <Btn className="primary block mt" busy={busy} type="submit">Save</Btn>
              </form>
            )}
          </>
        )}
      </div>
    </Layout>
  );
}
