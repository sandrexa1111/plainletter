import { redact, rehydrate, totalRedactions, unresolvedPlaceholders } from './redact.js';
import { decideRoute, Route } from './router.js';
import { candidateDeadlines, verifyDates } from './deadlines.js';
import { buildPrompt, parseModelJson, normalizeResult, TARGET_LANGUAGES } from './schema.js';

/** Whitespace/case-insensitive "does this quote appear in the letter". */
export function quoteInText(quote, text) {
  const norm = (s) => String(s || '').toLowerCase().replace(/[“”„"«»]/g, '"').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
  const q = norm(quote);
  if (q.length < 6) return false;
  return norm(text).includes(q);
}

/**
 * Analyse one letter.
 * engine: { onDeviceAvailable(): Promise<boolean>, generate(prompt, { route }): Promise<{ text, inferenceSource }> }
 * Returns { status, route, reason, result?, ledgerEntry }
 */
export async function analyzeLetter(letterText, engine, opts = {}) {
  const text = String(letterText ?? '').trim();
  const onDeviceMaxChars = opts.onDeviceMaxChars ?? 9000;
  const onDeviceAvailable = await engine.onDeviceAvailable();
  const decision = decideRoute({
    chars: text.length,
    onDeviceAvailable,
    onDeviceMaxChars,
    cloudConsent: Boolean(opts.cloudConsent),
    forceCloud: Boolean(opts.forceCloud),
  });
  if (decision.route === Route.BLOCKED_EMPTY || decision.route === Route.BLOCKED_NEEDS_CONSENT) {
    return { status: 'blocked', route: decision.route, reason: decision.reason };
  }

  const red = redact(text);
  const sendText = decision.route === Route.ON_DEVICE_RAW ? text : red.text;
  const hints = candidateDeadlines(text).absolute.map((d) => d.date);
  const prompt = buildPrompt(sendText, { targetLang: opts.targetLang || 'en', hints });

  const t0 = Date.now();
  const out = await engine.generate(prompt, { route: decision.route });
  const ms = Date.now() - t0;

  // Privacy invariant: a raw request must never be answered by the cloud.
  if (decision.route === Route.ON_DEVICE_RAW && out.inferenceSource && out.inferenceSource !== 'on_device') {
    throw new Error('Privacy guard: raw letter text was not processed on-device');
  }

  let parsed = normalizeResult(parseModelJson(out.text));
  if (decision.route === Route.CLOUD_REDACTED) parsed = rehydrate(parsed, red.map);

  const letterDate = parsed.letter_date && /^\d{4}-\d{2}-\d{2}$/.test(parsed.letter_date) ? parsed.letter_date : undefined;
  const deadlines = verifyDates(parsed.deadlines, text, letterDate).map((d) => ({ ...d, quoteFound: quoteInText(d.quote, text) }));

  // Omission guard: periods the parser found that the model did not turn into a deadline.
  const cand = candidateDeadlines(text, letterDate);
  const reported = new Set(deadlines.map((d) => d.date));
  const parserOnly = cand.relative
    .filter((r) => !reported.has(r.date) && !(r.rolled && reported.has(r.rolled)))
    .map((r) => ({ date: r.rolled || r.date, raw: r.raw, from: cand.letterDate }));
  const warnings = unresolvedPlaceholders(parsed).map((p) => `The model returned ${p}, which is not one of your redacted items.`);

  const ledgerEntry = {
    at: new Date().toISOString(),
    task: 'explain letter',
    route: decision.route,
    inferenceSource: out.inferenceSource || (decision.route === Route.ON_DEVICE_RAW ? 'on_device' : 'in_cloud'),
    charsSent: sendText.length,
    leftDevice: decision.route === Route.CLOUD_REDACTED,
    redactions: decision.route === Route.CLOUD_REDACTED ? totalRedactions(red.counts) : 0,
    ms,
  };
  return {
    status: 'ok',
    route: decision.route,
    reason: decision.reason,
    redaction: { counts: red.counts, preview: red.text },
    result: { ...parsed, deadlines, parserOnly, warnings },
    ledgerEntry,
  };
}

/** Follow-up questions run on the redacted text with PREFER_ON_DEVICE (true hybrid). */
export function buildFollowUpPrompt(redactedLetter, question, targetLang = 'en') {
  return [
    'Answer the question about the official letter below. Use only facts in the letter; if the letter does not say, answer that it does not say and suggest who to ask.',
    `Answer in ${TARGET_LANGUAGES[targetLang] || 'English'}. Keep placeholders such as [PERSON_1] unchanged. Max 4 sentences.`,
    '--- LETTER ---', redactedLetter, '--- QUESTION ---', question,
  ].join('\n');
}
