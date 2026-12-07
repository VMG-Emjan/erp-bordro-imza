// Setup and HR-only authorization.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ADMIN, loadKod, setUp } from './helpers/kod.js';

test('kurulum creates the sheets, the Drive folders and a secret pepper', () => {
  const gas = loadKod();
  gas.run('kurulum');

  const names = gas.ss.getSheets().map(s => s.getName());
  for (const n of ['Kayıt', 'Ayarlar', 'Çalışanlar', 'Hesaplar', 'Bordrolar', 'Metin Arşivi']) assert.ok(names.includes(n), n);
  assert.ok(!names.includes('Sheet1'), 'empty default sheet is removed');

  const bordro = gas.sheet('Bordrolar');
  assert.equal(bordro.getMaxColumns() >= gas.eval('B.length'), true, 'columns added for the 28 Bordrolar headers');
  assert.equal(bordro.get(1, gas.eval('B.length')), 'Sürüm');
  assert.ok(bordro.isColumnHiddenByUser(gas.eval("BS['Token']")), 'token column is hidden');
  assert.ok(gas.sheet('Hesaplar').isColumnHiddenByUser(gas.eval("HS['Tuz']")), 'salt column is hidden');
  assert.ok(gas.sheet('Kayıt').getProtections().some(p => p.warningOnly), 'log sheet warns on manual edits');

  assert.match(gas.props.get('PEPPER'), /^[0-9a-f-]{72}$/);
  const kok = [...gas.drive.values()].find(x => x.getId() === gas.props.get('KOK'));
  assert.equal(kok.getName(), 'Örnek Bordro İmza');
  assert.equal(gas.context.DriveApp.getFolderById(gas.props.get('PERSONEL')).getName(), 'Personel');

  const arsiv = gas.sheet('Metin Arşivi');
  assert.equal(arsiv.getLastRow(), 3, 'both consent texts archived once');
  assert.equal(gas.state.locks.held, 0);
});

test('kurulum keeps the existing pepper so stored password digests stay valid', () => {
  const gas = loadKod();
  gas.run('kurulum');
  const pepper = gas.props.get('PEPPER');
  gas.run('kurulum');
  assert.equal(gas.props.get('PEPPER'), pepper);
  assert.equal(gas.sheet('Metin Arşivi').getLastRow(), 3, 'no duplicate archive rows');
});

test('default settings use the placeholder company and a 24 h link', () => {
  const gas = setUp();
  const a = gas.run('ayarlar_');
  assert.equal(a['Firma adı'], 'Örnek Firma A.Ş.');
  assert.equal(a['Link geçerlilik (saat)'], 24);
  assert.match(a['Aydınlatma metni'], /^TASLAK/);
});

test('admin functions reject anonymous web-app visitors', () => {
  const gas = setUp();
  for (const fn of ['gonderimListesi', 'donemDurumu', 'hesapListesi', 'islakImzaListesi', 'linkleriOnar'])
    assert.throws(() => gas.visitor(fn, '2026-10'), /yetkiniz yok/, fn);
  assert.throws(() => gas.visitor('bordroKaydet', {}), /yetkiniz yok/);
  assert.throws(() => gas.visitor('linkHazirla', 2), /yetkiniz yok/);
  assert.throws(() => gas.visitor('sifreSifirlaTc', '99900000001'), /yetkiniz yok/);
});

test('admin functions reject a signed-in Google user who is not an editor', () => {
  const gas = setUp();
  assert.throws(() => gas.runAs('baskasi@example.com', 'gonderimListesi'), /yetkiniz yok/);
});

test('spreadsheet editors are HR and their e-mail is written to the log', () => {
  const gas = setUp();
  gas.state.editors.push('ik2@example.com');
  gas.runAs('ik2@example.com', 'hesapLinkiHazirla', '99900000001');
  const last = gas.log().at(-1);
  assert.equal(last['İşlemi Yapan'], 'İK: ik2@example.com');
  assert.notEqual(last['İşlemi Yapan'], 'İK: ' + ADMIN);
});
