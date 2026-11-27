import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { redact, rehydrate, totalRedactions } from '../src/core/redact.js';

test('redacts emails, phones, Lithuanian personal codes and IBANs', () => {
  const t = 'Mail nino.beridze@example.com or call +370 612 34567. Code 48801151234. IBAN LT12 1000 0111 0100 1000.';
  const r = redact(t);
  assert.ok(!r.text.includes('nino.beridze@example.com'));
  assert.ok(!r.text.includes('612 34567'));
  assert.ok(!r.text.includes('48801151234'));
  assert.ok(!r.text.includes('LT12 1000'));
  assert.match(r.text, /\[EMAIL_1\]/);
  assert.match(r.text, /\[PERSONAL_CODE_1\]/);
  assert.match(r.text, /\[IBAN_1\]/);
  assert.match(r.text, /\[PHONE_1\]/);
});

test('same value gets the same placeholder; rehydrate restores everything', () => {
  const t = 'Dear Mr. Giorgi Kapanadze, write to a@b.lt. Again: a@b.lt';
  const r = redact(t);
  assert.equal(r.counts.EMAIL, 1);
  assert.equal((r.text.match(/\[EMAIL_1\]/g) || []).length, 2);
  assert.ok(!r.text.includes('Giorgi Kapanadze'));
  assert.equal(rehydrate(r.text, r.map), t);
  const obj = rehydrate({ a: ['[EMAIL_1]', { b: '[PERSON_1] ok' }], n: 3 }, r.map);
  assert.deepEqual(obj, { a: ['a@b.lt', { b: 'Giorgi Kapanadze ok' }], n: 3 });
});

test('Lithuanian salutations and street addresses', () => {
  const r = redact('Gerb. Nino Beridze\nŽirmūnų g. 12-34, Vilnius');
  assert.ok(!r.text.includes('Nino Beridze'), r.text);
  assert.ok(!r.text.includes('Žirmūnų g. 12-34'), r.text);
});

test('card numbers only when Luhn-valid', () => {
  assert.match(redact('card 4111 1111 1111 1111').text, /\[CARD_1\]/);
  assert.doesNotMatch(redact('ref 1234 5678 9012 3456').text, /\[CARD_/);
});

test('does not touch amounts and normal dates', () => {
  const r = redact('Pay EUR 86.40 by 2026-12-15 or 15.12.2026.');
  assert.equal(r.text, 'Pay EUR 86.40 by 2026-12-15 or 15.12.2026.');
  assert.equal(totalRedactions(r.counts), 0);
});

test('sample migration letter: no direct identifiers survive', () => {
  const t = readFileSync(new URL('../samples/migration-lt.txt', import.meta.url), 'utf8');
  const r = redact(t);
  for (const s of ['Nino Beridze', 'nino.beridze@example.com', '612 34567', 'Žirmūnų g. 12-34', 'MIG-2026-118842']) {
    assert.ok(!r.text.includes(s), `leaked ${s}`);
  }
  assert.equal(rehydrate(r.text, r.map), t);
});
