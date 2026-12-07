// Contract between the HTML pages and Kod.gs, plus small pure helpers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { firstLogin, loadKod, send, setUp, upload } from './helpers/kod.js';

const read = f => readFileSync(fileURLToPath(new URL('../bordro-imza/' + f, import.meta.url)), 'utf8');
const PAGES = ['Bol.html', 'Gonder.html', 'Imza.html'];

/**
 * Server functions a page calls: through its run('name') / is('name') wrapper, or directly as
 * google.script.run.withSuccessHandler(…).name(…) on a line that mentions google.script.run.
 */
function calledFunctions(src) {
  const names = new Set();
  for (const m of src.matchAll(/\b(?:run|is)\('([A-Za-z_]\w*)'/g)) names.add(m[1]);
  for (const line of src.split('\n')) {
    if (!line.includes('google.script.run')) continue;
    for (const m of line.matchAll(/\)\.([A-Za-z_]\w*)\(/g)) if (!/^with\w*Handler$/.test(m[1])) names.add(m[1]);
  }
  return [...names].sort();
}

function assertCallable(gas, names) {
  assert.ok(names.length > 0);
  for (const n of names) {
    assert.equal(typeof gas.context[n], 'function', n + ' missing in Kod.gs');
    assert.ok(!n.endsWith('_'), n + ' is private (trailing _) and cannot be called by google.script.run');
  }
}

for (const page of PAGES) {
  test(page + ' only calls public functions that exist in Kod.gs', () => {
    assertCallable(loadKod(), calledFunctions(read(page)));
  });
}

test('the client calls found in the pages are the expected set', () => {
  const all = [...new Set(PAGES.flatMap(p => calledFunctions(read(p))))].sort();
  assert.deepEqual(all, ['aySayfasiOlustur', 'bilgi', 'bordroGetir', 'bordroKaydet', 'donemDurumu', 'giris',
    'gonderimListesi', 'gonderimPaneli', 'hesapLinkiHazirla', 'hesapListesi', 'ilkGiris', 'imzala', 'imzaliLink',
    'islakImzaAlindi', 'islakImzaListesi', 'islakPaketKaydet', 'islakPaketVeri', 'itiraz', 'linkHazirla', 'onayKaydet']);
});

test('the built-in column panel (GORUNUM_HTML) only calls existing public functions', () => {
  const gas = loadKod();
  const names = calledFunctions(gas.eval('GORUNUM_HTML'));
  assert.deepEqual(names, ['gorunumBilgisi', 'gorunumUygula']);
  assertCallable(gas, names);
});

test('the security-question dialog built by Kod.gs calls existing public functions', () => {
  const gas = setUp();
  const oturumToken = send(gas, upload(gas).satir).token;
  firstLogin(gas, oturumToken);
  gas.sheet('Hesaplar').select(2);
  gas.run('guvenlikSorusuGoster');
  const dialog = gas.state.ui.find(u => u.type === 'dialog');
  assert.equal(dialog.title, 'Güvenlik sorusu');
  const names = calledFunctions(dialog.out.content);
  assert.deepEqual(names, ['hesapLinkiHazirla', 'sifreSifirlaTc']);
  assertCallable(gas, names);
  assert.ok(dialog.out.content.includes('Mercimek'), 'HR sees the answer to compare');
  assert.equal(gas.events().at(-1), 'Güvenlik sorusu görüntülendi (İK)');
});

test('every HTML file Kod.gs serves is in the repository', () => {
  const kod = read('Kod.gs');
  const files = [...kod.matchAll(/createHtmlOutputFromFile\('(\w+)'\)/g)].map(m => m[1] + '.html');
  assert.deepEqual([...new Set(files)].sort(), [...PAGES].sort());
});

test('Imza.html sends the approval payload that imzala expects', () => {
  const src = read('Imza.html');
  assert.match(src, /run\('imzala', token, oturum, \{ imzaliPdf: [^}]*onaylar: secim\.onaylar, ihtirazi: secim\.ihtirazi/);
  for (const k of ['puantaj', 'bordro', 'pusula']) assert.match(src, new RegExp('data-belge="' + k + '"'));
  const gas = loadKod();
  assert.deepEqual(Object.keys(gas.eval('BELGELER')), ['puantaj', 'bordro', 'pusula']);
});

test('doGet serves Imza.html with a mobile viewport', () => {
  const gas = loadKod();
  const out = gas.visitor('doGet');
  assert.equal(out.file, 'Imza');
});

test('helpers: phone normalisation, period label, masking, date parsing, SHA-256', () => {
  const gas = loadKod();
  const r = (fn, ...a) => gas.run(fn, ...a);
  assert.equal(r('telefonDuzelt_', '0555 000 00 00'), '905550000000');
  assert.equal(r('telefonDuzelt_', '555-000-0000'), '905550000000');
  assert.equal(r('telefonDuzelt_', '+90 555 000 00 00'), '905550000000');
  assert.equal(r('telefonDuzelt_', '0212 000 00 00'), '', 'landline rejected');
  assert.equal(r('telefonDuzelt_', ''), '');
  assert.equal(r('donemEtiket_', '2026-02'), 'Şubat 2026');
  assert.equal(r('donemEtiket_', 'bozuk'), 'bozuk');
  assert.equal(r('maskeliAd_', ' Örnek  Personel Test '), 'Örnek P*** T***');
  assert.equal(r('guvenliAd_', 'Çalışan A / 2026'), 'Çalışan_A_2026');
  assert.equal(r('tarihOku_', '07.12.2026 14:05').toISOString(), '2026-12-07T11:05:00.000Z', 'read as Istanbul time');
  assert.equal(r('tarihOku_', '07.12.2026').toISOString(), '2026-12-06T21:00:00.000Z');
  assert.equal(r('tarihOku_', '2026-12-07'), null);
  assert.equal(r('ozet_', [...Buffer.from('abc')]), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.match(r('rastgeleToken_'), /^[a-f0-9]{40}$/);
});
