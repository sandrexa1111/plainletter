// Heuristic stand-in for the model in DEMO mode (no network, no AI).
import { findDates, findRelative, addDays } from './core/deadlines.js';

export function demoAnswer(prompt) {
  const m = prompt.match(/--- LETTER START ---\n([\s\S]*)\n--- LETTER END ---/);
  const letter = m ? m[1] : prompt;
  const lines = letter.split('\n').map((l) => l.trim()).filter(Boolean);
  const dates = findDates(letter);
  const letterDate = dates[0]?.date || '';
  const sentences = letter.replace(/\s+/g, ' ').split(/(?<=[.!?])\s+/);
  const deadlines = [];
  for (const s of sentences) {
    const rel = findRelative(s)[0];
    const abs = findDates(s).find((d) => d.date !== letterDate);
    if (abs && /until|by|before|iki|ne vėliau|deadline|due|pateikti|submit|pay/i.test(s)) deadlines.push({ date: abs.date, what: s.slice(0, 120), quote: s });
    else if (rel && letterDate) deadlines.push({ date: addDays(letterDate, rel.days, rel.working), what: s.slice(0, 120), quote: s });
  }
  const lt = /[ąčęėįšųūž]/i.test(letter);
  return {
    language: lt ? 'Lithuanian' : 'English',
    sender: lines[0] || 'Unknown',
    letter_date: letterDate,
    summary: `DEMO MODE (no AI): this letter has ${sentences.length} sentences and mentions ${dates.length} date(s). Connect Firebase to get a real plain-language explanation.`,
    what_they_want: deadlines[0] ? `Act before ${deadlines[0].date}.` : 'Read the letter carefully.',
    urgency: deadlines.length ? 'high' : 'low',
    deadlines,
    actions: deadlines.map((d) => `Before ${d.date}: ${d.what}`),
    documents_needed: [],
    questions_to_ask: [],
  };
}
