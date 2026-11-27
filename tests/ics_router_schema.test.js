import test from 'node:test';
import assert from 'node:assert/strict';
import { buildIcs, fold } from '../src/core/ics.js';
import { decideRoute, Route, chunk } from '../src/core/router.js';
import { parseModelJson, normalizeResult, buildPrompt } from '../src/core/schema.js';

test('ics: valid structure, CRLF, escaping, all-day end date, alarm', () => {
  const ics = buildIcs([{ date: '2026-12-31', title: 'Pay; rent, now', description: 'line1\nline2' }, { date: 'bad', title: 'x' }], { now: new Date('2026-11-27T20:00:00Z') });
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'));
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 1);
  assert.match(ics, /DTSTART;VALUE=DATE:20261231/);
  assert.match(ics, /DTEND;VALUE=DATE:20270101/);
  assert.match(ics, /SUMMARY:Pay\\; rent\\, now/);
  assert.match(ics, /DESCRIPTION:line1\\nline2/);
  assert.match(ics, /TRIGGER:-P3D/);
  assert.ok(!/[^\r]\n/.test(ics), 'bare LF found');
});

test('ics: long lines folded at 75 octets, multibyte safe', () => {
  const line = 'SUMMARY:' + 'ąčęėįšųūž'.repeat(20);
  const folded = fold(line);
  for (const l of folded.split('\r\n')) assert.ok(new TextEncoder().encode(l).length <= 75);
  assert.equal(folded.split('\r\n').map((l, i) => (i ? l.slice(1) : l)).join(''), line);
});

test('router: raw text only on device; cloud needs consent; budget respected', () => {
  assert.equal(decideRoute({ chars: 500, onDeviceAvailable: true, onDeviceMaxChars: 9000, cloudConsent: false }).route, Route.ON_DEVICE_RAW);
  assert.equal(decideRoute({ chars: 500, onDeviceAvailable: false, onDeviceMaxChars: 9000, cloudConsent: false }).route, Route.BLOCKED_NEEDS_CONSENT);
  assert.equal(decideRoute({ chars: 500, onDeviceAvailable: false, onDeviceMaxChars: 9000, cloudConsent: true }).route, Route.CLOUD_REDACTED);
  assert.equal(decideRoute({ chars: 12000, onDeviceAvailable: true, onDeviceMaxChars: 9000, cloudConsent: false }).route, Route.BLOCKED_NEEDS_CONSENT);
  assert.equal(decideRoute({ chars: 0, onDeviceAvailable: true, onDeviceMaxChars: 9000, cloudConsent: true }).route, Route.BLOCKED_EMPTY);
});

test('chunk keeps paragraphs and respects max', () => {
  const parts = chunk('a'.repeat(50) + '\n\n' + 'b'.repeat(50) + '\n\n' + 'c'.repeat(130), 60);
  assert.ok(parts.every((p) => p.length <= 60));
  assert.equal(parts.join('').replace(/\n/g, ''), 'a'.repeat(50) + 'b'.repeat(50) + 'c'.repeat(130));
});

test('parseModelJson handles fences and prose; normalizeResult fills defaults', () => {
  assert.deepEqual(parseModelJson('Sure!\n```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(parseModelJson('{"a":{"b":2}} trailing'), { a: { b: 2 } });
  assert.throws(() => parseModelJson('no json here'));
  const n = normalizeResult({ urgency: 'extreme', deadlines: [{ date: '2026-12-01' }, null] });
  assert.equal(n.urgency, 'medium');
  assert.equal(n.deadlines.length, 1);
  assert.deepEqual(n.actions, []);
});

test('prompt carries language, hints and the anti-hallucination rule', () => {
  const p = buildPrompt('LETTER', { targetLang: 'ka', hints: ['2026-12-15'] });
  assert.match(p, /Georgian/);
  assert.match(p, /2026-12-15/);
  assert.match(p, /Never invent dates/);
  assert.match(p, /--- LETTER START ---\nLETTER\n--- LETTER END ---/);
});
