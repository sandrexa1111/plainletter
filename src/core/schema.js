// One JSON shape for both the on-device and the cloud model.
export const LETTER_SCHEMA = {
  type: 'object',
  properties: {
    language: { type: 'string', description: 'Language the letter is written in' },
    sender: { type: 'string', description: 'Who sent the letter (organisation)' },
    letter_date: { type: 'string', description: 'Date of the letter, YYYY-MM-DD, or empty' },
    summary: { type: 'string', description: 'Plain-language summary in 2-4 short sentences' },
    what_they_want: { type: 'string', description: 'What the reader must do, in one sentence' },
    urgency: { type: 'string', enum: ['low', 'medium', 'high'] },
    deadlines: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          date: { type: 'string', description: 'YYYY-MM-DD' },
          what: { type: 'string' },
          quote: { type: 'string', description: 'Exact words from the letter that state this deadline' },
        },
        required: ['date', 'what', 'quote'],
      },
    },
    actions: { type: 'array', items: { type: 'string' } },
    documents_needed: { type: 'array', items: { type: 'string' } },
    questions_to_ask: { type: 'array', items: { type: 'string' } },
  },
  required: ['language', 'sender', 'summary', 'what_they_want', 'urgency', 'deadlines', 'actions', 'documents_needed', 'questions_to_ask'],
};

export const TARGET_LANGUAGES = {
  en: 'English', lt: 'Lithuanian', ka: 'Georgian', uk: 'Ukrainian', ru: 'Russian', pl: 'Polish', es: 'Spanish', fr: 'French', de: 'German',
};

export function buildPrompt(letterText, { targetLang = 'en', hints = [] } = {}) {
  const lang = TARGET_LANGUAGES[targetLang] || 'English';
  return [
    'You help people understand official letters (immigration, tax, housing, banks, utilities).',
    `Explain the letter below in simple ${lang} that a non-native speaker understands.`,
    'Rules: only use facts stated in the letter. Never invent dates, amounts or requirements.',
    'For every deadline give the exact quote from the letter that states it. If the letter gives a period (for example "within 14 days"), compute the date from the letter date and still quote the sentence.',
    'Placeholders such as [PERSON_1] or [EMAIL_1] stand for redacted personal data: keep them exactly as written.',
    hints.length ? `Dates found in the letter by a parser: ${hints.join(', ')}.` : '',
    'Answer only with JSON that matches the schema.',
    '--- LETTER START ---',
    letterText,
    '--- LETTER END ---',
  ].filter(Boolean).join('\n');
}

/** Tolerant JSON extraction: handles ```json fences and leading prose. */
export function parseModelJson(raw) {
  if (raw && typeof raw === 'object') return raw;
  let s = String(raw ?? '').trim();
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) s = fence[1].trim();
  const start = s.indexOf('{');
  if (start < 0) throw new Error('Model did not return JSON');
  // Find the matching closing brace (string-aware), so trailing prose with braces is ignored.
  let depth = 0; let inStr = false; let esc = false; let end = -1;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) { end = i; break; } }
  }
  if (end < 0) throw new Error('Model returned truncated JSON');
  return JSON.parse(s.slice(start, end + 1));
}

/** Fill defaults so the UI never renders undefined. */
export function normalizeResult(r) {
  r = r && typeof r === 'object' ? r : {};
  const arr = (v) => (Array.isArray(v) ? v.filter((x) => x != null && x !== '') : []);
  return {
    language: r.language || 'unknown',
    sender: r.sender || 'Unknown sender',
    letter_date: r.letter_date || '',
    summary: r.summary || '',
    what_they_want: r.what_they_want || '',
    urgency: ['low', 'medium', 'high'].includes(r.urgency) ? r.urgency : 'medium',
    deadlines: arr(r.deadlines).filter((d) => typeof d === 'object').map((d) => ({ date: String(d.date || ''), what: String(d.what || ''), quote: String(d.quote || '') })),
    actions: arr(r.actions).map(String),
    documents_needed: arr(r.documents_needed).map(String),
    questions_to_ask: arr(r.questions_to_ask).map(String),
  };
}
