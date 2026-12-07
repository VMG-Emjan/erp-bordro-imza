// Login checks: first login (TC, password rules, consents, security question), normal login,
// lockout, per-link attempt limit, sessions and HR password reset.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CIHAZ, SIFRE, TC, firstLogin, plain, send, setUp, upload } from './helpers/kod.js';

const ONAY = { kvkk: true, eonay: true, guvenlik: { soru: 'En sevdiğiniz yemek nedir?', cevap: 'Mercimek' } };

function linked() {
  const gas = setUp();
  const { satir, row } = upload(gas);
  const { token } = send(gas, satir);
  return { gas, satir, row, token };
}

test('sifreKurali_ enforces the 6-digit password rules', () => {
  const { gas } = linked();
  const kural = s => gas.run('sifreKurali_', s, TC);
  assert.equal(kural('12345'), 'Şifre 6 rakam olmalı.');
  assert.equal(kural('12a456'), 'Şifre 6 rakam olmalı.');
  assert.match(kural('777777'), /aynı/);
  assert.match(kural('345678'), /Sıralı/);
  assert.match(kural('654321'), /Sıralı/);
  assert.match(kural('789012'), /Sıralı/, 'wrap-around sequence');
  assert.equal(kural('890123'), '', 'only wraps up to …9012');
  assert.match(kural(TC.slice(-6)), /son 6 hanesi/);
  assert.equal(kural(SIFRE), '');
});

test('first login stores only a salted digest, the consent versions and the security question', () => {
  const { gas, token } = linked();
  const oturum = firstLogin(gas, token);
  assert.match(oturum, /^[0-9a-f-]{36}$/);

  const h = gas.sheet('Hesaplar').rowObject(2);
  assert.equal(h['TC'], TC);
  assert.equal(h['Durum'], 'Aktif');
  assert.match(h['Şifre Özeti'], /^[a-f0-9]{64}$/);
  assert.ok(!JSON.stringify(gas.sheet('Hesaplar').data).includes(SIFRE), 'plain password never stored');
  assert.match(h['Tuz'], /^[0-9a-f-]{36}$/);
  assert.equal(h['KVKK Sürümü'], 'v0.2-taslak');
  assert.equal(h['E-Onay Sürümü'], 'v0.2-taslak');
  assert.equal(h['Güvenlik Cevabı'], 'Mercimek');

  const log = gas.log().at(-1);
  assert.match(log['Olay'], /^Şifre belirlendi/);
  assert.match(log['Ayrıntı'], new RegExp('Yeni iz: ' + h['Şifre Özeti'].slice(0, 8).toUpperCase()));
  const oturumKaydi = gas.cache.get('o_' + oturum);
  assert.ok(oturumKaydi, 'session stored in cache');
  const kalan = oturumKaydi.until - Date.now();
  assert.ok(kalan > 29 * 60e3 && kalan <= 30 * 60e3, 'session lasts 30 minutes');
});

test('same password with another salt gives another digest', () => {
  const { gas, token } = linked();
  firstLogin(gas, token);
  const a = gas.run('sifreOzeti_', SIFRE, 'tuz-1');
  assert.equal(a, gas.run('sifreOzeti_', SIFRE, 'tuz-1'), 'deterministic');
  assert.notEqual(a, gas.run('sifreOzeti_', SIFRE, 'tuz-2'));
  gas.props.delete('PEPPER');
  assert.throws(() => gas.run('sifreOzeti_', SIFRE, 'tuz-1'), /PEPPER yok/);
});

test('first login rejects a wrong TC, missing consents, a weak or mismatched password and a bad security answer', () => {
  const { gas, token } = linked();
  const ilk = (tc, s1, s2, onay) => gas.visitor('ilkGiris', token, tc, s1, s2, onay, CIHAZ);
  assert.throws(() => ilk('99900000009', SIFRE, SIFRE, ONAY), /eşleşmedi/);
  assert.equal(gas.events().at(-1), 'Hatalı TC (ilk giriş)');
  assert.throws(() => ilk(TC, SIFRE, SIFRE, { ...ONAY, kvkk: false }), /KVKK/);
  assert.throws(() => ilk(TC, SIFRE, SIFRE, { ...ONAY, eonay: false }), /elektronik onay/);
  assert.throws(() => ilk(TC, SIFRE, SIFRE, { ...ONAY, guvenlik: { soru: 'Kim?', cevap: 'Ali' } }), /güvenlik sorusu seçin/);
  assert.throws(() => ilk(TC, SIFRE, SIFRE, { ...ONAY, guvenlik: { soru: 'En sevdiğiniz renk?', cevap: ' x ' } }), /en az 2 harf/);
  assert.throws(() => ilk(TC, '123456', '123456', ONAY), /Sıralı/);
  assert.throws(() => ilk(TC, SIFRE, '482916', ONAY), /aynı değil/);
  assert.equal(gas.sheet('Hesaplar').getLastRow(), 1, 'no account written');
  assert.equal(gas.state.locks.held, 0);
});

test('TC input is normalised (spaces/dashes) and a second first-login is refused', () => {
  const { gas, token } = linked();
  const spaced = TC.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1 $2-$3 $4');
  assert.ok(gas.visitor('ilkGiris', token, spaced, SIFRE, SIFRE, ONAY, CIHAZ).oturum);
  assert.throws(() => gas.visitor('ilkGiris', token, TC, '594827', '594827', ONAY, CIHAZ), /zaten belirlenmiş/);
});

test('giris with TC + password opens a session; wrong password counts down', () => {
  const { gas, satir, token } = linked();
  assert.deepEqual(plain(gas.visitor('giris', token, TC, SIFRE, CIHAZ)), { sifreYok: true }, 'no password yet');
  firstLogin(gas, token);
  const yeni = send(gas, satir).token;

  assert.throws(() => gas.visitor('giris', yeni, TC, '000001', CIHAZ), /Kalan deneme: 4/);
  assert.equal(gas.sheet('Hesaplar').rowObject(2)['Hatalı Deneme'], 1);
  assert.throws(() => gas.visitor('giris', yeni, '99900000009', SIFRE, CIHAZ), /TC kimlik numarası veya şifre hatalı\.$/,
    'wrong TC gives the same generic message');

  const g = plain(gas.visitor('giris', yeni, TC, SIFRE, CIHAZ));
  assert.match(g.oturum, /^[0-9a-f-]{36}$/);
  assert.equal(g.eksik, null, 'consents are current');
  assert.equal(gas.sheet('Hesaplar').rowObject(2)['Hatalı Deneme'], 0, 'counter reset');
  assert.deepEqual(gas.events().slice(-3), ['Hatalı şifre', 'Hatalı giriş (TC eşleşmedi)', 'Giriş yapıldı (TC + şifre)']);
});

test('five wrong passwords lock the account for 30 minutes, even for the right password', () => {
  const { gas, token } = linked();
  firstLogin(gas, token);
  for (let i = 1; i <= 4; i++) assert.throws(() => gas.visitor('giris', token, TC, '000001', CIHAZ), /Kalan deneme/);
  assert.throws(() => gas.visitor('giris', token, TC, '000001', CIHAZ), /30 dakika kilitlendi/);
  const h = gas.sheet('Hesaplar').rowObject(2);
  assert.equal(h['Durum'], 'Kilitli');
  const kalan = h['Kilit Bitiş'].getTime() - Date.now();
  assert.ok(kalan > 29 * 60e3 && kalan <= 30 * 60e3, 'lock ends in 30 minutes');
  assert.throws(() => gas.visitor('giris', token, TC, SIFRE, CIHAZ), /geçici olarak kilitli/);

  gas.sheet('Hesaplar').set(2, gas.eval("HS['Kilit Bitiş']"), '01.01.2020 00:00');
  assert.ok(gas.visitor('giris', token, TC, SIFRE, CIHAZ).oturum, 'works again after the lock expires');
});

test('a single link allows at most 10 login attempts per 15 minutes', () => {
  const { gas, token } = linked();
  firstLogin(gas, token);
  for (let i = 0; i < 10; i++) assert.throws(() => gas.visitor('giris', token, '99900000009', SIFRE, CIHAZ), /hatalı/);
  assert.throws(() => gas.visitor('giris', token, TC, SIFRE, CIHAZ), /Çok fazla deneme yapıldı/);
  assert.equal(gas.cache.get('ld_' + token).v, '10');
  assert.ok(gas.cache.get('ld_' + token).until - Date.now() <= 900e3);
});

test('a changed consent text version forces re-approval via onayKaydet', () => {
  const { gas, token } = linked();
  firstLogin(gas, token);
  gas.setSetting('Aydınlatma metni sürümü', 'v0.3');
  const g = plain(gas.visitor('giris', token, TC, SIFRE, CIHAZ));
  assert.deepEqual(g.eksik, { kvkk: true, eonay: false, soru: false });
  assert.throws(() => gas.visitor('bordroGetir', token, g.oturum), /onaylamanız gerekiyor/);
  assert.throws(() => gas.visitor('onayKaydet', token, g.oturum, {}, CIHAZ), /KVKK/);
  assert.equal(gas.visitor('onayKaydet', token, g.oturum, { kvkk: true }, CIHAZ), true);
  assert.equal(gas.sheet('Hesaplar').rowObject(2)['KVKK Sürümü'], 'v0.3');
  assert.ok(gas.visitor('bordroGetir', token, g.oturum).pdf);
});

test('sessions are bound to their link and expire', () => {
  const { gas, satir, token } = linked();
  const oturum = firstLogin(gas, token);
  const baska = upload(gas, { tc: '99900000002', ad: 'Örnek Personel B' });
  gas.sheet('Çalışanlar').appendRow(["'99900000002", 'Örnek Personel B', '0555 000 00 01', '']);
  const baskaToken = send(gas, baska.satir).token;

  assert.throws(() => gas.visitor('bordroGetir', baskaToken, oturum), /Oturum süresi doldu/, 'session of another link');
  assert.throws(() => gas.visitor('bordroGetir', token, 'uydurma'), /Oturum süresi doldu/);
  gas.cache.delete('o_' + oturum);
  assert.throws(() => gas.visitor('bordroGetir', token, oturum), /Oturum süresi doldu/);
  assert.equal(satir, 2);
});

test('HR password reset clears the digest and logs the previous fingerprint', () => {
  const { gas, token } = linked();
  firstLogin(gas, token);
  const iz = gas.sheet('Hesaplar').rowObject(2)['Şifre Özeti'].slice(0, 8).toUpperCase();
  assert.equal(gas.run('sifreSifirlaTc', TC, 'güvenlik sorusuyla doğrulandı'), true);
  const h = gas.sheet('Hesaplar').rowObject(2);
  assert.equal(h['Şifre Özeti'], '');
  assert.equal(h['Durum'], 'Sıfırlandı');
  const log = gas.log().at(-1);
  assert.equal(log['Olay'], 'Şifre sıfırlandı (İK)');
  assert.match(log['Ayrıntı'], new RegExp('Önceki iz: ' + iz));
  assert.deepEqual(plain(gas.visitor('giris', token, TC, SIFRE, CIHAZ)), { sifreYok: true });
  assert.throws(() => gas.run('sifreSifirlaTc', TC), /şifresi yok/);
});
