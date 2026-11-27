# Plainletter — understand official letters, privately

**#BuildHybridAI entry · Web (Chrome) · Firebase AI Logic hybrid inference**

People who live in a country whose language they are still learning get letters they cannot afford to misread: the migration office asking for missing documents, a tax notice, a landlord's deposit letter. Pasting those letters into a cloud chatbot means handing over a name, personal code, address, case number and bank account. Plainletter explains the letter in your language **without the full letter ever leaving your device**.

## Architecture

```mermaid
flowchart TD
  A[Letter: paste, sample, or photo JPEG/PNG] --> B{Router<br/>src/core/router.js}
  P[Photo] -->|ONLY_ON_DEVICE transcription| A
  B -->|Nano available and letter fits the budget| C[Gemini Nano in Chrome<br/>ONLY_ON_DEVICE + JSON schema]
  B -->|no Nano or letter too long| D[Local redaction<br/>src/core/redact.js]
  D --> E[User previews the exact redacted text and consents]
  E -->|ONLY_IN_CLOUD| F[Gemini via Firebase AI Logic<br/>responseJsonSchema]
  C --> G{Privacy guard<br/>inferenceSource must be on_device}
  F --> H[Local re-hydration of placeholders]
  G --> I[Deadline verifier<br/>src/core/deadlines.js]
  H --> I
  I --> J[Result: summary, actions, verified deadlines,<br/>parser-only periods, warnings]
  J --> K[.ics export with 3-day alarm]
  J --> L[Follow-up Q&A on redacted text<br/>PREFER_ON_DEVICE]
  RC[Remote Config: on-device budget, cloud model, follow-up mode] -.-> B
  AC[App Check: reCAPTCHA Enterprise / v3, debug token locally] -.-> F
```

```
            raw text never crosses this line ─────────────┐
 browser (Chrome)                                         │  Google cloud
 ┌──────────────────────────────────────────────┐         │
 │ router ─▶ Gemini Nano (ONLY_ON_DEVICE)       │         │
 │   └────▶ redact ─▶ preview ─▶ consent ───────┼── redacted text only ─▶ Gemini (ONLY_IN_CLOUD)
 │ verify dates ◀─ rehydrate ◀──────────────────┼── JSON with [PLACEHOLDERS] ◀┘
 └──────────────────────────────────────────────┘
```

## What the tests prove (`npm test`, 52 tests, no dependencies)
- **Privacy guard:** a raw request answered `in_cloud` is rejected; the cloud prompt never contains the sample letters' names, emails, phones, IBANs, personal codes, passport or addresses (dataset test over all 7 samples in `samples/manifest.json`).
- **Re-hydration** restores every letter exactly, tolerates mangled placeholders (`[EMAIL 1]`, `[ person_1 ]`) and flags placeholders the model invented.
- **Deadlines:** ISO, `15.12.2026`, `2026.12.15`, US-only `12/15/2026`, English and Lithuanian month names, leap years; "within 14 days", "per 10 darbo dienų", "per 5 darbo dienas"; **working days skip weekends and Lithuanian public holidays (incl. Easter Monday, 24–26 Dec)**; a deadline falling on a non-working day is accepted when rolled to the next working day (LT Civil Code art. 1.121) and annotated.
- **Omission guard:** a period in the letter that the model did not turn into a deadline is listed as "⚠ the letter says … which the model did not list".
- **Model output:** fenced JSON, prose with braces after the object, braces inside strings, truncated JSON (fails loudly), garbage shapes normalised.
- **Calendar:** RFC 5545 escaping, UTF-8-safe 75-octet folding, 31 Dec rolls into the next year.
- **Follow-up questions** are redacted together with the letter, so personal data typed into a question is also never sent.
- `npm run e2e` (headless Chrome, DEMO mode): Lithuanian working-day deadline, follow-up answer labelled with where it ran, long-letter consent flow with redacted preview, privacy ledger, Georgian sample.

## Screenshots (DEMO mode, no AI — real UI renders)

| Consent + redaction preview | Result (cloud route, redacted) | Phone |
|---|---|---|
| ![](docs/screenshots/desktop-cloud-redacted-deposit-consent.png) | ![](docs/screenshots/desktop-cloud-redacted-deposit.png) | ![](docs/screenshots/phone-tax.png) |

## How the hybrid design works

| Situation | Model | What leaves the device |
|---|---|---|
| Chrome has Gemini Nano and the letter fits the on-device budget | `ONLY_ON_DEVICE` (raw letter) | **Nothing** |
| No on-device model, or the letter is longer than the budget | `ONLY_IN_CLOUD`, **after** local redaction and explicit consent | Only the redacted text the user previewed |
| Follow-up questions ("Can I submit the documents in English?") | `PREFER_ON_DEVICE` on the redacted letter | Redacted text, only if the cloud is used |
| Photo of a paper letter (JPEG/PNG) | `ONLY_ON_DEVICE` multimodal transcription | **Nothing** — photos are never uploaded |

Why not one `PREFER_ON_DEVICE` model for everything? Because a silent fallback would send the raw letter to the cloud when the local model is unavailable or still downloading. Plainletter chooses the route itself, uses `ONLY_ON_DEVICE` for raw content, and checks `response.inferenceSource` after every call: if a raw request was ever answered in the cloud, the result is rejected (the *privacy guard*, covered by tests).

Cloud answers come back with placeholders such as `[PERSON_1]` and `[IBAN_1]`; Plainletter puts the real values back **locally**, so the user sees a complete answer that the cloud never saw.

### Deadlines you can trust
Small models can invent dates. Every deadline must come with the exact sentence from the letter. A deterministic parser (ISO, `15.12.2026`, `2026.12.15`, `December 15, 2026`, Lithuanian `2027 m. sausio 15 d.`, and periods such as "within 14 days" / "per 10 darbo dienų") checks each date: **✔ verified** only if the date appears in the letter, or if the model's own quote contains the period that produces it. Anything else is shown as **⚠ check**. Verified deadlines export to a calendar file (`.ics`) with a 3-day reminder.

### Privacy ledger
Every AI request in the session is listed: on-device or cloud, characters sent, items redacted, latency. Nothing is stored on a server; there is no account and no database.

## Firebase products used
- **Firebase AI Logic** (`firebase/ai` 13.4.0): hybrid inference with `InferenceMode.ONLY_ON_DEVICE`, `ONLY_IN_CLOUD` and `PREFER_ON_DEVICE`, `initializeDeviceModel()` with download progress, on-device `responseConstraint` and cloud `responseJsonSchema` for the same JSON schema, multimodal on-device input, `inferenceSource`.
- **App Check** (reCAPTCHA Enterprise; debug token for local demos) — required by AI Logic.
- **Remote Config**: `ondevice_max_chars` (default 9000, within Gemini Nano's 9,216-token window), `cloud_model` (default `gemini-3.5-flash-lite`), `followup_mode` — tune routing without redeploying.
- **Firebase Hosting** (`firebase.json`, with a strict Content-Security-Policy).

## Run it
1. Create a Firebase project → AI Services → AI Logic → Get started (Gemini Developer API). Register a Web app. Enable App Check with reCAPTCHA Enterprise.
2. Copy `src/firebase-config.example.js` to `src/firebase-config.js` and fill in the web config and site key. For local runs set `appCheckDebug: true` and register the printed debug token in the console (never commit it).
3. Chrome 139+ desktop: enable `chrome://flags/#prompt-api-for-gemini-nano-multimodal-input`, restart.
4. `npm run serve` → open http://localhost:5173. Without a config, the app runs in a clearly labelled **DEMO mode (no AI)** so the interface can be explored.
5. `npm test` runs 52 unit tests (see above). No dependencies needed. `npm run e2e` runs the browser smoke test (needs `puppeteer-core` and Chrome).
6. Deploy: `firebase deploy --only hosting`.

## Project layout
```
index.html, styles.css         UI (no build step; Firebase SDK from gstatic)
src/app.js                     UI logic
src/ai.js                      Firebase AI Logic engine (+ labelled demo engine)
src/core/redact.js             on-device PII redaction + re-hydration
src/core/deadlines.js          date parsing, relative periods, verification
src/core/router.js             privacy routing rules
src/core/pipeline.js           analyse → verify → ledger, privacy guard
src/core/schema.js             shared JSON schema, prompt, tolerant parsing
src/core/ics.js                RFC 5545 calendar export
samples/                       7 fictional letters (LT, EN, Georgian; one >9k chars) + manifest.json of expected PII/dates
tests/                         node:test suites
```

## Limits (honest)
- Redaction is pattern-based (emails, phones incl. local LT/GE mobiles, IBANs, Luhn-valid card numbers, Lithuanian personal codes, Georgian personal numbers after a keyword, document and case numbers, names after salutations in Latin script, street addresses). Names written in Georgian or Cyrillic script are not detected yet; the preview shows exactly what would be sent. It previews exactly what is sent so the user can decide; it is not a guarantee.
- Relative deadlines are counted from the letter date; if a letter counts from the day you *received* it, the real deadline may be later. Plainletter says which date it counted from.
- Plainletter explains letters; it is not legal advice.

Sample letters are fictional. License: Apache-2.0.

## Built during #BuildHybridAI
Everything in this repository was written during the submission period (Nov 2026), with the help of an AI coding assistant. No pre-existing code from other projects is included. Third-party code: the Firebase JS SDK, loaded from the official gstatic CDN at runtime.
