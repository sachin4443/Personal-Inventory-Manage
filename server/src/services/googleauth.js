'use strict';
/* Google sign-in (OAuth 2.0 authorization code flow with PKCE, done on the server).
   Only the "openid email profile" scopes are asked for. The ID token Google returns is checked here, on the server:
   RS256 signature against Google's published keys, issuer, audience (our client ID), expiry and the nonce we sent.
   The client secret never leaves the server. */
const crypto = require('crypto');

let keys = { at: 0, list: [] };
async function googleKeys(certsUrl, force) {
  if (!force && keys.list.length && Date.now() - keys.at < 3600e3) return keys.list;
  const r = await fetch(certsUrl, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error('Google keys could not be loaded.');
  const j = await r.json();
  keys = { at: Date.now(), list: Array.isArray(j.keys) ? j.keys : [] };
  return keys.list;
}

const b64json = (s) => JSON.parse(Buffer.from(s, 'base64url').toString('utf8'));

/** Returns the checked claims of a Google ID token, or throws. */
async function verifyIdToken(token, { clientId, nonce, certsUrl, now = Date.now() }) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) throw new Error('Bad Google token.');
  const head = b64json(parts[0]);
  const claims = b64json(parts[1]);
  if (head.alg !== 'RS256' || !head.kid) throw new Error('Bad Google token.');
  let jwk = (await googleKeys(certsUrl)).find((k) => k.kid === head.kid);
  if (!jwk) jwk = (await googleKeys(certsUrl, true)).find((k) => k.kid === head.kid); // Google rotated its keys
  if (!jwk) throw new Error('Unknown Google key.');
  const key = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  const ok = crypto.verify('RSA-SHA256', Buffer.from(parts[0] + '.' + parts[1]), key, Buffer.from(parts[2], 'base64url'));
  if (!ok) throw new Error('Bad Google token signature.');
  if (!['accounts.google.com', 'https://accounts.google.com'].includes(claims.iss)) throw new Error('Wrong token issuer.');
  if (claims.aud !== clientId) throw new Error('Token is for another app.');
  const t = Math.floor(now / 1000);
  if (!(Number(claims.exp) > t - 60)) throw new Error('Google token expired.');
  if (Number(claims.iat) > t + 300) throw new Error('Google token from the future.');
  if (nonce && claims.nonce !== nonce) throw new Error('Google token nonce mismatch.');
  if (!claims.sub) throw new Error('Bad Google token.');
  return claims;
}

const pkce = () => {
  const verifier = crypto.randomBytes(32).toString('base64url');
  return { verifier, challenge: crypto.createHash('sha256').update(verifier).digest('base64url') };
};

/** Short-lived memory stores: flows in progress (10 min) and one-time sign-in tickets (2 min). */
function store(ttlMs, max = 5000) {
  const m = new Map();
  const sweep = () => { const n = Date.now(); for (const [k, v] of m) if (v.exp < n) m.delete(k); };
  return {
    put(k, v) { if (m.size >= max) sweep(); if (m.size >= max) m.delete(m.keys().next().value); m.set(k, { ...v, exp: Date.now() + ttlMs }); },
    take(k) { const v = m.get(k); m.delete(k); return v && v.exp >= Date.now() ? v : null; },
    clear() { m.clear(); }
  };
}

module.exports = { verifyIdToken, pkce, store, _resetKeys: () => { keys = { at: 0, list: [] }; } };
