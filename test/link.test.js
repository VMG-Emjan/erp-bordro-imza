// One-time, expiring WhatsApp links: creation (linkHazirla, hesapLinkiHazirla) and validation (bilgi).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CIHAZ, TC, WEB_URL, plain, send, setUp, upload } from './helpers/kod.js';

test('linkHazirla returns a wa.me link with the employee phone and a fresh 40-hex token', () => {
  const gas = setUp();
  const { satir, row } = upload(gas);
  const before = Date.now();
  const { url, text, token } = send(gas, satir);

  const u = new URL(url);
  assert.equal(u.origin + u.pathname, 'https://wa.me/905550000000', 'phone normalised to 90 5xx…');
  assert.ok(text.startsWith('Merhaba Örnek, Örnek Firma A.Ş. İK. Ekim 2026 bordronuz hazır.'), text);
  assert.ok(text.endsWith(WEB_URL + '?t=' + token));
  assert.match(token, /^[a-f0-9]{40}$/);

  const s = row();
  assert.equal(s['Token'], token);
  assert.equal(s['Durum'], 'Gönderildi');
  const bitis = s['Link Son Geçerlilik'].getTime();
  assert.ok(bitis >= before + 24 * 3600e3 - 1000 && bitis <= Date.now() + 24 * 3600e3, '24 h validity');
  assert.match(gas.log().at(-1)['Ayrıntı'], /Tel: 905550000000/);
});

test('each send issues a new token and invalidates the previous link', () => {
  const gas = setUp();
  const { satir, row } = upload(gas);
  const first = send(gas, satir).token;
  const reminder = send(gas, satir, 'hatirlat');
  assert.notEqual(reminder.token, first);
  assert.match(reminder.text, /henüz imzalanmadı/);
  assert.match(row()['Gönderildi'], /\n.*\(hatırlatma\)$/, 'send history kept, reminder marked');
  assert.throws(() => gas.visitor('bilgi', first, CIHAZ), /Bağlantı geçersiz/);
  assert.equal(plain(gas.visitor('bilgi', reminder.token, CIHAZ)).donem, 'Ekim 2026');
});

test('linkHazirla refuses without a phone, without a deployed web address, or after signing', () => {
  const gas = setUp();
  const noPhone = upload(gas, { tc: '99900000002', ad: 'Örnek Personel B' });
  assert.throws(() => gas.run('linkHazirla', noPhone.satir), /telefon yok/);

  const { satir } = upload(gas);
  gas.setSetting('Web uygulaması adresi', 'https://example.com/not-apps-script');
  assert.throws(() => gas.run('linkHazirla', satir), /Web uygulaması adresi/);

  gas.setSetting('Web uygulaması adresi', WEB_URL);
  gas.sheet('Bordrolar').set(satir, gas.eval("BS['Durum']"), 'İmzalandı');
  assert.throws(() => gas.run('linkHazirla', satir), /zaten imzaladı/);
  assert.equal(gas.state.locks.held, 0);
});

test('bilgi (link opened) shows only a masked name and marks the row as opened', () => {
  const gas = setUp();
  const { satir, row } = upload(gas);
  const { token } = send(gas, satir);
  const b = plain(gas.visitor('bilgi', token, CIHAZ));

  assert.equal(b.ad, 'Örnek P***', 'surname masked before login');
  assert.equal(b.firma, 'Örnek Firma A.Ş.');
  assert.equal(b.sifreVar, false);
  assert.equal(b.hesapLinki, false);
  assert.equal(b.aydinlatmaSurum, 'v0.2-taslak');
  assert.ok(!JSON.stringify(b).includes(TC), 'TC never sent before login');

  assert.equal(row()['Durum'], 'Açıldı');
  assert.match(row()['Açıldı'], /^\d{2}\.\d{2}\.\d{4} \d{2}:\d{2}:\d{2}$/);
  const log = gas.log().at(-1);
  assert.equal(log['Olay'], 'Bağlantı açıldı');
  assert.equal(log['İşlemi Yapan'], 'Personel (kendisi)');
  assert.deepEqual(JSON.parse(log['Cihaz']), CIHAZ);
});

test('malformed, unknown and expired tokens are rejected', () => {
  const gas = setUp();
  const { satir } = upload(gas);
  const { token } = send(gas, satir);
  assert.throws(() => gas.visitor('bilgi', 'abc', CIHAZ), /Bağlantı geçersiz/);
  assert.throws(() => gas.visitor('bilgi', 'f'.repeat(40), CIHAZ), /Bağlantı geçersiz/);
  assert.throws(() => gas.visitor('bilgi', token.toUpperCase(), CIHAZ), /Bağlantı geçersiz/);

  const col = gas.eval("BS['Link Son Geçerlilik']");
  gas.sheet('Bordrolar').set(satir, col, '01.01.2020 10:00');
  assert.throws(() => gas.visitor('bilgi', token, CIHAZ), /süresi dolmuş/);
  gas.sheet('Bordrolar').set(satir, col, 'okunamayan tarih');
  assert.throws(() => gas.visitor('bilgi', token, CIHAZ), /süresi dolmuş/, 'unreadable expiry counts as expired');
  gas.sheet('Bordrolar').set(satir, col, '31.12.2099 23:59');
  assert.doesNotThrow(() => gas.visitor('bilgi', token, CIHAZ));
});

test('account links (h + 40 hex) are separate from payslip links and expire too', () => {
  const gas = setUp();
  const { url } = gas.run('hesapLinkiHazirla', TC);
  const text = new URL(url).searchParams.get('text');
  const token = text.match(/\?t=(h[a-f0-9]{40})$/)[1];
  assert.match(text, /hesabınızı oluşturmak/);

  const h = gas.sheet('Hesaplar');
  assert.equal(h.rowObject(2)['Durum'], 'Kurulmadı');
  assert.equal(h.rowObject(2)['Hesap Token'], token);

  const b = plain(gas.visitor('bilgi', token, CIHAZ));
  assert.equal(b.hesapLinki, true);
  assert.equal(gas.events().at(-1), 'Hesap linki açıldı');

  h.set(2, gas.eval("HS['Hesap Link Bitiş']"), '01.01.2020 00:00');
  assert.throws(() => gas.visitor('bilgi', token, CIHAZ), /süresi dolmuş/);
});

test('hesapListesi reports what each employee still has to set up', () => {
  const gas = setUp();
  gas.sheet('Çalışanlar').appendRow(["'99900000002", 'Örnek Personel B', '', '']);
  gas.sheet('Çalışanlar').appendRow(['bozuk', 'Geçersiz Satır', '', '']);
  const l = plain(gas.run('hesapListesi')).liste;
  assert.deepEqual(l.map(k => [k.tc, k.telefonVar, k.hazir, k.eksik]), [
    [TC, true, false, 'şifre, KVKK, e-onay, güvenlik sorusu'],
    ['99900000002', false, false, 'şifre, KVKK, e-onay, güvenlik sorusu'],
  ]);
});
