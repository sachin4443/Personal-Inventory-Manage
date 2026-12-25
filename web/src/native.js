/**
 * Bridge to the Android app (window.SHNative is injected by the app's bridge.js).
 * In a normal browser every helper falls back to web features (Web Share, downloads, WebAuthn).
 */
const N = () => (typeof window !== 'undefined' ? window.SHNative : null);
export const isApp = () => !!(N() && N().isApp);
/** A light vibration in the app ('tap' | 'success' | 'error'); nothing in a browser. Follows the phone's touch-feedback setting. */
export function haptic(kind = 'tap') { try { if (isApp() && typeof N().haptic === 'function') N().haptic(kind); } catch (e) { /* older app */ } }
let pressOn = false;
/** In the app: a light tap on the main actions (primary buttons, add to cart, wishlist), once per press. */
export function installPressHaptics() {
  if (pressOn || typeof document === 'undefined') return;
  pressOn = true;
  document.addEventListener('click', (e) => {
    const b = e.target && e.target.closest && e.target.closest('.btn:not(.secondary):not(.ghost):not(:disabled), .p-add, .wish-btn, .p-wish, .hero2-cta');
    if (b) haptic('tap');
  }, { capture: true, passive: true });
}

export function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => { const s = String(r.result); resolve(s.slice(s.indexOf(',') + 1)); };
    r.onerror = () => reject(new Error('Could not read the file.'));
    r.readAsDataURL(blob);
  });
}

function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/** Save a file to the phone/computer. */
export async function saveFile(blob, name) {
  if (isApp()) { N().saveFile({ name, mime: blob.type, base64: await blobToBase64(blob) }); return 'app'; }
  downloadBlob(blob, name);
  return 'download';
}

/** Open a PDF to look at it. */
export async function viewPdf(blob, name) {
  if (isApp()) { N().viewFile({ name, mime: blob.type || 'application/pdf', base64: await blobToBase64(blob) }); return; }
  const url = URL.createObjectURL(blob);
  const w = window.open(url, '_blank', 'noopener');
  if (!w) downloadBlob(blob, name);
  setTimeout(() => URL.revokeObjectURL(url), 120000);
}

/**
 * Share text and/or a file. target: 'whatsapp' | 'any'. phone: WhatsApp number (digits) for the browser fallback.
 * Returns what happened: 'app' | 'webshare' | 'whatsapp-link' | 'copied'.
 */
export async function share({ text = '', blob = null, name = 'file', target = 'any', phone = '' }) {
  if (isApp()) {
    N().share({ text, target, file: blob ? { name, mime: blob.type, base64: await blobToBase64(blob) } : null });
    return 'app';
  }
  const file = blob ? new File([blob], name, { type: blob.type }) : null;
  if (navigator.share && (!file || (navigator.canShare && navigator.canShare({ files: [file] })))) {
    try { await navigator.share(file ? { text, files: [file] } : { text }); return 'webshare'; }
    catch (e) { if (e && e.name === 'AbortError') return 'cancelled'; }
  }
  if (target === 'whatsapp') {
    if (blob) downloadBlob(blob, name);
    const num = String(phone || '').replace(/\D/g, '');
    window.open(`https://wa.me/${num.length === 10 ? '91' + num : num}?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
    return 'whatsapp-link';
  }
  if (blob) downloadBlob(blob, name);
  try { await navigator.clipboard.writeText(text); } catch (e) { /* ignore */ }
  return 'copied';
}

export async function copyText(text) {
  if (isApp()) { N().copy(text); return; }
  await navigator.clipboard.writeText(text);
}

export function setStatusBar(color) { if (isApp() && N().theme) N().theme(color); }

/* ---------- fingerprint (Android app) ---------- */
export const bio = {
  status: () => (isApp() && N().bio ? N().bio.status() : Promise.resolve({ available: false, enrolled: false })),
  enroll: (data) => N().bio.enroll(data),
  unlock: () => N().bio.unlock(),
  clear: () => (isApp() && N().bio ? N().bio.clear() : Promise.resolve())
};

/** Hands upcoming reminders to the app so the phone shows a notification at the right time. */
export function scheduleReminders(list) {
  if (isApp() && N().reminders) N().reminders(list.slice(0, 50).map((r) => ({ id: r.id, title: r.title, body: r.party_name || r.notes || '', at: new Date(r.due_at).getTime() })));
}

export const webauthnSupported = () => typeof window !== 'undefined' && !!window.PublicKeyCredential && window.isSecureContext && !isApp();

/* Native camera screen with offline drafts (app 3.3.0 and newer). */
export const canScan = () => isApp() && typeof N().scan === 'function';
export function openScan(bizId) { if (canScan()) N().scan({ biz: bizId || 0 }); }
/** {waiting, conflicts} drafts kept on this phone, or null outside the app / older app. */
export function draftCounts() { return canScan() && N().drafts ? N().drafts().catch(() => null) : Promise.resolve(null); }

/* Native QR scanning (app 3.4.0 and newer). */
export const canQr = () => isApp() && typeof N().qr === 'function';
/** Reads one QR label; resolves the text read ('' if cancelled). */
export function qrFind(bizId) { return N().qr({ mode: 'find', biz: bizId || 0 }).then((r) => (r && r.text) || '').catch(() => ''); }
/** Stock-take scanning with the phone camera: scans are kept on the phone and sent when online. Resolves {scanned, waiting, conflicts}. */
export function qrStocktake(bizId, stocktakeId, label) { return N().qr({ mode: 'stocktake', biz: bizId || 0, st: stocktakeId, label: label || '' }).catch(() => ({ scanned: 0, waiting: 0, conflicts: 0 })); }
