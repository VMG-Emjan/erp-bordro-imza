<div align="center">

<img src="docs/assets/logo.svg" alt="Bordro İmza logo" width="120">

# Bordro İmza

**Employees review and sign their payslip on their phone, with a record of every step.**

An e-payslip (e-bordro) approval and signature flow that runs on Google Sheets + Apps Script:<br />
split the bulk PDF, send a one-day link on WhatsApp, sign with a finger, keep a SHA-256 record.

[![CI](https://github.com/VMG-Emjan/erp-bordro-imza/actions/workflows/ci.yml/badge.svg)](https://github.com/VMG-Emjan/erp-bordro-imza/actions/workflows/ci.yml)
[![Google Apps Script](https://img.shields.io/badge/Google-Apps%20Script-4285f4?style=flat-square&logo=google&logoColor=white)](bordro-imza/KURULUM.md)
[![HTML](https://img.shields.io/badge/UI-3%20HTML%20pages-e34f26?style=flat-square&logo=html5&logoColor=white)](bordro-imza/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow?style=flat-square)](LICENSE)

<sub>**English** · [Türkçe sürüm (Releases)](https://github.com/VMG-Emjan/erp-bordro-imza/releases/tag/turkce)</sub>

<a href="#get-started"><img alt="Get started" src="https://img.shields.io/badge/Get%20started-4493F8?style=for-the-badge" height="40"></a> <a href="bordro-imza/KURULUM.md"><img alt="Setup guide" src="https://img.shields.io/badge/Setup%20guide-24292f?style=for-the-badge" height="40"></a>

<br />

<img src="docs/assets/hero.svg" alt="Bol.html splits the bulk PDF, Gonder.html sends a one-day link on WhatsApp, Imza.html lets the employee sign, and every step gets a SHA-256 record." width="1000" />

<sub>Split, send, sign, record.</sub>

<img src="docs/assets/readme/screen-pages.jpg" alt="The three pages side by side: phone login of the signing page, the WhatsApp sending panel and the PDF upload window." width="1000" />

<sub>Real HTML pages rendered offline in Chrome with a stubbed <code>google.script</code> and placeholder data ("Örnek Firma A.Ş.", "Çalışan A"); no Google calls.</sub>

</div>

## What Bordro İmza does

- Splits a bulk payslip PDF into one file per person by Turkish national ID (TC) number (`Bol.html`).
- Sends the employee a personal link, valid for 1 day, via WhatsApp (`Gonder.html`); sending a new link cancels the previous one.
- The employee logs in on their phone with their TC number and a 6-digit password they set themselves, accepts the KVKK (Turkish personal data protection law) privacy notice and the electronic payslip approval protocol, reviews the payslip, approves the time sheet, payroll and pay statement one by one (or approves with a written reservation, *ihtirazi kayıt*) and signs it with a finger (`Imza.html`).
- A transaction record with a SHA-256 digest is generated for every operation (example: [`Ornek_Islem_Kaydi_TEST.html`](Ornek_Islem_Kaydi_TEST.html), entirely made-up data).
- HR tracks which e-signed payslips still need a wet signature and prints a wet-signature package per person (`Gonder.html`).

| File | Role |
|---|---|
| `bordro-imza/Kod.gs` | Server (Apps Script): spreadsheet, Drive folders, links, passwords, signature records, wet-signature follow-up |
| `bordro-imza/Bol.html` | Bulk PDF → one PDF per person, in the browser (pdf.js + pdf-lib) |
| `bordro-imza/Gonder.html` | Sending panel: to send, pending, signed, objected; account links; wet signature |
| `bordro-imza/Imza.html` | Employee page: login, privacy notice, payslip, three approvals or reservation, signature, objection |
| `test/` | Offline tests: the real `Kod.gs` with in-memory fakes of the Google services |

## Get started

Setup steps: [bordro-imza/KURULUM.md](bordro-imza/KURULUM.md)

In short: create a Google Sheet, open **Extensions → Apps Script**, paste `bordro-imza/Kod.gs` and the three HTML files
(`Bol`, `Gonder`, `Imza`), run `kurulum`, deploy the web app and put your company name and the `…/exec` URL on the
**Ayarlar** sheet. No IDs or keys need to be edited in the code. Test only with a made-up payslip.

Run the offline checks (Node 20 or newer, no Google account needed):

```bash
npm ci
npm run lint   # ESLint (Kod.gs, tests) + html-validate (the HTML pages)
npm test       # node:test, Kod.gs against faked Google services
```

## Showcases

### The employee signs on their phone

<img src="docs/assets/readme/signing.svg" alt="Phone login with TC number and 6-digit password; texts must be scrolled before approval unlocks." width="800" />

<img src="docs/assets/readme/screen-signing.jpg" alt="Imza.html on a 390 px phone viewport: 'Merhaba Çalışan A', 2026-10 payslip ready, TC and password fields, Giriş yap." width="400" />

<sub>Real <code>Imza.html</code>, rendered offline with placeholder data.</sub>

### HR sends links and tracks status

<img src="docs/assets/readme/send.svg" alt="Sending panel counts: 3 to send, 1 pending, 1 signed, 0 objected; WhatsApp send button per person." width="800" />

<img src="docs/assets/readme/screen-send.jpg" alt="Gonder.html: period 2026-10, status counters, tabs and placeholder employees A, B, C." width="400" />

<sub>Real <code>Gonder.html</code>, rendered offline with placeholder data; nothing was sent.</sub>

## How it works

1. `Bol.html` reads the bulk PDF in the browser, finds the TC number on each page and saves one PDF per person through `Kod.gs`.
2. `Gonder.html` asks `Kod.gs` for a new personal link (1 day; it replaces any earlier link) and opens WhatsApp with a ready message; HR presses send.
3. `Imza.html` checks the token, the TC number and the 6-digit password, forces the texts and payslip to be scrolled, collects the three approvals (or the reservation) and captures the signature.
4. `Kod.gs` stores the signed PDF and writes the signature record with the SHA-256 digests of the original and the signed PDF.

## Quality

- **Tests:** 54 tests with Node's built-in `node:test` (`npm test`), run by [CI](.github/workflows/ci.yml) on every push and pull request.
  The real `bordro-imza/Kod.gs` is loaded unchanged into a `node:vm` sandbox; the Google services it uses
  (SpreadsheetApp, DriveApp, Utilities, PropertiesService, CacheService, LockService, Session, HtmlService)
  are replaced by in-memory fakes in [`test/helpers/fakes.js`](test/helpers/fakes.js), so no Google account or network is needed.
  Covered: PDF split bookkeeping and versioning, expiring personal links (a new link cancels the old one), first login and password rules, lockout and
  attempt limits, sessions, consent versions, signing with SHA-256 audit record, objections and reservations,
  the one-hour share link, wet-signature follow-up, HR-only authorization, and the contract between the HTML pages and `Kod.gs`.
- **Lint:** ESLint (flat config) for `Kod.gs` and the tests, html-validate for the HTML pages.
- The screenshots are the real HTML files with only `google.script` stubbed; they were taken from an earlier revision of the pages (the sending panel now also has a ✍ wet-signature tab).

## Known limitations

> Note: This repository is for portfolio purposes. All names and values in the content are examples ("Örnek Firma A.Ş.", "Örnek Personel"); the deployment's company name, web app URL, folder IDs and password pepper live in the spreadsheet and script properties, not in the code.

- The fakes model only what `Kod.gs` uses. They do not reproduce Sheets type coercion, real HTML → PDF conversion, Drive permissions or Apps Script quotas, so a real deployment still needs the manual test in [KURULUM.md](bordro-imza/KURULUM.md).
- The KVKK notice and the approval protocol in `Kod.gs` are drafts (`TASLAK`, v0.2) awaiting a lawyer's approval.
- The signature is stamped onto the PDF on the employee's phone; the separately stored original and its digest make later changes detectable.

## Code signing policy

Free code signing provided by [SignPath.io](https://signpath.io), certificate by [SignPath Foundation](https://signpath.org) (application pending — current releases are unsigned).

Note: Bordro İmza is a Google Apps Script web app (HTML pages and `Kod.gs` served by Google). It ships no installable binary, so there is currently nothing to sign.

- Committers and reviewers: [VMG-Emjan](https://github.com/VMG-Emjan)
- Approvers: [VMG-Emjan](https://github.com/VMG-Emjan)

### Privacy policy

This program is a hosted web app, so it necessarily transfers data over the network. Every outbound connection made by the code in this repository:

| Connection | When | Data |
|---|---|---|
| Browser → Google Apps Script (`script.google.com`) via `google.script.run` | Every action in the three pages | Payslip PDFs, employee national ID (TC) number, password and security answer, signed PDF (with the signature image inside it), approvals and reservation text, device info (user agent, screen size, language, time zone, touch points) |
| Apps Script → Google Sheets, Drive, Properties and Cache of the deploying account (`Kod.gs`) | Upload, sending, signing | Employee list, phone numbers, salted password digests, security question and answer, payslip and signed PDFs, transaction records, the HR editor's e-mail on HR actions; session and attempt counters in the script cache |
| Browser → Google Drive (`https://drive.google.com/file/d/<file id>/view`) | Only when a signed-in employee opens their signed payslip | `Kod.gs` (`imzaliLink`) makes that one signed PDF viewable by anyone with the link for 60 minutes, then sets it back to private |
| Browser → `cdnjs.cloudflare.com` | Loading `Bol.html` (pdf.js 3.11.174 + worker, pdf-lib 1.17.1), `Gonder.html` and `Imza.html` (pdf-lib 1.17.1) | Standard HTTP request (IP address, user agent) to download the libraries; no app data |
| Browser → WhatsApp (`https://wa.me/<90 5xx phone>?text=<message>`) | Only when HR clicks a WhatsApp button (payslip link, reminder, account link, password-setup link) | The employee phone number and a message containing their first name, the period and a link `https://script.google.com/macros/s/<deployment>/exec?t=<token>` valid for 24 hours by default, sent by HR's own WhatsApp account |

`Kod.gs` makes no other outbound connections: no `UrlFetchApp`, e-mail, SMS, analytics or trackers. Privacy policies: [Google](https://policies.google.com/privacy), [Cloudflare (cdnjs)](https://www.cloudflare.com/privacypolicy/), [WhatsApp](https://www.whatsapp.com/legal/privacy-policy).

## Documentation

| Page | Contents |
|---|---|
| [Setup (KURULUM.md)](bordro-imza/KURULUM.md) | Sheet, Apps Script, deployment, test period |
| [Tests (`test/`)](test/) | Offline tests of `Kod.gs` with faked Google services |
| [CI workflow](.github/workflows/ci.yml) | `npm ci`, lint, test on Node 20 |
| [Code signing policy](#code-signing-policy) | Signing status, team roles, privacy policy |
| [License](LICENSE) | MIT |
