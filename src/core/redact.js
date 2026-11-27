// Local, deterministic PII redaction. Runs in the browser before any text
// may leave the device. Every match is replaced with a stable placeholder
// such as [EMAIL_1]; the mapping never leaves the device and is used to
// put the original values back into the cloud model's answer.

const RULES = [
  // Order matters: longer / more specific patterns first.
  { type: 'IBAN', re: /\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{4}){2,7}(?:[ ]?[A-Z0-9]{1,4})?\b/g },
  { type: 'EMAIL', re: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g },
  { type: 'CARD', re: /\b(?:\d[ -]?){13,19}\b/g, validate: luhn },
  // Lithuanian personal code (asmens kodas): 11 digits, first digit 1-6.
  { type: 'PERSONAL_CODE', re: /\b[1-6]\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{4}\b/g },
  // Georgian personal number (პირადი ნომერი, 11 digits) and other national IDs after a keyword.
  { type: 'PERSONAL_CODE', re: /(?:personal (?:no\.?|number|code)|ID (?:no\.?|number)|asmens kodas|a\.k\.|პირადი ნომერი|პ\/ნ)\s*[:#]?\s*(\d{9,11})\b/gi, group: 1 },
  // Phone numbers: international (+370 ..., +995 ...) or 00-prefixed.
  { type: 'PHONE', re: /(?:\+|\b00)\d{1,3}[ ()-]*\d{1,4}(?:[ ()-]*\d{2,4}){2,4}\b/g },
  // Local Lithuanian mobile (8 612 34567) and Georgian mobile (5XX XX XX XX).
  { type: 'PHONE', re: /\b8[ -]?6\d{2}[ -]?\d{2}[ -]?\d{3}\b/g },
  { type: 'PHONE', re: /\b5\d{2}[ -]\d{2}[ -]\d{2}[ -]\d{2}\b/g },
  // Passport / ID document numbers following a keyword.
  { type: 'DOC_NUMBER', re: /\b(?:passport|pasas|paso|ID card|asmens tapatybės kortelė|document|dokumento)\s*(?:no\.?|nr\.?|number|numeris)?\s*[:#]?\s*([A-Z0-9]{6,12})\b/gi, group: 1 },
  // Case / reference numbers after a keyword.
  { type: 'CASE_NUMBER', re: /\b(?:case|ref(?:erence)?|bylos|prašymo|sprendimo|nr\.|no\.)\s*(?:no\.?|nr\.?)?\s*[:#]?\s*([A-Z]{0,4}[-/]?\d[\d/-]{4,}[A-Z0-9]*)\b/gi, group: 1 },
  // Names after salutations / honorifics (best effort, Latin script).
  { type: 'PERSON', re: /\b(?:Dear|Gerb\.|Gerbiamas|Gerbiamoji|Gerbiamasis|Mr\.?|Mrs\.?|Ms\.?|Dr\.?|Ponas|Ponia|Taxpayer:|Mokesčių mokėtojas:)[ \t]+(?:(?:Mr|Mrs|Ms|Dr|p)\.?[ \t]+)?((?!(?:Mr|Mrs|Ms|Dr)\b)[A-ZĄČĘĖĮŠŲŪŽ][a-ząčęėįšųūž'-]+(?:[ \t]+[A-ZĄČĘĖĮŠŲŪŽ][a-ząčęėįšųūž'-]+){0,2})/g, group: 1 },
  // Street addresses: "<Name> g. 12-34" (Lithuanian) or "12 Something Street".
  { type: 'ADDRESS', re: /(?<!\p{L})[A-ZĄČĘĖĮŠŲŪŽ][a-ząčęėįšųūž]+(?:[ \t][A-ZĄČĘĖĮŠŲŪŽ][a-ząčęėįšųūž]+)?[ \t](?:g\.|pr\.|al\.|skg\.)[ \t]?\d+[A-Za-z]?(?:-\d+)?\b/gu },
  { type: 'ADDRESS', re: /\b\d{1,5}\s+(?:[A-Z][a-z]+\s){1,3}(?:Street|St\.|Road|Rd\.|Avenue|Ave\.|Lane|Boulevard|Blvd\.)/g },
  { type: 'DATE_OF_BIRTH', re: /\b(?:born|date of birth|DOB|gimimo data|gim\.)\s*[:]?\s*(\d{4}-\d{2}-\d{2}|\d{1,2}[./]\d{1,2}[./]\d{4})/gi, group: 1 },
];

function luhn(s) {
  const digits = s.replace(/\D/g, '');
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  let alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = digits.charCodeAt(i) - 48;
    if (alt) { n *= 2; if (n > 9) n -= 9; }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
}

/**
 * @param {string} text
 * @param {{ types?: string[] }} [opts] restrict to some types
 * @returns {{ text: string, map: Record<string,string>, counts: Record<string,number> }}
 */
export function redact(text, opts = {}) {
  const allowed = opts.types ? new Set(opts.types) : null;
  const valueToKey = new Map();
  const map = {};
  const counts = {};
  let out = String(text ?? '');
  for (const rule of RULES) {
    if (allowed && !allowed.has(rule.type)) continue;
    out = out.replace(rule.re, (...args) => {
      const whole = args[0];
      const value = rule.group ? args[rule.group] : whole;
      if (!value) return whole;
      if (/^\[[A-Z_]+_\d+\]$/.test(value)) return whole; // already a placeholder
      if (rule.validate && !rule.validate(value)) return whole;
      let key = valueToKey.get(value);
      if (!key) {
        counts[rule.type] = (counts[rule.type] || 0) + 1;
        key = `[${rule.type}_${counts[rule.type]}]`;
        valueToKey.set(value, key);
        map[key] = value;
      }
      return rule.group ? whole.replace(value, key) : key;
    });
  }
  return { text: out, map, counts };
}

/** Put original values back into a string or any JSON-like value. */
// Models sometimes mangle placeholders: "[EMAIL 1]", "[ EMAIL_1 ]", "[email_1]".
const PLACEHOLDER_LOOSE = /\[\s*([A-Za-z]+(?:_[A-Za-z]+)*)[ _](\d+)\s*\]/g;

export function rehydrate(value, map) {
  if (value == null) return value;
  if (typeof value === 'string') {
    return value.replace(PLACEHOLDER_LOOSE, (k, type, n) => {
      const key = `[${type.toUpperCase()}_${n}]`;
      return key in map ? map[key] : k;
    });
  }
  if (Array.isArray(value)) return value.map((v) => rehydrate(v, map));
  if (typeof value === 'object') {
    const o = {};
    for (const [k, v] of Object.entries(value)) o[k] = rehydrate(v, map);
    return o;
  }
  return value;
}

export function totalRedactions(counts) {
  return Object.values(counts || {}).reduce((a, b) => a + b, 0);
}

/** Placeholders left in a value after rehydration (the model invented or mangled them). */
export function unresolvedPlaceholders(value) {
  const s = JSON.stringify(value ?? '');
  return [...new Set(s.match(/\[[A-Z]+(?:_[A-Z]+)*_\d+\]/g) || [])];
}

/** Preview spans for the UI: what will be hidden before anything leaves the device. */
export function redactionPreview(map) {
  return Object.entries(map || {}).map(([key, value]) => ({ key, type: key.slice(1, key.lastIndexOf('_')), length: value.length }));
}
