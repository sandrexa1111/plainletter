// Dataset test: every sample letter's known personal data is removed before
// anything could go to the cloud, and every date and period is found.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { redact, rehydrate } from '../src/core/redact.js';
import { findDates, findRelative } from '../src/core/deadlines.js';
import { decideRoute, Route } from '../src/core/router.js';

const dir = new URL('../samples/', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('manifest.json', dir), 'utf8'));

for (const [file, exp] of Object.entries(manifest)) {
  if (file.startsWith('_')) continue;
  const text = readFileSync(new URL(file, dir), 'utf8');
  test(`sample ${file}: PII removed, dates and periods found, round-trip exact`, () => {
    const r = redact(text);
    for (const pii of exp.pii) assert.ok(!r.text.includes(pii), `${file}: "${pii}" must be redacted`);
    const dates = findDates(text).map((d) => d.date);
    for (const d of exp.dates) assert.ok(dates.includes(d), `${file}: date ${d} not found (got ${dates})`);
    const rel = findRelative(text).map((x) => x.raw.toLowerCase());
    for (const p of exp.relative) assert.ok(rel.some((x) => x.includes(p.toLowerCase())), `${file}: period "${p}" not found (got ${rel})`);
    assert.equal(rehydrate(r.text, r.map), text, 'rehydration restores the letter exactly');
    const route = decideRoute({ chars: text.length, onDeviceAvailable: true, onDeviceMaxChars: 9000, cloudConsent: false }).route;
    assert.equal(route, exp.longerThanOnDeviceBudget ? Route.BLOCKED_NEEDS_CONSENT : Route.ON_DEVICE_RAW);
  });
}
