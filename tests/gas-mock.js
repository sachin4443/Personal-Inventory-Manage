/**
 * gas-mock.js — in-memory emulation of the Google Apps Script services this
 * project uses, so the REAL apps-script/*.js files can be executed and tested
 * in Node. It is deliberately strict where security matters:
 *   - Session.getActiveUser() is whatever the test says Google would report;
 *   - Drive files track sharing state, viewers and editors;
 *   - text written to Sheets starting with "=" is flagged as an injected formula;
 *   - LockService records lock usage.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

const SRC = path.join(__dirname, '..', 'apps-script');

function createGas(options = {}) {
  const state = {
    owner: options.owner || 'owner@example.com',
    activeUser: options.owner || 'owner@example.com',
    props: {},
    cache: new Map(),
    outbox: [],
    files: new Map(),     // id -> file/folder record
    sheets: new Map(),    // spreadsheet id -> {name, sheets:[...]}
    triggers: [],
    lock: { tries: 0, held: false, maxHeld: 0 },
    fetchHandler: null,
    injectedFormulas: [],
    oauthToken: 'ya29.OWNER-OAUTH-TOKEN-MUST-NEVER-LEAK'
  };
  let ctx; // vm context (set below)
  const clock = () => Date.now() + (ctx ? (ctx.CLOCK_OFFSET_MS_ || 0) : 0);
  const newId = (p) => (p || '') + crypto.randomBytes(12).toString('hex');

  /* ---------- bytes ---------- */
  const toSigned = (buf) => Array.from(buf, (b) => (b > 127 ? b - 256 : b));
  const toBuf = (x) => {
    if (Buffer.isBuffer(x)) return x;
    if (Array.isArray(x)) return Buffer.from(x.map((b) => (b < 0 ? b + 256 : b)));
    return Buffer.from(String(x), 'utf8');
  };
  function Blob(bytes, mime, name) {
    let buf = toBuf(bytes);
    return {
      getBytes: () => toSigned(buf), getDataAsString: () => buf.toString('utf8'), getContentType: () => mime,
      getName: () => name, setName(n) { name = n; return this; }, _buf: () => buf,
      // HTML → PDF conversion: the mock wraps the HTML in a minimal PDF envelope so tests can inspect the content.
      getAs: (target) => {
        if (target !== 'application/pdf' || mime !== 'text/html') throw new Error('mock getAs: unsupported ' + mime + ' → ' + target);
        return Blob(Buffer.concat([Buffer.from('%PDF-1.4\n%MOCK-HTML\n'), buf, Buffer.from('\n%%EOF\n')]), 'application/pdf', String(name).replace(/\.html$/, '.pdf'));
      }
    };
  }

  /* ---------- Sheets ---------- */
  function makeSheet(name) {
    const sh = { name, data: [], maxRows: 1000, frozen: 0, formats: {} };
    const lastRow = () => { for (let r = sh.data.length - 1; r >= 0; r--) if ((sh.data[r] || []).some((v) => v !== '' && v !== null && v !== undefined)) return r + 1; return 0; };
    const lastCol = () => { let m = 0; sh.data.forEach((row) => { for (let c = row.length - 1; c >= 0; c--) if (row[c] !== '' && row[c] !== null && row[c] !== undefined) { m = Math.max(m, c + 1); break; } }); return m; };
    const write = (v) => {
      if (typeof v === 'string') {
        if (v.startsWith("'")) return v.slice(1);
        if (v.startsWith('=')) { state.injectedFormulas.push(v); return '#FORMULA:' + v; }
      }
      return v === undefined || v === null ? '' : v;
    };
    const setCell = (r, c, v) => { while (sh.data.length <= r) sh.data.push([]); const row = sh.data[r]; while (row.length <= c) row.push(''); row[c] = write(v); if (r + 1 > sh.maxRows) sh.maxRows = r + 1; };
    const getCell = (r, c) => { const row = sh.data[r]; return row && row[c] !== undefined ? row[c] : ''; };
    function Range(r, c, nr, nc) {
      const rng = {
        getValues: () => { const out = []; for (let i = 0; i < nr; i++) { const row = []; for (let j = 0; j < nc; j++) row.push(getCell(r - 1 + i, c - 1 + j)); out.push(row); } return out; },
        getValue: () => getCell(r - 1, c - 1),
        setValues: (vals) => { if (vals.length !== nr || vals.some((x) => x.length !== nc)) throw new Error('setValues dimension mismatch'); vals.forEach((row, i) => row.forEach((v, j) => setCell(r - 1 + i, c - 1 + j, v))); return rng; },
        setValue: (v) => { setCell(r - 1, c - 1, v); return rng; },
        clearContent: () => { for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) if (sh.data[r - 1 + i]) setCell(r - 1 + i, c - 1 + j, ''); return rng; },
        setNumberFormat: (f) => { sh.formats[c] = f; return rng; },
        setFontWeight: () => rng, setBackground: () => rng, setFontColor: () => rng
      };
      return rng;
    }
    const api = {
      _sh: sh,
      getName: () => sh.name, setName: (n) => { sh.name = n; return api; },
      getLastRow: lastRow, getLastColumn: lastCol, getMaxRows: () => sh.maxRows,
      getRange: (r, c, nr, nc) => { if (r < 1 || c < 1) throw new Error('Range out of bounds'); return Range(r, c, nr || 1, nc || 1); },
      getDataRange: () => Range(1, 1, Math.max(lastRow(), 1), Math.max(lastCol(), 1)),
      appendRow: (arr) => { const r = lastRow(); arr.forEach((v, j) => setCell(r, j, v)); return api; },
      deleteRows: (start, n) => { sh.data.splice(start - 1, n); return api; },
      setFrozenRows: (n) => { sh.frozen = n; }, setTabColor: () => api, hideSheet: () => api
    };
    return api;
  }
  function makeSpreadsheet(name, id) {
    id = id || newId('ss_');
    const ss = { id, name, sheets: [makeSheet('Sheet1')], tz: 'UTC' };
    state.sheets.set(id, ss);
    state.files.set(id, { id, name, mimeType: 'application/vnd.google-apps.spreadsheet', parents: new Set(['root']), trashed: false, sharing: 'PRIVATE', viewers: [], editors: [], bytes: Buffer.alloc(0) });
    return wrapSpreadsheet(ss);
  }
  function wrapSpreadsheet(ss) {
    const api = {
      getId: () => ss.id, getName: () => ss.name, getUrl: () => 'https://docs.google.com/spreadsheets/d/' + ss.id,
      getSheets: () => ss.sheets.slice(),
      getSheetByName: (n) => ss.sheets.find((s) => s.getName() === n) || null,
      insertSheet: (n) => { if (api.getSheetByName(n)) throw new Error('Sheet exists'); const s = makeSheet(n); ss.sheets.push(s); return s; },
      deleteSheet: (s) => { ss.sheets = ss.sheets.filter((x) => x !== s); },
      setSpreadsheetTimeZone: (tz) => { ss.tz = tz; }
    };
    return api;
  }
  const SpreadsheetApp = {
    openById: (id) => { const ss = state.sheets.get(id); const f = state.files.get(id); if (!ss || !f || f.trashed) throw new Error('Spreadsheet not found: ' + id); return wrapSpreadsheet(ss); },
    create: (name) => makeSpreadsheet(name),
    flush: () => {}
  };

  /* ---------- Drive ---------- */
  const Access = { PRIVATE: 'PRIVATE', ANYONE: 'ANYONE', ANYONE_WITH_LINK: 'ANYONE_WITH_LINK', DOMAIN: 'DOMAIN' };
  const Permission = { NONE: 'NONE', VIEW: 'VIEW', EDIT: 'EDIT' };
  const iter = (arr) => { let i = 0; return { hasNext: () => i < arr.length, next: () => arr[i++] }; };
  state.files.set('root', { id: 'root', name: 'My Drive', folder: true, parents: new Set(), trashed: false, sharing: 'PRIVATE', viewers: [], editors: [] });

  function wrapFile(rec) {
    const common = {
      getId: () => rec.id, getName: () => rec.name, getUrl: () => 'https://drive.google.com/open?id=' + rec.id,
      isTrashed: () => rec.trashed, setTrashed: (t) => { rec.trashed = !!t; return common; },
      getSharingAccess: () => rec.sharing,
      setSharing: (access, perm) => { rec.sharing = access; rec.sharingPerm = perm; return common; },
      getViewers: () => rec.viewers.slice(), getEditors: () => rec.editors.slice(),
      removeViewer: (u) => { rec.viewers = rec.viewers.filter((x) => x !== u); return common; },
      removeEditor: (u) => { rec.editors = rec.editors.filter((x) => x !== u); return common; },
      addViewer: (u) => { rec.viewers.push(u); return common; }, addEditor: (u) => { rec.editors.push(u); return common; },
      getParents: () => iter([...rec.parents].map((p) => wrapFile(state.files.get(p)))),
      setDescription: (d) => { rec.description = d; return common; },
      getDateCreated: () => new (vm.runInContext('Date', ctx))(rec.created || 0)
    };
    if (rec.folder) {
      return Object.assign(common, {
        createFolder: (name) => { const f = { id: newId('fo_'), name, folder: true, parents: new Set([rec.id]), trashed: false, sharing: 'PRIVATE', viewers: [], editors: [] }; state.files.set(f.id, f); return wrapFile(f); },
        getFoldersByName: (name) => iter([...state.files.values()].filter((f) => f.folder && !f.trashed && f.name === name && f.parents.has(rec.id)).map(wrapFile)),
        getFiles: () => iter([...state.files.values()].filter((f) => !f.folder && !f.trashed && f.parents.has(rec.id)).map(wrapFile)),
        createFile: (blob) => { const f = { id: newId('fi_'), created: clock(), name: blob.getName(), mimeType: blob.getContentType(), bytes: blob._buf(), parents: new Set([rec.id]), trashed: false, sharing: 'PRIVATE', viewers: [], editors: [] }; state.files.set(f.id, f); return wrapFile(f); },
        addFile: (file) => { state.files.get(file.getId()).parents.add(rec.id); return common; },
        removeFile: (file) => { state.files.get(file.getId()).parents.delete(rec.id); return common; }
      });
    }
    return Object.assign(common, {
      getMimeType: () => rec.mimeType, getSize: () => rec.bytes.length,
      getBlob: () => Blob(rec.bytes, rec.mimeType, rec.name),
      getThumbnail: () => Blob(rec.bytes, rec.mimeType, rec.name),
      makeCopy: (name, folder) => {
        const nf = { id: newId('fi_'), name, mimeType: rec.mimeType, bytes: rec.bytes, parents: new Set([folder.getId()]), trashed: false, sharing: 'PRIVATE', viewers: [], editors: [] };
        state.files.set(nf.id, nf);
        const ss = state.sheets.get(rec.id);
        if (ss) {
          const copy = { id: nf.id, name, tz: ss.tz, sheets: ss.sheets.map((s) => { const n = makeSheet(s.getName()); n._sh.data = JSON.parse(JSON.stringify(s._sh.data)); return n; }) };
          state.sheets.set(nf.id, copy);
        }
        return wrapFile(nf);
      }
    });
  }
  const DriveApp = {
    Access, Permission,
    getFolderById: (id) => { const f = state.files.get(id); if (!f || !f.folder) throw new Error('No folder ' + id); return wrapFile(f); },
    getFileById: (id) => { const f = state.files.get(id); if (!f || f.folder) throw new Error('No file ' + id); return wrapFile(f); },
    createFolder: (name) => wrapFile(state.files.get('root')).createFolder(name),
    getRootFolder: () => wrapFile(state.files.get('root'))
  };

  // Advanced Drive service (v3): conversion of xlsx/xls into a Google Sheet + thumbnails
  const Drive = {
    Files: {
      create: (resource, blob) => {
        if (resource.mimeType !== 'application/vnd.google-apps.spreadsheet') throw new Error('mock only converts to sheets');
        const XLSX = require(options.xlsxPath || 'xlsx');
        const wb = XLSX.read(blob._buf(), { type: 'buffer', cellDates: true });
        const ss = makeSpreadsheet(resource.name);
        const raw = state.sheets.get(ss.getId());
        raw.sheets = [];
        const CtxDate = vm.runInContext('Date', ctx);
        wb.SheetNames.forEach((n) => {
          const sh = makeSheet(n);
          const rows = XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: '' });
          sh._sh.data = rows.map((r) => r.map((v) => (v instanceof Date ? new CtxDate(v.getTime()) : v)));
          raw.sheets.push(sh);
        });
        const f = state.files.get(ss.getId());
        f.parents = new Set(resource.parents || ['root']);
        return { id: ss.getId(), name: resource.name };
      },
      get: (id) => { if (!state.files.get(id)) throw new Error('not found'); return { thumbnailLink: 'https://lh3.googleusercontent.com/thumb/' + id + '=s220' }; }
    }
  };

  /* ---------- Utilities ---------- */
  const tzOffsetMin = { 'Asia/Kolkata': 330, UTC: 0 };
  function formatDate(d, tz, fmt) {
    const t = new Date(d.getTime() + (tzOffsetMin[tz] || 0) * 60000);
    const p = (n, w = 2) => String(n).padStart(w, '0');
    return fmt.replace(/'T'/g, 'T')
      .replace('yyyy', t.getUTCFullYear()).replace('MM', p(t.getUTCMonth() + 1)).replace('dd', p(t.getUTCDate()))
      .replace('HH', p(t.getUTCHours())).replace('mm', p(t.getUTCMinutes())).replace('ss', p(t.getUTCSeconds()));
  }
  function parseCsv(text) {
    const rows = []; let row = [], cur = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) { if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
      else if (ch === '"') q = true;
      else if (ch === ',') { row.push(cur); cur = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
      else cur += ch;
    }
    if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
    return rows;
  }
  const Utilities = {
    DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
    getUuid: () => crypto.randomUUID(),
    computeDigest: (alg, s) => toSigned(crypto.createHash(alg).update(toBuf(s)).digest()),
    computeHmacSha256Signature: (v, k) => toSigned(crypto.createHmac('sha256', toBuf(k)).update(toBuf(v)).digest()),
    base64Encode: (x) => toBuf(x).toString('base64'),
    base64Decode: (s) => toSigned(Buffer.from(String(s), 'base64')),
    newBlob: (bytes, mime, name) => Blob(bytes, mime, name),
    formatDate, parseCsv, sleep: () => {}
  };

  /* ---------- Properties / Cache / Lock ---------- */
  const PropertiesService = { getScriptProperties: () => ({
    getProperty: (k) => (k in state.props ? state.props[k] : null),
    setProperty: (k, v) => { state.props[k] = String(v); }, deleteProperty: (k) => { delete state.props[k]; },
    getProperties: () => Object.assign({}, state.props)
  }) };
  const CacheService = { getScriptCache: () => ({
    get: (k) => { const e = state.cache.get(k); if (!e) return null; if (e.exp <= clock()) { state.cache.delete(k); return null; } return e.v; },
    put: (k, v, ttl) => { if (String(v).length > 100 * 1024) throw new Error('Cache value too large'); state.cache.set(k, { v: String(v), exp: clock() + Math.min(ttl || 600, 21600) * 1000 }); },
    remove: (k) => { state.cache.delete(k); }
  }) };
  const LockService = { getScriptLock: () => ({
    tryLock: () => { state.lock.tries++; if (state.lock.held) return false; state.lock.held = true; return true; },
    waitLock: () => { state.lock.tries++; state.lock.held = true; },
    releaseLock: () => { state.lock.held = false; }, hasLock: () => state.lock.held
  }) };

  /* ---------- Mail / Session / Script / Fetch ---------- */
  const MailApp = { sendEmail: (o) => { state.outbox.push(o); }, getRemainingDailyQuota: () => 100 };
  const Session = {
    getActiveUser: () => ({ getEmail: () => state.activeUser || '' }),
    getEffectiveUser: () => ({ getEmail: () => state.owner }),
    getScriptTimeZone: () => 'Asia/Kolkata'
  };
  const ScriptApp = {
    getService: () => ({ getUrl: () => 'https://script.google.com/macros/s/TESTDEPLOYMENT/exec' }),
    getOAuthToken: () => state.oauthToken,
    getProjectTriggers: () => state.triggers.slice(),
    deleteTrigger: (t) => { state.triggers = state.triggers.filter((x) => x !== t); },
    newTrigger: (fn) => {
      const b = { timeBased: () => b, everyDays: () => b, atHour: () => b, inTimezone: () => b,
        create: () => { const uid = 'trig_' + crypto.randomBytes(6).toString('hex'); const t = { getHandlerFunction: () => fn, getUniqueId: () => uid }; state.triggers.push(t); return t; } };
      return b;
    }
  };
  const UrlFetchApp = {
    fetch: (url, opts) => {
      if (url.startsWith('https://lh3.googleusercontent.com/thumb/')) {
        const id = url.split('/thumb/')[1].split('=')[0];
        const auth = opts && opts.headers && opts.headers.Authorization;
        if (auth !== 'Bearer ' + state.oauthToken) return resp(401, '');
        const f = state.files.get(id);
        return resp(200, f.bytes, 'image/jpeg');
      }
      if (state.fetchHandler) return state.fetchHandler(url, opts, resp);
      return resp(404, 'not found');
    }
  };
  function resp(code, body, mime) {
    const buf = toBuf(body);
    return { getResponseCode: () => code, getContentText: () => buf.toString('utf8'), getBlob: () => Blob(buf, mime || 'application/octet-stream', 'x') };
  }

  /* ---------- HtmlService (minimal template engine) ---------- */
  function readHtml(name) { return fs.readFileSync(path.join(SRC, name + '.html'), 'utf8'); }
  function htmlOutput(content) {
    const o = { title: '', xfo: null, meta: {}, getContent: () => content, setTitle(t) { o.title = t; return o; },
      addMetaTag(k, v) { o.meta[k] = v; return o; }, setXFrameOptionsMode(m) { o.xfo = m; return o; }, getTitle: () => o.title };
    return o;
  }
  const HtmlService = {
    XFrameOptionsMode: { DEFAULT: 'DEFAULT', ALLOWALL: 'ALLOWALL' },
    createHtmlOutputFromFile: (name) => htmlOutput(readHtml(name)),
    createTemplateFromFile: (name) => {
      const tpl = {
        evaluate() {
          const src = readHtml(name);
          const vars = Object.assign({}, tpl); delete vars.evaluate;
          const out = src.replace(/<\?(!?=)([\s\S]*?)\?>/g, (m, kind, expr, offset) => {
            const keys = Object.keys(vars);
            const fn = vm.runInContext('(function(' + keys.join(',') + '){ return (' + expr.trim().replace(/;$/, '') + '); })', ctx);
            const val = fn.apply(null, keys.map((k) => vars[k]));
            if (kind === '!=') return String(val);
            if (src[offset - 1] === '"') return String(val).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';'); // attribute context: HTML-escaped
            return JSON.stringify(val); // contextual escaping inside <script> (only place we use <?= ?>)
          });
          return htmlOutput(out);
        }
      };
      return tpl;
    }
  };

  const sandbox = {
    SpreadsheetApp, DriveApp, Drive, Utilities, PropertiesService, CacheService, LockService, MailApp, Session, ScriptApp,
    UrlFetchApp, HtmlService, Logger: { log: () => {} },
    console: { log: () => {}, error: (...a) => { if (options.verbose) console.error('[gas]', ...a); }, warn: () => {} }
  };
  ctx = vm.createContext(sandbox);
  // Load sources in alphabetical order (worst case: Api.js before Config.js) to prove load-order independence.
  fs.readdirSync(SRC).filter((f) => f.endsWith('.js')).sort().forEach((f) => {
    vm.runInContext(fs.readFileSync(path.join(SRC, f), 'utf8'), ctx, { filename: f });
  });
  return { ctx, state, sandbox };
}

module.exports = { createGas };
