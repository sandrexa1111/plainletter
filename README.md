# Plainletter — understand official letters, privately

**#BuildHybridAI entry · Web (Chrome) · Firebase AI Logic hybrid inference**

People who live in a country whose language they are still learning get letters they cannot afford to misread: the migration office asking for missing documents, a tax notice, a landlord's deposit letter. Pasting those letters into a cloud chatbot means handing over a name, personal code, address, case number and bank account. Plainletter explains the letter in your language **without the full letter ever leaving your device**.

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
Small models can invent dates. Every deadline must come with the exact sentence from the letter. A deterministic parser (ISO, `15.12.2026`, `December 15, 2026`, Lithuanian `2027 m. sausio 15 d.`, and periods such as "within 14 days" / "per 10 darbo dienų") checks each date: **✔ verified** only if the date appears in the letter, or if the model's own quote contains the period that produces it. Anything else is shown as **⚠ check**. Verified deadlines export to a calendar file (`.ics`) with a 3-day reminder.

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
5. `npm test` runs 24 unit tests (redaction, date parsing and verification, routing, privacy guard, re-hydration, calendar export). No dependencies needed.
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
samples/                       three fictional letters (LT migration, EN deposit, EN tax)
tests/                         node:test suites
```

## Limits (honest)
- Redaction is pattern-based (emails, phones, IBANs, card numbers, Lithuanian personal codes, document and case numbers, names after salutations, street addresses). It previews exactly what is sent so the user can decide; it is not a guarantee.
- Relative deadlines are counted from the letter date; if a letter counts from the day you *received* it, the real deadline may be later. Plainletter says which date it counted from.
- Plainletter explains letters; it is not legal advice.

Sample letters are fictional. License: Apache-2.0.
