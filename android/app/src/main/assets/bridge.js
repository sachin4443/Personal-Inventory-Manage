/*
 * bridge.js - injected by the 369numis Android app (WebViewCompat.addDocumentStartJavaScript)
 * into pages of the app's own server only (https://<APP_HOST>, main frame).
 *
 * It defines window.SHNative, which the web app (web/src/native.js) uses when it runs inside the app:
 *   isApp                      true
 *   saveFile({name,mime,base64}) save to Downloads
 *   viewFile({name,mime,base64}) open a PDF in the in-app viewer
 *   share({text,target,file})  Android share sheet / WhatsApp directly
 *   copy(text)                 clipboard
 *   theme('#RRGGBB')           status-bar colour follows the page's top bar
 *   bio.status/enroll/unlock/clear  fingerprint sign-in (promises)
 *   reminders(list)            phone notifications for upcoming reminders
 *   scan({biz})                native camera screen; photos + details kept as offline drafts until uploaded
 *   drafts()                   {waiting, conflicts} offline drafts on this phone (promise)
 *   qr({mode,biz,st,label})    native QR scanning (app 3.4.0+): mode 'find' → {text}; 'stocktake' → scans queued on
 *                              the phone and sent when online; resolves {scanned, waiting, conflicts} when closed
 * The hardware Back button asks window.SHBack() (set by the web app) first.
 * It also reports the current look's colours (background, gold, text) so the next launch screen matches.
 *
 * Messages go through the "SHAndroid" object that androidx.webkit injects only into pages of the
 * app's origin; native code checks the origin again.
 */
(function () {
  'use strict';
  if (window.SHNative) return;
  var NATIVE = window.SHAndroid;
  if (!NATIVE || typeof NATIVE.postMessage !== 'function') return;

  var CHUNK = 512 * 1024;           // base64 characters per message
  var MAX_BYTES = 25 * 1024 * 1024; // refuse anything larger

  function send(obj) { try { NATIVE.postMessage(JSON.stringify(obj)); } catch (e) { /* ignore */ } }

  /* ---------- files, in chunks ---------- */
  var seq = 0;
  function sendB64(kind, name, mime, b64, extra) {
    if (!b64) return;
    if (b64.length / 4 * 3 > MAX_BYTES) { send({ t: 'error', message: 'File is larger than 25 MB.' }); return; }
    var id = 'f' + Date.now() + '_' + (++seq);
    var total = Math.max(1, Math.ceil(b64.length / CHUNK));
    for (var i = 0; i < total; i++) {
      var m = { t: 'file', id: id, kind: kind, name: String(name || 'download').slice(0, 150),
        mime: mime || 'application/octet-stream', seq: i, total: total, data: b64.slice(i * CHUNK, (i + 1) * CHUNK) };
      if (extra) { m.text = extra.text; m.target = extra.target; }
      send(m);
    }
  }

  /* ---------- request / reply (fingerprint) ---------- */
  var rid = 0;
  var waiting = {};
  function call(op, data, t) {
    return new Promise(function (resolve, reject) {
      var id = ++rid;
      waiting[id] = { resolve: resolve, reject: reject };
      send({ t: t || 'bio', op: op, id: id, data: data || null });
    });
  }

  function cleanTarget(t) { return t === 'whatsapp' ? 'whatsapp' : 'any'; }

  window.SHNative = Object.freeze({
    isApp: true,
    saveFile: function (f) { f = f || {}; sendB64('download', f.name, f.mime, f.base64); },
    viewFile: function (f) { f = f || {}; sendB64('view', f.name, f.mime || 'application/pdf', f.base64); },
    share: function (o) {
      o = o || {};
      var text = String(o.text || '').slice(0, 5000), target = cleanTarget(o.target), f = o.file;
      if (f && typeof f.base64 === 'string' && f.base64) sendB64('share', f.name || 'file', f.mime, f.base64, { text: text, target: target });
      else if (text) send({ t: 'shareText', text: text, target: target });
    },
    copy: function (text) { send({ t: 'copy', text: String(text || '').slice(0, 5000) }); },
    haptic: function (kind) { send({ t: 'haptic', kind: kind === 'error' || kind === 'success' ? kind : 'tap' }); },
    theme: function (color) { if (typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color)) send({ t: 'theme', color: color }); },
    bio: Object.freeze({
      status: function () { return call('status'); },
      enroll: function (d) { d = d || {}; return call('enroll', { deviceId: d.deviceId, secret: d.secret, email: d.email || '' }); },
      unlock: function () { return call('unlock'); },
      clear: function () { return call('clear'); }
    }),
    scan: function (o) { send({ t: 'scan', biz: Math.max(0, Number((o && o.biz) || 0) || 0) }); },
    drafts: function () { return call('count', null, 'drafts'); },
    qr: function (o) {
      o = o || {};
      var mode = o.mode === 'stocktake' ? 'stocktake' : 'find';
      return call(mode, { mode: mode, biz: Math.max(0, Number(o.biz) || 0), st: Math.max(0, Number(o.st) || 0), label: String(o.label || '').slice(0, 80) }, 'qr');
    },
    reminders: function (list) {
      var out = [];
      (Array.isArray(list) ? list : []).slice(0, 50).forEach(function (r) {
        if (r && r.id && r.at && r.title) out.push({ id: Number(r.id), title: String(r.title).slice(0, 150), body: String(r.body || '').slice(0, 200), at: Number(r.at) });
      });
      send({ t: 'reminders', list: out });
    }
  });

  /* ---------- clipboard (WebView often lacks it) ---------- */
  try {
    if (!navigator.clipboard || !navigator.clipboard.writeText) {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: function (text) { send({ t: 'copy', text: String(text).slice(0, 5000) }); return Promise.resolve(); } }
      });
    }
  } catch (e) { /* ignore */ }

  /* ---------- messages from native ---------- */
  NATIVE.onmessage = function (ev) {
    var m;
    try { m = JSON.parse(ev.data); } catch (e) { return; }
    if (m.t === 'reply') {
      var w = waiting[m.id];
      if (!w) return;
      delete waiting[m.id];
      if (m.ok) w.resolve(m.data || {});
      else {
        var err = new Error(m.error === 'CANCELLED' ? 'Cancelled.' : (m.error || 'Fingerprint failed.'));
        err.code = m.error === 'CANCELLED' ? 'CANCELLED' : 'BIO';
        w.reject(err);
      }
    } else if (m.t === 'back') {
      var handled = false;
      try { handled = typeof window.SHBack === 'function' && window.SHBack() === true; } catch (e) { handled = false; }
      send({ t: 'back-result', id: m.id, handled: handled });
    }
  };

  /* ---------- ready: the React app has drawn its first screen ---------- */
  var tries = 0;
  var timer = setInterval(function () {
    tries++;
    var root = document.getElementById('root');
    var drawn = root && root.firstElementChild && !root.firstElementChild.classList.contains('boot');
    if (drawn || tries > 120) { clearInterval(timer); send({ t: 'app-ready' }); watchLook(); }
  }, 100);

  /* ---------- launch-screen colours: the look's background, gold and text, kept by the app for its next cold start ---------- */
  function hex(c) {
    var m = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/.exec(String(c || '').trim());
    if (!m || (m[4] !== undefined && Number(m[4]) < 0.5)) return null;
    return '#' + [m[1], m[2], m[3]].map(function (x) { return ('0' + Math.min(255, Number(x)).toString(16)).slice(-2); }).join('');
  }
  function cssColor(name) {
    var v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    if (/^#[0-9a-f]{6}$/i.test(v)) return v;
    if (/^#[0-9a-f]{3}$/i.test(v)) return '#' + v[1] + v[1] + v[2] + v[2] + v[3] + v[3];
    return hex(v);
  }
  var lastLook = '';
  function reportLook() {
    try {
      var body = document.body; if (!body) return;
      var bs = getComputedStyle(body);
      var bg = cssColor('--g-bg') || hex(bs.backgroundColor);
      var gold = cssColor('--g-gold') || cssColor('--mono-ring') || '#c6a15b';
      var ink = cssColor('--g-text') || hex(bs.color);
      if (!bg || !ink) return;
      var look = document.documentElement.getAttribute('data-look') || '';
      if (look !== 'pearl' && look !== 'green' && look !== 'black') look = '';
      var key = [bg, gold, ink, look].join('|');
      if (key === lastLook) return;
      lastLook = key;
      send({ t: 'splash', bg: bg.toLowerCase(), gold: gold.toLowerCase(), ink: ink.toLowerCase(), look: look });
    } catch (e) { /* ignore */ }
  }
  function watchLook() {
    reportLook();
    var due = 0;
    try {
      new MutationObserver(function () { clearTimeout(due); due = setTimeout(reportLook, 400); })
        .observe(document.documentElement, { attributes: true, attributeFilter: ['data-look', 'data-theme', 'data-brand', 'data-ed', 'data-preset', 'class', 'style'] });
    } catch (e) { /* ignore */ }
  }
})();
