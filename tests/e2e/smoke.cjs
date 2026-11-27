// Browser smoke test in DEMO mode (no Firebase config needed).
// Usage: npm run serve (port 5173) in one terminal, then
//   PUPPETEER_CORE=/path/to/puppeteer-core CHROME=/usr/bin/google-chrome node tests/e2e/smoke.cjs
const puppeteer = require(process.env.PUPPETEER_CORE || 'puppeteer-core');
const BASE = process.env.BASE || 'http://localhost:5173/';
const ok = (c, m) => { if (!c) throw new Error('FAIL: ' + m); console.log('ok -', m); };

(async () => {
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const load = async (q, sample) => {
    await page.goto(BASE + q, { waitUntil: 'networkidle0' });
    await page.waitForFunction(() => !document.getElementById('explain').disabled, { timeout: 15000 });
    await page.select('#sample', sample);
    await page.waitForFunction(() => document.getElementById('letter').value.length > 50);
  };

  // 1. On-device path (simulated in DEMO): Lithuanian utility letter, working-day deadline verified.
  await load('', 'samples/utility-lt.txt');
  await page.$eval('#explain', (b) => b.click());
  await page.waitForSelector('#resultCard:not([hidden])');
  const t1 = await page.$eval('#resultCard', (e) => e.innerText);
  ok(/DEMO/.test(t1), 'demo mode is labelled');
  ok(/2026-12-07/.test(t1), 'per 10 darbo dienų from 2026-11-23 → 2026-12-07');
  await page.type('#question', 'Can I pay in two parts?');
  await page.$eval('#ask', (b) => b.click());
  await page.waitForFunction(() => !document.getElementById('answer').hidden, { timeout: 10000 });
  const ans = await page.$eval('#answer', (e) => e.textContent);
  ok(/on your device|cloud, redacted/.test(ans), 'follow-up answer says where it ran');

  // 2. Long letter → consent required → preview contains no PII → cloud (simulated) result rehydrated.
  await load('', 'samples/insurance-long-en.txt');
  await page.$eval('#explain', (b) => b.click());
  await page.waitForSelector('#consentBox:not([hidden])');
  const preview = await page.$eval('#redactedPreview', (e) => e.textContent);
  ok(!preview.includes('ana.gelashvili@example.com') && !preview.includes('LT47 7044'), 'redacted preview hides email and IBAN');
  await page.$eval('#consent', (c) => c.click());
  await page.$eval('#consentGo', (b) => b.click());
  await page.waitForSelector('#resultCard:not([hidden])');
  const ledger = await page.$eval('#ledger', (e) => e.innerText);
  ok(/cloud/.test(ledger) && /redacted text/.test(ledger), 'privacy ledger records that redacted text left the device');

  // 3. Georgian letter renders.
  await load('?nodevice', 'samples/revenue-ge.txt');
  ok(await page.$eval('#letter', (e) => e.value.includes('შემოსავლების')), 'Georgian sample loads');

  ok(errors.length === 0, 'no page errors ' + errors.join('; '));
  await browser.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
