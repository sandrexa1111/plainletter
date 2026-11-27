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
  const reYmd = /\b(\d{4})[./](\d{1,2})[./](\d{1,2})\b/g; // yyyy.mm.dd (used in Lithuania)
  while ((m = reYmd.exec(t))) push(iso(+m[1], +m[2], +m[3]), m.index, m[0]);
  const reDot = /\b(\d{1,2})([./])(\d{1,2})\2(\d{4})\b/g; // dd.mm.yyyy (EU order)
  while ((m = reDot.exec(t))) {
    // EU order first; a slash date that only makes sense as US mm/dd/yyyy (e.g. 12/15/2026) is read that way.
    const eu = iso(+m[4], +m[3], +m[1]);
    push(eu || (m[2] === '/' ? iso(+m[4], +m[1], +m[3]) : null), m.index, m[0]);
  }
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
  const re = /\b(?:within|no later than|per|ne vėliau kaip per)\s+(\d{1,3})\s+(working\s+days|business\s+days|calendar\s+days|days|darbo\s+dien(?:ų|as|os|a)|kalendorinių\s+dien(?:ų|as|os|a)|dien(?:ų|as|os|a))/gi;
  let m;
  while ((m = re.exec(t))) {
    const unit = m[2].toLowerCase();
    out.push({ days: +m[1], working: /working|business|darbo/.test(unit), index: m.index, raw: m[0] });
  }
  return out;
}

// Easter Sunday (Gregorian, anonymous algorithm).
export function easter(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return iso(y, month, day);
}

/** Lithuanian public holidays that fall on weekdays matter for "darbo dienų" (working days). */
export function holidaysLT(y) {
  const fixed = ['01-01', '02-16', '03-11', '05-01', '06-24', '07-06', '08-15', '11-01', '11-02', '12-24', '12-25', '12-26'].map((md) => `${y}-${md}`);
  const e = easter(y);
  return new Set([...fixed, e, addDaysPlain(e, 1)]);
}

function addDaysPlain(isoDate, n) {
  const [y, mo, d] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(y, mo - 1, d + n)).toISOString().slice(0, 10);
}

export function isWorkingDay(isoDate, country = 'LT') {
  const [y, mo, d] = isoDate.split('-').map(Number);
  const wd = new Date(Date.UTC(y, mo - 1, d)).getUTCDay();
  if (wd === 0 || wd === 6) return false;
  return !(country === 'LT' && holidaysLT(y).has(isoDate));
}

/** If a deadline falls on a weekend or public holiday, many legal systems (e.g. LT Civil Code art. 1.121) move it to the next working day. */
export function nextWorkingDay(isoDate, country = 'LT') {
  let d = isoDate;
  while (!isWorkingDay(d, country)) d = addDaysPlain(d, 1);
  return d;
}

export function addDays(isoDate, days, working = false, country = 'LT') {
  if (!working) return addDaysPlain(isoDate, days);
  let d = isoDate;
  let left = days;
  while (left > 0) {
    d = addDaysPlain(d, 1);
    if (isWorkingDay(d, country)) left--;
  }
  return d;
}

/**
 * Candidate deadline dates: every absolute date, plus every relative period
 * applied to the letter date (the first date in the letter unless given).
 */
export function candidateDeadlines(text, letterDate) {
  const abs = findDates(text);
  const base = letterDate || (abs[0] && abs[0].date) || null;
  const rel = base ? findRelative(text).map((r) => {
    const date = addDays(base, r.days, r.working);
    const rolled = nextWorkingDay(date);
    return { date, rolled: rolled !== date ? rolled : null, raw: r.raw, relative: true };
  }) : [];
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
      const rel = c.relative.find((r) => (r.date === date || r.rolled === date) && quote.includes(r.raw.toLowerCase()));
      if (rel) {
        why = `${rel.raw}, counted from the letter date ${c.letterDate}`;
        if (rel.rolled === date) why += ` (${rel.date} is not a working day, so it moves to ${rel.rolled})`;
      }
    }
    const res = { ...it, date, verified: Boolean(why), evidence: why || null };
    if (res.verified && /^\d{4}-\d{2}-\d{2}$/.test(date) && !isWorkingDay(date)) res.note = `${date} is a weekend or public holiday; check whether the office counts it as ${nextWorkingDay(date)}.`;
    return res;
  });
}

export function normalizeDate(s) {
  const d = findDates(String(s));
  return d.length ? d[0].date : String(s);
}
