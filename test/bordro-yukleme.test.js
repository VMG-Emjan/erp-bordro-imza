// Bulk PDF split bookkeeping: bordroKaydet (called by Bol.html once per person), period status, month sheets.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { AD, TC, fakePdf, plain, setUp, upload } from './helpers/kod.js';

const sha256 = b64 => crypto.createHash('sha256').update(Buffer.from(b64, 'base64')).digest('hex');

test('a new payslip gets a row, a person folder, the original PDF and its SHA-256', () => {
  const gas = setUp();
  const pdf = fakePdf('ekim');
  const { sonuc, satir, row } = upload(gas, { pdf });

  assert.deepEqual(plain(sonuc), { sonuc: 'yeni', ad: AD, telefonVar: true });
  assert.equal(satir, 2);
  const s = row();
  assert.equal(s['Dönem'], '2026-10');
  assert.equal(s['TC'], TC);
  assert.equal(s['Durum'], 'Hazır');
  assert.equal(s['Orijinal Özet (SHA-256)'], sha256(pdf));
  assert.match(s['Token'], /^[a-f0-9]{40}$/);
  assert.equal(s['Sürüm'], 1);
  assert.equal(s['İmza Kutuları'], '[[{"x0":1,"y0":2,"x1":3,"y1":4}]]');

  const donemKlasoru = gas.context.DriveApp.getFolderById(s['Klasör ID']);
  assert.equal(donemKlasoru.getName(), '2026-10');
  assert.equal(donemKlasoru.parent.getName(), AD + ' (…0001)');
  assert.equal(donemKlasoru.parent.getDescription(), TC, 'TC kept in the folder description, not the name');
  assert.deepEqual(donemKlasoru.fileNames(), ['Bordro_2026-10_orijinal.pdf', 'onizleme_sayfa1.jpg']);
  assert.equal(gas.sheet('Bordrolar').link(satir, gas.eval("BS['Orijinal PDF']")), gas.context.DriveApp.getFileById(s['Orijinal ID']).getUrl());

  const log = gas.log().at(-1);
  assert.equal(log['Olay'], 'Bordro yüklendi');
  assert.match(log['Ayrıntı'], new RegExp('Özet: ' + sha256(pdf)));
  assert.equal(log['İşlemi Yapan'], 'İK: ik@example.com');
  assert.equal(gas.state.locks.held, 0);
});

test('an employee without a phone number is marked "Telefon yok" and added to Çalışanlar', () => {
  const gas = setUp();
  const { row } = upload(gas, { tc: '99900000002', ad: 'Örnek Personel B' });
  assert.equal(row()['Durum'], 'Telefon yok');
  const cal = gas.sheet('Çalışanlar');
  assert.deepEqual(plain(cal.getRange(cal.getLastRow(), 1, 1, 2).getValues()[0]), ['99900000002', 'Örnek Personel B']);
});

test('re-uploading an unsigned payslip bumps the version and keeps the previous PDF', () => {
  const gas = setUp();
  const first = upload(gas, { pdf: fakePdf('v1') });
  const eskiToken = first.row()['Token'];
  const second = upload(gas, { pdf: fakePdf('v2') });

  assert.equal(second.sonuc.sonuc, 'güncellendi');
  assert.equal(second.satir, first.satir, 'same row is reused');
  const s = second.row();
  assert.equal(s['Sürüm'], 2);
  assert.equal(s['Orijinal Özet (SHA-256)'], sha256(fakePdf('v2')));
  assert.notEqual(s['Token'], eskiToken, 'old link stops working');
  const klasor = gas.context.DriveApp.getFolderById(s['Klasör ID']);
  assert.deepEqual(klasor.fileNames(), ['Bordro_2026-10_orijinal.pdf', 'Bordro_2026-10_orijinal_surum1.pdf', 'onizleme_sayfa1.jpg']);
  assert.match(gas.log().at(-1)['Ayrıntı'], new RegExp('Önceki sürüm özeti: ' + sha256(fakePdf('v1'))));
});

test('a signed payslip is never overwritten by a new upload', () => {
  const gas = setUp();
  const { satir } = upload(gas);
  gas.sheet('Bordrolar').set(satir, gas.eval("BS['Durum']"), 'İmzalandı');
  const again = upload(gas, { pdf: fakePdf('changed') });
  assert.deepEqual(plain(again.sonuc), { sonuc: 'atlandı', neden: 'zaten imzalı', ad: AD });
  assert.equal(again.row()['Orijinal Özet (SHA-256)'], sha256(fakePdf('bordro 2026-10')));
});

test('bordroKaydet validates period, TC and PDF signature and always releases the lock', () => {
  const gas = setUp();
  const ok = { donem: '2026-10', tc: TC, ad: AD, sayfalar: '1', pdf: fakePdf('x') };
  assert.throws(() => gas.run('bordroKaydet', { ...ok, donem: '10/2026' }), /Dönem hatalı/);
  assert.throws(() => gas.run('bordroKaydet', { ...ok, tc: '123' }), /TC hatalı/);
  assert.throws(() => gas.run('bordroKaydet', { ...ok, pdf: Buffer.from('<html>').toString('base64') }), /PDF değil/);
  assert.equal(gas.state.locks.held, 0);
  assert.equal(gas.sheet('Bordrolar').getLastRow(), 1, 'nothing written');
});

test('donemDurumu counts uploaded and signed payslips and suggests the next month', () => {
  const gas = setUp();
  upload(gas);
  const b = upload(gas, { tc: '99900000002', ad: 'Örnek Personel B' });
  gas.sheet('Bordrolar').set(b.satir, gas.eval("BS['Durum']"), 'İhtirazi');
  const d = plain(gas.run('donemDurumu', '2026-10'));
  assert.equal(d.var, 2);
  assert.equal(d.imzali, 1, 'İhtirazi counts as signed');
  assert.equal(d.etiket, 'Ekim 2026');
  assert.equal(d.siradaki, '2026-11');

  upload(gas, { donem: '2026-12' });
  const dec = plain(gas.run('donemDurumu', '2027-01'));
  assert.equal(dec.son, '2026-12');
  assert.equal(dec.siradaki, '2027-01', 'December rolls over to January');
  assert.equal(dec.var, 0);
});

test('gonderimListesi lists the latest period with phone status', () => {
  const gas = setUp();
  upload(gas, { donem: '2026-09' });
  upload(gas);
  upload(gas, { tc: '99900000002', ad: 'Örnek Personel B' });
  const l = plain(gas.run('gonderimListesi'));
  assert.equal(l.donem, '2026-10');
  assert.deepEqual(l.donemler, ['2026-10', '2026-09']);
  assert.equal(l.webVar, true);
  assert.deepEqual(l.satirlar.map(s => [s.ad, s.telefonVar, s.durum]),
    [[AD, true, 'Hazır'], ['Örnek Personel B', false, 'Telefon yok']]);
});

test('aySayfasiOlustur builds a sorted month sheet with the Drive links', () => {
  const gas = setUp();
  upload(gas, { tc: '99900000002', ad: 'Zeynep Örnek' });
  upload(gas);
  assert.equal(gas.run('aySayfasiOlustur', '2026-10'), 'Ekim 2026 Bordroları');
  const ay = gas.sheet('Ekim 2026 Bordroları');
  assert.equal(ay.getLastRow(), 3);
  assert.deepEqual([ay.get(2, 1), ay.get(3, 1)], [AD, 'Zeynep Örnek']);
  assert.match(ay.link(2, gas.eval("AY_SUTUN.indexOf('Orijinal PDF') + 1")), /^https:\/\/drive\.test\/file\//);
  assert.equal(gas.ss.getSheets().indexOf(ay), gas.ss.getSheets().indexOf(gas.sheet('Bordrolar')) + 1, 'placed right after Bordrolar');
  assert.throws(() => gas.run('aySayfasiOlustur', '2026-1'), /Dönem hatalı/);
});
