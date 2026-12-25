/** Fetch wrapper for /api: JSON in/out, CSRF header, active business, friendly errors. */
let businessId = null;
let onUnauthorized = null;

export function setBusiness(id) { businessId = id || null; try { window.__shBizHeader = businessId ? String(businessId) : ''; } catch (e) { /* no window */ } }
export function setUnauthorizedHandler(fn) { onUnauthorized = fn; }
/* "Confirm it's you": the server answers STEP_UP before a sensitive action; the handler asks the user (fingerprint,
   passkey or email code) and resolves when done, then the request is sent once more. */
let onStepUp = null; let stepUpWaiting = null;
export function setStepUpHandler(fn) { onStepUp = fn; }

export class ApiError extends Error {
  constructor(message, code, status, extra) { super(message); this.code = code; this.status = status; this.extra = extra; }
}

/** "Keep me signed in" on this device (else the sign-in ends when the app / browser is closed). */
export function keepSignedIn() { try { return localStorage.getItem('sh-remember') === '1'; } catch (e) { return false; } }
export function setKeepSignedIn(on) { try { if (on) localStorage.setItem('sh-remember', '1'); else localStorage.removeItem('sh-remember'); } catch (e) { /* private mode */ } }

function headers(extra) {
  const h = { 'X-SH': '1', ...extra };
  if (keepSignedIn()) h['X-Remember'] = '1';
  if (businessId) h['X-Business'] = String(businessId);
  return h;
}

async function handle(res) {
  const type = res.headers.get('content-type') || '';
  if (type.includes('application/json')) {
    const j = await res.json();
    if (j.ok) return j.data;
    const e = j.error || {};
    if (res.status === 401 && onUnauthorized) onUnauthorized();
    throw new ApiError(e.message || 'Something went wrong.', e.code, res.status, e.extra);
  }
  if (!res.ok) throw new ApiError(res.status === 502 || res.status === 503 ? 'The server is not reachable right now. Please try again.' : `Request failed (${res.status}).`, 'HTTP', res.status);
  return res;
}

export async function api(method, url, body, opts) {
  try { return await send(method, url, body, opts); } catch (e) {
    if (!(e instanceof ApiError) || e.code !== 'STEP_UP' || !onStepUp) throw e;
    stepUpWaiting = stepUpWaiting || Promise.resolve(onStepUp()).finally(() => { stepUpWaiting = null; });
    await stepUpWaiting; // throws when the user cancels
    return send(method, url, body, opts);
  }
}

async function send(method, url, body, opts) {
  let res;
  try {
    res = await fetch('/api' + url, {
      method, credentials: 'same-origin', keepalive: !!(opts && opts.keepalive), // keepalive: still sent if the page is left right away
      headers: headers({ ...(body !== undefined && !(body instanceof FormData) ? { 'Content-Type': typeof body === 'string' ? 'text/csv' : 'application/json' } : {}), ...((opts && opts.headers) || {}) }),
      body: body === undefined ? undefined : body instanceof FormData || typeof body === 'string' ? body : JSON.stringify(body)
    });
  } catch (e) {
    throw new ApiError(navigator.onLine === false ? 'You are offline. Check your internet connection.' : 'Could not reach the server. Please try again.', 'NETWORK', 0);
  }
  return handle(res);
}

/** POSTs JSON and reads a server-sent-events reply: onEvent(name, data) for each event. A JSON reply (an error) throws. */
export async function postStream(url, body, onEvent, opts = {}) {
  let res;
  try {
    res = await fetch('/api' + url, { method: 'POST', credentials: 'same-origin', signal: opts.signal, headers: headers({ 'Content-Type': 'application/json', Accept: 'text/event-stream', ...(opts.headers || {}) }), body: JSON.stringify(body || {}) });
  } catch (e) {
    if (e && e.name === 'AbortError') throw e;
    throw new ApiError(navigator.onLine === false ? 'You are offline. Check your internet connection.' : 'Could not reach the server. Please try again.', 'NETWORK', 0);
  }
  if (!(res.headers.get('content-type') || '').includes('text/event-stream') || !res.body) { await handle(res); throw new ApiError('Unexpected reply.', 'HTTP', res.status); }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let k;
    while ((k = buf.indexOf('\n\n')) >= 0) {
      const block = buf.slice(0, k); buf = buf.slice(k + 2);
      const ev = /^event: (.*)$/m.exec(block); const da = /^data: (.*)$/m.exec(block);
      if (ev && da) { let d; try { d = JSON.parse(da[1]); } catch (e) { d = {}; } onEvent(ev[1], d); }
    }
  }
}

export const get = (u) => api('GET', u);
export const post = (u, b, opts) => api('POST', u, b === undefined ? {} : b, opts);
export const put = (u, b) => api('PUT', u, b);
export const del = (u, b) => api('DELETE', u, b);

/** Downloads a binary (PDF, CSV) as a Blob with its file name. With a body it POSTs JSON (for example an invoice preview). */
export async function getBlob(url, body) {
  let res;
  try {
    res = await fetch('/api' + url, body === undefined ? { credentials: 'same-origin', headers: headers() }
      : { method: 'POST', credentials: 'same-origin', headers: headers({ 'Content-Type': 'application/json' }), body: JSON.stringify(body) });
  }
  catch (e) { throw new ApiError('Could not reach the server. Please try again.', 'NETWORK', 0); }
  if ((res.headers.get('content-type') || '').includes('application/json')) await handle(res);
  if (!res.ok) throw new ApiError(`Download failed (${res.status}).`, 'HTTP', res.status);
  const cd = res.headers.get('content-disposition') || '';
  const m = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(cd);
  const name = m ? decodeURIComponent(m[1]) : 'download';
  return { blob: await res.blob(), name };
}

/** Adds the active business to a URL used by <img> (it cannot send headers). */
export function withBiz(url) { return businessId ? url + (url.includes('?') ? '&' : '?') + 'b=' + businessId : url; }

/** URL for <img>/<a> of an uploaded file (cookie-authenticated, business-scoped by query). */
export function fileUrl(id, thumb) {
  return `/api/files/${id}${thumb ? '/thumb' : ''}${businessId ? `?b=${businessId}` : ''}`;
}

/** POST of a form with upload progress (0-1). Network problems are thrown with code 'NETWORK' so callers can retry. */
export function postForm(url, fd, onProgress) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('POST', '/api' + url);
    x.withCredentials = true;
    for (const [k, v] of Object.entries(headers())) x.setRequestHeader(k, v);
    if (onProgress && x.upload) x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    x.onerror = () => reject(new ApiError(navigator.onLine === false ? 'You are offline. Check your internet connection.' : 'Could not reach the server.', 'NETWORK', 0));
    x.ontimeout = () => reject(new ApiError('The upload took too long.', 'NETWORK', 0));
    x.timeout = 180000;
    x.onload = () => {
      let j = null;
      try { j = JSON.parse(x.responseText); } catch (e) { /* not JSON */ }
      if (j && j.ok) return resolve(j.data);
      if (x.status === 401 && onUnauthorized) onUnauthorized();
      const e = (j && j.error) || {};
      reject(new ApiError(e.message || (x.status >= 500 ? 'The server is not reachable right now.' : `Request failed (${x.status}).`), e.code || (x.status >= 500 ? 'NETWORK' : 'HTTP'), x.status, e.extra));
    };
    x.send(fd);
  });
}
