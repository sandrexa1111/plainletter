import test from 'node:test';
import assert from 'node:assert/strict';
import { findDates, findRelative, addDays, candidateDeadlines, verifyDates, normalizeDate } from '../src/core/deadlines.js';

test('finds ISO, EU dotted, English and Lithuanian dates', () => {
  const t = 'A 2026-12-15. B 15.12.2026. C December 12, 2026. D 31 December 2026. E 2027 m. sausio 15 d.';
  assert.deepEqual(findDates(t).map((d) => d.date), ['2026-12-15', '2026-12-15', '2026-12-12', '2026-12-31', '2027-01-15']);
});

test('rejects impossible dates', () => {
  assert.deepEqual(findDates('31.02.2026 and 2026-13-01'), []);
});

test('relative periods in English and Lithuanian', () => {
  const r = findRelative('within 14 days ... per 10 darbo dienų ... within 10 working days');
  assert.deepEqual(r.map((x) => [x.days, x.working]), [[14, false], [10, true], [10, true]]);
});

test('addDays calendar and working days', () => {
  assert.equal(addDays('2026-11-20', 14), '2026-12-04');
  assert.equal(addDays('2026-11-27', 1, true), '2026-11-30'); // Friday + 1 working day = Monday
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
});

test('candidate deadlines use the letter date for relative periods', () => {
  const c = candidateDeadlines('Vilnius, 2026 m. lapkričio 20 d. Pateikti per 14 dienų.');
  assert.equal(c.letterDate, '2026-11-20');
  assert.equal(c.relative[0].date, '2026-12-04');
});

test('verifyDates flags a hallucinated deadline and accepts real ones', () => {
  const text = 'Date: 2026-11-18. Pay by 2026-12-15. Submit an explanation within 20 days.';
  const v = verifyDates([{ date: '2026-12-15' }, { date: '2026-12-08', quote: 'Submit an explanation within 20 days.' }, { date: '2026-12-01' }, { date: '2026-12-08', quote: 'unrelated sentence' }], text);
  assert.deepEqual(v.map((x) => x.verified), [true, true, false, false]);
  assert.match(v[1].evidence, /within 20 days/);
});

test('normalizeDate accepts model formats', () => {
  assert.equal(normalizeDate('15.12.2026'), '2026-12-15');
  assert.equal(normalizeDate('December 15, 2026'), '2026-12-15');
});
