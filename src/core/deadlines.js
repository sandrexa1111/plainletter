// Deterministic date and deadline extraction. Used to (1) give the model
// hints and (2) verify every date the model reports against the letter text,
// so a hallucinated deadline is flagged instead of trusted.

const EN_MONTHS = ['january','february','march','april','may','june','july','august','september','october','november','december'];
const EN_SHORT = EN_MONTHS.map((m) => m.slice(0, 3));
// Lithuanian month names in the genitive (used in dates: "gruodžio 15 d.").
const LT_MONTHS = ['sausio','vasario','kovo','balandžio','gegužės','birželio','liepos','rugpjūčio','rugsėjo','spalio','lapkričio','gruodžio'];

function iso(y, m, d) {
  if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 1900 && y <= 2100)) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) return null; // e.g. 31 February
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/**
 * Find absolute dates in text.
 * @returns {{ date: string, index: number, raw: string }[]} sorted by index
 */
export function findDates(text) {
  const t = String(text ?? '');
  const out = [];
  const push = (date, index, raw) => { if (date) out.push({ date, index, raw }); };
  let m;
  const reIso = /\b(\d{4})-(\d{2})-(\d{2})\b/g;
  while ((m = reIso.exec(t))) push(iso(+m[1], +m[2], +m[3]), m.index, m[0]);
  const reDot = /\b(\d{1,2})[./](\d{1,2})[./](\d{4})\b/g; // dd.mm.yyyy (EU order)
  while ((m = reDot.exec(t))) push(iso(+m[3], +m[2], +m[1]), m.index, m[0]);
  const reLtFull = new RegExp(`\\b(\\d{4})\\s*m\\.\\s*(${LT_MONTHS.join('|')})\\s+(\\d{1,2})\\s*d\\.?`, 'gi');
  while ((m = reLtFull.exec(t))) push(iso(+m[1], LT_MONTHS.indexOf(m[2].toLowerCase()) + 1, +m[3]), m.index, m[0]);
  const months = `(${EN_MONTHS.join('|')}|${EN_SHORT.join('|')})\\.?`;
  const reMdy = new RegExp(`\\b${months}\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`, 'gi');
  while ((m = reMdy.exec(t))) push(iso(+m[3], monthIndex(m[1]), +m[2]), m.index, m[0]);
  const reDmy = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${months}\\s+(\\d{4})\\b`, 'gi');
  while ((m = reDmy.exec(t))) push(iso(+m[3], monthIndex(m[2]), +m[1]), m.index, m[0]);
  out.sort((a, b) => a.index - b.index);
  // De-duplicate overlapping matches at the same position.
  return out.filter((d, i) => i === 0 || d.index !== out[i - 1].index);
}

function monthIndex(name) {
  const n = name.toLowerCase().replace('.', '');
  const i = EN_MONTHS.indexOf(n);
  return i >= 0 ? i + 1 : EN_SHORT.indexOf(n.slice(0, 3)) + 1;
}

/** Relative deadlines such as "within 14 days" / "per 30 dienų" / "per 10 darbo dienų". */
export function findRelative(text) {
  const t = String(text ?? '');
  const out = [];
  const re = /\b(?:within|no later than|per|ne vėliau kaip per)\s+(\d{1,3})\s+(working\s+days|business\s+days|calendar\s+days|days|darbo\s+dien[ųos]+|kalendorinių\s+dien[ųos]+|dien[ųos]+)/gi;
  let m;
  while ((m = re.exec(t))) {
    const unit = m[2].toLowerCase();
    out.push({ days: +m[1], working: /working|business|darbo/.test(unit), index: m.index, raw: m[0] });
  }
  return out;
}

export function addDays(isoDate, days, working = false) {
  const [y, mo, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (!working) {
    dt.setUTCDate(dt.getUTCDate() + days);
  } else {
    let left = days;
    while (left > 0) {
      dt.setUTCDate(dt.getUTCDate() + 1);
      const wd = dt.getUTCDay();
      if (wd !== 0 && wd !== 6) left--;
    }
  }
  return dt.toISOString().slice(0, 10);
}

/**
 * Candidate deadline dates: every absolute date, plus every relative period
 * applied to the letter date (the first date in the letter unless given).
 */
export function candidateDeadlines(text, letterDate) {
  const abs = findDates(text);
  const base = letterDate || (abs[0] && abs[0].date) || null;
  const rel = base ? findRelative(text).map((r) => ({ date: addDays(base, r.days, r.working), raw: r.raw, relative: true })) : [];
  return { letterDate: base, absolute: abs, relative: rel };
}

/**
 * Verify model-reported dates. A date is "verified" if it appears in the
 * text or equals a relative period applied to the letter date.
 * @param {{date:string}[]} items
 */
export function verifyDates(items, text, letterDate) {
  const c = candidateDeadlines(text, letterDate);
  const absolute = new Map();
  for (const a of c.absolute) if (!absolute.has(a.date)) absolute.set(a.date, `appears in letter as “${a.raw}”`);
  return (items || []).map((it) => {
    const date = it && it.date ? normalizeDate(it.date) : it?.date;
    const quote = String(it?.quote || '').toLowerCase();
    let why = absolute.get(date);
    if (!why) {
      // A computed date only counts if the model's own quote contains the period that produces it.
      const rel = c.relative.find((r) => r.date === date && quote.includes(r.raw.toLowerCase()));
      if (rel) why = `${rel.raw}, counted from the letter date ${c.letterDate}`;
    }
    return { ...it, date, verified: Boolean(why), evidence: why || null };
  });
}

export function normalizeDate(s) {
  const d = findDates(String(s));
  return d.length ? d[0].date : String(s);
}
