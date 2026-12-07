# Bordro İmza: Setup (about 15 minutes)

> The app's interface (menus, sheet names, buttons) is in Turkish. Interface labels are kept exactly as they appear, with an English translation in parentheses where helpful.

The system consists of these 4 files in this folder, all of which are copied into Google:

| File | What it does |
|---|---|
| `Kod.gs` | The brain of the system: spreadsheet, Drive folders, login and passwords, signature records, wet-signature follow-up |
| `Bol.html` | Window that splits the bulk payslip PDF into one file per person |
| `Gonder.html` | WhatsApp sending panel. Generates a new link valid for 1 day on every send; also account links and wet-signature tracking |
| `Imza.html` | Page the employee opens on their phone: login, payslip, approval, signature |

> **Test period warning:** When trying it with a test account, upload **only a sample (made-up) payslip**
> (`Calisan_A_2026-10_Bordro.pdf`). When opening it up to everyone, we move the system to the company's Google account.

---

## 1. Create a Google Sheet
1. Sign in to your Google account, then open https://sheets.new.
2. Name the spreadsheet **"Bordro İmza Paneli"**.

## 2. Paste the code
1. From the menu, go to **Extensions → Apps Script**.
2. Delete the contents of the `Kod.gs` file and paste in **`bordro-imza/Kod.gs`** from this repository. Change nothing in it: the company name, web app URL and texts are set later on the **Ayarlar** sheet, and the password pepper and Drive folder IDs are created by `kurulum` in the script properties.
3. Using **+ → HTML** next to **Files**, create the **`Bol`**, **`Gonder`** and **`Imza`** files. The names must match exactly. Paste the contents of the .html file with the same name into each one.
4. Click 💾 **Save**.

## 3. Run the setup
1. Select **`kurulum`** from the function list and click **▶ Run**.
2. Google will ask for permissions. Click **Review permissions** and choose your account. If a "Google hasn't verified this app" warning appears, click **Advanced → Go to …**.
3. The **Ayarlar, Çalışanlar, Hesaplar, Bordrolar, Kayıt, Metin Arşivi** (Settings, Employees, Accounts, Payslips, Log, Text Archive) sheets are created in the spreadsheet. A **"Örnek Bordro İmza / Personel"** folder is also created in Drive (the root folder name is the `KOK_KLASOR_ADI` constant at the top of `Kod.gs`).
4. On the **Ayarlar** sheet, replace the placeholder **Firma adı** (company name, `Örnek Firma A.Ş.`) with your company name.

## 4. Deploy as a web app
1. **Deploy → New deployment → ⚙ → Web app**
2. Choose these settings:
   - **Execute as: Me**
   - **Who has access: Anyone**
3. Click **Deploy** and copy the resulting `…/exec` URL.
4. Go to the **Ayarlar** (Settings) sheet in the spreadsheet. Paste this URL into column B of the "Web uygulaması adresi" (web app URL) row.

> If you change the code, do this: **Deploy → Manage deployments → ✏ → Version: New version → Deploy**. That way the URL does not change.

## 5. Test
1. Refresh the spreadsheet (F5). A **Bordro İmza** menu appears at the top.
2. Use **Bordro İmza → 1 · Yeni ay: bordro PDF yükle ve böl** (New month: upload and split payslip PDF) to select `Calisan_A_2026-10_Bordro.pdf`, then click **Sisteme yükle** (Upload to system).
3. On the **Çalışanlar** (Employees) sheet, enter your number in the **Telefon** (Phone) column of your own row (in the format `0000 000 00 00`).
4. In **Bordro İmza → 2 · Gönderim paneli** (Sending panel), click **📲 WhatsApp'ta gönder** (Send via WhatsApp). WhatsApp opens with a ready-made message; send the message to yourself.
5. Tap the link on your phone and follow these steps:
   - **First login:** Enter your TC (national ID) number. Scroll the KVKK privacy notice and the electronic approval undertaking all the way to the end and accept both. Enter your 6-digit password twice, choose a security question and type its answer.
   - Review the payslip. Tick the three approval boxes for the **puantaj cetveli, ücret bordrosu and ücret hesap pusulası** (time sheet, payroll, pay statement) one by one. If you have a reservation, tick **ihtirazi kayıtla onaylıyorum** (I approve with a reservation) instead and type it. Click **E-imza kısmına geç** (Go to e-signature).
   - Sign with your finger and click **Onaylıyorum** (I approve).
6. Check the result:
   - On the **Bordrolar** (Payslips) sheet, the status should be 🟢 **İmzalandı** (Signed). The Signed PDF, Transaction Record and Person Folder links should be filled in.
   - The **Personel / Çalışan A (…0000) / 2026-10** folder in Drive should contain the original payslip, the signed payslip and the **Transaction Record PDF**. There should be **no** separate signature image: the signature exists only inside the signed payslip.
   - The Kayıt sheet should have a separate "… onaylandı" (approved) row for each of the three documents.

**Second-month test:** On the Bordrolar sheet, change the Dönem (period) of your own row (e.g. `2026-11`) or upload a new period. Send a new link from the panel. This time the login screen should open: TC + password.

---

## Daily use
- **New payslips every month:**
  1. Go to **Bordro İmza → 1 · Yeni ay: bordro PDF yükle ve böl** and select the bulk PDF.
  2. The month is read from the PDF. If it cannot be read, the month after the last uploaded month is suggested.
  3. The window shows one of the following:
     - 🆕 **Yeni ay** (New month): Payslips are being uploaded for this month for the first time.
     - ⚠ **Bu ay daha önce yüklenmiş** (This month was already uploaded): Shows how many payslips are uploaded and how many are signed. Confirmation is requested before uploading.
     - ⚠ **Ay farklı** (Month mismatch): The selected month does not match the one in the PDF.
  4. When the upload finishes, click **📲 Gönderim panelini aç** (Open sending panel). The panel opens the latest month; older months can be selected from the list at the top.
- **Month sheets:** A separate sheet such as **"Kasım 2026 Bordroları"** (November 2026 Payslips) is created for each month; the newest month sits immediately to the right of Bordrolar.
  - It contains only that month's staff: name, TC, phone, status (color-coded), send, open and signature times, objection note, and folder, PDF and transaction record links.
  - The sheet **updates itself**: on upload, when a link is sent, when the employee opens the link, signs or raises an objection.
  - The **Bordrolar** sheet is the master record for all months. Do not edit the month sheets manually, because changes are erased at the next update. A warning appears if you try to edit the sheet.
  - **Bordro İmza → Ay sayfası aç / yenile** (Open / refresh month sheet): Enter a month (e.g. `2026-12`) and that month's sheet opens, or is created if it does not exist. If you leave it blank, all month sheets are rebuilt from Bordrolar.
- **Kayıt (Log) sheet:** The **İşlemi Yapan** (Performed by) column of each row shows who performed the action. HR actions show `İK: e-posta` (HR: email), and the employee's own actions show `Personel (kendisi)` (Employee (self)). TC and Ad Soyad (full name) identify the person the action belongs to.
- **Employee who forgot their password:**
  1. When the person calls, select their row on the Hesaplar (Accounts) sheet (or Çalışanlar / Bordrolar).
  2. Click **Bordro İmza → Seçili kişinin güvenlik sorusunu göster** (Show the selected person's security question). Ask the person the question and compare the answer. The question and answer are also visible in the **Güvenlik Sorusu / Güvenlik Cevabı** (Security Question / Security Answer) columns on the Hesaplar sheet.
  3. If the answer is correct, click **Bordro İmza → Seçili kişinin şifresini sıfırla** (Reset the selected person's password). In the window that opens, click **📲 Şifre belirleme linkini WhatsApp'tan gönder** (Send password-setup link via WhatsApp). The person sets a new password when they open the link.
- **Account link (independent of payslips):** To let employees set up their account before a payslip arrives, go to the **2 · Gönderim paneli → 👤 Hesap linkleri** (Account links) tab. Those whose account is not ready are listed at the top, with what is missing (password, KVKK, e-approval, security question). Click **📲 Hesap linki gönder** (Send account link). The link is valid for 1 day. This link does not open a payslip; it only sets up the account. The message text is changed in the **"Hesap linki şablonu"** (Account link template) row on Ayarlar.
- **Password fingerprint:** The password itself is never stored anywhere. The **Şifre Özeti** (Password Digest) column on the Hesaplar sheet holds a fingerprint derived from the password, and its first 8 characters are shown. When the password is changed or reset, "Önceki iz: XXXXXXXX" (Previous fingerprint) and the new fingerprint are written to the **Kayıt** sheet. This makes it possible to track when the password changed.
- **5 wrong password attempts:** The account is locked for 30 minutes. If the person does not want to wait, reset their password as described above.
- **Link expired (1 day):** In the panel, click **🔔 Yeni link gönder** (Send new link) on the **Bekleyen** (Pending) tab. The old link becomes invalid.
- **Payslip correction:** Upload the corrected PDF again. Unsigned payslips are updated; **signed ones are not touched.** The old PDF is not deleted: it stays in the person's period folder renamed like `Bordro_2026-10_orijinal_surum1.pdf`. The **Sürüm** (version) column counts the uploads, and the Kayıt sheet shows the old and new document digests.
- **Approval with a reservation (ihtirazi kayıt):** On the payslip screen the employee either approves the three documents one by one or ticks **"Çekincem var"** (I have a reservation) and types it. Bordrolar then shows **Durum = İhtirazi** (yellow), **Onay Türü = İhtirazi kayıtla** and the text in **İhtirazi Kayıt**. An İhtirazi payslip counts as signed, and the reservation is also printed on the signed payslip.
- **Wet signature of payslips (at least every 3 months, immediately when someone leaves):**
  1. Open **2 · Gönderim paneli → ✍ Islak imza**. Signed payslips without a wet signature are listed per person; due ones are orange, leavers red and at the top.
  2. **📄 Islak imza paketi** (wet-signature package) builds one PDF in the person's folder: a cover sheet plus, for each period, the original payslip without the e-signature, the e-signed copy and the transaction record. Print it and have it signed.
  3. When the signed paper comes back, click **✔ Islak imza alındı** (wet signature received). Today's date goes into the **Islak İmza Alındı** column, the Kayıt sheet and the transaction record.
  - For a leaver, enter the date in the **İşten Ayrılış** (leaving date) column on Çalışanlar. The interval is the **Islak imza aralığı (ay)** row on Ayarlar (default 3).
- **Link validity** and **message texts** can be changed on the Ayarlar sheet.
- **Consent texts (Ayarlar):** The "Aydınlatma metni" (privacy notice, KVKK) and the "Elektronik onay metni" (electronic approval text: the undertaking to approve payslips electronically) are currently **DRAFTS**. Replace them with texts approved by a lawyer. The employee accepts both **once** when setting their password, and the consent checkbox does not unlock until the text has been **scrolled to the end**. Someone who set their password earlier accepts the new text once at their next login. When you paste an approved text, also change the **"… sürümü"** (version) row below it (e.g. `v1.0`): staff then approve the new version once more at their next login. Every version shown to staff is archived in full on the **Metin Arşivi** sheet.
- **Wet-signature copy:** Using **Bordro İmza → Islak imza formu: seçili kişi** (Wet-signature form: selected person, saved to the person's folder) or **Islak imza formları: tüm personel** (Wet-signature forms: all staff, one page per person in a single PDF), print a form containing the same two texts with the person's name and TC filled in, and have it signed. Once received, enter the date in the **"Islak İmzalı Form"** (Wet-Signed Form) column on the Hesaplar sheet; the date also appears in the transaction record PDF.

## Security
- **Administrative actions** (PDF upload, sending panel, link generation, staff and account list, password reset, security question, wet-signature form, setup) can only be run by the spreadsheet's **owner and editors**. Everyone else gets the error "Bu işlem için yetkiniz yok" (You are not authorized for this action). Therefore, **share the spreadsheet as editor only with HR staff**. Adding an editor means giving that person full administrative rights.
- The signature page is public, but it shows nothing without the personal token in the link (valid for 1 day; a new send replaces it). A payslip link and an account link cannot be used in place of each other.
- If the link expiry or account lock dates cannot be read, the system stays on the safe side: the link is treated as **expired**.
- When the code changes, don't forget **Deploy → Manage deployments → ✏ → New version**. If you skip it, the web app keeps running the old code.

## Known limitations
- Apps Script cannot see the employee's IP address. The transaction record includes device information (phone model, screen), date and time.
- The signature is currently stamped onto the PDF on the employee's phone. Because the original payslip and its digest are stored separately, any later modification is detectable. In the future, this stamping can be moved to the server.
- In personal Gmail accounts, Google's "This application was created by an Apps Script user" warning may appear at the top of the signature page.
