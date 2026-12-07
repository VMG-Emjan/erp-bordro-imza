<div align="center">

<img src="docs/assets/logo.svg" alt="Bordro İmza logo" width="120">

# Bordro İmza

**Employees review and sign their payslip on their phone, with a record of every step.**

An e-payslip (e-bordro) approval and signature flow that runs on Google Sheets + Apps Script:<br />
split the bulk PDF, send a one-day link on WhatsApp, sign with a finger, keep a SHA-256 record.

[![Google Apps Script](https://img.shields.io/badge/Google-Apps%20Script-4285f4?style=flat-square&logo=google&logoColor=white)](bordro-imza/KURULUM.md)
[![HTML](https://img.shields.io/badge/UI-3%20HTML%20pages-e34f26?style=flat-square&logo=html5&logoColor=white)](bordro-imza/)
[![Portfolio copy](https://img.shields.io/badge/Kod.gs-not%20included-f4c430?style=flat-square)](#known-limitations)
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
- Sends the employee a single-use link, valid for 1 day, via WhatsApp (`Gonder.html`).
- The employee logs in on their phone with their TC number and a 6-digit password they set themselves, accepts the KVKK (Turkish personal data protection law) privacy notice and the electronic approval undertaking, reviews the payslip and signs it with a finger (`Imza.html`).
- A transaction record with a SHA-256 digest is generated for every operation (example: `Ornek_Islem_Kaydi_TEST.html`, entirely made-up data).

| File | Role |
|---|---|
| `bordro-imza/Bol.html` | Bulk PDF → one PDF per person, in the browser (pdf.js + pdf-lib) |
| `bordro-imza/Gonder.html` | Sending panel: to send, pending, signed, objected; account links |
| `bordro-imza/Imza.html` | Employee page: login, privacy notice, payslip, signature, objection |
| `Kod.gs` (not included) | Spreadsheet, Drive folders, passwords, signature records |

## Get started

Setup steps: [bordro-imza/KURULUM.md](bordro-imza/KURULUM.md)

In short: create a Google Sheet, open **Extensions → Apps Script**, paste your own `Kod.gs` and the three HTML files
(`Bol`, `Gonder`, `Imza`), run `kurulum`, and deploy the web app. Test only with a made-up payslip.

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
2. `Gonder.html` asks `Kod.gs` for a new single-use link (1 day) and opens WhatsApp with a ready message; HR presses send.
3. `Imza.html` checks the token, the TC number and the 6-digit password, forces the texts and payslip to be scrolled, and captures the signature.
4. `Kod.gs` writes the signature record with a SHA-256 digest.

## Quality

- No automated tests in this portfolio copy.
- The screenshots are the real HTML files with only `google.script` stubbed.

## Known limitations

> Note: This repository is for portfolio purposes. The server-side `Kod.gs` is not included; all names and values in the content are examples.

- The example record `Ornek_Islem_Kaydi_TEST.html` mentioned above is not in the repository.
- Without `Kod.gs` the pages cannot run end to end.

## Code signing policy

Free code signing provided by [SignPath.io](https://signpath.io), certificate by [SignPath Foundation](https://signpath.org) (application pending — current releases are unsigned).

Note: Bordro İmza is a Google Apps Script web app (HTML pages served by Google). It ships no installable binary, so there is currently nothing to sign. The server-side `Kod.gs` is not included in this repository.

- Committers and reviewers: [VMG-Emjan](https://github.com/VMG-Emjan)
- Approvers: [VMG-Emjan](https://github.com/VMG-Emjan)

### Privacy policy

This program is a hosted web app, so it necessarily transfers data over the network. Every outbound connection made by the code in this repository:

| Connection | When | Data |
|---|---|---|
| Browser → Google Apps Script (`script.google.com`) via `google.script.run` | Every action in the three pages | Payslip PDFs, employee national ID (TC) number, password and security answer, signature image, approval timestamps |
| Apps Script → Google Sheets and Google Drive of the deploying account | Upload, sending, signing | Employee list, phone numbers, payslip and signed PDFs, transaction records (handled by `Kod.gs`, not included here) |
| Browser → `cdnjs.cloudflare.com` | Loading `Bol.html` and `Imza.html` | Standard HTTP request (IP address, user agent) to download pdf.js 3.11.174 and pdf-lib 1.17.1; no app data |
| Browser → WhatsApp (`wa.me` / WhatsApp app) | Only when HR clicks "send via WhatsApp" | The employee phone number and a one-day signing link, sent by HR's own WhatsApp account |

No analytics, trackers, e-mail or SMS providers are used by these pages. Privacy policies: [Google](https://policies.google.com/privacy), [Cloudflare (cdnjs)](https://www.cloudflare.com/privacypolicy/), [WhatsApp](https://www.whatsapp.com/legal/privacy-policy).

## Documentation

| Page | Contents |
|---|---|
| [Setup (KURULUM.md)](bordro-imza/KURULUM.md) | Sheet, Apps Script, deployment, test period |
| [Code signing policy](#code-signing-policy) | Signing status, team roles, privacy policy |
| [License](LICENSE) | MIT |
