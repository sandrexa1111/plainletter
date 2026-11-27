// Decides where a request may run. The rule: raw letter text only ever goes
// to the on-device model. If the cloud is needed (no local model, or the
// letter is longer than the on-device budget), the user must consent and the
// cloud only receives the locally redacted text.

export const Route = Object.freeze({
  ON_DEVICE_RAW: 'on_device_raw',
  CLOUD_REDACTED: 'cloud_redacted',
  BLOCKED_NEEDS_CONSENT: 'blocked_needs_consent',
  BLOCKED_EMPTY: 'blocked_empty',
});

/**
 * @param {{ chars: number, onDeviceAvailable: boolean, onDeviceMaxChars: number,
 *           cloudConsent: boolean, forceCloud?: boolean }} s
 * @returns {{ route: string, reason: string }}
 */
export function decideRoute(s) {
  if (!s.chars || s.chars <= 0) return { route: Route.BLOCKED_EMPTY, reason: 'Paste or open a letter first.' };
  const fits = s.chars <= s.onDeviceMaxChars;
  if (s.onDeviceAvailable && fits && !s.forceCloud) {
    return { route: Route.ON_DEVICE_RAW, reason: 'Gemini Nano is available in this browser, so the full letter stays on your device.' };
  }
  const why = !s.onDeviceAvailable
    ? 'No on-device model is available in this browser.'
    : s.forceCloud
      ? 'You asked for the cloud model.'
      : `This letter (${s.chars.toLocaleString('en')} characters) is longer than the on-device budget (${s.onDeviceMaxChars.toLocaleString('en')}).`;
  if (!s.cloudConsent) {
    return { route: Route.BLOCKED_NEEDS_CONSENT, reason: `${why} Allow the cloud model to continue: only the redacted text will be sent.` };
  }
  return { route: Route.CLOUD_REDACTED, reason: `${why} Sending the redacted text to the cloud model.` };
}

/** Split a long letter into chunks on paragraph boundaries (for on-device map-reduce). */
export function chunk(text, max) {
  const paras = String(text).split(/\n\s*\n/);
  const out = [];
  let cur = '';
  for (const p of paras) {
    if ((cur + '\n\n' + p).length > max && cur) { out.push(cur); cur = p; } else { cur = cur ? cur + '\n\n' + p : p; }
    while (cur.length > max) { out.push(cur.slice(0, max)); cur = cur.slice(max); }
  }
  if (cur) out.push(cur);
  return out;
}
