import React, { useEffect, useRef, useState } from 'react';
import { Fingerprint, Mail, ShieldCheck } from 'lucide-react';
import { get, post, setStepUpHandler, ApiError } from './api';
import { Sheet, Btn, OtpInput } from './ui';
import { bio, isApp, webauthnSupported } from './native';

/** "Confirm it's you" before sensitive changes. Opens by itself when the server asks (see setStepUpHandler in api.js). */
export function StepUpHost() {
  const [ask, setAsk] = useState(null); // { resolve, reject }
  const [info, setInfo] = useState(null);
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [canBio, setCanBio] = useState(false);
  const ref = useRef(null); ref.current = ask;
  useEffect(() => {
    setStepUpHandler(() => new Promise((resolve, reject) => setAsk({ resolve, reject })));
    return () => setStepUpHandler(null);
  }, []);
  useEffect(() => {
    if (!ask) { setInfo(null); setCode(''); setSent(null); setMsg(''); return; }
    get('/auth/step-up').then(setInfo, () => setInfo({}));
    bio.status().then((b) => setCanBio(!!(b && b.available && b.enrolled)), () => setCanBio(false));
  }, [ask]);
  const done = () => { const a = ref.current; setAsk(null); a && a.resolve(); };
  const cancel = () => { const a = ref.current; setAsk(null); a && a.reject(new ApiError('Not confirmed – nothing was changed.', 'STEP_UP_CANCELLED', 403)); };
  const act = async (fn) => { setBusy(true); setMsg(''); try { await fn(); } catch (e) { if (e && e.code !== 'CANCELLED') setMsg(e.message || String(e)); } finally { setBusy(false); } };
  const viaFinger = () => act(async () => {
    if (isApp()) {
      const key = await bio.unlock();
      await post('/auth/step-up/device', { deviceId: key.deviceId, secret: key.secret });
    } else {
      const { startAuthentication } = await import('@simplewebauthn/browser');
      const { options, challengeId } = await post('/auth/step-up/webauthn/options', {});
      const response = await startAuthentication({ optionsJSON: options });
      await post('/auth/step-up/webauthn/verify', { challengeId, response });
    }
    done();
  });
  const sendCode = () => act(async () => { const r = await post('/auth/step-up/otp/send', {}); setSent(r); });
  const verify = (c = code) => act(async () => { await post('/auth/step-up/otp/verify', { code: c }); done(); });
  if (!ask) return null;
  const finger = (isApp() && canBio && info?.fingerprint) || (!isApp() && webauthnSupported() && info?.passkey);
  return (
    <Sheet title="Confirm it's you" onClose={cancel} center>
      <div className="stepup">
        <div className="icon-circle c-green" style={{ margin: '0 auto 8px' }}><ShieldCheck size={22} /></div>
        <p className="small t-muted center">This change is protected. Confirm it is you to go on.</p>
        {!info ? <p className="center small t-muted">…</p> : (
          <>
            {finger && <Btn className="block mb" busy={busy} onClick={viaFinger}><Fingerprint size={18} />{isApp() ? 'Use fingerprint' : 'Use passkey'}</Btn>}
            {!sent ? (
              <Btn className={'block ' + (finger ? 'secondary' : '')} busy={busy} onClick={sendCode}><Mail size={18} />Email me a code{info.email ? ` (${info.email})` : ''}</Btn>
            ) : (
              <>
                <p className="small center">Enter the 6-digit code sent to {sent.to}.</p>
                <OtpInput value={code} onChange={setCode} onComplete={(c) => verify(c)} autoFocus />
                <Btn className="block mt" busy={busy} disabled={code.length !== 6} onClick={() => verify()}>Confirm</Btn>
              </>
            )}
          </>
        )}
        {msg && <p className="small t-red center" role="alert">{msg}</p>}
        <button type="button" className="btn ghost block mt" onClick={cancel}>Cancel</button>
      </div>
    </Sheet>
  );
}
