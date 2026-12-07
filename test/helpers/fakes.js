// In-memory fakes for the Google Apps Script services that Kod.gs uses.
// They model only the behaviour Kod.gs relies on (cell values, rich-text links, text finder,
// Drive folders/files, script properties, cache with TTL, SHA-256/HMAC, base64, blobs).
// Not modelled: Sheets type coercion (numbers/dates typed as text), real PDF rendering,
// quotas and permissions. Blob.getAs('application/pdf') returns a placeholder "%PDF" blob
// that keeps the source HTML in `blob.source` so tests can inspect it.
import crypto from 'node:crypto';

// ───────── bytes (Apps Script byte arrays are signed: -128..127) ─────────

export const toSigned = buf => Array.from(buf, b => (b > 127 ? b - 256 : b));
export const toBuffer = v => (typeof v === 'string' ? Buffer.from(v, 'utf8') : Buffer.from(Array.from(v, b => b & 0xff)));

class FakeBlob {
  constructor(data, contentType, name) {
    this.bytes = toBuffer(data == null ? '' : data);
    this.contentType = contentType || null;
    this.name = name || null;
    this.source = null;
  }
  getBytes() { return toSigned(this.bytes); }
  getDataAsString() { return this.bytes.toString('utf8'); }
  getName() { return this.name; }
  setName(n) { this.name = n; return this; }
  getContentType() { return this.contentType; }
  copyBlob() { const b = new FakeBlob(this.bytes, this.contentType, this.name); b.source = this.source; return b; }
  getAs(type) {
    if (type !== 'application/pdf') throw new Error('FakeBlob.getAs: unsupported ' + type);
    const html = this.getDataAsString();
    const b = new FakeBlob('%PDF-1.4\n% fake conversion of ' + this.name + '\n' + html, 'application/pdf', this.name);
    b.source = html;
    return b;
  }
}

// ───────── Utilities ─────────

const OFFSETS = { 'Europe/Istanbul': 3 * 60 };   // Türkiye has no DST since 2016

function formatDate(date, tz, fmt) {
  if (!(tz in OFFSETS)) throw new Error('fake formatDate: unsupported time zone ' + tz);
  const d = new Date(date.getTime() + OFFSETS[tz] * 60000);
  const p = (n, w = 2) => String(n).padStart(w, '0');
  const map = { yyyy: p(d.getUTCFullYear(), 4), MM: p(d.getUTCMonth() + 1), dd: p(d.getUTCDate()),
    HH: p(d.getUTCHours()), mm: p(d.getUTCMinutes()), ss: p(d.getUTCSeconds()) };
  return fmt.replace(/yyyy|MM|dd|HH|mm|ss/g, t => map[t]);
}

export function makeUtilities() {
  return {
    DigestAlgorithm: { SHA_256: 'SHA_256' },
    computeDigest(alg, value) {
      if (alg !== 'SHA_256') throw new Error('fake computeDigest: unsupported ' + alg);
      return toSigned(crypto.createHash('sha256').update(toBuffer(value)).digest());
    },
    computeHmacSha256Signature(value, key) {
      return toSigned(crypto.createHmac('sha256', toBuffer(key)).update(toBuffer(value)).digest());
    },
    base64Encode: v => toBuffer(v).toString('base64'),
    base64Decode: s => toSigned(Buffer.from(String(s), 'base64')),
    newBlob: (data, contentType, name) => new FakeBlob(data, contentType, name),
    getUuid: () => crypto.randomUUID(),
    formatDate,
  };
}

// ───────── Spreadsheet ─────────

/**
 * Wraps a fake so that formatting-only setters it does not implement (setFontWeight, setBackground,
 * setWrap, …) are chainable no-ops. Any other unknown method throws, so a Kod.gs call the fake
 * does not model fails loudly instead of being silently ignored.
 */
function chainable(target) {
  const p = new Proxy(target, {
    get(t, prop) {
      if (prop in t || typeof prop === 'symbol' || prop === 'then') return t[prop];
      if (/^set[A-Z]/.test(prop)) return () => p;
      throw new Error('Fake Range does not implement ' + String(prop) + '()');
    },
  });
  return p;
}

function noopChain() {
  const p = new Proxy({}, { get: (t, prop) => (prop === 'then' || typeof prop === 'symbol' ? undefined : () => p) });
  return p;
}

class RichText {
  constructor(text, url) { this.text = text; this.url = url || null; }
  getText() { return this.text; }
  getLinkUrl() { return this.url; }
}

function richBuilder() {
  let text = '', url = null;
  const b = {
    setText(t) { text = String(t); return b; },
    setLinkUrl(u) { url = u; return b; },
    build: () => new RichText(text, url),
  };
  return b;
}

const storeValue = v => (typeof v === 'string' && v.startsWith("'") ? v.slice(1) : v);
const isEmpty = v => v === '' || v === null || v === undefined;

class FakeRange {
  constructor(sheet, row, col, nr = 1, nc = 1) {
    Object.assign(this, { sheet, row, col, nr, nc });
    return chainable(this);
  }
  cells(fn) {
    for (let i = 0; i < this.nr; i++) for (let j = 0; j < this.nc; j++) fn(this.row + i, this.col + j, i, j);
  }
  getRow() { return this.row; }
  getColumn() { return this.col; }
  getLastRow() { return this.row + this.nr - 1; }
  getLastColumn() { return this.col + this.nc - 1; }
  getNumRows() { return this.nr; }
  getValues() {
    const out = Array.from({ length: this.nr }, () => new Array(this.nc).fill(''));
    this.cells((r, c, i, j) => { out[i][j] = this.sheet.get(r, c); });
    return out;
  }
  getValue() { return this.sheet.get(this.row, this.col); }
  setValues(rows) {
    if (rows.length !== this.nr || rows.some(r => r.length !== this.nc))
      throw new Error('The number of rows or columns in the data does not match the range');
    this.cells((r, c, i, j) => this.sheet.set(r, c, rows[i][j]));
    return this;
  }
  setValue(v) { this.cells((r, c) => this.sheet.set(r, c, v)); return this; }
  setNumberFormat(f) { this.cells((r, c) => this.sheet.formats.set(r + ',' + c, f)); return this; }
  setRichTextValue(rt) { this.cells((r, c) => this.sheet.setRich(r, c, rt)); return this; }
  setRichTextValues(rows) { this.cells((r, c, i, j) => this.sheet.setRich(r, c, rows[i][j])); return this; }
  getRichTextValues() {
    const out = Array.from({ length: this.nr }, () => new Array(this.nc).fill(null));
    this.cells((r, c, i, j) => { out[i][j] = this.sheet.getRich(r, c); });
    return out;
  }
  createTextFinder(text) {
    const range = this;
    const finder = {
      matchEntireCell() { return finder; },
      findNext() {
        for (let i = 0; i < range.nr; i++) for (let j = 0; j < range.nc; j++) {
          const v = range.sheet.get(range.row + i, range.col + j);
          if (!isEmpty(v) && String(v) === String(text)) return new FakeRange(range.sheet, range.row + i, range.col + j);
        }
        return null;
      },
    };
    return finder;
  }
  createFilter() {
    const sheet = this.sheet, range = this;
    const criteria = {};
    sheet.filter = {
      getRange: () => range,
      getColumnFilterCriteria: c => criteria[c] || null,
      setColumnFilterCriteria: (c, k) => { criteria[c] = k; return sheet.filter; },
      remove: () => { sheet.filter = null; },
    };
    return sheet.filter;
  }
}

class FakeSheet {
  constructor(ss, name) {
    Object.assign(this, { ss, name, data: [], rich: new Map(), formats: new Map(), maxCols: 26, maxRows: 1000,
      hidden: new Set(), protections: [], filter: null, conditionalRules: [], frozen: 0 });
  }
  get(r, c) { const row = this.data[r - 1]; return row && !isEmpty(row[c - 1]) ? row[c - 1] : ''; }
  set(r, c, v) {
    if (c > this.maxCols) throw new Error('Range exceeds grid: column ' + c + ' > ' + this.maxCols);
    while (this.data.length < r) this.data.push([]);
    this.data[r - 1][c - 1] = storeValue(v);
    this.rich.delete(r + ',' + c);
  }
  setRich(r, c, rt) { this.set(r, c, rt.getText()); if (rt.getLinkUrl()) this.rich.set(r + ',' + c, rt); }
  getRich(r, c) {
    const k = this.rich.get(r + ',' + c);
    if (k) return k;
    const v = this.get(r, c);
    return typeof v === 'string' ? new RichText(v, null) : null;
  }
  link(r, c) { const k = this.rich.get(r + ',' + c); return k ? k.getLinkUrl() : null; }
  getName() { return this.name; }
  getLastRow() {
    for (let r = this.data.length; r >= 1; r--) if ((this.data[r - 1] || []).some(v => !isEmpty(v))) return r;
    return 0;
  }
  getLastColumn() { return this.data.reduce((m, row) => Math.max(m, row.reduce((n, v, i) => (isEmpty(v) ? n : i + 1), 0)), 0); }
  getMaxColumns() { return this.maxCols; }
  getMaxRows() { return this.maxRows; }
  insertColumnsAfter(after, n) {
    if (after !== this.maxCols) throw new Error('fake insertColumnsAfter only appends columns');
    this.maxCols += n;
    return this;
  }
  insertRowBefore(r) { this.data.splice(r - 1, 0, []); return this; }
  appendRow(values) {
    const r = this.getLastRow() + 1;
    if (values.length > this.maxCols) this.maxCols = values.length;
    values.forEach((v, i) => this.set(r, i + 1, v));
    return this;
  }
  getRange(a, c, nr, nc) {
    if (typeof a === 'string') return noopChain();   // A1 column ranges are only used for formatting
    return new FakeRange(this, a, c, nr || 1, nc || 1);
  }
  setFrozenRows(n) { this.frozen = n; return this; }
  setColumnWidth() { return this; }
  hideColumns(c, n = 1) { for (let i = 0; i < n; i++) this.hidden.add(c + i); }
  showColumns(c, n = 1) { for (let i = 0; i < n; i++) this.hidden.delete(c + i); }
  isColumnHiddenByUser(c) { return this.hidden.has(c); }
  getProtections() { return this.protections; }
  protect() {
    const p = { description: '', warningOnly: false };
    const api = { setDescription: d => { p.description = d; return api; }, setWarningOnly: w => { p.warningOnly = w; return api; } };
    this.protections.push(p);
    return api;
  }
  getFilter() { return this.filter; }
  setConditionalFormatRules(rules) { this.conditionalRules = rules; }
  clearContents() { this.data = []; this.rich.clear(); return this; }
  getIndex() { return this.ss.sheets.indexOf(this) + 1; }
  activate() { this.ss.active = this; return this; }
  getActiveRange() { return new FakeRange(this, this.activeRow || 1, 1); }
  /** Test helper: the user selects row r on this sheet. */
  select(r) { this.activeRow = r; return this.activate(); }
  /** Test helper: row r as { header: value } using row 1 as headers. */
  rowObject(r) {
    const head = this.data[0] || [];
    return Object.fromEntries(head.map((h, i) => [h, this.get(r, i + 1)]));
  }
}

class FakeSpreadsheet {
  constructor(state) {
    this.state = state;
    this.sheets = [new FakeSheet(this, 'Sheet1')];
    this.active = this.sheets[0];
  }
  getSheetByName(n) { return this.sheets.find(s => s.name === n) || null; }
  getSheets() { return this.sheets.slice(); }
  insertSheet(name, index) {
    if (this.getSheetByName(name)) throw new Error('A sheet with the name "' + name + '" already exists.');
    const sh = new FakeSheet(this, name);
    if (index == null) this.sheets.push(sh); else this.sheets.splice(index, 0, sh);
    return sh;
  }
  deleteSheet(sh) { this.sheets = this.sheets.filter(s => s !== sh); }
  getActiveSheet() { return this.active; }
  getEditors() { return this.state.editors.map(e => ({ getEmail: () => e })); }
  getOwner() { return { getEmail: () => this.state.owner }; }
}

function makeUi(state) {
  const Button = { OK: 'OK', CANCEL: 'CANCEL', YES: 'YES', NO: 'NO' };
  const ui = {
    Button,
    ButtonSet: { OK: 'OK', OK_CANCEL: 'OK_CANCEL', YES_NO: 'YES_NO' },
    alert(...a) { state.ui.push({ type: 'alert', args: a }); return a.length > 1 ? state.uiAnswers.shift() || Button.YES : Button.OK; },
    prompt(...a) {
      state.ui.push({ type: 'prompt', args: a });
      const text = state.uiAnswers.shift() || '';
      return { getSelectedButton: () => Button.OK, getResponseText: () => text };
    },
    showModalDialog(out, title) { state.ui.push({ type: 'dialog', title, out }); },
    showSidebar(out) { state.ui.push({ type: 'sidebar', out }); },
    createMenu: () => noopChain(),
  };
  return ui;
}

export function makeSpreadsheetApp(state) {
  const ss = new FakeSpreadsheet(state);
  const ui = makeUi(state);
  return {
    ss,
    SpreadsheetApp: {
      getActive: () => ss,
      getActiveSpreadsheet: () => ss,
      getActiveSheet: () => ss.getActiveSheet(),
      getUi: () => ui,
      newConditionalFormatRule: () => noopChain(),
      newRichTextValue: richBuilder,
      WrapStrategy: { CLIP: 'CLIP', WRAP: 'WRAP' },
      ProtectionType: { SHEET: 'SHEET', RANGE: 'RANGE' },
    },
  };
}

// ───────── Drive ─────────

function iterator(list) {
  let i = 0;
  return { hasNext: () => i < list.length, next: () => list[i++] };
}

export function makeDriveApp() {
  const items = new Map();
  let seq = 0;
  const newId = p => p + String(++seq).padStart(6, '0');

  class FakeFile {
    constructor(blob, parent) {
      Object.assign(this, { id: newId('file-'), blob: blob.copyBlob(), name: blob.getName(), parent, trashed: false,
        access: 'PRIVATE', permission: 'NONE' });
      items.set(this.id, this);
    }
    getId() { return this.id; }
    getName() { return this.name; }
    setName(n) { this.name = n; return this; }
    getUrl() { return 'https://drive.test/file/' + this.id; }
    getBlob() { return this.blob.copyBlob().setName(this.name); }
    isTrashed() { return this.trashed; }
    setTrashed(t) { this.trashed = !!t; return this; }
    setSharing(access, permission) { this.access = access; this.permission = permission; return this; }
    getSharingAccess() { return this.access; }
  }

  class FakeFolder {
    constructor(name, parent) {
      Object.assign(this, { id: newId('folder-'), name, parent, trashed: false, description: null });
      items.set(this.id, this);
    }
    children() { return [...items.values()].filter(x => x.parent === this && !x.trashed); }
    getId() { return this.id; }
    getName() { return this.name; }
    setName(n) { this.name = n; return this; }
    getUrl() { return 'https://drive.test/folder/' + this.id; }
    isTrashed() { return this.trashed; }
    setTrashed(t) { this.trashed = !!t; return this; }
    getDescription() { return this.description; }
    setDescription(d) { this.description = d; return this; }
    createFolder(name) { return new FakeFolder(name, this); }
    createFile(blob) { return new FakeFile(blob, this); }
    getFolders() { return iterator(this.children().filter(x => x instanceof FakeFolder)); }
    getFoldersByName(n) { return iterator(this.children().filter(x => x instanceof FakeFolder && x.name === n)); }
    getFiles() { return iterator(this.children().filter(x => x instanceof FakeFile)); }
    getFilesByName(n) { return iterator(this.children().filter(x => x instanceof FakeFile && x.name === n)); }
    /** Test helper: names of non-trashed files. */
    fileNames() { return this.children().filter(x => x instanceof FakeFile).map(f => f.name).sort(); }
  }

  const byId = (id, Type) => {
    const x = items.get(String(id));
    if (!(x instanceof Type)) throw new Error('No item with the given ID could be found: ' + id);
    return x;
  };

  return {
    items,
    DriveApp: {
      Access: { ANYONE_WITH_LINK: 'ANYONE_WITH_LINK', PRIVATE: 'PRIVATE' },
      Permission: { VIEW: 'VIEW', NONE: 'NONE' },
      createFolder: name => new FakeFolder(name, null),
      getFolderById: id => byId(id, FakeFolder),
      getFileById: id => byId(id, FakeFile),
    },
  };
}

// ───────── Properties, Cache, Lock, Session, Html ─────────

export function makeServices(state) {
  const props = new Map();
  const cache = new Map();
  const scriptProperties = {
    getProperty: k => (props.has(k) ? props.get(k) : null),
    setProperty: (k, v) => { props.set(k, String(v)); return scriptProperties; },
    deleteProperty: k => { props.delete(k); return scriptProperties; },
    getProperties: () => Object.fromEntries(props),
  };
  const scriptCache = {
    get(k) {
      const e = cache.get(k);
      if (!e) return null;
      if (Date.now() > e.until) { cache.delete(k); return null; }
      return e.v;
    },
    put(k, v, ttl = 600) { cache.set(k, { v: String(v), until: Date.now() + ttl * 1000 }); },
    remove(k) { cache.delete(k); },
  };
  const html = kind => ({ kind });
  const htmlOut = o => new Proxy(o, { get: (t, p) => (p in t ? t[p] : () => htmlOut(t)) });
  return {
    props, cache,
    PropertiesService: { getScriptProperties: () => scriptProperties },
    CacheService: { getScriptCache: () => scriptCache },
    LockService: {
      getScriptLock: () => ({
        waitLock() { state.locks.held++; state.locks.taken++; },
        tryLock() { state.locks.held++; state.locks.taken++; return true; },
        releaseLock() { state.locks.held--; },
      }),
    },
    Session: { getActiveUser: () => ({ getEmail: () => state.user }) },
    HtmlService: {
      createHtmlOutputFromFile: file => htmlOut(Object.assign(html('file'), { file })),
      createHtmlOutput: content => htmlOut(Object.assign(html('inline'), { content })),
    },
  };
}
