# Setting up your own Firebase project for Plainletter (about 15 minutes)

1. **Chrome:** desktop Chrome 139 or newer. Open `chrome://flags/#prompt-api-for-gemini-nano-multimodal-input`, set it to **Enabled**, and restart Chrome. Then in DevTools run `await LanguageModel.availability()`. If it says `downloadable`, run `await LanguageModel.create()` once and wait for the download to finish.
2. **Firebase project:** go to https://console.firebase.google.com, choose **Create a project** (Google Analytics is not needed), then **AI Services → AI Logic → Get started**. Choose **Gemini Developer API** (no cost) and register a **Web app** when asked. The wizard enforces App Check for AI Logic.
3. **Web config:** go to **Project settings → General → Your apps → Web app → SDK setup and configuration → Config**. Copy the six values into `src/firebase-config.js`, which you create from `src/firebase-config.example.js`. That file is git-ignored.
4. **App Check:**
   - *Local:* set `appCheckDebug: true`, run `npm run serve`, and open http://localhost:5173. DevTools prints `AppCheck debug token: "…"`. In **Security → App Check → Apps**, open your web app's ⋮ menu → **Manage debug tokens → Add**. Never commit the token.
   - *Hosted:* in **Security → App Check → Apps → your web app**, register **reCAPTCHA Enterprise** (create a key in Google Cloud console → Security → reCAPTCHA, domain `<project-id>.web.app`). Alternatively, register **reCAPTCHA v3** (key from https://www.google.com/recaptcha/admin; no billing needed). Put the site key in `recaptchaEnterpriseSiteKey` *or* `recaptchaV3SiteKey`, and set `appCheckDebug: false`.
   - In **App Check → APIs**, confirm that **Firebase AI Logic** says *Enforced*.
5. **Remote Config (optional):** in **Run → Remote Config**, add `ondevice_max_chars` (Number, 9000), `cloud_model` (String, `gemini-3.5-flash-lite`) and `followup_mode` (String, `prefer_on_device`), then **Publish**. Without them the in-code defaults apply.
6. **Deploy (optional):** `npm i -g firebase-tools && firebase login && firebase use --add <project-id> && firebase deploy --only hosting`.
7. **Check:** open the app. The badge should read "Gemini Nano ready" (or "Cloud only" on browsers without Nano). Load a sample and press **Explain**.
