import React, { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Inbox, Check, AlertTriangle } from 'lucide-react';
import { keepSignedIn, setKeepSignedIn } from './api';

/* ---------------- toasts ---------------- */
const ToastCtx = createContext(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }) {
  const [list, setList] = useState([]);
  // push(msg, kind, { label, onClick, ms }) – an optional button (e.g. Undo)
  const push = useCallback((msg, kind = '', action) => {
    const id = Math.random();
    const close = () => setList((l) => l.filter((t) => t.id !== id));
    setList((l) => [...l.slice(-2), { id, msg: String(msg && msg.message ? msg.message : msg), kind, action, close }]);
    setTimeout(close, (action && action.ms) || (kind === 'err' ? 5200 : 3200));
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {list.map((t) => (
          <div key={t.id} className={'toast ' + t.kind}>{t.kind === 'ok' ? <Check size={18} /> : t.kind === 'err' ? <AlertTriangle size={18} /> : null}<span>{t.msg}</span>
            {t.action && <button className="toast-act" onClick={() => { t.close(); t.action.onClick(); }}>{t.action.label}</button>}</div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

/* ---------------- sheet stack (also closed by Android Back) ---------------- */
const openSheets = [];
/** Lets a full-screen overlay (e.g. the smart camera) close with Android Back like a sheet. Returns the remover. */
export function pushBackHandler(fn) { openSheets.push(fn); return () => { const i = openSheets.lastIndexOf(fn); if (i >= 0) openSheets.splice(i, 1); }; }
export function closeTopSheet() {
  const top = openSheets[openSheets.length - 1];
  if (top) { top(); return true; }
  return false;
}

/* Keyboard use of a pop-up: focus moves into it, Tab stays inside it, Esc closes it (when asked),
   and focus goes back to what was focused before it opened. Only the top pop-up reacts. */
const dialogStack = [];
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
export function useDialogKeys(ref, { onClose, escape = false, active = true, returnTo } = {}) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!active) return undefined;
    const me = {};
    dialogStack.push(me);
    const before = document.activeElement;
    const items = () => [...(ref.current?.querySelectorAll(FOCUSABLE) || [])].filter((e) => e.offsetParent !== null || e === document.activeElement);
    const t = setTimeout(() => {
      const el = ref.current;
      if (!el || el.contains(document.activeElement)) return;
      if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
      el.focus({ preventScroll: true }); // the pop-up itself: a screen reader reads its name, the next Tab goes to its first control
    }, 30);
    const onKey = (e) => {
      if (dialogStack[dialogStack.length - 1] !== me) return;
      if (e.key === 'Escape' && escape && closeRef.current) { e.preventDefault(); closeRef.current(); return; }
      if (e.key !== 'Tab') return;
      const f = items();
      if (!f.length) { e.preventDefault(); return; }
      const at = f.indexOf(document.activeElement);
      if (e.shiftKey && at <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && (at === -1 || at === f.length - 1)) { e.preventDefault(); f[0].focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(t);
      document.removeEventListener('keydown', onKey);
      const k = dialogStack.indexOf(me); if (k >= 0) dialogStack.splice(k, 1);
      // back to what had focus; if the page behind was redrawn, to the same thing on the new page (e.g. the product's card)
      const back = () => (before && before !== document.body && document.contains(before) ? before : returnTo && returnTo());
      const el = back();
      if (el && el.focus) el.focus({ preventScroll: true });
      else if (returnTo) { // the page behind may still be loading: look again for a moment, unless the user has moved on
        let n = 0;
        const look = () => {
          if (document.activeElement && document.activeElement !== document.body) return;
          const x = back();
          if (x && x.focus) x.focus({ preventScroll: true }); else if (++n < 40) setTimeout(look, 50);
        };
        setTimeout(look, 0);
      }
    };
  }, [active]); // eslint-disable-line react-hooks/exhaustive-deps
}

export function Sheet({ title, onClose, children, footer, wide, center }) {
  const box = useRef(null);
  useDialogKeys(box);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const fn = () => closeRef.current && closeRef.current();
    openSheets.push(fn);
    const onKey = (e) => { if (e.key === 'Escape' && openSheets[openSheets.length - 1] === fn) fn(); };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    try { const a = document.activeElement; if (a && a !== document.body && /INPUT|TEXTAREA|SELECT/.test(a.tagName)) a.blur(); } catch (e) { /* ignore */ }
    return () => {
      const i = openSheets.indexOf(fn); if (i >= 0) openSheets.splice(i, 1);
      document.removeEventListener('keydown', onKey);
      if (!openSheets.length) document.body.style.overflow = '';
    };
  }, []);
  return createPortal(
    <div className={'overlay' + (center ? ' center' : '')} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose && onClose(); }}>
      <div ref={box} className="sheet" role="dialog" aria-modal="true" aria-label={title} style={wide ? { maxWidth: 760 } : undefined}>
        <div className="sheet-head">
          <h3>{title}</h3>
          {onClose && <button className="icon-btn" onClick={onClose} aria-label="Close"><X size={18} /></button>}
        </div>
        <div className="sheet-body">{children}</div>
        {footer && <div className="sheet-foot">{footer}</div>}
      </div>
    </div>,
    document.body
  );
}

/* ---------------- confirm dialog (promise based) ---------------- */
const ConfirmCtx = createContext(null);
export const useConfirm = () => useContext(ConfirmCtx);
export function ConfirmProvider({ children }) {
  const [state, setState] = useState(null);
  const ask = useCallback((opts) => new Promise((resolve) => setState({ ...opts, resolve })), []);
  const done = (v) => { const s = state; setState(null); s && s.resolve(v); };
  return (
    <ConfirmCtx.Provider value={ask}>
      {children}
      {state && (
        <Sheet center title={state.title || 'Are you sure?'} onClose={() => done(false)}
          footer={<>
            <button className="btn secondary" onClick={() => done(false)}>{state.cancel || 'Cancel'}</button>
            <button className={'btn ' + (state.danger ? 'danger' : '')} onClick={() => done(true)}>{state.ok || 'OK'}</button>
          </>}>
          <p style={{ margin: 0, whiteSpace: 'pre-line' }}>{state.message}</p>
        </Sheet>
      )}
    </ConfirmCtx.Provider>
  );
}

/* ---------------- small pieces ---------------- */
export function Spinner() { return <div className="loading"><span className="spin" /></div>; }

export function Empty({ icon: Icon = Inbox, title, text, action, color = 'c-blue' }) {
  return (
    <div className="empty">
      <div className={'icon-circle ' + color}><Icon size={28} /></div>
      {title && <h3>{title}</h3>}
      {text && <div className="small">{text}</div>}
      {action && <div className="mt2">{action}</div>}
    </div>
  );
}

/** The one button: variant primary (default) | secondary | small | icon; busy = spinner (same width, aria-busy);
 *  done = a short tick (e.g. after add to cart). `as` renders a link (a / Link) with the same look. */
export const Btn = React.forwardRef(function Btn({ busy, done, variant, as: As = 'button', children, className = '', ...rest }, ref) {
  const v = variant === 'secondary' ? ' secondary' : variant === 'small' ? ' small' : variant === 'icon' ? ' icon' : '';
  const cls = 'btn fx' + v + (busy ? ' is-busy' : '') + (done && !busy ? ' is-done' : '') + (className ? ' ' + className : '');
  const extra = As === 'button' ? { disabled: busy || rest.disabled } : {}; // type as given (a form's Btn submits, as before)
  return (
    <As ref={ref} {...rest} {...extra} className={cls} aria-busy={busy || undefined}>
      <span className="btn-in">{children}</span>
      {busy ? <span className="btn-state" aria-hidden="true"><span className="spin" /></span>
        : done ? <span className="btn-state" aria-hidden="true"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg></span> : null}
    </As>
  );
});

/** A short "done" flash for a button: [done, flash()]. */
export function useDone(ms = 1400) {
  const [done, setDone] = useState(false);
  const t = useRef(0);
  useEffect(() => () => clearTimeout(t.current), []);
  const flash = useCallback(() => { setDone(true); clearTimeout(t.current); t.current = setTimeout(() => setDone(false), ms); }, [ms]);
  return [done, flash];
}

export function Field({ label, hint, children, error, htmlFor }) {
  return (
    <div className={'field' + (error ? ' has-err' : '')}>
      {label && <label htmlFor={htmlFor}>{label}</label>}
      {children}
      {error ? <div className="hint t-red" id={htmlFor ? `${htmlFor}-msg` : undefined} role="alert">{error}</div> : hint ? <div className="hint" id={htmlFor ? `${htmlFor}-msg` : undefined}>{hint}</div> : null}
    </div>
  );
}

export function Input({ label, hint, icon: Icon, suffix, className = '', id, as, error, inputRef, ...rest }) {
  const auto = useId();
  const fid = id || auto;
  const aria = { 'aria-invalid': error ? true : undefined, 'aria-describedby': error || hint ? `${fid}-msg` : undefined };
  const el = as === 'textarea'
    ? <textarea id={fid} className={'input ' + className} {...aria} {...rest} />
    : <input id={fid} ref={inputRef} className={'input ' + className} {...aria} {...rest} />;
  return (
    <Field label={label} hint={hint} htmlFor={fid} error={error}>
      {Icon || suffix ? <div className="input-wrap">{Icon && <Icon size={18} />}{el}{suffix && <span className="suffix">{suffix}</span>}</div> : el}
    </Field>
  );
}

export function Select({ label, hint, options, id, ...rest }) {
  const auto = useId();
  const fid = id || auto;
  return (
    <Field label={label} hint={hint} htmlFor={fid}>
      <select id={fid} className="input" {...rest}>
        {options.map((o) => (typeof o === 'string' ? <option key={o} value={o}>{o}</option> : <option key={String(o.value)} value={o.value}>{o.label}</option>))}
      </select>
    </Field>
  );
}

export function Switch({ checked, onChange, label, hint }) {
  return (
    <label className="flex gap" style={{ padding: '10px 0', cursor: 'pointer' }}>
      <span className="grow" style={{ flex: 1 }}><div style={{ fontWeight: 600 }}>{label}</div>{hint && <div className="small t-muted">{hint}</div>}</span>
      <span className="switch"><input type="checkbox" checked={!!checked} onChange={(e) => onChange(e.target.checked)} /><span /></span>
    </label>
  );
}

export function Seg({ value, onChange, options }) {
  return (
    <div className="seg" role="tablist">
      {options.map((o) => <button key={o.value} type="button" role="tab" aria-selected={value === o.value} className={value === o.value ? 'on' : ''} onClick={() => onChange(o.value)}>{o.label}</button>)}
    </div>
  );
}

export function Chips({ value, onChange, options }) {
  return (
    <div className="chips">
      {options.map((o) => <button key={o.value} type="button" className={'chip ' + (value === o.value ? 'on' : '')} onClick={() => onChange(o.value)}>{o.label}</button>)}
    </div>
  );
}

/** Six-box code input. */
export function OtpInput({ value, onChange, onComplete, autoFocus }) {
  const refs = useRef([]);
  const digits = (value + '      ').slice(0, 6).split('');
  const set = (i, ch) => {
    const arr = digits.map((d) => (d === ' ' ? '' : d));
    arr[i] = ch;
    const v = arr.join('').slice(0, 6);
    onChange(v);
    if (v.length === 6 && !arr.includes('')) onComplete && onComplete(v);
  };
  return (
    <div className="otp" onPaste={(e) => {
      const t = (e.clipboardData.getData('text') || '').replace(/\D/g, '').slice(0, 6);
      if (t) { e.preventDefault(); onChange(t); if (t.length === 6) onComplete && onComplete(t); refs.current[Math.min(t.length, 5)]?.focus(); }
    }}>
      {digits.map((d, i) => (
        <input key={i} ref={(el) => (refs.current[i] = el)} inputMode="numeric" autoComplete={i === 0 ? 'one-time-code' : 'off'} maxLength={1} aria-label={`Digit ${i + 1}`}
          autoFocus={autoFocus && i === 0} value={d === ' ' ? '' : d}
          onChange={(e) => {
            const ch = e.target.value.replace(/\D/g, '');
            if (ch.length > 1) { const t = ch.slice(0, 6); onChange(t); if (t.length === 6) onComplete && onComplete(t); return; }
            set(i, ch); if (ch && i < 5) refs.current[i + 1]?.focus();
          }}
          onKeyDown={(e) => { if (e.key === 'Backspace' && !digits[i].trim() && i > 0) refs.current[i - 1]?.focus(); }} />
      ))}
    </div>
  );
}

/** Uses a promise-returning action with busy state and toast on error. */
export function useAction() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = useCallback(async (fn, okMsg) => {
    setBusy(true);
    try { const r = await fn(); if (okMsg) toast(okMsg, 'ok'); return r; }
    catch (e) { toast(e, 'err'); return undefined; }
    finally { setBusy(false); }
  }, [toast]);
  return [busy, run];
}

/** Loads data from an async function; reload() refetches. */
export function useLoad(fn, deps = []) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const seq = useRef(0);
  const load = useCallback(async () => {
    const my = ++seq.current;
    setState((s) => ({ ...s, loading: true }));
    try { const data = await fn(); if (my === seq.current) setState({ data, error: null, loading: false }); }
    catch (error) { if (my === seq.current) setState({ data: null, error, loading: false }); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => { load(); }, [load]);
  return { ...state, reload: load, setData: (d) => setState((s) => ({ ...s, data: typeof d === 'function' ? d(s.data) : d })) };
}

export function ErrorBox({ error, onRetry }) {
  if (!error) return null;
  return (
    <div className="danger-box mt">
      {error.message || String(error)}
      {onRetry && <div className="mt"><button className="btn small secondary" onClick={onRetry}>Try again</button></div>}
    </div>
  );
}

/** Tick box on sign-in screens: stay signed in, or sign out when the app / browser is closed. */
export function KeepSignedIn({ compact }) {
  const [on, setOn] = React.useState(keepSignedIn());
  if (compact) return (
    <label className="keep-signed compact" title={on ? 'Stays signed in on this device' : 'Signed out when you close the app'}>
      <input type="checkbox" checked={on} onChange={(e) => { setKeepSignedIn(e.target.checked); setOn(e.target.checked); }} />
      <span>Keep me signed in</span>
    </label>
  );
  return (
    <label className="keep-signed">
      <input type="checkbox" checked={on} onChange={(e) => { setKeepSignedIn(e.target.checked); setOn(e.target.checked); }} />
      <span><b>Keep me signed in</b><small>{on ? 'Stays signed in on this device. Use only on your own phone / computer.' : 'You are signed out when you close the app or browser.'}</small></span>
    </label>
  );
}
