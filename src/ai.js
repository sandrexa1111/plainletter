// Engines: a Firebase AI Logic hybrid engine and a clearly-labelled demo engine.
import { LETTER_SCHEMA } from './core/schema.js';
import { Route } from './core/router.js';

const V = '13.4.0';
const CDN = `https://www.gstatic.com/firebasejs/${V}`;

export async function createFirebaseEngine(cfg, { onProgress } = {}) {
  const [{ initializeApp }, ai, appCheck, rc] = await Promise.all([
    import(`${CDN}/firebase-app.js`),
    import(`${CDN}/firebase-ai.js`),
    import(`${CDN}/firebase-app-check.js`),
    import(`${CDN}/firebase-remote-config.js`),
  ]);
  const app = initializeApp(cfg.firebase);

  // App Check is enforced for Firebase AI Logic. Debug tokens are used for local/demo runs.
  if (cfg.appCheckDebug) self.FIREBASE_APPCHECK_DEBUG_TOKEN = cfg.appCheckDebug === true ? true : cfg.appCheckDebug;
  // reCAPTCHA Enterprise is preferred; reCAPTCHA v3 works as a no-billing alternative.
  const provider = cfg.recaptchaEnterpriseSiteKey
    ? new appCheck.ReCaptchaEnterpriseProvider(cfg.recaptchaEnterpriseSiteKey)
    : new appCheck.ReCaptchaV3Provider(cfg.recaptchaV3SiteKey);
  appCheck.initializeAppCheck(app, { provider, isTokenAutoRefreshEnabled: true });

  // Remote Config: tune the on-device budget and the cloud model without a redeploy.
  const remote = rc.getRemoteConfig(app);
  remote.settings.minimumFetchIntervalMillis = 10 * 60 * 1000;
  remote.defaultConfig = { ondevice_max_chars: 9000, cloud_model: 'gemini-3.5-flash-lite', followup_mode: 'prefer_on_device' };
  try { await rc.fetchAndActivate(remote); } catch { /* offline: defaults */ }
  const settings = {
    onDeviceMaxChars: Number(rc.getValue(remote, 'ondevice_max_chars').asNumber()) || 9000,
    cloudModel: rc.getValue(remote, 'cloud_model').asString() || 'gemini-3.5-flash-lite',
    followupMode: rc.getValue(remote, 'followup_mode').asString() || 'prefer_on_device',
  };

  const backend = ai.getAI(app, { backend: new ai.GoogleAIBackend() });
  const cloudParams = {
    model: settings.cloudModel,
    generationConfig: { responseMimeType: 'application/json', responseJsonSchema: LETTER_SCHEMA, temperature: 0.2 },
  };
  // Raw letter text: on-device ONLY, never a silent cloud fallback.
  const deviceOnly = ai.getGenerativeModel(backend, {
    mode: ai.InferenceMode.ONLY_ON_DEVICE,
    onDeviceParams: {
      createOptions: { expectedInputs: [{ type: 'text' }, { type: 'image' }] },
      promptOptions: { responseConstraint: LETTER_SCHEMA },
    },
    inCloudParams: cloudParams,
  });
  // Redacted text: cloud only.
  const cloudOnly = ai.getGenerativeModel(backend, { mode: ai.InferenceMode.ONLY_IN_CLOUD, inCloudParams: cloudParams });
  // Follow-up Q&A on redacted text: true hybrid, on-device when possible, cloud otherwise.
  const followUp = ai.getGenerativeModel(backend, {
    mode: settings.followupMode === 'prefer_in_cloud' ? ai.InferenceMode.PREFER_IN_CLOUD : ai.InferenceMode.PREFER_ON_DEVICE,
    inCloudParams: { model: settings.cloudModel, generationConfig: { temperature: 0.2 } },
  });
  // Plain-text transcription of a photographed letter: on-device only (the photo never leaves).
  const transcriber = ai.getGenerativeModel(backend, {
    mode: ai.InferenceMode.ONLY_ON_DEVICE,
    onDeviceParams: { createOptions: { expectedInputs: [{ type: 'text' }, { type: 'image' }] } },
  });

  let deviceReady = null;
  async function availability() {
    if (!('LanguageModel' in self)) return 'unavailable';
    try { return await self.LanguageModel.availability({ expectedInputs: [{ type: 'text' }, { type: 'image' }] }); } catch { return 'unavailable'; }
  }

  return {
    kind: 'firebase',
    settings,
    availability,
    /** Must be called from a user gesture (Chrome user-activation rule). */
    async warmUp() {
      const a = await availability();
      if (a === 'unavailable') return a;
      deviceReady = deviceReady || Promise.all([
        deviceOnly.initializeDeviceModel((p) => onProgress && onProgress(p)),
        followUp.initializeDeviceModel(),
        transcriber.initializeDeviceModel(),
      ]).catch(() => null);
      return a;
    },
    async onDeviceAvailable() { return (await availability()) === 'available'; },
    async generate(prompt, { route }) {
      const model = route === Route.ON_DEVICE_RAW ? deviceOnly : cloudOnly;
      const res = await model.generateContent(prompt);
      return { text: res.response.text(), inferenceSource: res.response.inferenceSource };
    },
    async followUp(prompt) {
      const res = await followUp.generateContent(prompt);
      return { text: res.response.text(), inferenceSource: res.response.inferenceSource };
    },
    async transcribe(imagePart) {
      const res = await transcriber.generateContent([
        'Transcribe all text in this photo of a letter exactly, keeping line breaks. Output only the text.', imagePart,
      ]);
      return { text: res.response.text(), inferenceSource: res.response.inferenceSource };
    },
  };
}

// Demo engine: deterministic, offline, no AI. Used only when no Firebase config
// is present, so the UI can be explored. It is labelled "DEMO" in the UI.
export function createDemoEngine({ onDevice = true } = {}) {
  return {
    kind: 'demo',
    settings: { onDeviceMaxChars: 9000, cloudModel: 'demo', followupMode: 'demo' },
    async availability() { return onDevice ? 'available' : 'unavailable'; },
    async warmUp() { return onDevice ? 'available' : 'unavailable'; },
    async onDeviceAvailable() { return onDevice; },
    async generate(prompt, { route }) {
      const { demoAnswer } = await import('./demo.js');
      return { text: JSON.stringify(demoAnswer(prompt)), inferenceSource: route === Route.ON_DEVICE_RAW ? 'on_device' : 'in_cloud' };
    },
    async followUp() { return { text: 'Demo mode: connect Firebase to ask follow-up questions.', inferenceSource: 'on_device' }; },
    async transcribe() { throw new Error('Demo mode cannot read photos. Connect Firebase and use Chrome with Gemini Nano.'); },
  };
}
