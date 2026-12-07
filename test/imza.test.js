// Signing flow: bordroGetir → imzala / itiraz, SHA-256 audit record, transaction record PDF,
// one-hour share link for the signed PDF, wet-signature (ıslak imza) follow-up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { CIHAZ, TC, fakePdf, firstLogin, plain, send, setUp, upload } from './helpers/kod.js';

const sha256 = buf => crypto.createHash('sha256').update(buf).digest('hex');
const UC_ONAY = { puantaj: true, bordro: true, pusula: true };

function loggedIn() {
  const gas = setUp();
  const orijinal = fakePdf('orijinal');
  const { satir, row } = upload(gas, { pdf: orijinal });
  const { token } = send(gas, satir);
  const oturum = firstLogin(gas, token);
  return { gas, satir, row, token, oturum, orijinal };
}

const signedPdf = () => Buffer.from('%PDF-1.7\n% imzalı nüsha\n%%EOF\n');

test('bordroGetir returns the original PDF, its digest and preview images after login', () => {
  const { gas, token, oturum, orijinal, row } = loggedIn();
  const b = plain(gas.visitor('bordroGetir', token, oturum));
  assert.equal(b.pdf, orijinal);
  assert.equal(b.ozet, sha256(Buffer.from(orijinal, 'base64')));
  assert.equal(b.ad, 'Örnek Personel', 'full name only after login');
  assert.equal(b.tcSon4, '0001');
  assert.equal(b.belgeNo, String(row()['Orijinal ID']).slice(-8).toUpperCase());
  assert.deepEqual(b.gorseller, [Buffer.from('jpeg-1').toString('base64')]);
  assert.deepEqual(b.kutular, [[{ x0: 1, y0: 2, x1: 3, y1: 4 }]]);
});

test('imzala stores the signed PDF, its SHA-256 and one log entry per approved document', () => {
  const { gas, satir, row, token, oturum, orijinal } = loggedIn();
  const pdf = signedPdf();
  const c = plain(gas.visitor('imzala', token, oturum, { imzaliPdf: pdf.toString('base64'), onaylar: UC_ONAY, ihtirazi: '', cihaz: CIHAZ }));
  assert.equal(c.tur, 'Çekincesiz');
  assert.match(c.zaman, /^\d{2}\.\d{2}\.\d{4} \d{2}:\d{2}:\d{2}$/);

  const s = row();
  assert.equal(s['Durum'], 'İmzalandı');
  assert.equal(s['İmzalandı'], c.zaman);
  assert.equal(s['İmzalı Özet (SHA-256)'], sha256(pdf));
  assert.equal(s['Orijinal Özet (SHA-256)'], sha256(Buffer.from(orijinal, 'base64')), 'original digest unchanged');
  assert.equal(s['Onay Türü'], 'Çekincesiz');

  const imzali = gas.context.DriveApp.getFileById(s['İmzalı ID']);
  assert.equal(imzali.getName(), 'Bordro_2026-10_IMZALI.pdf');
  assert.equal(sha256(imzali.getBlob().bytes), s['İmzalı Özet (SHA-256)'], 'stored bytes match the recorded digest');
  assert.equal(gas.sheet('Bordrolar').link(satir, gas.eval("BS['İmzalı PDF']")), imzali.getUrl());

  assert.deepEqual(gas.events().slice(-4), [
    'Puantaj cetveli onaylandı', 'Ücret bordrosu onaylandı', 'Ücret hesap pusulası onaylandı', 'Bordro onaylandı ve imzalandı']);
  const son = gas.log().at(-1);
  assert.equal(son['Ayrıntı'], 'İmzalı özet: ' + sha256(pdf) + ' · Onay türü: Çekincesiz');
  assert.equal(son['İşlemi Yapan'], 'Personel (kendisi)');
  assert.deepEqual(JSON.parse(son['Cihaz']), CIHAZ);
  assert.equal(gas.state.locks.held, 0);
});

test('imzala writes a transaction record PDF with both digests and a masked TC', () => {
  const { gas, row, token, oturum } = loggedIn();
  const pdf = signedPdf();
  gas.visitor('imzala', token, oturum, { imzaliPdf: pdf.toString('base64'), onaylar: UC_ONAY, cihaz: CIHAZ });
  const klasor = gas.context.DriveApp.getFolderById(row()['Klasör ID']);
  assert.deepEqual(klasor.fileNames(), ['Bordro_2026-10_IMZALI.pdf', 'Bordro_2026-10_orijinal.pdf', 'Islem_Kaydi_2026-10.pdf', 'onizleme_sayfa1.jpg']);

  const kayit = klasor.getFilesByName('Islem_Kaydi_2026-10.pdf').next().getBlob();
  assert.equal(kayit.getDataAsString().slice(0, 4), '%PDF');
  const html = kayit.source;   // the fake keeps the HTML that getAs('application/pdf') converted
  assert.ok(html.includes(sha256(pdf)), 'signed digest');
  assert.ok(html.includes(row()['Orijinal Özet (SHA-256)']), 'original digest');
  assert.ok(html.includes('*******0001'), 'masked TC');
  assert.ok(!html.includes(TC), 'full TC not in the record');
  assert.ok(html.includes('Örnek Bordro İmza'));
  assert.ok(html.includes('Ücret bordrosu onaylandı'), 'event table included');
  assert.ok(html.includes('Android 14; Test'), 'device summary included');
});

test('imzala with an objection note (ihtirazi kayıt) records it and marks the row İhtirazi', () => {
  const { gas, row, token, oturum } = loggedIn();
  const not = '  Fazla   mesai\nsaatlerim eksik. ';
  const c = plain(gas.visitor('imzala', token, oturum, { imzaliPdf: signedPdf().toString('base64'), onaylar: {}, ihtirazi: not, cihaz: CIHAZ }));
  assert.equal(c.tur, 'İhtirazi kayıtla');
  assert.equal(row()['Durum'], 'İhtirazi');
  assert.equal(row()['İhtirazi Kayıt'], 'Fazla mesai saatlerim eksik.', 'whitespace normalised');
  assert.ok(gas.events().includes('İhtirazi kayıt'));
  assert.equal(gas.events().at(-1), 'Bordro ihtirazi kayıtla onaylandı ve imzalandı');
  const long = gas.run('imzaOnaylari_', { ihtirazi: 'x'.repeat(900) });
  assert.equal(long.length, 500, 'note capped at 500 characters');
});

test('a note typed as a formula is stored as plain text in the log', () => {
  const { gas, token, oturum } = loggedIn();
  gas.visitor('itiraz', token, oturum, '=HYPERLINK("http://example.com")', CIHAZ);
  const kayit = gas.sheet('Kayıt');
  const raw = kayit.data[kayit.getLastRow() - 1][5];
  assert.equal(raw, '=HYPERLINK("http://example.com")', "the leading apostrophe forced text (stripped by Sheets)");
});

test('imzala refuses missing approvals, a non-PDF payload, a second signature and an expired session', () => {
  const { gas, row, token, oturum } = loggedIn();
  const pdf = signedPdf().toString('base64');
  assert.throws(() => gas.visitor('imzala', token, oturum, { imzaliPdf: pdf, onaylar: { puantaj: true, bordro: true } }),
    /Ücret hesap pusulası/);
  assert.throws(() => gas.visitor('imzala', token, oturum, { imzaliPdf: pdf, onaylar: { ...UC_ONAY, pusula: 'evet' } }),
    /Ücret hesap pusulası/, 'only boolean true counts');
  assert.throws(() => gas.visitor('imzala', token, oturum, { imzaliPdf: pdf, ihtirazi: ' a ' }), /çekincenizi/);
  assert.throws(() => gas.visitor('imzala', token, oturum, { imzaliPdf: Buffer.from('GIF89a').toString('base64'), onaylar: UC_ONAY }),
    /oluşturulamadı/);
  assert.equal(row()['Durum'], 'Gönderildi', 'nothing signed yet');
  assert.equal(gas.state.locks.held, 0);

  gas.visitor('imzala', token, oturum, { imzaliPdf: pdf, onaylar: UC_ONAY });
  assert.throws(() => gas.visitor('imzala', token, oturum, { imzaliPdf: pdf, onaylar: UC_ONAY }), /zaten imzalanmış/);
  assert.throws(() => gas.visitor('itiraz', token, oturum, 'geç kalmış itiraz'), /zaten imzalanmış/);
  assert.throws(() => gas.visitor('imzala', token, 'yok', { imzaliPdf: pdf, onaylar: UC_ONAY }), /Oturum süresi doldu/);
});

test('after signing, bordroGetir serves the signed PDF instead of the original', () => {
  const { gas, token, oturum } = loggedIn();
  const pdf = signedPdf();
  gas.visitor('imzala', token, oturum, { imzaliPdf: pdf.toString('base64'), onaylar: UC_ONAY });
  const b = plain(gas.visitor('bordroGetir', token, oturum));
  assert.equal(b.durum, 'İmzalandı');
  assert.equal(Buffer.from(b.pdf, 'base64').toString(), pdf.toString());
  assert.ok(b.imzaZamani);
});

test('itiraz records the objection with a timestamp and writes the transaction record', () => {
  const { gas, row, token, oturum } = loggedIn();
  assert.throws(() => gas.visitor('itiraz', token, oturum, '   '), /itirazınızı/);
  assert.equal(gas.visitor('itiraz', token, oturum, 'Yol ücreti eksik', CIHAZ), true);
  assert.equal(row()['Durum'], 'İtiraz');
  assert.match(row()['İtiraz Notu'], /^\d{2}\.\d{2}\.\d{4} \d{2}:\d{2}:\d{2}: Yol ücreti eksik$/);
  assert.equal(gas.events().at(-1), 'İtiraz');
  const klasor = gas.context.DriveApp.getFolderById(row()['Klasör ID']);
  assert.ok(klasor.fileNames().includes('Islem_Kaydi_2026-10.pdf'));
});

test('account links cannot be used to read or sign a payslip', () => {
  const gas = setUp();
  const { url } = gas.run('hesapLinkiHazirla', TC);
  const token = new URL(url).searchParams.get('text').match(/\?t=(h[a-f0-9]{40})$/)[1];
  const oturum = firstLogin(gas, token);
  assert.throws(() => gas.visitor('bordroGetir', token, oturum), /hesap bağlantısıdır/);
  assert.throws(() => gas.visitor('imzala', token, oturum, { onaylar: UC_ONAY }), /hesap bağlantısıdır/);
  assert.throws(() => gas.visitor('itiraz', token, oturum, 'x'), /hesap bağlantısıdır/);
  assert.equal(gas.sheet('Hesaplar').rowObject(2)['Durum'], 'Aktif', 'but the account itself is set up');
});

test('imzaliLink shares the signed PDF for one hour and paylasimTemizle_ revokes it afterwards', () => {
  const { gas, row, token, oturum } = loggedIn();
  assert.throws(() => gas.visitor('imzaliLink', token, oturum), /henüz imzalanmamış/);
  gas.visitor('imzala', token, oturum, { imzaliPdf: signedPdf().toString('base64'), onaylar: UC_ONAY });

  const id = row()['İmzalı ID'];
  const { url } = plain(gas.visitor('imzaliLink', token, oturum));
  assert.equal(url, 'https://drive.google.com/file/d/' + id + '/view');
  const file = gas.context.DriveApp.getFileById(id);
  assert.equal(file.getSharingAccess(), 'ANYONE_WITH_LINK');
  const bitis = JSON.parse(gas.props.get('PAYLASIM'))[id];
  assert.ok(Math.abs(bitis - (Date.now() + 60 * 60e3)) < 5000, 'expires in 60 minutes');

  gas.run('paylasimTemizle_');
  assert.equal(file.getSharingAccess(), 'ANYONE_WITH_LINK', 'still shared before expiry');
  gas.props.set('PAYLASIM', JSON.stringify({ [id]: Date.now() - 1 }));
  gas.run('paylasimTemizle_');
  assert.equal(file.getSharingAccess(), 'PRIVATE');
  assert.equal(gas.props.get('PAYLASIM'), '{}');
});

test('islakImzaListesi lists signed payslips without a wet signature until HR marks them received', () => {
  const gas = setUp();
  const eski = upload(gas, { donem: '2020-01' });
  const yeni = upload(gas, { donem: '2026-10' });
  const B = gas.sheet('Bordrolar'), durum = gas.eval("BS['Durum']");
  B.set(eski.satir, durum, 'İmzalandı');
  B.set(yeni.satir, durum, 'İhtirazi');
  B.set(yeni.satir, gas.eval("BS['Onay Türü']"), 'İhtirazi kayıtla');

  let l = plain(gas.run('islakImzaListesi'));
  assert.equal(l.aralik, 3);
  assert.equal(l.liste.length, 1);
  const k = l.liste[0];
  assert.deepEqual(k.donemler.map(d => [d.donem, d.ihtirazi]), [['2020-01', false], ['2026-10', true]]);
  assert.equal(k.vade, true, 'oldest unsigned-on-paper payslip is older than 3 months');
  assert.equal(k.ayrildi, '');

  gas.sheet('Çalışanlar').set(2, 5, '15.11.2026');
  assert.equal(plain(gas.run('islakImzaListesi')).liste[0].ayrildi, '15.11.2026', 'leaving date flags the person');

  const secim = k.donemler.map(d => ({ satir: d.satir, donem: d.donem }));
  assert.throws(() => gas.run('islakImzaAlindi', TC, [{ satir: eski.satir, donem: '2020-02' }]), /Liste değişmiş/);
  assert.equal(gas.run('islakImzaAlindi', TC, secim), 2);
  assert.match(eski.row()['Islak İmza Alındı'], /^\d{2}\.\d{2}\.\d{4}/);
  l = plain(gas.run('islakImzaListesi'));
  assert.equal(l.liste.length, 0);
  assert.equal(gas.run('islakImzaAlindi', TC, secim), 0, 'idempotent');
});

test('islakPaketKaydet only accepts a PDF and stores it in the person folder with its digest', () => {
  const gas = setUp();
  const { satir } = upload(gas);
  gas.sheet('Bordrolar').set(satir, gas.eval("BS['Durum']"), 'İmzalandı');
  const secim = [{ satir, donem: '2026-10' }];

  const veri = plain(gas.run('islakPaketVeri', TC, secim));
  assert.equal(veri.ad, 'Örnek Personel');
  assert.deepEqual(veri.parcalar.map(p => p.tur), ['orijinal']);
  assert.equal(Buffer.from(veri.kapak, 'base64').toString().slice(0, 4), '%PDF');

  assert.throws(() => gas.run('islakPaketKaydet', TC, secim, Buffer.from('nope').toString('base64')), /oluşturulamadı/);
  const paket = Buffer.from('%PDF-1.7 paket');
  const c = plain(gas.run('islakPaketKaydet', TC, secim, paket.toString('base64')));
  assert.equal(c.ad, 'Islak_Imza_Paketi_2026-10.pdf');
  assert.match(gas.log().at(-1)['Ayrıntı'], new RegExp('Özet: ' + sha256(paket)));
});
