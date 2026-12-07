# Code signing policy

Free code signing provided by [SignPath.io](https://about.signpath.io/), certificate by
[SignPath Foundation](https://signpath.org/).

> Status: application submitted to the SignPath Foundation (December 2026). Until it is approved, release
> files are unsigned.

## What is signed

Nothing at the moment. Bordro İmza is a Google Apps Script web app: `Kod.gs` and the three HTML pages are served
by Google and run in the browser, so there is no installable file for SignPath to sign. If a downloadable binary is
ever added, only files built from a tagged commit of <https://github.com/VMG-Emjan/erp-bordro-imza> by GitHub
Actions will be signed; nothing built on a developer's own computer will be signed.

## Team roles

| Role | Members |
|---|---|
| Committers and reviewers | [Emircan (VMG-Emjan)](https://github.com/VMG-Emjan) |
| Approvers (approve each signing request) | [Emircan (VMG-Emjan)](https://github.com/VMG-Emjan) |

Multi-factor authentication is required for all team members on GitHub and SignPath.

## Release process

1. Changes are committed to `main` on GitHub; no force pushes.
2. Every push and pull request to `main` is linted and tested (54 tests that load the real `Kod.gs` with faked
   Google services) by the GitHub Actions workflow [`.github/workflows/ci.yml`](.github/workflows/ci.yml). The
   workflow uses no secrets and has no deploy or signing step.
3. Deployment is done by the operator in the Google Apps Script editor; it does not produce a downloadable file.
4. If a signable binary is added later, it will be built from a tag `v<version>` by GitHub Actions, submitted to
   SignPath, and released only after an approver approves the signing request.

## Privacy policy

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

**Türkçe özet.** Ücretsiz kod imzalama SignPath.io'dan, sertifika SignPath Foundation'dan (başvuru
beklemede). Bordro İmza bir Google Apps Script web uygulaması; `Kod.gs` ve üç HTML sayfası Google tarafından
sunulur, indirilen bir program dosyası yok, bu yüzden şu an imzalanacak dosya da yok. İleride bir program eklenirse
yalnız bu depodaki etiketli commit'ten GitHub Actions'ın derlediği dosya imzalanır ve her imza isteğini onaylayıcı
(Emircan) onaylar. Uygulama veri ağ üzerinden gönderir: bordro PDF'leri, TC kimlik numarası, parola ve imza Google
Apps Script'e gider ve dağıtan hesabın Google Sheets/Drive alanında saklanır; kütüphaneler cdnjs'den yüklenir;
WhatsApp mesajlarını İK kendi WhatsApp'ından gönderir; imzalı PDF bağlantısı 60 dakika açık kalır.
