import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { analyzeLetter, quoteInText } from '../src/core/pipeline.js';
import { Route } from '../src/core/router.js';

const letter = readFileSync(new URL('../samples/migration-lt.txt', import.meta.url), 'utf8');

function fakeEngine({ device, answer, source }) {
  const calls = [];
  return {
    calls,
    async onDeviceAvailable() { return device; },
    async generate(prompt, { route }) { calls.push({ prompt, route }); return { text: JSON.stringify(answer(prompt)), inferenceSource: source ?? (route === Route.ON_DEVICE_RAW ? 'on_device' : 'in_cloud') }; },
  };
}

const modelAnswer = (prompt) => ({
  language: 'Lithuanian',
  sender: 'Migration Department',
  letter_date: '2026-11-20',
  summary: 'Your permit change application is missing two documents.',
  what_they_want: 'Upload the missing documents in MIGRIS.',
  urgency: 'high',
  deadlines: [
    { date: '2026-12-04', what: 'Upload missing documents', quote: 'Prašome trūkstamus dokumentus pateikti per 14 dienų nuo šio rašto gavimo dienos' },
    { date: '2027-01-15', what: 'Current permit expires', quote: 'Jūsų dabartinis leidimas laikinai gyventi galioja iki 2027 m. sausio 15 d.' },
    { date: '2026-12-24', what: 'Invented deadline', quote: 'Atvykite iki gruodžio 24 d.' },
  ],
  actions: [prompt.includes('[PERSON_1]') ? 'Reply as [PERSON_1]' : 'Reply'],
  documents_needed: ['Health insurance policy copy', 'Income certificate (6 months)'],
  questions_to_ask: [],
});

test('on-device route: raw letter, nothing leaves, dates verified, hallucination flagged', async () => {
  const eng = fakeEngine({ device: true, answer: modelAnswer });
  const res = await analyzeLetter(letter, eng, {});
  assert.equal(res.status, 'ok');
  assert.equal(res.route, Route.ON_DEVICE_RAW);
  assert.ok(eng.calls[0].prompt.includes('Nino Beridze'), 'on-device gets the raw text');
  assert.equal(res.ledgerEntry.leftDevice, false);
  const [d1, d2, d3] = res.result.deadlines;
  assert.equal(d1.verified && d1.quoteFound, true);
  assert.equal(d2.verified && d2.quoteFound, true);
  assert.equal(d3.verified, false);
  assert.equal(d3.quoteFound, false);
});

test('no device + no consent: blocked, engine never called', async () => {
  const eng = fakeEngine({ device: false, answer: modelAnswer });
  const res = await analyzeLetter(letter, eng, { cloudConsent: false });
  assert.equal(res.status, 'blocked');
  assert.equal(res.route, Route.BLOCKED_NEEDS_CONSENT);
  assert.equal(eng.calls.length, 0);
});

test('cloud route: only redacted text is sent, answer is re-hydrated locally', async () => {
  const eng = fakeEngine({ device: false, answer: modelAnswer });
  const res = await analyzeLetter(letter, eng, { cloudConsent: true });
  assert.equal(res.route, Route.CLOUD_REDACTED);
  const sent = eng.calls[0].prompt;
  for (const s of ['Nino Beridze', 'nino.beridze@example.com', '612 34567', 'Žirmūnų g. 12-34']) assert.ok(!sent.includes(s), `leaked ${s}`);
  assert.ok(sent.includes('[PERSON_1]'));
  assert.equal(res.result.actions[0], 'Reply as Nino Beridze');
  assert.equal(res.ledgerEntry.leftDevice, true);
  assert.ok(res.ledgerEntry.redactions >= 4);
});

test('privacy guard: raw request answered by the cloud is rejected', async () => {
  const eng = fakeEngine({ device: true, answer: modelAnswer, source: 'in_cloud' });
  await assert.rejects(analyzeLetter(letter, eng, {}), /Privacy guard/);
});

test('quoteInText is whitespace and quote-style tolerant', () => {
  assert.ok(quoteInText('pay  by\n2026-12-15', 'Please pay by 2026-12-15 to the account'));
  assert.ok(!quoteInText('pay by 2026-12-16', 'Please pay by 2026-12-15'));
  assert.ok(!quoteInText('pay', 'pay'));
});
