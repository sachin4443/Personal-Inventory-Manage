/*
 * bridge.js — injected by the Android app (WebViewCompat.addDocumentStartJavaScript)
 * into the Apps Script sandbox frames of the EXISTING, UNMODIFIED web app.
 *
 * It does not change any business logic, permission or API call. It only routes
 * browser features that Android WebView lacks to native code:
 *   - <a download href="blob:..."> downloads  → saved to Downloads by the app
 *   - <iframe src="blob:...pdf"> PDF viewing   → native PDF viewer (view-only, screenshot-protected)
 *   - navigator.clipboard.writeText            → Android clipboard
 *   - sessionStorage "pi_session" token        → mirrored to encrypted storage so the user
 *                                                stays signed in across app restarts
 *                                                (the server still validates/expires it)
 *   - hardware Back button                     → closes dialogs / menus / goes to the home screen
 *   - window.PIAndroidShare({target, text, file}) → Android share sheet / WhatsApp (v1.1 web app;
 *                                                older web apps simply never call it)
 *   - window.PIAndroidTheme('#RRGGBB')         → status-bar / background colour of the v1.2 phone layout
 *   - window.PIBack()  (v1.2 phone layout)     → asked first when Back is pressed
 *   - hides the two Google sign-in options that cannot work inside an Android WebView
 *
 * Messages go through the "PIAndroid" object that androidx.webkit injects only into
 * frames whose origin is https://*.googleusercontent.com; native code re-checks the origin.
 */
(function () {
  'use strict';
  if (window.__piBridgeInstalled) return;
  var testMode = !!window.__PI_BRIDGE_TEST__;
  if (!testMode && !/-script\.googleusercontent\.com$/.test(location.hostname)) return;
  var NATIVE = window.PIAndroid;
  if (!NATIVE || typeof NATIVE.postMessage !== 'function') return;
  window.__piBridgeInstalled = true;

  var TOKEN_KEY = 'pi_session';
  var CHUNK = 512 * 1024;           // base64 characters per message
  var MAX_BYTES = 25 * 1024 * 1024; // refuse anything larger

  function send(obj) { try { NATIVE.postMessage(JSON.stringify(obj)); } catch (e) { /* ignore */ } }

  /* ---------- keep a reference to every Blob behind a blob: URL ---------- */
  var blobs = new Map();
  var origCreate = URL.createObjectURL;
  var origRevoke = URL.revokeObjectURL;
  URL.createObjectURL = function (obj) {
    var url = origCreate.apply(URL, arguments);
    if (obj instanceof Blob) blobs.set(url, obj);
    return url;
  };
  URL.revokeObjectURL = function (url) {
    setTimeout(function () { blobs.delete(url); }, 120000); // the app revokes after 30 s; we may still need it
    return origRevoke.apply(URL, arguments);
  };

  /* ---------- send a Blob to native, in chunks ---------- */
  var seq = 0;
  function sendB64(kind, name, mime, b64, extra) {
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
  function sendBlob(kind, name, blob) {
    if (blob.size > MAX_BYTES) { send({ t: 'error', message: 'File is larger than 25 MB.' }); return; }
    var reader = new FileReader();
    reader.onload = function () {
      var data = String(reader.result);
      sendB64(kind, name, blob.type, data.slice(data.indexOf(',') + 1));
    };
    reader.onerror = function () { send({ t: 'error', message: 'Could not read the file.' }); };
    reader.readAsDataURL(blob);
  }

  /* ---------- downloads: <a download href="blob:..."> ---------- */
  function tryDownload(a) {
    var href = a.href || '';
    if (!a.hasAttribute('download') || href.indexOf('blob:') !== 0) return false;
    var blob = blobs.get(href);
    if (!blob) { send({ t: 'error', message: 'Download is no longer available. Please try again.' }); return true; }
    sendBlob('download', a.getAttribute('download') || 'download', blob);
    return true;
  }
  var origClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (tryDownload(this)) return;
    return origClick.apply(this, arguments);
  };
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a[download]') : null;
    if (a && tryDownload(a)) { e.preventDefault(); e.stopPropagation(); }
  }, true);

  /* ---------- PDF viewing: <iframe src="blob:..."> of a PDF ---------- */
  var origSetAttribute = Element.prototype.setAttribute;
  Element.prototype.setAttribute = function (name, value) {
    if (this.tagName === 'IFRAME' && String(name).toLowerCase() === 'src' && String(value).indexOf('blob:') === 0) {
      var blob = blobs.get(String(value));
      if (blob && /pdf/i.test(blob.type)) {
        var frame = this;
        // The app sets "title" (file name) right after "src": read it on the next tick.
        setTimeout(function () { openPdf(frame, blob, frame.getAttribute('title') || 'document.pdf'); }, 0);
        return; // never load the blob in WebView (it cannot render PDFs)
      }
    }
    return origSetAttribute.apply(this, arguments);
  };
  function openPdf(frame, blob, name) {
    sendBlob('view', name, blob);
    var note = document.createElement('div');
    note.style.cssText = 'padding:24px;text-align:center;';
    var p = document.createElement('p');
    p.textContent = 'Opened in the PDF viewer.';
    var btn = document.createElement('button');
    btn.className = 'btn btn-secondary';
    btn.textContent = 'Open PDF again';
    btn.addEventListener('click', function () { sendBlob('view', name, blob); });
    note.appendChild(p); note.appendChild(btn);
    if (frame.parentNode) { frame.parentNode.insertBefore(note, frame); frame.style.display = 'none'; }
  }

  /* ---------- native share (WhatsApp / any app) ---------- */
  function cleanTarget(t) { return t === 'whatsapp' ? 'whatsapp' : 'any'; }
  /* v1.2: the phone layout tells the app which colour its top bar has (status bar follows it). */
  window.PIAndroidTheme = function (color) {
    if (typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color)) send({ t: 'theme', color: color });
  };

  window.PIAndroidShare = function (o) {
    o = o || {};
    var text = String(o.text || '').slice(0, 5000), target = cleanTarget(o.target);
    var f = o.file;
    if (f && typeof f.base64 === 'string' && f.base64) {
      sendB64('share', f.name || 'file', f.mime, f.base64, { text: text, target: target });
    } else if (text) {
      send({ t: 'shareText', text: text, target: target });
    }
  };

  /* ---------- clipboard ---------- */
  try {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: function (text) { send({ t: 'copy', text: String(text).slice(0, 5000) }); return Promise.resolve(); },
        readText: function () { return Promise.reject(new Error('not allowed')); }
      }
    });
  } catch (e) { /* ignore */ }

  /* ---------- session token mirroring ---------- */
  var origSetItem = Storage.prototype.setItem;
  var origRemoveItem = Storage.prototype.removeItem;
  function isSessionStore(s) { try { return s === window.sessionStorage; } catch (e) { return false; } }
  Storage.prototype.setItem = function (k, v) {
    var r = origSetItem.apply(this, arguments);
    if (k === TOKEN_KEY && isSessionStore(this)) send({ t: 'session', token: String(v) });
    return r;
  };
  Storage.prototype.removeItem = function (k) {
    var r = origRemoveItem.apply(this, arguments);
    if (k === TOKEN_KEY && isSessionStore(this)) send({ t: 'session', token: null });
    return r;
  };
  function restoreToken(token) {
    try {
      if (token && /^[a-f0-9]{40,128}$/.test(token) && !window.sessionStorage.getItem(TOKEN_KEY)) {
        origSetItem.call(window.sessionStorage, TOKEN_KEY, token);
      }
    } catch (e) { /* storage blocked */ }
  }

  /* ---------- hardware Back button ---------- */
  function findButton(root, prefix) {
    var list = (root || document).querySelectorAll('button');
    for (var i = 0; i < list.length; i++) if ((list[i].textContent || '').trim().indexOf(prefix) === 0) return list[i];
    return null;
  }
  function handleBack() {
    if (typeof window.PIBack === 'function') {                        // 0. v1.2 phone layout has its own back stack
      try { return window.PIBack() === true; } catch (e) { /* fall through to the generic rules */ }
    }
    var modalRoot = document.getElementById('modalRoot');
    if (!modalRoot) return false;
    if (modalRoot.firstChild) {                                      // 1. close an open dialog
      var close = modalRoot.querySelector('.modal-head button');
      if (close) close.click(); else while (modalRoot.firstChild) modalRoot.removeChild(modalRoot.firstChild);
      return true;
    }
    var nav = document.getElementById('sidenav');
    if (nav && nav.classList.contains('open')) { nav.classList.remove('open'); return true; } // 2. close the menu
    var app = document.getElementById('app');
    var backBtn = findButton(app, '←');                          // 3. "← Inventory" on item pages
    if (backBtn) { backBtn.click(); return true; }
    if (document.querySelector('#app input[name=code]')) {           // 4. OTP step → back to email step
      var other = findButton(app, 'Use a different email');
      if (other) { other.click(); return true; }
    }
    if (nav && !nav.classList.contains('hidden')) {                  // 5. any page → home page
      var links = nav.querySelectorAll('a[data-route]');
      var active = nav.querySelector('a.active');
      if (links.length && active !== links[0]) { links[0].click(); return true; }
    }
    return false;                                                    // 6. let Android exit
  }

  /* ---------- styling tweaks for the app container ---------- */
  function addStyle() {
    if (document.getElementById('pi-android-style')) return;
    var s = document.createElement('style');
    s.id = 'pi-android-style';
    // Google sign-in cannot work inside Android WebView (Google blocks embedded sign-in),
    // so only the email-code login is shown in the app.
    s.textContent = '.center-card .divider, .center-card .divider ~ * { display: none !important; }' +
      ' input, select, textarea { font-size: 16px; }';
    (document.head || document.documentElement).appendChild(s);
  }

  /* ---------- messages from native ---------- */
  NATIVE.onmessage = function (ev) {
    var m;
    try { m = JSON.parse(ev.data); } catch (e) { return; }
    if (m.t === 'restore') restoreToken(m.token);
    else if (m.t === 'back') send({ t: 'back-result', id: m.id, handled: handleBack() });
  };

  /* ---------- handshake ---------- */
  send({ t: 'hello' });
  var tries = 0;
  var timer = setInterval(function () {
    tries++;
    if (document.getElementById('modalRoot') && document.getElementById('app')) {
      clearInterval(timer);
      addStyle();
      send({ t: 'app-ready' });
    } else if (tries > 240) {
      clearInterval(timer); // not the app frame (e.g. the outer sandbox frame)
    }
  }, 250);
})();
