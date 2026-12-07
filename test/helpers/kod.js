// Loads the real bordro-imza/Kod.gs into a node:vm context wired to in-memory Apps Script fakes.
// Every server call goes through `run()`, which mimics a fresh Apps Script execution by resetting
// the two per-execution globals Kod.gs keeps (YAPAN_, BORDRO_HAZIR_) before calling the function.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { makeDriveApp, makeServices, makeSpreadsheetApp, makeUtilities } from './fakes.js';

export const KOD_PATH = fileURLToPath(new URL('../../bordro-imza/Kod.gs', import.meta.url));
const KOD = readFileSync(KOD_PATH, 'utf8');

export const ADMIN = 'ik@example.com';
export const WEB_URL = 'https://script.google.com/macros/s/EXAMPLE-DEPLOYMENT-ID/exec';

/** Plain JSON copy (values created inside the vm context have their own prototypes). */
export const plain = x => JSON.parse(JSON.stringify(x));

export function loadKod() {
  const state = { user: ADMIN, owner: ADMIN, editors: [], ui: [], uiAnswers: [], locks: { held: 0, taken: 0 }, errors: [] };
  const sheets = makeSpreadsheetApp(state);
  const drive = makeDriveApp();
  const services = makeServices(state);
  const context = vm.createContext({
    SpreadsheetApp: sheets.SpreadsheetApp,
    DriveApp: drive.DriveApp,
    Utilities: makeUtilities(),
    PropertiesService: services.PropertiesService,
    CacheService: services.CacheService,
    LockService: services.LockService,
    Session: services.Session,
    HtmlService: services.HtmlService,
    console: { log() {}, info() {}, warn() {}, error: (...a) => state.errors.push(a.join(' ')) },
  });
  vm.runInContext(KOD, context, { filename: 'Kod.gs' });

  const gas = {
    state, context, ss: sheets.ss, drive: drive.items, props: services.props, cache: services.cache,
    /** Evaluates an expression inside Kod.gs's scope (constants such as B, BS, DURUM). */
    eval: code => vm.runInContext(code, context),
    /** One Apps Script execution of a Kod.gs function, as `user` ('' = anonymous web-app visitor). */
    run(name, ...args) { return gas.runAs(state.user, name, ...args); },
    runAs(user, name, ...args) {
      if (typeof context[name] !== 'function') throw new Error('Kod.gs has no function ' + name);
      const previous = state.user;
      state.user = user;
      vm.runInContext("YAPAN_ = ''; BORDRO_HAZIR_ = false;", context);
      try { return context[name](...args); } finally { state.user = previous; }
    },
    /** Web-app visitor (employee): no Google account e-mail is visible to the script. */
    visitor(name, ...args) { return gas.runAs('', name, ...args); },
    sheet: name => sheets.ss.getSheetByName(name),
    /** Kayıt (log) sheet rows as objects. */
    log() {
      const sh = gas.sheet('Kayıt');
      return Array.from({ length: Math.max(sh.getLastRow() - 1, 0) }, (_, i) => sh.rowObject(i + 2));
    },
    events: () => gas.log().map(r => r['Olay']),
    setSetting(key, value) {
      const sh = gas.sheet('Ayarlar');
      for (let r = 2; r <= sh.getLastRow(); r++) if (sh.get(r, 1) === key) { sh.set(r, 2, value); return; }
      throw new Error('No setting ' + key);
    },
  };
  return gas;
}

// ───────── scenario helpers ─────────

export const TC = '99900000001';   // made-up, not a valid national ID
export const AD = 'Örnek Personel';
export const TEL = '0555 000 00 00';
export const SIFRE = '482915';
export const CIHAZ = { ua: 'Mozilla/5.0 (Linux; Android 14; Test)', ekran: '390x844' };

export const fakePdf = label => Buffer.from('%PDF-1.4\n% ' + label + '\n%%EOF\n').toString('base64');

/** kurulum + web address + one employee with a phone number. */
export function setUp({ telefon = TEL } = {}) {
  const gas = loadKod();
  gas.run('kurulum');
  gas.setSetting('Web uygulaması adresi', WEB_URL);
  gas.sheet('Çalışanlar').appendRow(["'" + TC, AD, telefon, '']);
  return gas;
}

/** Uploads one payslip for TC (as HR) and returns { gas, satir, token }. */
export function upload(gas, { donem = '2026-10', pdf = fakePdf('bordro ' + donem), tc = TC, ad = AD } = {}) {
  const sonuc = gas.run('bordroKaydet', { donem, tc, ad, sayfalar: '1', pdf,
    gorseller: [Buffer.from('jpeg-1').toString('base64')], kutular: [[{ x0: 1, y0: 2, x1: 3, y1: 4 }]] });
  const sh = gas.sheet('Bordrolar');
  let satir = 0;
  for (let r = 2; r <= sh.getLastRow(); r++) {
    const s = sh.rowObject(r);
    if (s['Dönem'] === donem && s['TC'] === tc) satir = r;
  }
  return { sonuc, satir, row: () => sh.rowObject(satir) };
}

/** HR sends a WhatsApp link; returns the token from the generated URL. */
export function send(gas, satir, tur) {
  const { url } = gas.run('linkHazirla', satir, tur);
  const text = new URL(url).searchParams.get('text');
  return { url, text, token: text.match(/\?t=([a-z0-9]+)/)[1] };
}

/** Employee first login (sets password + approvals); returns the session id. */
export function firstLogin(gas, token, { sifre = SIFRE } = {}) {
  return gas.visitor('ilkGiris', token, TC, sifre, sifre,
    { kvkk: true, eonay: true, guvenlik: { soru: 'En sevdiğiniz yemek nedir?', cevap: 'Mercimek' } }, CIHAZ).oturum;
}
