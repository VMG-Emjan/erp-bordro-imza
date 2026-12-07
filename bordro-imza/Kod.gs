/**
 * Örnek Bordro İmza — Google Apps Script
 *
 * Google E-Tablo = yönetim paneli, Drive = bordro arşivi (her personelin kendi klasörü),
 * Web uygulaması = çalışanın telefonda açtığı imza sayfası.
 *
 * Akış: WhatsApp linki (1 gün geçerli) → TC + 6 haneli şifre → bordroyu incele → "Onaylıyorum"
 *       → "E-imza kısmına geç" → parmakla imza → "Onaylıyorum" → imzalı PDF + işlem kaydı kişinin klasörüne.
 *
 * Dosyalar: Kod.gs · Bol.html (bordro bölme) · Gonder.html (WhatsApp gönderim paneli) · Imza.html (imza sayfası)
 */

const TZ = 'Europe/Istanbul';
const KOK_KLASOR_ADI = 'Örnek Bordro İmza';
const OTURUM_SN = 30 * 60;      // girişten sonra işlem süresi
const MAKS_HATALI = 5;          // yanlış şifre hakkı
const KILIT_DK = 30;            // hakkı biten hesabın kilit süresi
const LINK_DENEME = 10;         // bir linkte 15 dk içinde en fazla deneme
const SIFRE_TUR = 1000;         // şifre özeti tur sayısı

const SAYFA = { AYAR: 'Ayarlar', CALISAN: 'Çalışanlar', HESAP: 'Hesaplar', BORDRO: 'Bordrolar', KAYIT: 'Kayıt' };

const B = [ // Bordrolar sütunları (sıra önemli)
  'Dönem', 'TC', 'Ad Soyad', 'Telefon', 'Durum', 'Gönderildi', 'Açıldı', 'İmzalandı', 'İtiraz Notu',
  'Kişi Klasörü', 'Orijinal PDF', 'İmzalı PDF', 'İşlem Kaydı', 'Sayfa',
  'Orijinal Özet (SHA-256)', 'İmzalı Özet (SHA-256)', 'Oluşturma', 'Link Son Geçerlilik',
  'Token', 'Görseller', 'İmza Kutuları', 'Orijinal ID', 'İmzalı ID', 'Klasör ID',
  // v11: eski tablolarla uyum için sona eklendi (Token…Klasör ID gizli, bunlar görünür)
  'Onay Türü', 'İhtirazi Kayıt', 'Islak İmza Alındı', 'Sürüm'
];
const BS = Object.fromEntries(B.map((ad, i) => [ad, i + 1]));
const B_GIZLI = ['Token', 'Görseller', 'İmza Kutuları', 'Orijinal ID', 'İmzalı ID', 'Klasör ID'];

const H = [ // Hesaplar sütunları
  'TC', 'Ad Soyad', 'Durum', 'Şifre Belirlendi', 'Son Giriş', 'Hatalı Deneme', 'Kilit Bitiş', 'Aydınlatma Onayı', 'Şifre Özeti', 'Tuz',
  'E-Onay Taahhüdü', 'Islak İmzalı Form', 'Güvenlik Sorusu', 'Güvenlik Cevabı', 'Soru Belirlendi',
  'Hesap Token', 'Hesap Link Bitiş', 'KVKK Sürümü', 'E-Onay Sürümü'
];

/** B6: personelin ayrı ayrı onayladığı üç belge. */
const BELGELER = { puantaj: 'Puantaj cetveli', bordro: 'Ücret bordrosu', pusula: 'Ücret hesap pusulası' };
const CALISAN_BASLIK = ['TC', 'Ad Soyad', 'Telefon', 'Not', 'İşten Ayrılış'];
const METIN_ARSIV = 'Metin Arşivi';
const ARSIV_BASLIK = ['Metin', 'Sürüm', 'Özet', 'İlk Kullanım', 'Tam Metin'];

/** İK'nın telefonda kimlik teyidi için personelin seçeceği sorular (son seçenek: kendi sorusu). */
const GUVENLIK_SORULARI = [
  'İlk aldığınız cep telefonunun markası nedir?',
  'İlkokul öğretmeninizin adı nedir?',
  'En sevdiğiniz yemek nedir?',
  'Çocukken oturduğunuz sokağın adı nedir?',
  'En sevdiğiniz futbol takımı hangisidir?',
];
const HS = Object.fromEntries(H.map((ad, i) => [ad, i + 1]));

const DURUM = { HAZIR: 'Hazır', TELYOK: 'Telefon yok', GONDERILDI: 'Gönderildi', ACILDI: 'Açıldı', IMZALANDI: 'İmzalandı', IHTIRAZI: 'İhtirazi', ITIRAZ: 'İtiraz' };
/** İmzalı sayılan durumlar: çekincesiz (İmzalandı) ya da ihtirazi kayıtla (İhtirazi). */
function imzali_(durum) { return durum === DURUM.IMZALANDI || durum === DURUM.IHTIRAZI; }

const VARSAYILAN_AYAR = [
  ['Firma adı', 'Örnek Firma A.Ş.'],
  ['Web uygulaması adresi', ''],
  ['Link geçerlilik (saat)', 24],
  ['Mesaj şablonu', 'Merhaba {ad}, {firma} İK. {donem} bordronuz hazır. İncelemek ve imzalamak için bağlantıya dokunun (bağlantı {saat} saat geçerlidir):\n{link}'],
  ['Hatırlatma şablonu', 'Merhaba {ad}, {donem} bordronuz henüz imzalanmadı. İmzalamak için ({saat} saat geçerli):\n{link}'],
  ['Hesap linki şablonu', 'Merhaba {ad}, {firma} İK. Bordro sistemine hesabınızı oluşturmak / şifrenizi belirlemek için bağlantıya dokunun ({saat} saat geçerlidir):\n{link}'],
  ['Aydınlatma metni', ''],          // varsayılanı aşağıda METIN_AYDINLATMA
  ['Aydınlatma metni sürümü', ''],
  ['Elektronik onay metni', ''],     // varsayılanı aşağıda METIN_PROTOKOL
  ['Elektronik onay metni sürümü', ''],
  ['Islak imza aralığı (ay)', 3],
];

/**
 * Onay metinleri (avukat görüşü 02.12.2026'ya göre yeniden yazıldı; avukat onayı bekliyor).
 * Ayarlar sayfasındaki metin "TASLAK" ile başlıyorsa Kurulum onu bu sürümle değiştirir.
 * Metni değiştirince Ayarlar'daki sürüm satırını da artırın: personel yeni sürümü bir kez daha onaylar.
 */
const METIN_SURUM = 'v0.2-taslak';
const METIN_AYDINLATMA = `TASLAK — avukat onayı bekliyor.

ELEKTRONİK BORDRO ONAY SİSTEMİ KVKK AYDINLATMA METNİ

1. Veri sorumlusu: {firma}.

2. İşlenen kişisel veriler: Adınız, soyadınız, TC kimlik numaranız ve cep telefonu numaranız; puantaj cetveli, ücret bordrosu ve ücret hesap pusulasındaki bilgiler; sisteme giriş için belirlediğiniz şifrenin geri döndürülemez özeti ve güvenlik sorunuz; ekrana çizdiğiniz imzanın durağan görüntüsü; işlem kayıtları (bağlantının açılması, giriş, onay, ihtirazi kayıt ve itiraz işlemlerinin tarih ve saati; kullandığınız cihazın türü, ekran boyutu, dil ve saat dilimi bilgisi). Bordroda engellilik indiriminden yararlanan çalışanlar için "sakatlık derecesi" bilgisi bulunur; bu bilgi özel nitelikli kişisel veridir ve yalnızca vergi ve sosyal güvenlik mevzuatından doğan yükümlülükler için, bordronun zorunlu bir unsuru olarak işlenir. Sendika üyeliği, sağlık raporu veya hastalık bilgisi bu sisteme alınmaz.

3. İmza görüntünüz: İmzanız yalnızca durağan görüntü olarak alınır ve yalnızca onayladığınız ayın imzalı belgesinin üzerine işlenir. İmza görüntüsü ayrı bir dosya olarak saklanmaz ve başka hiçbir belgede kullanılmaz; her ay yeniden imza atarsınız. İmzayı atarken kalemin hızı, basıncı, süresi, çizgi ve nokta sayısı gibi bilgiler kaydedilmez.

4. İşleme amaçları: Bordro belgelerinin size elektronik ortamda iletilmesi, incelenmesi ve onayınızın alınması; onayın size ait olduğunun ve belgenin sonradan değiştirilmediğinin ispatı; itiraz ve ihtirazi kayıtlarınızın değerlendirilmesi; ücret ödemesine ilişkin yasal yükümlülüklerin yerine getirilmesi.

5. Hukuki sebepler: KVKK m. 5/2-(c) iş sözleşmesinin kurulması ve ifası, (ç) veri sorumlusunun hukuki yükümlülüğünü yerine getirmesi, (e) bir hakkın tesisi, kullanılması veya korunması. Engellilik bilgisi bakımından KVKK m. 6/3 kapsamında istihdam ve sosyal güvenlik alanındaki hukuki yükümlülüklerin yerine getirilmesi. [Dayanak bendi avukat tarafından teyit edilecektir.]

6. Aktarım: Verileriniz sistemin çalıştığı bulut hizmet sağlayıcısının sunucularında saklanır; bağlantı mesajı ileti hizmeti aracılığıyla telefonunuza gönderilir. [Yurt dışına aktarım hükmü: altyapı araştırması tamamlandıktan sonra avukat tarafından eklenecektir.] Verileriniz ayrıca kanunen yetkili kamu kurum ve kuruluşları ile yargı mercilerine, talep hâlinde ve yalnızca gerekli olduğu ölçüde aktarılabilir.

7. Toplama yöntemi: Size özel bağlantıyla açılan elektronik onay sayfası aracılığıyla, otomatik yolla.

8. Saklama süresi: Puantaj cetveli, ücret bordrosu, ücret hesap pusulası ve onayın size ait olduğunu gösteren işlem kayıtları 10 yıl saklanır. Bu süre içinde başlamış bir dava, arabuluculuk, idari denetim veya soruşturma varsa kayıtlar bunlar kesinleşinceye kadar saklanır. Geçici veriler kısa sürelidir: bordro bağlantısı 24 saat, giriş oturumu 30 dakika, imzalı belgeyi görüntüleme bağlantısı 60 dakika sonra geçersiz olur.

9. Haklarınız: KVKK m. 11 kapsamındaki haklarınız için {firma} İnsan Kaynakları birimine yazılı olarak başvurabilirsiniz.`;

const METIN_PROTOKOL = `TASLAK — avukat onayı bekliyor.

İŞ SÖZLEŞMESİ EKİ — ELEKTRONİK BORDRO ONAY PROTOKOLÜ

Bu protokol, {firma} ("Şirket") ile çalışan arasındaki iş sözleşmesinin eki ve ayrılmaz parçasıdır.

1. Kapsam: Her ay düzenlenen puantaj cetveli, ücret bordrosu ve ücret hesap pusulası, çalışana kendisine özel bağlantıyla elektronik ortamda iletilir. Çalışan, TC kimlik numarası ve yalnızca kendisinin bildiği şifreyle giriş yaparak belgeleri inceler.

2. Onay: Çalışan üç belgenin her birini ayrı ayrı onaylar ve imzasını ekrana çizer. Her belgenin onayı ayrı ayrı kayda alınır; imza görüntüsü, onay tarihi ve saati onaylanan belgeye işlenir.

3. İtiraz ve ihtirazi kayıt: Çalışan, belgede hata gördüğünde onay vermeden itiraz edebilir ya da çekincesini yazarak ihtirazi kayıtla onaylayabilir. İhtirazi kayıt imzalı belgenin üzerine ve işlem kayıtlarına işlenir. Düzeltilen belgelerin önceki sürümleri ve işlem geçmişi saklanır.

4. Kendiliğinden onay yoktur: Bağlantının süresinin dolması veya çalışanın işlem yapmaması hiçbir durumda onay sayılmaz.

5. Şifrenin korunması: Çalışan şifresini kimseyle paylaşmamakla ve şifresinin başkasınca öğrenildiğinden şüphelendiğinde durumu derhâl İnsan Kaynakları birimine bildirmekle yükümlüdür. Şirketin kanuni yükümlülükleri saklı kalmak kaydıyla, şifrenin çalışanın kusuruyla üçüncü kişilerce kullanılmasından doğan zararlar bakımından Şirketin çalışana karşı talep ve rücu hakları saklıdır.

6. Delil sözleşmesi: Taraflar, bu sistemle verilen elektronik onayların, imzalı belgelerin, belge özetlerinin (SHA-256) ve tarih-saat bilgisi içeren işlem kayıtlarının, 6100 sayılı Hukuk Muhakemeleri Kanunu'nun 193. maddesi uyarınca aralarındaki uyuşmazlıklarda delil olarak kullanılabileceğini ve bu kayıtların aynı Kanun'un 199. maddesi anlamında belge niteliğinde olduğunu kabul eder. Bu kayıtların delil değeri, ayrıca ıslak imza alınıp alınmamasından bağımsızdır.

7. Islak imza: Elektronik olarak onaylanan belgelerin elektronik imza içermeyen nüshaları en geç üç ayda bir, iş sözleşmesinin sona ermesi hâlinde ise beklemeksizin çalışana ıslak imzayla da imzalatılır; gerektiğinde elektronik imzalı nüshanın çıktısı da yanına konularak birlikte imzalatılır. Islak imzanın alınamamış olması, elektronik kayıtların delil değerini ortadan kaldırmaz.

8. Alternatif yöntem: Teknik imkânsızlık, sisteme erişim sorunu, güvenlik şüphesi veya haklı bir neden bulunması hâlinde belgeler kâğıt ortamında teslim edilir ve onay ıslak imzayla alınır. Çalışanın kanuni hakları saklıdır.

9. Belge sureti: Çalışan imzaladığı belgeyi onay ekranından görüntüleyip indirebilir; ayrıca İnsan Kaynakları biriminden suretini talep edebilir.

10. Yürürlük: Bu protokol, elektronik ortamda onaylandığı tarihte yürürlüğe girer ve ayrıca ıslak imzayla imzalanır. Protokol, iş sözleşmesinin tamamlayıcı belgelerindendir (iş sözleşmesi m. 1.3).`;

const VARSAYILAN_METIN = {
  'Aydınlatma metni': METIN_AYDINLATMA, 'Aydınlatma metni sürümü': METIN_SURUM,
  'Elektronik onay metni': METIN_PROTOKOL, 'Elektronik onay metni sürümü': METIN_SURUM,
};
VARSAYILAN_AYAR.forEach(s => { if (s[0] in VARSAYILAN_METIN) s[1] = VARSAYILAN_METIN[s[0]]; });

// ───────────────────────── Menü ve kurulum ─────────────────────────

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Bordro İmza')
    .addItem('1 · Yeni ay: bordro PDF yükle ve böl', 'bolPenceresi')
    .addItem('2 · Gönderim paneli (WhatsApp)', 'gonderimPaneli')
    .addItem('Ay sayfası aç / yenile', 'aySayfasiMenu')
    .addItem('Sütunları gizle / göster (açık sayfa)', 'gorunumPaneli')
    .addSeparator()
    .addItem('Seçili kişinin güvenlik sorusunu göster', 'guvenlikSorusuGoster')
    .addItem('Seçili kişinin şifresini sıfırla', 'sifreSifirla')
    .addSeparator()
    .addItem('Onay metinleri ıslak imza formu: seçili kişi', 'islakFormSecili')
    .addItem('Onay metinleri ıslak imza formları: tüm personel', 'islakFormTumu')
    .addItem('Bordro ıslak imza takibi (paneli aç)', 'gonderimPaneli')
    .addSeparator()
    .addItem('Kurulum (ilk sefer)', 'kurulum')
    .addItem('Web adresini göster', 'webAdresiniGoster')
    .addToUi();
}

function kurulum() {
  yoneticiKontrol_();
  const ss = SpreadsheetApp.getActive();

  sayfaGetir_(SAYFA.KAYIT, KAYIT_BASLIK);   // ayar güncellemesi kayda yazabilir
  const ayar = sayfaGetir_(SAYFA.AYAR, ['Ayar', 'Değer']);
  ayarlariGuncelle_(ayar);
  ayar.setColumnWidth(1, 200).setColumnWidth(2, 560);
  ayar.getRange('B:B').setWrap(true);

  const cal = sayfaGetir_(SAYFA.CALISAN, CALISAN_BASLIK);
  baslikTamamla_(cal, CALISAN_BASLIK);
  cal.getRange('A:A').setNumberFormat('@');
  cal.getRange('C:C').setNumberFormat('@');
  cal.setColumnWidth(2, 180).setColumnWidth(3, 140).setColumnWidth(5, 110);

  const hes = sayfaGetir_(SAYFA.HESAP, H);
  hes.getRange(1, 1, 1, H.length).setValues([H]).setFontWeight('bold').setBackground('#2f4b7c').setFontColor('#ffffff');
  hes.getRange('A:A').setNumberFormat('@');
  hes.setColumnWidth(2, 180);
  // Şifre özeti görünür ama dar: hücrede ~8 karakter görünür, tamamı formül çubuğunda. Tuz gizli kalır.
  hes.showColumns(HS['Şifre Özeti']);
  hes.setColumnWidth(HS['Şifre Özeti'], 80);
  hes.getRange(1, HS['Şifre Özeti'], hes.getMaxRows(), 1).setWrapStrategy(SpreadsheetApp.WrapStrategy.CLIP);
  hes.hideColumns(HS['Tuz']);
  hes.setColumnWidth(HS['Güvenlik Sorusu'], 220).setColumnWidth(HS['Güvenlik Cevabı'], 140);

  const bor = sayfaGetir_(SAYFA.BORDRO, B);
  bor.getRange('A:A').setNumberFormat('@');
  bor.getRange('B:B').setNumberFormat('@');
  bor.getRange('D:D').setNumberFormat('@');
  baslikTamamla_(bor, B);
  bor.setColumnWidth(BS['Ad Soyad'], 170).setColumnWidth(BS['İtiraz Notu'], 220).setColumnWidth(BS['İhtirazi Kayıt'], 220);
  bor.hideColumns(BS[B_GIZLI[0]], B_GIZLI.length);
  bor.showColumns(BS['Onay Türü'], B.length - BS['Onay Türü'] + 1);
  durumRenkleri_(bor);

  const arsiv = sayfaGetir_(METIN_ARSIV, ARSIV_BASLIK);
  arsiv.setColumnWidth(5, 600);
  // Kanıt niteliğindeki sayfalar: elle değiştirilmeye kalkılınca uyarı çıksın (sistem yazmaya devam eder)
  [SAYFA.KAYIT, SAYFA.HESAP, METIN_ARSIV].forEach(ad => uyariKorumasi_(ss.getSheetByName(ad),
    'Sistem kaydı: elle değiştirmeyin / silmeyin'));
  filtreGaranti_(bor);
  ['Aydınlatma metni', 'Elektronik onay metni'].forEach(metinArsivle_);

  const sf = ss.getSheetByName('Sayfa1') || ss.getSheetByName('Sheet1');
  if (sf && sf.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(sf);

  const p = PropertiesService.getScriptProperties();
  if (!p.getProperty('PEPPER')) p.setProperty('PEPPER', Utilities.getUuid() + Utilities.getUuid());
  klasorler_();
  linkleriOnar();
  tumAySayfalari_();
  paylasimTemizle_();

  SpreadsheetApp.getUi().alert(
    'Kurulum tamam ✓\n\nDrive\'da "' + KOK_KLASOR_ADI + '" klasörü açıldı.\n' +
    'Sıradaki adım: Dağıt → Yeni dağıtım → Web uygulaması (talimattaki 4. adım).');
}

function sayfaGetir_(ad, basliklar) {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName(ad);
  if (!sh) sh = ss.insertSheet(ad);
  if (sh.getMaxColumns() < basliklar.length) sh.insertColumnsAfter(sh.getMaxColumns(), basliklar.length - sh.getMaxColumns());
  // Başlık satırı yoksa ya da üzerine yazılmışsa en üste başlık ekle
  if (sh.getLastRow() > 0 && sh.getRange(1, 1).getValue() !== basliklar[0]) sh.insertRowBefore(1);
  if (sh.getLastRow() === 0 || sh.getRange(1, 1).getValue() !== basliklar[0]) {
    sh.getRange(1, 1, 1, basliklar.length).setValues([basliklar])
      .setFontWeight('bold').setBackground('#2f4b7c').setFontColor('#ffffff');
    sh.setFrozenRows(1);
  }
  return sh;
}

/** Sayfada koruma yoksa "yalnız uyarı" koruması ekler (elle düzenlemede uyarı; komut dosyası etkilenmez). */
function uyariKorumasi_(sh, aciklama) {
  if (!sh || sh.getProtections(SpreadsheetApp.ProtectionType.SHEET).length) return;
  sh.protect().setDescription(aciklama).setWarningOnly(true);
}

/**
 * Bordrolar ve ay sayfalarında filtre hep açık durur. Filtre yoksa kurar; satır eklenmiş ve filtre
 * aralığı kısa kalmışsa seçili süzme ölçütlerini koruyarak aralığı genişletir.
 */
function filtreGaranti_(sh) {
  try {
    const son = Math.max(sh.getLastRow(), 2), n = Math.max(sh.getLastColumn(), 1);
    const f = sh.getFilter();
    if (f) {
      const r = f.getRange();
      if (r.getLastRow() >= son && r.getLastColumn() >= n) return;
      const olcut = {};
      for (let c = 1; c <= r.getLastColumn(); c++) { const k = f.getColumnFilterCriteria(c); if (k) olcut[c] = k; }
      f.remove();
      const yeni = sh.getRange(1, 1, son, n).createFilter();
      Object.keys(olcut).forEach(c => yeni.setColumnFilterCriteria(Number(c), olcut[c]));
      return;
    }
    sh.getRange(1, 1, son, n).createFilter();
  } catch (e) { console.error('Filtre kurulamadı: ' + e.message); }
}

/** Eski tablolarda sonradan eklenen sütun başlıklarını yazar (veriye dokunmaz). */
function baslikTamamla_(sh, basliklar) {
  const mevcut = sh.getRange(1, 1, 1, basliklar.length).getValues()[0];
  if (basliklar.every((b, i) => mevcut[i] === b)) return;
  sh.getRange(1, 1, 1, basliklar.length).setValues([basliklar])
    .setFontWeight('bold').setBackground('#2f4b7c').setFontColor('#ffffff');
}

/**
 * Eksik ayar satırlarını ekler. Hâlâ "TASLAK" olan onay metinlerini koddaki yeni taslakla değiştirir
 * (avukat onaylı metin yapıştırıldıysa — TASLAK ile başlamıyorsa — dokunmaz).
 */
function ayarlariGuncelle_(ayar) {
  const n = ayar.getLastRow() - 1;
  const v = n > 0 ? ayar.getRange(2, 1, n, 2).getValues() : [];
  const satir = Object.fromEntries(v.map(([k], i) => [k, i + 2]));
  const yeni = {};
  VARSAYILAN_AYAR.forEach(([k, d]) => { if (!(k in satir)) { ayar.appendRow([k, d]); satir[k] = ayar.getLastRow(); yeni[k] = true; } });
  [['Aydınlatma metni', 'Aydınlatma metni sürümü'], ['Elektronik onay metni', 'Elektronik onay metni sürümü']].forEach(([m, s]) => {
    const eski = String(ayar.getRange(satir[m], 2).getValue());
    // Yalnız sürümsüz (v10'dan kalma) TASLAK metin değiştirilir; sürümü yazılmış bir metne hiç dokunulmaz.
    const surumluydu = !yeni[s] && String(ayar.getRange(satir[s], 2).getValue()).trim();
    if (surumluydu || !eski.startsWith('TASLAK') || eski === VARSAYILAN_METIN[m]) return;
    const arsiv = SpreadsheetApp.getActive().getSheetByName(METIN_ARSIV) || sayfaGetir_(METIN_ARSIV, ARSIV_BASLIK);
    arsiv.appendRow([m, "'sürümsüz (v10)", "'" + ozet_(Utilities.newBlob(eski).getBytes()).slice(0, 12), "'" + zaman_(), eski]);
    ayar.getRange(satir[m], 2).setValue(VARSAYILAN_METIN[m]);
    ayar.getRange(satir[s], 2).setNumberFormat('@').setValue(METIN_SURUM);
    kayit_('', '', '', 'Onay metni güncellendi', m + ' → ' + METIN_SURUM);
  });
}

function durumRenkleri_(sh, sutun) {
  const r = sh.getRange(2, sutun || BS['Durum'], 1000, 1);
  const kural = (metin, renk) => SpreadsheetApp.newConditionalFormatRule()
    .whenTextEqualTo(metin).setBackground(renk).setRanges([r]).build();
  sh.setConditionalFormatRules([
    kural(DURUM.IMZALANDI, '#c8e6c9'), kural(DURUM.IHTIRAZI, '#ffeb3b'), kural(DURUM.ITIRAZ, '#ffcdd2'),
    kural(DURUM.ACILDI, '#fff3c4'), kural(DURUM.GONDERILDI, '#fff9e0'), kural(DURUM.TELYOK, '#eeeeee'),
  ]);
}

function klasorler_() {
  const p = PropertiesService.getScriptProperties();
  const al = (anahtar, olustur) => {
    const id = p.getProperty(anahtar);
    if (id) { try { const f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (e) {} }
    const f = olustur();
    p.setProperty(anahtar, f.getId());
    return f;
  };
  const kok = al('KOK', () => DriveApp.createFolder(KOK_KLASOR_ADI));
  return { kok, personel: al('PERSONEL', () => kok.createFolder('Personel')) };
}

function altKlasor_(ust, ad) {
  const it = ust.getFoldersByName(ad);
  return it.hasNext() ? it.next() : ust.createFolder(ad);
}

/** Personelin kendi klasörü: Personel / "Ad Soyad (…1234)". TC klasör açıklamasında tutulur. */
function kisiKlasoru_(tc, ad) {
  const p = PropertiesService.getScriptProperties();
  const id = p.getProperty('K_' + tc);
  if (id) { try { const f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (e) {} }
  const personel = klasorler_().personel;
  const it = personel.getFolders();
  let f = null;
  while (it.hasNext()) { const x = it.next(); if (x.getDescription() === tc && !x.isTrashed()) { f = x; break; } }
  if (!f) { f = personel.createFolder(ad + ' (…' + tc.slice(-4) + ')'); f.setDescription(tc); }
  p.setProperty('K_' + tc, f.getId());
  return f;
}

/** Klasördeki aynı adlı eski dosyaları çöp kutusuna atıp yenisini oluşturur (önizleme, işlem kaydı gibi yeniden üretilebilenler için). */
function dosyaYaz_(klasor, blob) {
  const it = klasor.getFilesByName(blob.getName());
  while (it.hasNext()) it.next().setTrashed(true);
  return klasor.createFile(blob);
}

/**
 * Bordro PDF'leri (orijinal, imzalı) için: aynı adlı eski dosya silinmez, "_onceki_yyyyMMdd-HHmmss" ekiyle
 * klasörde bırakılır. Ör. satır elle silinip bordro yeniden yüklenirse eski imzalı belge kaybolmaz.
 */
function saklayarakYaz_(klasor, blob) {
  const ad = blob.getName(), it = klasor.getFilesByName(ad);
  const ek = '_onceki_' + Utilities.formatDate(new Date(), TZ, 'yyyyMMdd-HHmmss');
  while (it.hasNext()) it.next().setName(ad.replace(/\.pdf$/i, '') + ek + '.pdf');
  return klasor.createFile(blob);
}

function bolPenceresi() {
  yoneticiKontrol_();
  const h = HtmlService.createHtmlOutputFromFile('Bol').setWidth(620).setHeight(560);
  SpreadsheetApp.getUi().showModalDialog(h, 'Bordro PDF yükle ve böl');
}

function gonderimPaneli() {
  yoneticiKontrol_();
  SpreadsheetApp.getUi().showSidebar(HtmlService.createHtmlOutputFromFile('Gonder').setTitle('Gönderim paneli'));
}

function webAdresiniGoster() {
  yoneticiKontrol_();
  const url = webAdresi_();
  SpreadsheetApp.getUi().alert(url ? 'İmza sayfası adresi:\n\n' + url
    : 'Henüz web uygulaması dağıtılmamış. Dağıt → Yeni dağıtım → Web uygulaması.');
}

/** Menü: Hesaplar / Çalışanlar / Bordrolar sayfasında seçili satırdaki kişinin şifresini sıfırlar. */
/** Hesaplar / Çalışanlar / Bordrolar sayfasında seçili satırın TC'si (yoksa uyarır, '' döner). */
function seciliTc_() {
  const sh = SpreadsheetApp.getActiveSheet();
  const r = sh.getActiveRange().getRow();
  const tcSutun = { [SAYFA.HESAP]: HS['TC'], [SAYFA.CALISAN]: 1, [SAYFA.BORDRO]: BS['TC'] }[sh.getName()];
  if (!tcSutun || r < 2) { SpreadsheetApp.getUi().alert('Önce Hesaplar, Çalışanlar ya da Bordrolar sayfasında kişinin satırını seçin.'); return ''; }
  return String(sh.getRange(r, tcSutun).getValue()).trim();
}

function sifreSifirla() {
  yoneticiKontrol_();
  const ui = SpreadsheetApp.getUi();
  const tc = seciliTc_();
  if (!tc) return;
  const h = hesapBul_(tc);
  if (!h || !h.v['Şifre Özeti']) { ui.alert('Bu kişinin henüz şifresi yok; ilk girişte kendisi belirleyecek.'); return; }
  if (ui.alert('Şifre sıfırlansın mı?', h.v['Ad Soyad'] + ' (TC …' + tc.slice(-4) + ')\n\nKişi bir sonraki girişte yeni şifresini belirleyecek.', ui.ButtonSet.YES_NO) !== ui.Button.YES) return;
  sifreSifirlaTc(tc, 'menü');
  ui.alert('Şifre sıfırlandı ✓\nKişiye yeni bir bağlantı gönderin; açınca yeni şifresini belirleyecek.');
}

/** Şifreyi sıfırlar; önceki şifre izini (özetin ilk 8 karakteri) kayda yazar. Güvenlik sorusu penceresi de bunu çağırır. */
function sifreSifirlaTc(tc, kaynak) {
  yoneticiKontrol_();
  const h = hesapBul_(String(tc));
  if (!h || !h.v['Şifre Özeti']) throw new Error('Bu kişinin şifresi yok.');
  const iz = sifreIzi_(h.v['Şifre Özeti']);
  hesapYaz_(h.r, { 'Durum': 'Sıfırlandı', 'Şifre Özeti': '', 'Tuz': '', 'Hatalı Deneme': 0, 'Kilit Bitiş': '' });
  kayit_('', String(tc), h.v['Ad Soyad'], 'Şifre sıfırlandı (İK)',
    'Önceki iz: ' + iz + (kaynak ? ' · ' + kaynak : '') + ' · ' + (Session.getActiveUser().getEmail() || ''));
  return true;
}

function sifreIzi_(ozet) { return String(ozet || '').slice(0, 8).toUpperCase(); }

/** Menü: seçili kişinin güvenlik sorusu ve cevabını gösterir, isterse şifreyi sıfırlar. */
function guvenlikSorusuGoster() {
  yoneticiKontrol_();
  const tc = seciliTc_();
  if (!tc) return;
  const h = hesapBul_(tc);
  const e = x => String(x == null ? '' : x).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  if (!h || !h.v['Güvenlik Sorusu']) {
    SpreadsheetApp.getUi().alert('Bu kişi henüz güvenlik sorusu belirlememiş.\nBir sonraki girişinde belirleyecek. Şimdilik kimliğini başka yoldan (yüz yüze) teyit edin.');
    return;
  }
  kayit_('', tc, h.v['Ad Soyad'], 'Güvenlik sorusu görüntülendi (İK)', Session.getActiveUser().getEmail() || '');
  const sifreVar = !!h.v['Şifre Özeti'];
  const html = '<div style="font:14px Arial;line-height:1.5">' +
    '<b>' + e(h.v['Ad Soyad']) + '</b> (TC …' + e(tc.slice(-4)) + ')<br><br>' +
    '<div style="color:#555">Soru:</div><div style="font-size:16px;margin-bottom:8px">' + e(h.v['Güvenlik Sorusu']) + '</div>' +
    '<div style="color:#555">Cevap:</div><div style="font-size:18px;font-weight:bold;background:#f3f5f9;padding:6px 8px;border-radius:6px">' + e(h.v['Güvenlik Cevabı']) + '</div>' +
    '<p style="color:#666;font-size:12px">Soruyu kişiye sorun; cevabı söylemeyin. Cevap doğruysa şifreyi sıfırlayın, ardından panelden yeni link gönderin.</p>' +
    (sifreVar ? '<button id="b" style="background:#2f4b7c;color:#fff;border:0;border-radius:6px;padding:9px 14px;font-size:14px;cursor:pointer">Kimlik doğrulandı, şifreyi sıfırla</button>' : '<i>Bu kişinin şu an şifresi yok.</i>') +
    '<div id="s" style="margin-top:8px"></div></div>' +
    '<script>var b=document.getElementById("b");if(b)b.onclick=function(){b.disabled=true;b.textContent="Sıfırlanıyor…";' +
    'google.script.run.withSuccessHandler(function(){document.getElementById("s").innerHTML="<b style=color:#2e7d32>Şifre sıfırlandı ✓</b><br><button id=w style=\'margin-top:8px;background:#25d366;color:#fff;border:0;border-radius:6px;padding:9px 14px;font-size:14px;cursor:pointer\'>📲 Şifre belirleme linkini WhatsApp\'tan gönder</button><div id=w2></div>";b.remove();' +
    'document.getElementById("w").onclick=function(){var x=window.open("","_blank");this.disabled=true;this.textContent="Link hazırlanıyor…";var t=this;' +
    'google.script.run.withSuccessHandler(function(c){if(x)x.location.href=c.url;else window.open(c.url,"_blank");t.textContent="✓ WhatsApp açıldı";})' +
    '.withFailureHandler(function(y){if(x)x.close();t.disabled=false;t.textContent="Tekrar dene";document.getElementById("w2").textContent=y.message;}).hesapLinkiHazirla("' + e(tc) + '");};})' +
    '.withFailureHandler(function(x){document.getElementById("s").textContent=x.message;b.disabled=false;b.textContent="Tekrar dene";})' +
    '.sifreSifirlaTc("' + e(tc) + '","güvenlik sorusuyla doğrulandı");};</script>';
  SpreadsheetApp.getUi().showModalDialog(HtmlService.createHtmlOutput(html).setWidth(420).setHeight(330), 'Güvenlik sorusu');
}

// ───────────────────────── Yardımcılar ─────────────────────────

function ayarlar_() {
  const sh = SpreadsheetApp.getActive().getSheetByName(SAYFA.AYAR);
  const m = Object.fromEntries(VARSAYILAN_AYAR);
  if (sh && sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues()
    .forEach(([k, v]) => { if (k !== '' && v !== '') m[k] = v; });
  return m;
}

/** Yalnız Ayarlar'daki yayın adresi kullanılır (ScriptApp'in verdiği adres telefonda açılmayan iç adres olabiliyor). */
function webAdresi_() {
  const a = String(ayarlar_()['Web uygulaması adresi'] || '').trim();
  return /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(a) ? a : '';
}

function zaman_(d) { return Utilities.formatDate(d || new Date(), TZ, 'dd.MM.yyyy HH:mm:ss'); }

const AYLAR = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
function donemEtiket_(donem) {
  const m = String(donem).match(/^(\d{4})-(\d{2})$/);
  return m ? AYLAR[Number(m[2]) - 1] + ' ' + m[1] : String(donem);
}

function telefonDuzelt_(t) {
  let d = String(t || '').replace(/\D/g, '');
  if (d.startsWith('0')) d = '9' + d;
  if (d.length === 10 && d.startsWith('5')) d = '90' + d;
  return /^905\d{9}$/.test(d) ? d : '';
}

function hex_(bytes) { return bytes.map(b => ('0' + (b & 0xff).toString(16)).slice(-2)).join(''); }
function ozet_(bytes) { return hex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, bytes)); }
function ilkAd_(ad) { return String(ad).trim().split(/\s+/)[0] || ''; }
function maskeliAd_(ad) { return String(ad).trim().split(/\s+/).map((s, i) => i === 0 ? s : s.charAt(0) + '***').join(' '); }
function guvenliAd_(s) { return String(s).replace(/[^\p{L}\d]+/gu, '_'); }
function rastgeleToken_() { return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '').slice(0, 40); }

const KAYIT_BASLIK = ['Zaman', 'Dönem', 'TC', 'Ad Soyad', 'Olay', 'Ayrıntı', 'Cihaz', 'İşlemi Yapan'];
/** Bu çalıştırmada yönetici kontrolünden geçen İK kullanıcısı; boşsa işlem personelin kendisinindir. */
let YAPAN_ = '';

function kayit_(donem, tc, ad, olay, ayrinti, cihaz) {
  const sh = SpreadsheetApp.getActive().getSheetByName(SAYFA.KAYIT);
  const n = KAYIT_BASLIK.length;
  if (sh.getRange(1, n).getValue() !== KAYIT_BASLIK[n - 1]) // eski tablolarda yeni sütunun başlığı
    sh.getRange(1, n).setValue(KAYIT_BASLIK[n - 1]).setFontWeight('bold').setBackground('#2f4b7c').setFontColor('#ffffff');
  const yapan = YAPAN_ ? 'İK: ' + YAPAN_ : 'Personel (kendisi)';
  // Personelin yazdığı metin (itiraz, ihtirazi kayıt) "=" ile başlasa bile formül olarak çalışmasın: hepsi düz metin
  const metin = x => (x === '' || x == null) ? '' : "'" + String(x);
  sh.appendRow(["'" + zaman_(), donem ? "'" + donem : '', "'" + tc, metin(ad), metin(olay), metin(ayrinti), metin(cihaz ? JSON.stringify(cihaz) : ''), yapan]);
}

let BORDRO_HAZIR_ = false;
/** Bordrolar sayfası; v11 sütunları için yer yoksa (varsayılan 26 sütun) sütun ekler ve başlıkları yazar. */
function bordroSayfasi_() {
  const sh = SpreadsheetApp.getActive().getSheetByName(SAYFA.BORDRO);
  if (sh && !BORDRO_HAZIR_) {
    if (sh.getMaxColumns() < B.length) sh.insertColumnsAfter(sh.getMaxColumns(), B.length - sh.getMaxColumns());
    if (sh.getRange(1, B.length).getValue() !== B[B.length - 1]) baslikTamamla_(sh, B);
    BORDRO_HAZIR_ = true;
  }
  return sh;
}

/** E-Tablo "2026-10" yazısını tarihe çevirebilir; her zaman "yyyy-MM" metni olarak oku. */
function donemOku_(v) { return v instanceof Date ? Utilities.formatDate(v, TZ, 'yyyy-MM') : String(v).trim(); }

function satirOku_(sh, r) {
  const v = sh.getRange(r, 1, 1, B.length).getValues()[0];
  const s = Object.fromEntries(B.map((ad, i) => [ad, v[i]]));
  s['Dönem'] = donemOku_(s['Dönem']);
  ['Gönderildi', 'Açıldı', 'İmzalandı', 'Islak İmza Alındı'].forEach(a => { s[a] = zamanMetni_(s[a]); });
  return s;
}
function hucre_(sh, r, ad, deger) {
  const c = sh.getRange(r, BS[ad]);
  if (typeof deger === 'string') c.setNumberFormat('@');
  else if (deger instanceof Date) c.setNumberFormat('dd.mm.yyyy hh:mm');
  c.setValue(deger);
}

/**
 * Yönetim işlemleri yalnız tablonun sahibi / düzenleyicileri içindir.
 * Apps Script'te adı "_" ile bitmeyen her fonksiyon web uygulamasından google.script.run ile çağrılabilir;
 * bu kontrol, imza sayfasını açan birinin personel listesine, link üretmeye ya da şifre sıfırlamaya erişmesini engeller.
 */
function yoneticiKontrol_() {
  const e = String(Session.getActiveUser().getEmail() || '').toLowerCase();
  if (!e) throw new Error('Bu işlem için yetkiniz yok.');
  const ss = SpreadsheetApp.getActive();
  const izinli = ss.getEditors().map(u => String(u.getEmail()).toLowerCase());
  const sahip = ss.getOwner();
  if (sahip) izinli.push(String(sahip.getEmail()).toLowerCase());
  if (!izinli.includes(e)) throw new Error('Bu işlem için yetkiniz yok.');
  YAPAN_ = e;
}

/** Hücredeki tarihi okur (Date ya da "dd.MM.yyyy HH:mm[:ss]" metni); okunamazsa null. */
function tarihOku_(v) {
  if (v instanceof Date) return v;
  const m = String(v || '').trim().match(/^(\d{2})\.(\d{2})\.(\d{4})(?: (\d{2}):(\d{2})(?::(\d{2}))?)?$/);
  if (!m) return null;
  const iso = m[3] + '-' + m[2] + '-' + m[1] + 'T' + (m[4] || '00') + ':' + (m[5] || '00') + ':' + (m[6] || '00') + '+03:00';
  const d = new Date(iso);
  return isNaN(d) ? null : d;
}

/** Formülsüz, tıklanabilir link (Türkçe E-Tablo'da formül ayırıcısı sorun çıkarmasın). */
function linkYaz_(sh, r, ad, metin, url) {
  sh.getRange(r, BS[ad]).setRichTextValue(SpreadsheetApp.newRichTextValue().setText(metin).setLinkUrl(url).build());
}

/** Tarih olarak okunmuş hücreyi okunur zamana çevirir. */
function zamanMetni_(v) { return v instanceof Date ? zaman_(v) : String(v == null ? '' : v); }

function tokenSatiri_(token) {
  if (!/^[a-f0-9]{40}$/.test(String(token || ''))) return null;
  const sh = bordroSayfasi_();
  if (sh.getLastRow() < 2) return null;
  const f = sh.getRange(2, BS['Token'], sh.getLastRow() - 1, 1).createTextFinder(token).matchEntireCell(true).findNext();
  return f ? f.getRow() : null;
}

function calisanTelefonlari_() {
  const sh = SpreadsheetApp.getActive().getSheetByName(SAYFA.CALISAN);
  const m = {};
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 3).getValues()
    .forEach(([tc, , tel]) => { if (tc) m[String(tc).trim()] = String(tel || '').trim(); });
  return m;
}

/** Çalışanlar sayfasındaki telefonları, imzalanmamış bordrolara işler. */
function telefonlariEsitle_() {
  const sh = bordroSayfasi_();
  if (sh.getLastRow() < 2) return;
  const tel = calisanTelefonlari_();
  for (let r = 2; r <= sh.getLastRow(); r++) {
    const s = satirOku_(sh, r);
    if (imzali_(s['Durum'])) continue;
    const yeni = tel[String(s['TC'])] || '';
    if (yeni !== String(s['Telefon'])) hucre_(sh, r, 'Telefon', yeni);
    if (s['Durum'] === DURUM.TELYOK && telefonDuzelt_(yeni)) hucre_(sh, r, 'Durum', DURUM.HAZIR);
    if (s['Durum'] === DURUM.HAZIR && !telefonDuzelt_(yeni)) hucre_(sh, r, 'Durum', DURUM.TELYOK);
  }
}

// ───── Hesaplar (TC + şifre) ─────

function hesapSayfasi_() { return SpreadsheetApp.getActive().getSheetByName(SAYFA.HESAP); }

function hesapBul_(tc) {
  const sh = hesapSayfasi_();
  if (sh.getLastRow() < 2) return null;
  const f = sh.getRange(2, HS['TC'], sh.getLastRow() - 1, 1).createTextFinder(String(tc)).matchEntireCell(true).findNext();
  if (!f) return null;
  const v = sh.getRange(f.getRow(), 1, 1, H.length).getValues()[0];
  return { r: f.getRow(), v: Object.fromEntries(H.map((a, i) => [a, v[i]])) };
}

function hesapYaz_(r, alanlar) {
  const sh = hesapSayfasi_();
  Object.keys(alanlar).forEach(a => {
    const c = sh.getRange(r, HS[a]), v = alanlar[a];
    if (typeof v === 'string') c.setNumberFormat('@');          // "0532" gibi cevaplar sayıya dönmesin
    else if (v instanceof Date) c.setNumberFormat('dd.mm.yyyy hh:mm');
    c.setValue(v);
  });
}

function sifreOzeti_(sifre, tuz) {
  const pepper = PropertiesService.getScriptProperties().getProperty('PEPPER');
  if (!pepper) throw new Error('Kurulum eksik (PEPPER yok). Menüden Kurulum çalıştırın.');
  const anahtar = Utilities.newBlob(pepper).getBytes();
  let h = Utilities.computeHmacSha256Signature(Utilities.newBlob(tuz + ':' + sifre).getBytes(), anahtar);
  for (let i = 0; i < SIFRE_TUR; i++) h = Utilities.computeHmacSha256Signature(h, anahtar);
  return hex_(h);
}

function sifreKurali_(sifre, tc) {
  if (!/^\d{6}$/.test(sifre)) return 'Şifre 6 rakam olmalı.';
  if (/^(\d)\1{5}$/.test(sifre)) return 'Tüm rakamları aynı olan şifre seçilemez.';
  if ('0123456789012'.includes(sifre) || '9876543210987'.includes(sifre)) return 'Sıralı rakamlar (123456 gibi) seçilemez.';
  if (String(tc).slice(-6) === sifre) return 'TC numaranızın son 6 hanesi şifre olamaz.';
  return '';
}

function linkDenemesi_(token) {
  const c = CacheService.getScriptCache(), k = 'ld_' + token, n = Number(c.get(k) || 0);
  if (n >= LINK_DENEME) throw new Error('Çok fazla deneme yapıldı. 15 dakika sonra tekrar deneyin.');
  c.put(k, String(n + 1), 900);
}

function oturumAc_(token) {
  const oturum = Utilities.getUuid();
  CacheService.getScriptCache().put('o_' + oturum, token, OTURUM_SN);
  return oturum;
}

function oturumKontrol_(token, oturum) {
  if (!oturum || CacheService.getScriptCache().get('o_' + oturum) !== token)
    throw new Error('Oturum süresi doldu. Lütfen sayfayı yenileyip tekrar giriş yapın.');
}

// ───────────────────────── 1 · Bordro bölme (Bol.html çağırır) ─────────────────────────

/**
 * Bol.html her kişi için bir kez çağırır.
 * k = { donem:'2026-10', tc, ad, sayfalar:'23', pdf:base64, gorseller:[base64 jpeg], kutular:[[{x0,y0,x1,y1}]] }
 */
function bordroKaydet(k) {
  yoneticiKontrol_();
  if (!/^\d{4}-\d{2}$/.test(k.donem)) throw new Error('Dönem hatalı: ' + k.donem);
  if (!/^\d{11}$/.test(k.tc)) throw new Error('TC hatalı');
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    const sh = bordroSayfasi_();
    const ad = String(k.ad || '').trim() || ('TC ' + k.tc.slice(-4));

    let r = null;
    if (sh.getLastRow() > 1) {
      const v = sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues();
      const i = v.findIndex(([d, tc]) => donemOku_(d) === k.donem && String(tc) === k.tc);
      if (i >= 0) r = i + 2;
    }
    const eski = r ? satirOku_(sh, r) : null;
    if (eski && imzali_(eski['Durum'])) return { sonuc: 'atlandı', neden: 'zaten imzalı', ad };

    const pdfBytes = Utilities.base64Decode(k.pdf);
    if (Utilities.newBlob(pdfBytes.slice(0, 4)).getDataAsString() !== '%PDF') throw new Error('PDF değil');
    const dk = altKlasor_(kisiKlasoru_(k.tc, ad), k.donem);
    // B7: düzeltilen bordronun önceki sürümü silinmez, "…_orijinal_surum1.pdf" olarak saklanır
    const surum = eski ? (Number(eski['Sürüm']) || 1) + 1 : 1;
    const onceki = eski ? oncekiSurumuSakla_(eski, surum - 1) : '';
    const pdf = saklayarakYaz_(dk, Utilities.newBlob(pdfBytes, 'application/pdf', 'Bordro_' + k.donem + '_orijinal.pdf'));
    const gorselIdler = (k.gorseller || []).map((g, i) =>
      dosyaYaz_(dk, Utilities.newBlob(Utilities.base64Decode(g), 'image/jpeg', 'onizleme_sayfa' + (i + 1) + '.jpg')).getId());

    const tel = calisanTelefonlari_()[k.tc];
    if (tel === undefined) SpreadsheetApp.getActive().getSheetByName(SAYFA.CALISAN).appendRow(["'" + k.tc, ad, '', '']);
    const telefon = tel || '';
    const simdi = new Date();
    const saat = Number(ayarlar_()['Link geçerlilik (saat)']) || 24;

    const s = {
      'Dönem': k.donem, 'TC': k.tc, 'Ad Soyad': ad, 'Telefon': telefon,
      'Durum': eski ? eski['Durum'] : (telefonDuzelt_(telefon) ? DURUM.HAZIR : DURUM.TELYOK),
      'Gönderildi': eski ? eski['Gönderildi'] : '', 'Açıldı': eski ? eski['Açıldı'] : '',
      'İmzalandı': '', 'İtiraz Notu': eski ? eski['İtiraz Notu'] : '',
      'Kişi Klasörü': '', 'Orijinal PDF': '', 'İmzalı PDF': '', 'İşlem Kaydı': '', // linkler aşağıda linkYaz_ ile
      'Sayfa': k.sayfalar, 'Orijinal Özet (SHA-256)': ozet_(pdfBytes), 'İmzalı Özet (SHA-256)': '',
      'Oluşturma': simdi, 'Link Son Geçerlilik': new Date(simdi.getTime() + saat * 3600000),
      'Token': rastgeleToken_(), 'Görseller': gorselIdler.join(','), 'İmza Kutuları': JSON.stringify(k.kutular || []),
      'Orijinal ID': pdf.getId(), 'İmzalı ID': '', 'Klasör ID': dk.getId(),
      'Onay Türü': '', 'İhtirazi Kayıt': '', 'Islak İmza Alındı': '', 'Sürüm': surum,
    };
    if (!r) r = sh.getLastRow() + 1; // boş satır eklemek E-Tablo'da son satırı ilerletmez
    sh.getRange(r, 1, 1, B.length).setValues([B.map(a => s[a])]);
    sh.getRange(r, BS['Dönem']).setNumberFormat('@').setValue(k.donem);
    sh.getRange(r, BS['TC']).setNumberFormat('@').setValue(k.tc);
    linkYaz_(sh, r, 'Kişi Klasörü', 'Klasör', dk.getUrl());
    linkYaz_(sh, r, 'Orijinal PDF', 'Aç', pdf.getUrl());
    sh.getRange(r, BS['Oluşturma']).setNumberFormat('dd.mm.yyyy hh:mm');
    sh.getRange(r, BS['Link Son Geçerlilik']).setNumberFormat('dd.mm.yyyy hh:mm');
    filtreGaranti_(sh);
    kayit_(k.donem, k.tc, ad, eski ? 'Bordro yeniden yüklendi (sürüm ' + surum + ')' : 'Bordro yüklendi',
      'Sayfa: ' + k.sayfalar + ' · Özet: ' + s['Orijinal Özet (SHA-256)'] +
      (eski ? ' · Önceki sürüm özeti: ' + eski['Orijinal Özet (SHA-256)'] + (onceki ? ' · Saklandı: ' + onceki : ' · Önceki dosya bulunamadı') : ''));
    return { sonuc: eski ? 'güncellendi' : 'yeni', ad, telefonVar: !!telefonDuzelt_(telefon) };
  } finally { lock.releaseLock(); }
}

/** Eski orijinal PDF'i "…_orijinal_surumN.pdf" adıyla klasörde bırakır; yeni adı döner (bulunamazsa ''). */
function oncekiSurumuSakla_(eski, no) {
  try {
    const f = DriveApp.getFileById(eski['Orijinal ID']);
    if (f.isTrashed()) f.setTrashed(false);
    const ad = 'Bordro_' + eski['Dönem'] + '_orijinal_surum' + no + '.pdf';
    f.setName(ad);
    return ad;
  } catch (e) { console.error('Önceki sürüm saklanamadı: ' + e.message); return ''; }
}

// ───────────────────────── 2 · Gönderim paneli (Gonder.html çağırır) ─────────────────────────

/** Yükleme penceresi için: seçilen dönemde kaç bordro var, kaçı imzalı; son yüklenen dönem ve sıradaki ay. */
function donemDurumu(donem) {
  yoneticiKontrol_();
  const sh = bordroSayfasi_();
  const v = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, BS['Durum']).getValues() : [];
  const donemler = [...new Set(v.map(r => donemOku_(r[0])))].filter(d => /^\d{4}-\d{2}$/.test(d)).sort();
  const son = donemler[donemler.length - 1] || '';
  let siradaki = '';
  if (son) { const [y, m] = son.split('-').map(Number); siradaki = m === 12 ? (y + 1) + '-01' : y + '-' + String(m + 1).padStart(2, '0'); }
  const bu = v.filter(r => donemOku_(r[0]) === donem);
  return { donem, etiket: /^\d{4}-\d{2}$/.test(donem) ? donemEtiket_(donem) : '', var: bu.length,
    imzali: bu.filter(r => imzali_(r[BS['Durum'] - 1])).length, son, sonEtiket: son ? donemEtiket_(son) : '', siradaki };
}

function gonderimListesi(donem) {
  yoneticiKontrol_();
  telefonlariEsitle_();
  const sh = bordroSayfasi_();
  const sonuc = { donem: '', donemler: [], satirlar: [], webVar: !!webAdresi_() };
  if (sh.getLastRow() < 2) return sonuc;
  const v = sh.getRange(2, 1, sh.getLastRow() - 1, B.length).getValues();
  v.forEach(row => { row[0] = donemOku_(row[0]); });
  const donemler = [...new Set(v.map(row => row[0]))].sort();
  const secili = donem && donemler.includes(donem) ? donem : donemler[donemler.length - 1];
  v.forEach((row, i) => {
    const s = Object.fromEntries(B.map((a, j) => [a, row[j]]));
    if (String(s['Dönem']) !== secili) return;
    sonuc.satirlar.push({
      satir: i + 2, ad: s['Ad Soyad'], telefon: s['Telefon'], telefonVar: !!telefonDuzelt_(s['Telefon']), durum: s['Durum'],
      onayTuru: String(s['Onay Türü'] || ''), ihtirazi: String(s['İhtirazi Kayıt'] || ''),
      gonderildi: s['Gönderildi'] ? zamanMetni_(s['Gönderildi']).split('\n').pop() : '',
    });
  });
  return Object.assign(sonuc, { donem: secili, donemEtiket: donemEtiket_(secili), donemler: donemler.reverse() });
}

/** Gönder / Hatırlat: yeni (1 gün geçerli) link üretir, gönderildi olarak işaretler ve WhatsApp adresini döner. */
function linkHazirla(satir, tur) {
  yoneticiKontrol_();
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    const sh = bordroSayfasi_();
    const s = satirOku_(sh, satir);
    if (imzali_(s['Durum'])) throw new Error(s['Ad Soyad'] + ' bordroyu zaten imzaladı.');
    const tel = telefonDuzelt_(calisanTelefonlari_()[String(s['TC'])] || s['Telefon']);
    if (!tel) throw new Error(s['Ad Soyad'] + ' için telefon yok. Çalışanlar sayfasına ekleyin.');
    const web = webAdresi_();
    if (!web) throw new Error('Ayarlar sayfasında "Web uygulaması adresi" boş ya da hatalı. Dağıt → Dağıtımları yönet\'teki …/exec adresini oraya yapıştırın.');

    const a = ayarlar_();
    const saat = Number(a['Link geçerlilik (saat)']) || 24;
    const token = rastgeleToken_();
    const bitis = new Date(Date.now() + saat * 3600000);
    hucre_(sh, satir, 'Token', token);
    hucre_(sh, satir, 'Link Son Geçerlilik', bitis);
    const onceki = s['Gönderildi'] ? String(s['Gönderildi']) + '\n' : '';
    hucre_(sh, satir, 'Gönderildi', onceki + zaman_() + (tur === 'hatirlat' ? ' (hatırlatma)' : ''));
    if ([DURUM.HAZIR, DURUM.TELYOK].includes(s['Durum'])) hucre_(sh, satir, 'Durum', DURUM.GONDERILDI);
    kayit_(s['Dönem'], s['TC'], s['Ad Soyad'], tur === 'hatirlat' ? 'Hatırlatma linki üretildi (WhatsApp)' : 'Link üretildi (WhatsApp)',
      'Geçerlilik: ' + zaman_(bitis) + ' · Tel: ' + tel);
    aySatiriGuncelle_(satir);

    const metin = String(a[tur === 'hatirlat' ? 'Hatırlatma şablonu' : 'Mesaj şablonu'])
      .replace(/\{ad\}/g, ilkAd_(s['Ad Soyad'])).replace(/\{donem\}/g, donemEtiket_(s['Dönem']))
      .replace(/\{firma\}/g, a['Firma adı']).replace(/\{saat\}/g, saat)
      .replace(/\{link\}/g, web + '?t=' + token);
    return { url: 'https://wa.me/' + tel + '?text=' + encodeURIComponent(metin) };
  } finally { lock.releaseLock(); }
}

// ───────────────────────── 3 · İmza sayfası (web uygulaması) ─────────────────────────

function doGet() {
  return HtmlService.createHtmlOutputFromFile('Imza')
    .setTitle('Bordro İmza')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function satirGecerli_(token) {
  if (/^h[a-f0-9]{40}$/.test(String(token || ''))) return hesapLinkGecerli_(token);
  const r = tokenSatiri_(token);
  if (!r) throw new Error('Bağlantı geçersiz. Lütfen size WhatsApp ile gönderilen son bağlantıyı kullanın.');
  const sh = bordroSayfasi_();
  const s = satirOku_(sh, r);
  const bitis = tarihOku_(s['Link Son Geçerlilik']);
  if (!bitis || new Date() > bitis)
    throw new Error('Bu bağlantının süresi dolmuş. Yeni bağlantı için İK ile iletişime geçin.');
  return { sh, r, s };
}

/** Giriş öncesi: yalnız maskeli ad, dönem ve şifre durumu döner. */
function bilgi(token, cihaz) {
  const { sh, r, s } = satirGecerli_(token);
  paylasimTemizle_();
  if (sh && !s['Açıldı']) hucre_(sh, r, 'Açıldı', zaman_());
  if (sh && [DURUM.HAZIR, DURUM.GONDERILDI, DURUM.TELYOK].includes(s['Durum'])) hucre_(sh, r, 'Durum', DURUM.ACILDI);
  if (sh && (!s['Açıldı'] || [DURUM.HAZIR, DURUM.GONDERILDI, DURUM.TELYOK].includes(s['Durum']))) aySatiriGuncelle_(r);
  kayit_(s['Dönem'], s['TC'], s['Ad Soyad'], s.__hesap ? 'Hesap linki açıldı' : 'Bağlantı açıldı', '', cihaz);
  const h = hesapBul_(String(s['TC']));
  const a = ayarlar_();
  return {
    ad: maskeliAd_(s['Ad Soyad']), donem: donemEtiket_(s['Dönem']), firma: a['Firma adı'],
    sifreVar: !!(h && h.v['Şifre Özeti']),
    aydinlatma: metin_('Aydınlatma metni'), eonay: metin_('Elektronik onay metni'), sorular: GUVENLIK_SORULARI,
    aydinlatmaSurum: metinSurumu_('Aydınlatma metni'), eonaySurum: metinSurumu_('Elektronik onay metni'),
    hesapLinki: !!s.__hesap,
  };
}

/** Ayarlar'daki onay metni ({firma} yerleştirilmiş). */
function metin_(anahtar) {
  const a = ayarlar_();
  return String(a[anahtar] || '').replace(/\{firma\}/g, a['Firma adı']);
}
function metinOzeti_(anahtar) { return ozet_(Utilities.newBlob(metin_(anahtar)).getBytes()).slice(0, 12); }

// ───── B10: metin sürümleri ─────

const SURUM_ANAHTARI = { 'Aydınlatma metni': 'Aydınlatma metni sürümü', 'Elektronik onay metni': 'Elektronik onay metni sürümü' };
const HESAP_SURUM = { 'Aydınlatma metni': 'KVKK Sürümü', 'Elektronik onay metni': 'E-Onay Sürümü' };

function metinSurumu_(anahtar) { return String(ayarlar_()[SURUM_ANAHTARI[anahtar]] || METIN_SURUM).trim(); }

/** Sürüm + metin özeti, ör. "v0.2-taslak (özet 3fa9c01b22de)". */
function surumEtiketi_(anahtar) { return metinSurumu_(anahtar) + ' (özet ' + metinOzeti_(anahtar) + ')'; }

/** Metnin bu sürüm + içeriği Metin Arşivi'nde yoksa tam metniyle ekler (personele sunulan her metin arşivde durur). */
function metinArsivle_(anahtar) {
  try {
    const sh = SpreadsheetApp.getActive().getSheetByName(METIN_ARSIV) || sayfaGetir_(METIN_ARSIV, ARSIV_BASLIK);
    const surum = metinSurumu_(anahtar), oz = metinOzeti_(anahtar);
    const n = sh.getLastRow() - 1;
    const var_ = n > 0 && sh.getRange(2, 1, n, 3).getValues().some(([m, s, o]) => m === anahtar && String(s) === surum && String(o) === oz);
    if (!var_) sh.appendRow([anahtar, "'" + surum, "'" + oz, "'" + zaman_(), metin_(anahtar)]);
  } catch (e) { console.error('Metin arşivlenemedi: ' + e.message); }
}

/** İşlem kaydı / form için: "02.12.2026 10:15:00 · v0.2-taslak". */
function onayMetni_(zaman, surum) {
  const z = zamanMetni_(zaman);
  return z ? z + (surum ? ' · ' + surum : ' · sürüm kaydı yok (eski onay)') : '—';
}

/**
 * Hesabın onaylarından hangileri eksik. Onaylanan sürüm, Ayarlar'daki güncel sürümden farklıysa
 * (metin değişmiş) onay eksik sayılır ve personel yeni sürümü bir kez daha onaylar.
 */
function eksikOnaylar_(h) {
  const guncel = a => h && h.v[a === 'Aydınlatma metni' ? 'Aydınlatma Onayı' : 'E-Onay Taahhüdü'] &&
    String(h.v[HESAP_SURUM[a]] || '').trim() === metinSurumu_(a);
  return { kvkk: !guncel('Aydınlatma metni'), eonay: !guncel('Elektronik onay metni'), soru: !(h && h.v['Güvenlik Sorusu']) };
}

/** Onay verilirken hesaba yazılacak sürüm alanları + kayıt ayrıntısı. */
function onaySurumAlanlari_(kvkk, eonay, simdi) {
  const alan = {}, ayrinti = [];
  if (kvkk) {
    metinArsivle_('Aydınlatma metni');
    Object.assign(alan, { 'Aydınlatma Onayı': simdi, 'KVKK Sürümü': metinSurumu_('Aydınlatma metni') });
    ayrinti.push('KVKK aydınlatma metni ' + surumEtiketi_('Aydınlatma metni'));
  }
  if (eonay) {
    metinArsivle_('Elektronik onay metni');
    Object.assign(alan, { 'E-Onay Taahhüdü': simdi, 'E-Onay Sürümü': metinSurumu_('Elektronik onay metni') });
    ayrinti.push('Elektronik bordro onay protokolü ' + surumEtiketi_('Elektronik onay metni'));
  }
  return { alan, ayrinti };
}

/** onaylar.guvenlik = { soru, cevap } doğrulanır ve temizlenir. */
function guvenlikGecerli_(g) {
  g = g || {};
  const soru = String(g.soru || '').trim().slice(0, 150), cevap = String(g.cevap || '').trim().replace(/\s+/g, ' ').slice(0, 80);
  if (soru.length < 5) throw new Error('Lütfen bir güvenlik sorusu seçin ya da yazın.');
  if (cevap.length < 2) throw new Error('Güvenlik sorusunun cevabını yazın (en az 2 harf).');
  return { soru, cevap };
}

/** Bordro görmeden / imzalamadan önce: iki onay da verilmiş olmalı. */
function onaylarTamam_(s) {
  const e = eksikOnaylar_(hesapBul_(String(s['TC'])));
  if (e.kvkk || e.eonay) throw new Error('Devam etmeden önce KVKK aydınlatma metnini ve elektronik onay taahhüdünü onaylamanız gerekiyor. Lütfen sayfayı yenileyip tekrar giriş yapın.');
}

/** İlk giriş ya da İK sıfırlamasından sonra: TC doğrula, aydınlatma onayı al, şifre belirle. */
function ilkGiris(token, tc, sifre, sifre2, onaylar, cihaz) {
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    const { s } = satirGecerli_(token);
    linkDenemesi_(token);
    tc = String(tc || '').replace(/\D/g, ''); sifre = String(sifre || ''); sifre2 = String(sifre2 || '');
    if (tc !== String(s['TC'])) {
      kayit_(s['Dönem'], s['TC'], s['Ad Soyad'], 'Hatalı TC (ilk giriş)', '', cihaz);
      throw new Error('TC kimlik numarası bu bordroyla eşleşmedi.');
    }
    let h = hesapBul_(tc);
    if (h && h.v['Şifre Özeti']) throw new Error('Şifreniz zaten belirlenmiş. Giriş ekranından TC ve şifrenizle girin.');
    onaylar = onaylar || {};
    if (!onaylar.kvkk) throw new Error('Devam etmek için KVKK aydınlatma metnini okuyup onaylayın.');
    if (!onaylar.eonay) throw new Error('Devam etmek için elektronik onay taahhüdünü okuyup onaylayın.');
    const g = guvenlikGecerli_(onaylar.guvenlik);
    const kural = sifreKurali_(sifre, tc);
    if (kural) throw new Error(kural);
    if (sifre !== sifre2) throw new Error('İki şifre aynı değil.');

    const tuz = Utilities.getUuid();
    const simdi = zaman_();
    const sr = onaySurumAlanlari_(true, true, simdi);
    const alanlar = Object.assign({ 'Ad Soyad': s['Ad Soyad'], 'Durum': 'Aktif', 'Şifre Belirlendi': simdi, 'Son Giriş': simdi,
      'Hatalı Deneme': 0, 'Kilit Bitiş': '', 'Şifre Özeti': sifreOzeti_(sifre, tuz), 'Tuz': tuz,
      'Güvenlik Sorusu': g.soru, 'Güvenlik Cevabı': g.cevap, 'Soru Belirlendi': simdi }, sr.alan);
    if (!h) { const r = hesapSayfasi_().getLastRow() + 1; hesapSayfasi_().getRange(r, 1).setNumberFormat('@').setValue(tc); h = { r }; }
    hesapYaz_(h.r, alanlar);
    kayit_(s['Dönem'], tc, s['Ad Soyad'], 'Şifre belirlendi; KVKK metni ve elektronik bordro onay protokolü onaylandı; güvenlik sorusu belirlendi',
      'Yeni iz: ' + sifreIzi_(alanlar['Şifre Özeti']) + ' · ' + sr.ayrinti.join(' · '), cihaz);
    CacheService.getScriptCache().remove('ld_' + token);
    return { oturum: oturumAc_(token) };
  } finally { lock.releaseLock(); }
}

function giris(token, tc, sifre, cihaz) {
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    const { s } = satirGecerli_(token);
    linkDenemesi_(token);
    tc = String(tc || '').replace(/\D/g, ''); sifre = String(sifre || '');
    const genel = 'TC kimlik numarası veya şifre hatalı.';
    if (tc !== String(s['TC'])) { kayit_(s['Dönem'], s['TC'], s['Ad Soyad'], 'Hatalı giriş (TC eşleşmedi)', '', cihaz); throw new Error(genel); }
    const h = hesapBul_(tc);
    if (!h || !h.v['Şifre Özeti']) return { sifreYok: true };
    const kilit = tarihOku_(h.v['Kilit Bitiş']);
    if (kilit && new Date() < kilit)
      throw new Error('Çok fazla hatalı deneme, hesabınız geçici olarak kilitli. Tekrar deneme saati: ' + Utilities.formatDate(kilit, TZ, 'HH:mm') + '. Acil durumda İK\'dan şifre sıfırlama isteyin.');
    if (sifreOzeti_(sifre, h.v['Tuz']) !== h.v['Şifre Özeti']) {
      const n = Number(h.v['Hatalı Deneme'] || 0) + 1;
      if (n >= MAKS_HATALI) {
        const bitis = new Date(Date.now() + KILIT_DK * 60000);
        hesapYaz_(h.r, { 'Hatalı Deneme': 0, 'Kilit Bitiş': bitis, 'Durum': 'Kilitli' });
        kayit_(s['Dönem'], tc, s['Ad Soyad'], 'Hesap kilitlendi', KILIT_DK + ' dk', cihaz);
        throw new Error('Çok fazla hatalı deneme. Hesabınız ' + KILIT_DK + ' dakika kilitlendi. Şifrenizi unuttuysanız İK\'ya başvurun.');
      }
      hesapYaz_(h.r, { 'Hatalı Deneme': n });
      kayit_(s['Dönem'], tc, s['Ad Soyad'], 'Hatalı şifre', 'Deneme ' + n, cihaz);
      throw new Error(genel + ' Kalan deneme: ' + (MAKS_HATALI - n));
    }
    hesapYaz_(h.r, { 'Hatalı Deneme': 0, 'Kilit Bitiş': '', 'Durum': 'Aktif', 'Son Giriş': zaman_() });
    kayit_(s['Dönem'], tc, s['Ad Soyad'], 'Giriş yapıldı (TC + şifre)', '', cihaz);
    CacheService.getScriptCache().remove('ld_' + token);
    const eksik = eksikOnaylar_(h);
    return { oturum: oturumAc_(token), eksik: (eksik.kvkk || eksik.eonay || eksik.soru) ? eksik : null };
  } finally { lock.releaseLock(); }
}

/** Girişten sonra bordroyu getirir. */
function bordroGetir(token, oturum) {
  oturumKontrol_(token, oturum);
  const { s } = satirGecerli_(token);
  if (s.__hesap) throw new Error('Bu bir hesap bağlantısıdır; bordro için size gönderilen bordro bağlantısını kullanın.');
  onaylarTamam_(s);
  const b64 = id => Utilities.base64Encode(DriveApp.getFileById(id).getBlob().getBytes());
  const imzali = imzali_(s['Durum']);
  return {
    ad: s['Ad Soyad'], donem: donemEtiket_(s['Dönem']), tcSon4: String(s['TC']).slice(-4),
    durum: s['Durum'], imzaZamani: imzali ? String(s['İmzalandı']) : '',
    sunucuZamani: Date.now(), ozet: s['Orijinal Özet (SHA-256)'], belgeNo: String(s['Orijinal ID']).slice(-8).toUpperCase(),
    gorseller: String(s['Görseller'] || '').split(',').filter(String).map(id => b64(id)),
    pdf: imzali ? b64(s['İmzalı ID']) : b64(s['Orijinal ID']),
    kutular: JSON.parse(s['İmza Kutuları'] || '[]'),
  };
}

const IHTIRAZI_MAKS = 500;

/**
 * B6 + B7: Personel ya üç belgeyi ayrı ayrı çekincesiz onaylar ya da "çekincem var" seçip üçünü birlikte
 * ihtirazi kayıtla onaylar (o zaman tek tek kutu gerekmez). İhtirazi kayıt varsa temizlenmiş metni döner.
 */
function imzaOnaylari_(v) {
  if (v.ihtirazi) {
    const not = String(v.ihtirazi).replace(/\s+/g, ' ').trim().slice(0, IHTIRAZI_MAKS);
    if (not.length < 3) throw new Error('İhtirazi kaydınızı (çekincenizi) kısaca yazın.');
    return not;
  }
  const o = v.onaylar || {};
  const eksik = Object.keys(BELGELER).filter(k => o[k] !== true).map(k => BELGELER[k]);
  if (eksik.length) throw new Error('Lütfen şu belgeleri de inceleyip onaylayın: ' + eksik.join(', ') + '.');
  return '';
}

/**
 * v = { imzaliPdf: base64, onaylar: {puantaj, bordro, pusula}, ihtirazi: '' | 'çekince metni', cihaz: {...} }
 * A1/B4: imza görüntüsü ayrı dosya olarak saklanmaz; yalnız imzalı bordronun içinde kalır.
 * Çizgi / nokta sayısı gibi imza bilgileri sunucuya gönderilmez ve kaydedilmez.
 */
function imzala(token, oturum, v) {
  oturumKontrol_(token, oturum);
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    const { sh, r, s } = satirGecerli_(token);
    if (s.__hesap) throw new Error('Bu bir hesap bağlantısıdır.');
    onaylarTamam_(s);
    if (imzali_(s['Durum'])) throw new Error('Bu bordro zaten imzalanmış.');
    v = v || {};
    const ihtirazi = imzaOnaylari_(v);
    const bytes = Utilities.base64Decode(v.imzaliPdf);
    if (Utilities.newBlob(bytes.slice(0, 4)).getDataAsString() !== '%PDF') throw new Error('İmzalı belge oluşturulamadı.');

    const dk = DriveApp.getFolderById(s['Klasör ID']);
    const pdf = saklayarakYaz_(dk, Utilities.newBlob(bytes, 'application/pdf', 'Bordro_' + s['Dönem'] + '_IMZALI.pdf'));
    const zaman = zaman_();
    const imzaliOzet = ozet_(bytes);
    const tur = ihtirazi ? 'İhtirazi kayıtla' : 'Çekincesiz';
    hucre_(sh, r, 'Durum', ihtirazi ? DURUM.IHTIRAZI : DURUM.IMZALANDI);
    hucre_(sh, r, 'İmzalandı', zaman);
    hucre_(sh, r, 'İmzalı ID', pdf.getId());
    hucre_(sh, r, 'İmzalı Özet (SHA-256)', imzaliOzet);
    hucre_(sh, r, 'Onay Türü', tur);
    hucre_(sh, r, 'İhtirazi Kayıt', ihtirazi);
    linkYaz_(sh, r, 'İmzalı PDF', 'Aç', pdf.getUrl());
    Object.keys(BELGELER).forEach(k =>
      kayit_(s['Dönem'], s['TC'], s['Ad Soyad'], BELGELER[k] + (ihtirazi ? ' ihtirazi kayıtla onaylandı' : ' onaylandı'),
        'Belge özeti: ' + s['Orijinal Özet (SHA-256)'], v.cihaz));
    if (ihtirazi) kayit_(s['Dönem'], s['TC'], s['Ad Soyad'], 'İhtirazi kayıt', ihtirazi, v.cihaz);
    kayit_(s['Dönem'], s['TC'], s['Ad Soyad'], ihtirazi ? 'Bordro ihtirazi kayıtla onaylandı ve imzalandı' : 'Bordro onaylandı ve imzalandı',
      'İmzalı özet: ' + imzaliOzet + ' · Onay türü: ' + tur, v.cihaz);
    islemKaydiYaz_(sh, r);
    aySatiriGuncelle_(r);
    return { zaman, tur };
  } finally { lock.releaseLock(); }
}

function itiraz(token, oturum, not, cihaz) {
  oturumKontrol_(token, oturum);
  const { sh, r, s } = satirGecerli_(token);
  if (s.__hesap) throw new Error('Bu bir hesap bağlantısıdır.');
  if (imzali_(s['Durum'])) throw new Error('Bu bordro zaten imzalanmış.');
  const metin = String(not || '').trim().slice(0, 1000);
  if (!metin) throw new Error('Lütfen itirazınızı kısaca yazın.');
  hucre_(sh, r, 'Durum', DURUM.ITIRAZ);
  hucre_(sh, r, 'İtiraz Notu', zaman_() + ': ' + metin);
  kayit_(s['Dönem'], s['TC'], s['Ad Soyad'], 'İtiraz', metin, cihaz);
  islemKaydiYaz_(sh, r);
  aySatiriGuncelle_(r);
  return true;
}

// ───── İşlem kaydı PDF'i (kişinin dönem klasörüne) ─────

/** İmza görüntüsü bu kayda konmaz (B4): imza yalnız imzalı bordronun içindedir. */
function islemKaydiYaz_(sh, r) {
  const s = satirOku_(sh, r);
  const k = SpreadsheetApp.getActive().getSheetByName(SAYFA.KAYIT);
  const olaylar = k.getLastRow() > 1 ? k.getRange(2, 1, k.getLastRow() - 1, 7).getValues()
    .filter(x => donemOku_(x[1]) === s['Dönem'] &&String(x[2]).replace(/^'/, '') === String(s['TC'])) : [];
  const e = t => String(t == null ? '' : t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const cihazOzet = j => {
    try { const c = JSON.parse(j); return [((String(c.ua || '').match(/\(([^)]+)\)/) || [])[1] || ''), c.ekran || ''].filter(String).join(' · '); }
    catch (x) { return ''; }
  };
  const satir = (a, b) => '<tr><th>' + e(a) + '</th><td>' + e(b) + '</td></tr>';
  const hv = (hesapBul_(String(s['TC'])) || { v: {} }).v;
  const html =
    '<html><head><meta charset="utf-8"><style>' +
    'body{font-family:Arial,sans-serif;font-size:10pt;color:#222} h1{font-size:15pt;color:#2f4b7c;margin:0 0 4px}' +
    'table{border-collapse:collapse;width:100%;margin-top:10px} th,td{border:1px solid #ccc;padding:4px 6px;text-align:left;vertical-align:top}' +
    'th{background:#eef2f8;width:28%} .olay th{width:auto} .k{font-size:8pt;color:#666;word-break:break-all}' +
    '</style></head><body>' +
    '<h1>Bordro İşlem Kaydı</h1><div class="k">Oluşturma: ' + e(zaman_()) + ' · ' + e(ayarlar_()['Firma adı']) + ' · Örnek Bordro İmza</div>' +
    '<table>' + satir('Personel', s['Ad Soyad']) + satir('TC Kimlik No', '*******' + String(s['TC']).slice(-4)) +
    satir('Dönem', donemEtiket_(s['Dönem'])) + satir('Durum', s['Durum']) +
    satir('İmza zamanı', s['İmzalandı'] || '—') + satir('İtiraz', s['İtiraz Notu'] || '—') +
    (s['İmzalandı'] ? satir('Onaylanan belgeler', s['Onay Türü'] === 'İhtirazi kayıtla' ? Object.values(BELGELER).join(' · ') + ' (üçü birlikte, ihtirazi kayıtla)'
      : s['Onay Türü'] ? Object.values(BELGELER).join(' · ') + ' (ayrı ayrı)'
      : 'Eski sürüm: belgeler tek “Onaylıyorum” kutusuyla birlikte onaylandı') : '') +
    satir('Onay türü', s['Onay Türü'] || (s['İmzalandı'] ? 'Tek onay (eski sürüm)' : '—')) + satir('İhtirazi kayıt', s['İhtirazi Kayıt'] || '—') +
    satir('Bordro sürümü', s['Sürüm'] || 1) +
    satir('Orijinal bordro özeti (SHA-256)', s['Orijinal Özet (SHA-256)']) +
    satir('İmzalı bordro özeti (SHA-256)', s['İmzalı Özet (SHA-256)'] || '—') +
    satir('Kimlik doğrulama', 'Kişiye özel bağlantı + TC kimlik no + kişinin kendi belirlediği 6 haneli şifre') +
    satir('KVKK aydınlatma metni onayı', onayMetni_(hv['Aydınlatma Onayı'], hv['KVKK Sürümü'])) +
    satir('Elektronik bordro onay protokolü', onayMetni_(hv['E-Onay Taahhüdü'], hv['E-Onay Sürümü'])) +
    satir('Islak imzalı onay formu', zamanMetni_(hv['Islak İmzalı Form']) || 'Henüz işaretlenmedi') +
    satir('Bordronun ıslak imzası', zamanMetni_(s['Islak İmza Alındı']) || 'Henüz alınmadı') +
    '</table>' +
    '<table class="olay"><tr><th>Zaman</th><th>Olay</th><th>Ayrıntı</th><th>Cihaz</th></tr>' +
    olaylar.map(x => '<tr><td>' + e(zamanMetni_(x[0])) + '</td><td>' + e(x[4]) + '</td><td class="k">' + e(x[5]) + '</td><td class="k">' + e(cihazOzet(x[6])) + '</td></tr>').join('') +
    '</table></body></html>';
  const blob = Utilities.newBlob(html, 'text/html', 'islem.html').getAs('application/pdf').setName('Islem_Kaydi_' + s['Dönem'] + '.pdf');
  const f = dosyaYaz_(DriveApp.getFolderById(s['Klasör ID']), blob);
  linkYaz_(sh, r, 'İşlem Kaydı', 'Aç', f.getUrl());
}

// ───── İmzalı bordroyu personele göstermek: 1 saatlik Drive linki ─────

const PAYLASIM_DK = 60;

/** Girişli personel için imzalı PDF'i 1 saatliğine "linke sahip olan görüntüleyebilir" yapar. */
function imzaliLink(token, oturum) {
  oturumKontrol_(token, oturum);
  const { s } = satirGecerli_(token);
  if (s.__hesap) throw new Error('Bu bir hesap bağlantısıdır.');
  if (!imzali_(s['Durum']) || !s['İmzalı ID']) throw new Error('Bu bordro henüz imzalanmamış.');
  paylasimTemizle_();
  const f = DriveApp.getFileById(s['İmzalı ID']);
  f.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  const p = PropertiesService.getScriptProperties();
  const liste = JSON.parse(p.getProperty('PAYLASIM') || '{}');
  liste[f.getId()] = Date.now() + PAYLASIM_DK * 60000;
  p.setProperty('PAYLASIM', JSON.stringify(liste));
  kayit_(s['Dönem'], s['TC'], s['Ad Soyad'], 'İmzalı bordro görüntülendi (' + PAYLASIM_DK + ' dk link)', '');
  return { url: 'https://drive.google.com/file/d/' + f.getId() + '/view' };
}

/** Süresi dolan paylaşımları kapatır (giriş, link üretme ve indirme sırasında çağrılır). */
function paylasimTemizle_() {
  const p = PropertiesService.getScriptProperties();
  const liste = JSON.parse(p.getProperty('PAYLASIM') || '{}');
  let degisti = false;
  Object.keys(liste).forEach(id => {
    if (Date.now() < liste[id]) return;
    try { DriveApp.getFileById(id).setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE); } catch (e) {}
    delete liste[id]; degisti = true;
  });
  if (degisti) p.setProperty('PAYLASIM', JSON.stringify(liste));
}

/** Bordrolar sayfasındaki link hücrelerini (eski #ERROR! dahil) dosya kimliklerinden yeniden yazar. */
function linkleriOnar() {
  yoneticiKontrol_();
  const sh = bordroSayfasi_();
  if (!sh || sh.getLastRow() < 2) return 0;
  let n = 0;
  for (let r = 2; r <= sh.getLastRow(); r++) {
    const s = satirOku_(sh, r);
    try {
      if (s['Klasör ID']) {
        const dk = DriveApp.getFolderById(s['Klasör ID']);
        linkYaz_(sh, r, 'Kişi Klasörü', 'Klasör', dk.getUrl());
        const ik = dk.getFilesByName('Islem_Kaydi_' + s['Dönem'] + '.pdf');
        if (ik.hasNext()) linkYaz_(sh, r, 'İşlem Kaydı', 'Aç', ik.next().getUrl());
      }
      if (s['Orijinal ID']) linkYaz_(sh, r, 'Orijinal PDF', 'Aç', DriveApp.getFileById(s['Orijinal ID']).getUrl());
      if (s['İmzalı ID']) linkYaz_(sh, r, 'İmzalı PDF', 'Aç', DriveApp.getFileById(s['İmzalı ID']).getUrl());
      ['Gönderildi', 'Açıldı', 'İmzalandı'].forEach(a => { if (s[a]) hucre_(sh, r, a, s[a]); });
      n++;
    } catch (e) {}
  }
  return n;
}

// ───── Onay metinleri: girişten sonra eksik onayı tamamlama ─────

/** Önceden şifre belirlemiş ama yeni metni (ör. e-onay taahhüdü) onaylamamış personel için. */
function onayKaydet(token, oturum, onaylar, cihaz) {
  oturumKontrol_(token, oturum);
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    const { s } = satirGecerli_(token);
    const h = hesapBul_(String(s['TC']));
    if (!h) throw new Error('Hesap bulunamadı. Lütfen tekrar giriş yapın.');
    const eksik = eksikOnaylar_(h);
    onaylar = onaylar || {};
    if (eksik.kvkk && !onaylar.kvkk) throw new Error('Devam etmek için KVKK aydınlatma metnini okuyup onaylayın.');
    if (eksik.eonay && !onaylar.eonay) throw new Error('Devam etmek için elektronik onay taahhüdünü okuyup onaylayın.');
    const g = eksik.soru ? guvenlikGecerli_(onaylar.guvenlik) : null;
    const simdi = zaman_();
    const sr = onaySurumAlanlari_(eksik.kvkk, eksik.eonay, simdi);
    const alan = sr.alan, ayrinti = sr.ayrinti;
    if (g) { Object.assign(alan, { 'Güvenlik Sorusu': g.soru, 'Güvenlik Cevabı': g.cevap, 'Soru Belirlendi': simdi }); ayrinti.push('Güvenlik sorusu belirlendi'); }
    hesapYaz_(h.r, alan);
    kayit_(s['Dönem'], s['TC'], s['Ad Soyad'], 'Onay metinleri onaylandı', ayrinti.join(' · '), cihaz);
    return true;
  } finally { lock.releaseLock(); }
}

// ───── Islak imza formu (KVKK + elektronik onay taahhüdü, yazdırmak için) ─────

function formHtml_(kisiler) {
  const e = t => String(t == null ? '' : t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const temiz = s => e(String(s).replace(/^TASLAK[^\n]*\n+/, '')).replace(/\n/g, '<br>');
  const firma = ayarlar_()['Firma adı'];
  ['Aydınlatma metni', 'Elektronik onay metni'].forEach(metinArsivle_);   // basılan sürümün tam metni arşivde olsun
  const sayfa = (k, i) =>
    '<div style="' + (i < kisiler.length - 1 ? 'page-break-after:always;' : '') + '">' +
    '<h1>KVKK Aydınlatma Metni ve Elektronik Bordro Onay Protokolü</h1>' +
    '<div class="k">' + e(firma) + ' · Bordro İmza Sistemi · Form tarihi: ' + e(Utilities.formatDate(new Date(), TZ, 'dd.MM.yyyy')) + '</div>' +
    '<table><tr><th>Ad Soyad</th><td>' + e(k.ad) + '</td></tr><tr><th>TC Kimlik No</th><td>' + e(k.tc) + '</td></tr>' +
    '<tr><th>Metin sürümleri</th><td>KVKK: ' + e(surumEtiketi_('Aydınlatma metni')) + ' &nbsp;·&nbsp; Protokol: ' + e(surumEtiketi_('Elektronik onay metni')) + '</td></tr>' +
    '<tr><th>Sistemde elektronik onay</th><td>KVKK: ' + e(k.kvkk || '—') + ' &nbsp;·&nbsp; Protokol: ' + e(k.eonay || '—') + '</td></tr></table>' +
    '<h2>1. KVKK Aydınlatma Metni</h2><p>' + temiz(metin_('Aydınlatma metni')) + '</p>' +
    '<h2>2. Elektronik Bordro Onay Protokolü (İş Sözleşmesi Eki)</h2><p>' + temiz(metin_('Elektronik onay metni')) + '</p>' +
    '<p style="margin-top:14px">Yukarıdaki iki metni okudum, anladım ve kabul ediyorum.</p>' +
    '<table class="imza"><tr><th>Ad Soyad</th><th>Tarih</th><th>İmza</th></tr>' +
    '<tr><td>' + e(k.ad) + '</td><td>&nbsp;</td><td>&nbsp;</td></tr></table></div>';
  return '<html><head><meta charset="utf-8"><style>' +
    'body{font-family:Arial,sans-serif;font-size:10.5pt;color:#222;line-height:1.45} h1{font-size:14pt;color:#2f4b7c;margin:0 0 4px} h2{font-size:11.5pt;margin:16px 0 4px}' +
    'p{text-align:justify;margin:4px 0} .k{font-size:8.5pt;color:#666} table{border-collapse:collapse;width:100%;margin-top:10px}' +
    'th,td{border:1px solid #bbb;padding:5px 7px;text-align:left} th{background:#eef2f8;width:30%} .imza td{height:56px} .imza th{width:auto}' +
    '</style></head><body>' + kisiler.map(sayfa).join('') + '</body></html>';
}

function formKisisi_(tc, ad) {
  const h = hesapBul_(tc);
  return { tc, ad: ad || (h && h.v['Ad Soyad']) || '',
    kvkk: h && h.v['Aydınlatma Onayı'] ? onayMetni_(h.v['Aydınlatma Onayı'], h.v['KVKK Sürümü']) : '',
    eonay: h && h.v['E-Onay Taahhüdü'] ? onayMetni_(h.v['E-Onay Taahhüdü'], h.v['E-Onay Sürümü']) : '' };
}

function formLinkiGoster_(baslik, url) {
  const h = HtmlService.createHtmlOutput('<div style="font:14px Arial;padding:6px">Form hazır ✓<br><br><a href="' + url +
    '" target="_blank" style="font-size:16px">📄 Formu aç / yazdır</a><br><br><span style="color:#666;font-size:12px">İmzalanan formu teslim aldığınızda ' +
    'Hesaplar sayfasında kişinin "Islak İmzalı Form" sütununa teslim tarihini yazın.</span></div>').setWidth(380).setHeight(170);
  SpreadsheetApp.getUi().showModalDialog(h, baslik);
}

/** Menü: seçili kişinin formu, kişinin klasörüne. */
function islakFormSecili() {
  yoneticiKontrol_();
  const tc = seciliTc_();
  if (!tc) return;
  const ad = (calisanAdlari_()[tc]) || '';
  const k = formKisisi_(tc, ad);
  const blob = Utilities.newBlob(formHtml_([k]), 'text/html', 'form.html').getAs('application/pdf').setName('KVKK_ve_E-Onay_Formu.pdf');
  const f = dosyaYaz_(kisiKlasoru_(tc, k.ad || ('TC ' + tc.slice(-4))), blob);
  kayit_('', tc, k.ad, 'Islak imza formu oluşturuldu',
    'KVKK ' + surumEtiketi_('Aydınlatma metni') + ' · Protokol ' + surumEtiketi_('Elektronik onay metni'));
  formLinkiGoster_('Islak imza formu: ' + k.ad, f.getUrl());
}

/** Menü: Çalışanlar sayfasındaki herkes için tek PDF (her kişi ayrı sayfa). */
function islakFormTumu() {
  yoneticiKontrol_();
  const adlar = calisanAdlari_();
  const kisiler = Object.keys(adlar).map(tc => formKisisi_(tc, adlar[tc]));
  if (!kisiler.length) { SpreadsheetApp.getUi().alert('Çalışanlar sayfasında kimse yok.'); return; }
  const ad = 'Islak_Imza_Formlari_' + Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd') + '.pdf';
  const blob = Utilities.newBlob(formHtml_(kisiler), 'text/html', 'formlar.html').getAs('application/pdf').setName(ad);
  const f = dosyaYaz_(klasorler_().kok, blob);
  formLinkiGoster_('Islak imza formları (' + kisiler.length + ' kişi)', f.getUrl());
}

function calisanAdlari_() {
  const sh = SpreadsheetApp.getActive().getSheetByName(SAYFA.CALISAN);
  const m = {};
  if (sh && sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues()
    .forEach(([tc, ad]) => { const t = String(tc || '').trim(); if (/^\d{11}$/.test(t)) m[t] = String(ad || '').trim(); });
  return m;
}

// ───── Hesap linki: bordrodan bağımsız hesap kurulumu / şifre belirleme ─────

/** "h…" tokenını Hesaplar'da bulur; süresi dolmuşsa hata. Bordro satırı gibi bir nesne döner (__hesap: true). */
function hesapLinkGecerli_(token) {
  const sh = hesapSayfasi_();
  const f = sh.getLastRow() > 1 ? sh.getRange(2, HS['Hesap Token'], sh.getLastRow() - 1, 1).createTextFinder(token).matchEntireCell(true).findNext() : null;
  if (!f) throw new Error('Bağlantı geçersiz. Lütfen size WhatsApp ile gönderilen son bağlantıyı kullanın.');
  const v = sh.getRange(f.getRow(), 1, 1, H.length).getValues()[0];
  const h = Object.fromEntries(H.map((a, i) => [a, v[i]]));
  const bitis = tarihOku_(h['Hesap Link Bitiş']);
  if (!bitis || new Date() > bitis)
    throw new Error('Bu bağlantının süresi dolmuş. Yeni bağlantı için İK ile iletişime geçin.');
  return { sh: null, r: null, s: { 'Dönem': '', 'TC': String(h['TC']), 'Ad Soyad': h['Ad Soyad'], 'Durum': '', __hesap: true } };
}

/** Hesap durumu: hazır mı, eksikleri neler. */
function hesapEksikleri_(h) {
  const eks = [];
  if (!h || !h.v['Şifre Özeti']) eks.push('şifre');
  const e = eksikOnaylar_(h);
  if (e.kvkk) eks.push('KVKK');
  if (e.eonay) eks.push('e-onay');
  if (e.soru) eks.push('güvenlik sorusu');
  return eks;
}

/** Gönderim paneli "Hesap" sekmesi: Çalışanlar'daki herkes ve hesap durumu. */
function hesapListesi() {
  yoneticiKontrol_();
  const sh = SpreadsheetApp.getActive().getSheetByName(SAYFA.CALISAN);
  const liste = [];
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 3).getValues().forEach(([tc, ad, tel]) => {
    tc = String(tc || '').trim();
    if (!/^\d{11}$/.test(tc)) return;
    const h = hesapBul_(tc);
    const eksik = hesapEksikleri_(h);
    const bitis = h && h.v['Hesap Link Bitiş'];
    liste.push({ tc, ad: String(ad || ''), telefon: String(tel || ''), telefonVar: !!telefonDuzelt_(tel), hazir: !eksik.length,
      eksik: eksik.join(', '), link: bitis instanceof Date ? 'link geçerli: ' + Utilities.formatDate(bitis, TZ, 'dd.MM HH:mm') : '' });
  });
  return { liste, webVar: !!webAdresi_() };
}

/** Hesap linki üretir (ayardaki saat kadar geçerli), kayda yazar, WhatsApp adresini döner. */
function hesapLinkiHazirla(tc) {
  yoneticiKontrol_();
  tc = String(tc || '').trim();
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    const tel = telefonDuzelt_(calisanTelefonlari_()[tc]);
    const ad = calisanAdlari_()[tc] || '';
    if (!tel) throw new Error((ad || 'Bu kişi') + ' için telefon yok. Çalışanlar sayfasına ekleyin.');
    const web = webAdresi_();
    if (!web) throw new Error('Ayarlar sayfasında "Web uygulaması adresi" boş ya da hatalı.');
    let h = hesapBul_(tc);
    if (!h) {
      const sh = hesapSayfasi_(), r = sh.getLastRow() + 1;
      sh.getRange(r, HS['TC']).setNumberFormat('@').setValue(tc);
      hesapYaz_(r, { 'Ad Soyad': ad, 'Durum': 'Kurulmadı' });
      h = hesapBul_(tc);
    }
    const a = ayarlar_();
    const saat = Number(a['Link geçerlilik (saat)']) || 24;
    const token = 'h' + rastgeleToken_();
    const bitis = new Date(Date.now() + saat * 3600000);
    hesapYaz_(h.r, { 'Hesap Token': token, 'Hesap Link Bitiş': bitis });
    kayit_('', tc, ad || h.v['Ad Soyad'], 'Hesap linki üretildi (WhatsApp)', 'Geçerlilik: ' + zaman_(bitis) + ' · Tel: ' + tel);
    const metin = String(a['Hesap linki şablonu']).replace(/\{ad\}/g, ilkAd_(ad || h.v['Ad Soyad']))
      .replace(/\{firma\}/g, a['Firma adı']).replace(/\{saat\}/g, saat).replace(/\{link\}/g, web + '?t=' + token);
    return { url: 'https://wa.me/' + tel + '?text=' + encodeURIComponent(metin) };
  } finally { lock.releaseLock(); }
}

// ───── Ay sayfaları: "Kasım 2026 Bordroları" gibi, Bordrolar'dan otomatik dolan görünüm sayfaları ─────
// Asıl kayıt Bordrolar sayfasıdır; ay sayfaları yalnız okumak / gözle filtrelemek içindir.

const AY_SUTUN = ['Ad Soyad', 'TC', 'Telefon', 'Durum', 'Gönderildi', 'Açıldı', 'İmzalandı', 'Onay Türü', 'İtiraz Notu',
  'İhtirazi Kayıt', 'Islak İmza Alındı', 'Kişi Klasörü', 'Orijinal PDF', 'İmzalı PDF', 'İşlem Kaydı'];

function aySayfasiAdi_(donem) { return donemEtiket_(donem) + ' Bordroları'; }

/** Bordrolar'daki bir satırı ay sayfası satırına çevirir (zengin metin: linkler korunur). */
function aySatiri_(deger, zengin) {
  return AY_SUTUN.map(a => {
    const i = BS[a] - 1, z = zengin[i], url = z && z.getLinkUrl ? z.getLinkUrl() : null;
    const b = SpreadsheetApp.newRichTextValue().setText(url ? (z.getText() || 'Aç') : zamanMetni_(deger[i]));
    if (url) b.setLinkUrl(url);
    return b.build();
  });
}

/** Ay sayfasını Bordrolar'dan baştan oluşturur; yoksa açar (Bordrolar'ın hemen sağına). */
function aySayfasiYenile_(donem) {
  const ss = SpreadsheetApp.getActive(), ana = bordroSayfasi_(), ad = aySayfasiAdi_(donem);
  let sh = ss.getSheetByName(ad);
  if (!sh) {
    sh = ss.insertSheet(ad, ana.getIndex());
    sh.protect().setDescription('Otomatik sayfa: değişiklikleri Bordrolar sayfasında yapın').setWarningOnly(true);
  }
  sh.clearContents();
  if (sh.getMaxColumns() < AY_SUTUN.length) sh.insertColumnsAfter(sh.getMaxColumns(), AY_SUTUN.length - sh.getMaxColumns());
  sh.getRange(1, 1, 1, AY_SUTUN.length).setValues([AY_SUTUN]).setFontWeight('bold').setBackground('#2f4b7c').setFontColor('#ffffff');
  sh.setFrozenRows(1);
  const n = ana.getLastRow() - 1, satirlar = [];
  if (n > 0) {
    const aralik = ana.getRange(2, 1, n, B.length), v = aralik.getValues(), z = aralik.getRichTextValues();
    v.forEach((row, i) => { if (donemOku_(row[0]) === donem) satirlar.push(aySatiri_(row, z[i])); });
  }
  satirlar.sort((a, b) => a[0].getText().localeCompare(b[0].getText(), 'tr'));
  if (satirlar.length) sh.getRange(2, 1, satirlar.length, AY_SUTUN.length).setNumberFormat('@').setRichTextValues(satirlar);
  sh.setColumnWidth(1, 170).setColumnWidth(AY_SUTUN.indexOf('İtiraz Notu') + 1, 220);
  durumRenkleri_(sh, AY_SUTUN.indexOf('Durum') + 1);
  filtreGaranti_(sh);
  return sh;
}

/**
 * Bordrolar'da bir satır değişince o ayın sayfasını Bordrolar'dan baştan kurar (tek satır aramak yerine:
 * ay sayfası küçük, her seferinde tam kopya olunca kayma / eskime olmaz). Hata imza akışını asla durdurmaz,
 * ama Kayıt'a yazılır ki fark edilsin.
 */
function aySatiriGuncelle_(r) {
  let donem = '';
  try {
    donem = donemOku_(bordroSayfasi_().getRange(r, BS['Dönem']).getValue());
    if (/^\d{4}-\d{2}$/.test(donem)) aySayfasiYenile_(donem);
  } catch (e) {
    console.error('Ay sayfası güncellenemedi: ' + e.message);
    try { kayit_(donem, '', '', 'Ay sayfası güncellenemedi', e.message); } catch (x) {}
  }
}

/** Bordrolar'daki bütün dönemlerin ay sayfalarını yeniler. */
function tumAySayfalari_() {
  const ana = bordroSayfasi_();
  if (ana.getLastRow() < 2) return [];
  const donemler = [...new Set(ana.getRange(2, 1, ana.getLastRow() - 1, 1).getValues().map(r => donemOku_(r[0])))]
    .filter(d => /^\d{4}-\d{2}$/.test(d)).sort();
  donemler.forEach(aySayfasiYenile_);
  return donemler;
}

/** Bol.html yükleme bitince çağırır. */
function aySayfasiOlustur(donem) {
  yoneticiKontrol_();
  if (!/^\d{4}-\d{2}$/.test(String(donem))) throw new Error('Dönem hatalı: ' + donem);
  return aySayfasiYenile_(donem).getName();
}

/** Menü: bir ayın sayfasını aç (yoksa oluştur) ya da boş bırakılırsa bütün ay sayfalarını yenile. */
function aySayfasiMenu() {
  yoneticiKontrol_();
  const ui = SpreadsheetApp.getUi();
  const c = ui.prompt('Ay sayfası', 'Hangi ay? Örnek: 2026-11\n(Boş bırakırsanız bütün ay sayfaları yenilenir.)', ui.ButtonSet.OK_CANCEL);
  if (c.getSelectedButton() !== ui.Button.OK) return;
  const d = c.getResponseText().trim();
  if (!d) { const l = tumAySayfalari_(); ui.alert(l.length ? l.length + ' ay sayfası yenilendi ✓' : 'Henüz bordro yok.'); return; }
  if (!/^\d{4}-\d{2}$/.test(d)) { ui.alert('Ayı 2026-11 biçiminde yazın.'); return; }
  aySayfasiYenile_(d).activate();
}

// ───── B9 / A6: Bordroların ıslak imza takibi ve ıslak imza paketi ─────
// Elektronik onaylanan bordroların e-imzasız nüshaları en geç "Islak imza aralığı (ay)" ayda bir,
// işten ayrılan personelde beklemeden ıslak imzaya sunulur. Takip Gönderim panelinin "Islak imza" sekmesindedir.

/** Çalışanlar sayfasındaki "İşten Ayrılış" sütunu dolu olanlar: { tc: 'tarih metni' }. */
function calisanAyrilislari_() {
  const sh = SpreadsheetApp.getActive().getSheetByName(SAYFA.CALISAN);
  const m = {};
  if (sh && sh.getLastRow() > 1 && sh.getLastColumn() >= 5) sh.getRange(2, 1, sh.getLastRow() - 1, 5).getValues()
    .forEach(r => {   // yalnız okunabilen tarih sayılır ("hayır", "-" gibi yazılar ayrılış değildir)
      const tc = String(r[0] || '').trim(), t = tarihOku_(r[4]);
      if (/^\d{11}$/.test(tc) && t) m[tc] = Utilities.formatDate(t, TZ, 'dd.MM.yyyy');
    });
  return m;
}

/** "2026-09" döneminden bu yana geçen ay sayısı (İstanbul saatine göre). */
function ayFarki_(donem) {
  const [y, m] = String(donem).split('-').map(Number);
  const [y2, m2] = Utilities.formatDate(new Date(), TZ, 'yyyy-MM').split('-').map(Number);
  return (y2 * 12 + m2) - (y * 12 + m);
}

/** İmzalanmış ama ıslak imzası alınmamış bordrolar, kişi kişi. vade: aralık dolmuş ya da işten ayrılmış. */
function islakImzaListesi() {
  yoneticiKontrol_();
  const sh = bordroSayfasi_();
  const aralik = Number(ayarlar_()['Islak imza aralığı (ay)']) || 3;
  const ayrilan = calisanAyrilislari_();
  const kisiler = {};
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, B.length).getValues().forEach((row, i) => {
    const s = Object.fromEntries(B.map((a, j) => [a, row[j]]));
    if (!imzali_(s['Durum']) || (s['Islak İmza Alındı'] !== '' && s['Islak İmza Alındı'] != null)) return;
    const tc = String(s['TC']), donem = donemOku_(s['Dönem']);
    const k = kisiler[tc] || (kisiler[tc] = { tc, ad: s['Ad Soyad'], ayrildi: ayrilan[tc] || '', donemler: [] });
    k.donemler.push({ satir: i + 2, donem, etiket: donemEtiket_(donem), ihtirazi: s['Onay Türü'] === 'İhtirazi kayıtla' });
  });
  const liste = Object.values(kisiler).map(k => {
    k.donemler.sort((a, b) => a.donem.localeCompare(b.donem));
    const gecen = ayFarki_(k.donemler[0].donem);
    return Object.assign(k, { gecen, vade: !!k.ayrildi || gecen >= aralik });
  });
  liste.sort((a, b) => (!!b.ayrildi - !!a.ayrildi) || (b.vade - a.vade) || (b.gecen - a.gecen) || String(a.ad).localeCompare(String(b.ad), 'tr'));
  return { aralik, liste };
}

/** Pakete girecek bordro satırları: kişinin istenen imzalı satırları, döneme göre sıralı. */
function islakSatirlari_(tc, satirlar) {
  const sh = bordroSayfasi_();
  // Panel { satir, donem } gönderir; satır numarası listeden sonra kaymışsa (sıralama, satır ekleme) iş durdurulur.
  const istenen = (satirlar || []).map(x => typeof x === 'object' && x ? { r: Number(x.satir), d: String(x.donem || '') } : { r: Number(x), d: '' })
    .filter(x => x.r >= 2);
  if (!istenen.length) throw new Error('Bordro seçilmedi.');
  return istenen.map(({ r, d }) => {
    const s = satirOku_(sh, r);
    if (String(s['TC']) !== String(tc) || (d && s['Dönem'] !== d)) throw new Error('Liste değişmiş; paneli yenileyin (↻).');
    if (!imzali_(s['Durum'])) throw new Error(donemEtiket_(s['Dönem']) + ' bordrosu imzalı değil.');
    return { r, s };
  }).sort((a, b) => a.s['Dönem'].localeCompare(b.s['Dönem']));
}

/** Paketin kapak sayfası: ıslak imza tutanağı (HTML → PDF). */
function islakKapakHtml_(ad, tc, kalemler) {
  const e = t => String(t == null ? '' : t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const firma = ayarlar_()['Firma adı'];
  const satirlar = kalemler.map(({ s }) => '<tr><td>' + e(donemEtiket_(s['Dönem'])) + '</td><td>' + e(String(s['Orijinal ID']).slice(-8).toUpperCase()) +
    '</td><td>' + e(s['Sürüm'] || 1) + '</td><td>' + e(s['İmzalandı']) + '</td><td>' + e(s['Onay Türü'] || 'Tek onay (eski sürüm)') +
    (s['İhtirazi Kayıt'] ? '<br><span class="k">' + e(s['İhtirazi Kayıt']) + '</span>' : '') + '</td><td class="k">' +
    e(String(s['Orijinal Özet (SHA-256)']).slice(0, 16)) + '…</td></tr>').join('');
  return '<html><head><meta charset="utf-8"><style>' +
    'body{font-family:Arial,sans-serif;font-size:10.5pt;color:#222;line-height:1.45} h1{font-size:14pt;color:#2f4b7c;margin:0 0 4px}' +
    'p{text-align:justify;margin:6px 0} .k{font-size:8.5pt;color:#666} table{border-collapse:collapse;width:100%;margin-top:10px}' +
    'th,td{border:1px solid #bbb;padding:5px 7px;text-align:left;vertical-align:top} th{background:#eef2f8} .imza td{height:60px}' +
    '</style></head><body>' +
    '<h1>Bordro Islak İmza Tutanağı</h1><div class="k">' + e(firma) + ' · Bordro İmza Sistemi · Tutanak tarihi: ' +
    e(Utilities.formatDate(new Date(), TZ, 'dd.MM.yyyy')) + '</div>' +
    '<table><tr><th style="width:30%">Ad Soyad</th><td>' + e(ad) + '</td></tr><tr><th>TC Kimlik No</th><td>' + e(tc) + '</td></tr></table>' +
    '<table><tr><th>Dönem</th><th>Belge no</th><th>Sürüm</th><th>Elektronik onay</th><th>Onay türü</th><th>Orijinal özet</th></tr>' + satirlar + '</table>' +
    '<p>Yukarıda dönemleri yazılı bordro belgelerimi (puantaj cetveli, ücret bordrosu, ücret hesap pusulası) elektronik ortamda, tabloda yazılı onay türüyle onayladım. ' +
    'Bu paketteki elektronik imza içermeyen nüshaları inceledim ve ıslak imzamla imzalıyorum. Elektronik onay sırasında yazdığım ihtirazi kayıtlar saklıdır.</p>' +
    '<p class="k">Paket sırası, her dönem için: (1) elektronik imza içermeyen orijinal bordro — ıslak imza bu nüshaya atılır; ' +
    '(2) elektronik imzalı nüsha; (3) işlem kaydı. Islak imzanın alınamamış olması elektronik kayıtların delil değerini ortadan kaldırmaz.</p>' +
    '<table class="imza"><tr><th>Ad Soyad</th><th>Tarih</th><th>İmza</th></tr><tr><td>' + e(ad) + '</td><td>&nbsp;</td><td>&nbsp;</td></tr></table>' +
    '</body></html>';
}

/**
 * Panel paketi tarayıcıda birleştirir (Apps Script PDF birleştiremez): kapak + her dönem için orijinal, imzalı nüsha, işlem kaydı.
 * Dönüş: { ad, kapak: base64, parcalar: [{ etiket, tur, pdf: base64 }] }
 */
function islakPaketVeri(tc, satirlar) {
  yoneticiKontrol_();
  const kalemler = islakSatirlari_(tc, satirlar);
  const ad = kalemler[0].s['Ad Soyad'];
  const b64 = id => Utilities.base64Encode(DriveApp.getFileById(id).getBlob().getBytes());
  const parcalar = [];
  kalemler.forEach(({ s }) => {
    const etiket = donemEtiket_(s['Dönem']);
    parcalar.push({ etiket, tur: 'orijinal', pdf: b64(s['Orijinal ID']) });
    if (s['İmzalı ID']) parcalar.push({ etiket, tur: 'imzalı', pdf: b64(s['İmzalı ID']) });
    try {
      const it = DriveApp.getFolderById(s['Klasör ID']).getFilesByName('Islem_Kaydi_' + s['Dönem'] + '.pdf');
      if (it.hasNext()) parcalar.push({ etiket, tur: 'işlem kaydı', pdf: Utilities.base64Encode(it.next().getBlob().getBytes()) });
    } catch (e) { console.error('İşlem kaydı bulunamadı: ' + e.message); }
  });
  const kapak = Utilities.newBlob(islakKapakHtml_(ad, String(tc), kalemler), 'text/html', 'kapak.html').getAs('application/pdf');
  return { ad, kapak: Utilities.base64Encode(kapak.getBytes()), parcalar };
}

const PAKET_MAKS = 40 * 1024 * 1024;

/** Panelde birleştirilen paketi kişinin klasörüne kaydeder, linkini döner. */
function islakPaketKaydet(tc, satirlar, pdfB64) {
  yoneticiKontrol_();
  const kalemler = islakSatirlari_(tc, satirlar);
  const bytes = Utilities.base64Decode(String(pdfB64 || ''));
  if (bytes.length > PAKET_MAKS || Utilities.newBlob(bytes.slice(0, 4)).getDataAsString() !== '%PDF') throw new Error('Paket PDF\'i oluşturulamadı.');
  const ad = kalemler[0].s['Ad Soyad'];
  const donemler = kalemler.map(k => k.s['Dönem']);
  const dosya = 'Islak_Imza_Paketi_' + donemler[0] + (donemler.length > 1 ? '_' + donemler[donemler.length - 1] : '') + '.pdf';
  const f = dosyaYaz_(kisiKlasoru_(String(tc), ad), Utilities.newBlob(bytes, 'application/pdf', dosya));
  kayit_('', String(tc), ad, 'Islak imza paketi oluşturuldu', 'Dönemler: ' + donemler.join(', ') + ' · Özet: ' + ozet_(bytes));
  return { url: f.getUrl(), ad: dosya };
}

/** Islak imzalı nüshalar teslim alınınca: seçilen bordrolara bugünün tarihi yazılır. */
function islakImzaAlindi(tc, satirlar) {
  yoneticiKontrol_();
  const sh = bordroSayfasi_();
  const islenen = [];
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {   // kilit altında yalnız hücre + kayıt; PDF üretimi aşağıda, personelin imzasını bekletmesin
    const bugun = zaman_();
    islakSatirlari_(tc, satirlar).forEach(({ r, s }) => {
      if (s['Islak İmza Alındı']) return;
      hucre_(sh, r, 'Islak İmza Alındı', bugun);
      kayit_(s['Dönem'], s['TC'], s['Ad Soyad'], 'Bordronun ıslak imzası alındı', 'Sürüm: ' + (s['Sürüm'] || 1));
      islenen.push(r);
    });
  } finally { lock.releaseLock(); }
  islenen.forEach(r => {
    try { islemKaydiYaz_(sh, r); } catch (e) { console.error('İşlem kaydı güncellenemedi: ' + e.message); }
    aySatiriGuncelle_(r);
  });
  return islenen.length;
}

// ───── Görünüm paneli: komutun çalıştırıldığı sayfada sütun gizle / göster ─────
// Bordrolar ya da bir ay sayfasında açılır. Veriye dokunmaz; filtre bu sayfalarda hep açıktır.

/** Panelin sayfası: ad verilirse o (yalnız Bordrolar / ay sayfası), verilmezse o an açık sayfa. */
function gorunumSayfasi_(ad) {
  const uygun = sh => sh && (sh.getName() === SAYFA.BORDRO || / Bordroları$/.test(sh.getName()));
  const sh = ad ? SpreadsheetApp.getActive().getSheetByName(ad) : SpreadsheetApp.getActive().getActiveSheet();
  if (!uygun(sh)) throw new Error('Bu paneli Bordrolar ya da bir ay sayfasındayken açın.');
  return sh;
}

/** Sütunlar (teknik sütunlar hariç) ve gizli olup olmadıkları. Filtreyi de garanti eder. */
function gorunumBilgisi(ad) {
  yoneticiKontrol_();
  const sh = gorunumSayfasi_(ad);
  filtreGaranti_(sh);
  const bas = sh.getRange(1, 1, 1, Math.max(sh.getLastColumn(), 1)).getValues()[0].map(String);
  return { sayfa: sh.getName(),
    sutunlar: bas.map((b, i) => ({ ad: b, gizli: sh.isColumnHiddenByUser(i + 1) })).filter(x => x.ad && !B_GIZLI.includes(x.ad)) };
}

/** Tek sütunu gizler / gösterir (teknik sütunlara dokunulmaz). */
function gorunumSutun(ad, sutun, goster) {
  yoneticiKontrol_();
  const sh = gorunumSayfasi_(ad);
  const no = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String).indexOf(String(sutun)) + 1;
  if (!no || B_GIZLI.includes(String(sutun))) throw new Error('Sütun bulunamadı: ' + sutun);
  if (goster) sh.showColumns(no); else sh.hideColumns(no);
  return gorunumBilgisi(sh.getName());
}

/** Toplu uygulama: gorunur listesindeki sütunlar açılır, diğerleri gizlenir (teknik sütunlar hep gizli). */
function gorunumUygula(ad, gorunur) {
  yoneticiKontrol_();
  const sh = gorunumSayfasi_(ad);
  const istenen = new Set((gorunur || []).map(String));
  sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String).forEach((b, i) => {
    if (!b) return;
    if (B_GIZLI.includes(b) || !istenen.has(b)) sh.hideColumns(i + 1); else sh.showColumns(i + 1);
  });
  return gorunumBilgisi(sh.getName());
}

/** Teknik sütunlar dışındaki bütün sütunları gösterir. */
function gorunumHepsi(ad) {
  yoneticiKontrol_();
  const sh = gorunumSayfasi_(ad);
  sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String)
    .forEach((b, i) => { if (b) (B_GIZLI.includes(b) ? sh.hideColumns(i + 1) : sh.showColumns(i + 1)); });
  return gorunumBilgisi(sh.getName());
}

/** Menü: paneli o an açık sayfa için açar. */
function gorunumPaneli() {
  yoneticiKontrol_();
  const sh = SpreadsheetApp.getActive().getActiveSheet();
  if (!(sh.getName() === SAYFA.BORDRO || / Bordroları$/.test(sh.getName()))) {
    SpreadsheetApp.getUi().alert('Bu paneli Bordrolar ya da bir ay sayfasındayken açın.');
    return;
  }
  filtreGaranti_(sh);
  const html = GORUNUM_HTML.replace('__SAYFA__', JSON.stringify(sh.getName()).replace(/</g, '\\u003c'));
  SpreadsheetApp.getUi().showSidebar(HtmlService.createHtmlOutput(html).setTitle('Sütunlar: ' + sh.getName()));
}

const GORUNUM_HTML = `<!DOCTYPE html><html><head><base target="_top"><meta charset="utf-8"><style>
body{font:13px/1.4 Arial,sans-serif;margin:0;padding:12px;color:#222;position:relative;min-height:100vh}
.ust{display:flex;justify-content:space-between;align-items:center;margin-bottom:6px}
.ince{color:#777;font-size:11px;margin-bottom:8px}
label.s{display:flex;gap:8px;align-items:center;padding:6px 4px;border-bottom:1px solid #f0f0f0;cursor:pointer}
label.s input{width:16px;height:16px}
button{border:1px solid #2f4b7c;background:#fff;color:#2f4b7c;border-radius:12px;padding:3px 10px;font-size:12px;cursor:pointer}
#hata{color:#c62828;font-size:12px;margin-top:6px}
.alt{position:sticky;bottom:0;background:#fff;padding:10px 0 4px;border-top:1px solid #e3e3e3;margin-top:6px;display:flex;gap:6px;align-items:center}
button.ana{background:#2f4b7c;color:#fff;font-size:13px;padding:6px 18px} button:disabled{opacity:.45;cursor:default}
label.s.degisti{background:#fff8e1}
#perde{position:fixed;inset:0;background:rgba(255,255,255,.7);display:none;align-items:center;justify-content:center;flex-direction:column;gap:8px;color:#2f4b7c;font-weight:bold;z-index:9}
#perde.acik{display:flex} .don{width:30px;height:30px;border:3px solid #d5dbe7;border-top-color:#2f4b7c;border-radius:50%;animation:d .8s linear infinite}
@keyframes d{to{transform:rotate(360deg)}}
</style></head><body>
<div class="ust"><b>Görünen sütunlar</b><span><button id="hepsi">Tümünü seç</button> <button id="hicbiri">Hiçbiri</button></span></div>
<div class="ince">İstediğiniz kadar işaretleyip kaldırın, sonra <b>Uygula</b>'ya basın. İşaretsiz sütunlar gizlenir; veri silinmez. Filtre bu sayfada hep açık: süzmek için başlıklardaki düğmeleri kullanın.</div>
<div id="sutunlar">Yükleniyor…</div>
<div class="alt"><button id="uygula" class="ana" disabled>Uygula</button> <button id="vazgec" disabled>Vazgeç</button> <span id="degisen" class="ince"></span></div>
<div id="hata"></div>
<div id="perde"><div class="don"></div><div>Uygulanıyor…</div></div>
<script>
const SAYFA = __SAYFA__;
const $ = id => document.getElementById(id);
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]);
const run = (fn, ...a) => new Promise((ok, red) => google.script.run.withSuccessHandler(ok).withFailureHandler(red)[fn](...a));
let mesgul = false, sonVeri = null;
function ciz(v) {
  sonVeri = v;
  $('sutunlar').innerHTML = v.sutunlar.map(s => '<label class="s"><input type="checkbox" value="' + esc(s.ad) + '"' + (s.gizli ? '' : ' checked') + '> ' + esc(s.ad) + '</label>').join('');
  degisiklik();
}
/** Sayfadaki duruma göre kaç sütun değişti; Uygula / Vazgeç yalnız değişiklik varken açık. */
function degisiklik() {
  let n = 0;
  document.querySelectorAll('#sutunlar input').forEach(c => {
    const s = sonVeri.sutunlar.find(x => x.ad === c.value), farkli = !!s && s.gizli === c.checked;
    c.closest('label').classList.toggle('degisti', farkli); if (farkli) n++;
  });
  $('uygula').disabled = $('vazgec').disabled = !n;
  $('degisen').textContent = n ? n + ' sütun değişecek' : '';
}
/** İşlem sürerken panel kilitli ve "Uygulanıyor…" görünür; çift tıklama ikinci isteği göndermez. */
async function is(fn, ...a) {
  if (mesgul) return;
  mesgul = true; $('perde').classList.add('acik'); $('hata').textContent = '';
  try { ciz(await run(fn, ...a)); }
  catch (e) { $('hata').textContent = e.message; try { ciz(await run('gorunumBilgisi', SAYFA)); } catch (x) {} }
  finally { mesgul = false; $('perde').classList.remove('acik'); }
}
const isaretle = d => { document.querySelectorAll('#sutunlar input').forEach(c => c.checked = d); degisiklik(); };
$('sutunlar').addEventListener('change', degisiklik);
$('hepsi').onclick = () => isaretle(true);
$('hicbiri').onclick = () => isaretle(false);
$('vazgec').onclick = () => ciz(sonVeri);
$('uygula').onclick = () => is('gorunumUygula', SAYFA, [...document.querySelectorAll('#sutunlar input:checked')].map(c => c.value));
is('gorunumBilgisi', SAYFA);
</script></body></html>`;
