# Privacy policy

This program is a hosted web app, so it necessarily transfers data over the network. Every outbound connection made by the code in this repository:

| Connection | When | Data |
|---|---|---|
| Browser → Google Apps Script (`script.google.com`) via `google.script.run` | Every action in the three pages | Payslip PDFs, employee national ID (TC) number, password and security answer, signed PDF (with the signature image inside it), approvals and reservation text, device info (user agent, screen size, language, time zone, touch points) |
| Apps Script → Google Sheets, Drive, Properties and Cache of the deploying account (`Kod.gs`) | Upload, sending, signing | Employee list, phone numbers, salted password digests, security question and answer, payslip and signed PDFs, transaction records, the HR editor's e-mail on HR actions; session and attempt counters in the script cache |
| Browser → Google Drive (`https://drive.google.com/file/d/<file id>/view`) | Only when a signed-in employee opens their signed payslip | `Kod.gs` (`imzaliLink`) makes that one signed PDF viewable by anyone with the link for 60 minutes, then sets it back to private |
| Browser → `cdnjs.cloudflare.com` | Loading `Bol.html` (pdf.js 3.11.174 + worker, pdf-lib 1.17.1), `Gonder.html` and `Imza.html` (pdf-lib 1.17.1) | Standard HTTP request (IP address, user agent) to download the libraries; no app data |
| Browser → WhatsApp (`https://wa.me/<90 5xx phone>?text=<message>`) | Only when HR clicks a WhatsApp button (payslip link, reminder, account link, password-setup link) | The employee phone number and a message containing their first name, the period and a link `https://script.google.com/macros/s/<deployment>/exec?t=<token>` valid for 24 hours by default, sent by HR's own WhatsApp account |

`Kod.gs` makes no other outbound connections: no `UrlFetchApp`, e-mail, SMS, analytics or trackers. Privacy policies: [Google](https://policies.google.com/privacy), [Cloudflare (cdnjs)](https://www.cloudflare.com/privacypolicy/), [WhatsApp](https://www.whatsapp.com/legal/privacy-policy).

---

**Türkçe özet.** Bordro İmza bir Google Apps Script web uygulamasıdır ve veri ağ üzerinden gönderir: bordro
PDF'leri, TC kimlik numarası, parola ve imza Google Apps Script'e gider ve dağıtan hesabın Google Sheets/Drive
alanında saklanır; kütüphaneler cdnjs'den yüklenir; WhatsApp mesajlarını İK kendi WhatsApp'ından gönderir; imzalı
PDF bağlantısı 60 dakika açık kalır.
