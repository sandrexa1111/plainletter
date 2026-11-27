import { analyzeLetter, buildFollowUpPrompt } from './core/pipeline.js';
import { redact } from './core/redact.js';
import { decideRoute, Route } from './core/router.js';
import { buildIcs } from './core/ics.js';
import { TARGET_LANGUAGES } from './core/schema.js';
import { createFirebaseEngine, createDemoEngine } from './ai.js';

const $ = (id) => document.getElementById(id);
const state = { engine: null, last: null, ledger: [] };

function esc(s) { return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

async function boot() {
  for (const [code, name] of Object.entries(TARGET_LANGUAGES)) $('lang').insertAdjacentHTML('beforeend', `<option value="${code}">${name}</option>`);
  const pref = (navigator.language || 'en').slice(0, 2);
  if (TARGET_LANGUAGES[pref]) $('lang').value = pref;

  let cfg = null;
  try { cfg = (await import('./firebase-config.js')).default; } catch { cfg = null; }
  const configured = cfg && cfg.firebase && cfg.firebase.apiKey && cfg.firebase.appId;
  try {
    state.engine = configured
      ? await createFirebaseEngine(cfg, { onProgress: (p) => setBadge(`Downloading Gemini Nano ${Math.round(p * 100)}%`, 'device') })
      : createDemoEngine({ onDevice: !new URLSearchParams(location.search).has('nodevice') });
  } catch (e) {
    console.error(e);
    state.engine = createDemoEngine();
  }
  await refreshBadge();
  $('explain').disabled = false;
}

function setBadge(text, cls) { const b = $('engineBadge'); b.textContent = text; b.className = `badge ${cls || ''}`; }

async function refreshBadge() {
  const e = state.engine;
  if (e.kind === 'demo') return setBadge('DEMO mode — no AI (add Firebase config)', 'demo');
  const a = await e.availability();
  if (a === 'available') setBadge('Gemini Nano ready on this device', 'device');
  else if (a === 'downloadable' || a === 'downloading') setBadge('Gemini Nano can be downloaded — click Explain', 'device');
  else setBadge('No on-device model — cloud with redaction', 'cloud');
}

function updateCount() { $('charCount').textContent = `${$('letter').value.length.toLocaleString('en')} characters`; }

async function explain({ consent = false } = {}) {
  const text = $('letter').value;
  $('explain').disabled = true;
  $('consentBox').hidden = true;
  try {
    await state.engine.warmUp(); // user gesture: lets Chrome start the on-device model
    const res = await analyzeLetter(text, state.engine, {
      targetLang: $('lang').value,
      cloudConsent: consent,
      forceCloud: new URLSearchParams(location.search).has('forcecloud'),
      onDeviceMaxChars: state.engine.settings.onDeviceMaxChars,
    });
    showRoute(res.reason, res.route);
    if (res.status === 'blocked') {
      if (res.route === Route.BLOCKED_NEEDS_CONSENT) showConsent(text, res.reason);
      return;
    }
    state.last = { ...res, letter: text, redacted: res.redaction.preview };
    addLedger(res.ledgerEntry);
    renderResult(res);
  } catch (e) {
    console.error(e);
    showRoute(`Something went wrong: ${e.message}`, 'error');
  } finally {
    $('explain').disabled = false;
    refreshBadge();
  }
}

function showRoute(reason, route) {
  const box = $('routeBox');
  box.hidden = false;
  const icon = route === Route.ON_DEVICE_RAW ? '🔒' : route === Route.CLOUD_REDACTED ? '☁️' : route === 'error' ? '⚠️' : 'ℹ️';
  box.textContent = `${icon} ${reason}`;
}

function showConsent(text, reason) {
  const r = redact(text);
  $('consentText').textContent = reason;
  $('redactedPreview').textContent = r.text;
  $('consent').checked = false;
  $('consentGo').disabled = true;
  $('consentBox').hidden = false;
}

function renderResult(res) {
  const r = res.result;
  $('resultCard').hidden = false;
  const onDevice = res.ledgerEntry.inferenceSource === 'on_device';
  const demo = state.engine.kind === 'demo' ? 'DEMO, no AI · simulated route · ' : '';
  $('whereRan').textContent = onDevice ? `🔒 ${demo}Explained on your device (Gemini Nano)` : `☁️ ${demo}Explained in the cloud from redacted text (${res.ledgerEntry.redactions} items removed)`;
  $('whereRan').className = `pill ${onDevice ? '' : 'cloud'}`;
  $('rSender').textContent = r.sender;
  $('rSummary').textContent = r.summary;
  $('rWant').textContent = r.what_they_want;
  $('rUrgency').textContent = r.urgency;
  $('rUrgency').className = `urgency ${r.urgency}`;
  $('rDocs').innerHTML = r.documents_needed.map((d) => `<li>${esc(d)}</li>`).join('') || '<li class="muted">None mentioned</li>';
  $('rDeadlines').innerHTML = r.deadlines.map((d) => `
    <li><span class="date">${esc(d.date)}</span> — ${esc(d.what)}
      ${d.verified && d.quoteFound ? '<span class="ok">✔ verified</span>' : `<span class="warn">⚠ check</span>`}
      ${d.evidence ? `<span class="muted small">(${esc(d.evidence)})</span>` : ''}
      ${d.note ? `<div class="warn small">${esc(d.note)}</div>` : ''}
      ${d.quote ? `<blockquote>“${esc(d.quote)}”</blockquote>` : ''}</li>`).join('') || '<li class="muted">No deadlines found</li>';
  $('rDeadlines').innerHTML += (r.parserOnly || []).map((p) => `
    <li><span class="date">${esc(p.date)}</span> — <span class="warn">⚠ the letter says “${esc(p.raw)}”, which the model did not list</span>
      <span class="muted small">(counted from ${esc(p.from)}; check whether it counts from the day you received the letter)</span></li>`).join('');
  $('rDeadlines').innerHTML += (r.warnings || []).map((w) => `<li class="warn small">${esc(w)}</li>`).join('');
  $('rActions').innerHTML = r.actions.map((a) => `<li>${esc(a)}</li>`).join('');
  $('rQuestions').innerHTML = r.questions_to_ask.map((q) => `<li>${esc(q)}</li>`).join('') || '<li class="muted">—</li>';
  $('ics').disabled = !r.deadlines.some((d) => /^\d{4}-\d{2}-\d{2}$/.test(d.date));
  $('resultCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function addLedger(e) {
  state.ledger.unshift(e);
  $('ledger').innerHTML = state.ledger.map((x) => `<tr><td>${esc(x.at.slice(11, 19))}</td><td>${esc(x.task)}</td><td>${x.inferenceSource === 'on_device' ? '🔒 device' : '☁️ cloud'}</td><td>${x.leftDevice ? 'redacted text' : 'nothing'}</td><td>${x.leftDevice ? x.charsSent : 0}</td><td>${x.redactions}</td><td>${x.ms}</td></tr>`).join('');
}

function downloadIcs() {
  const r = state.last?.result;
  if (!r) return;
  const ics = buildIcs(r.deadlines.map((d) => ({ date: d.date, title: `${r.sender}: ${d.what}`.slice(0, 140), description: d.quote })));
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
  a.download = 'plainletter-deadlines.ics';
  a.click();
  URL.revokeObjectURL(a.href);
}

async function ask() {
  const q = $('question').value.trim();
  if (!q || !state.last) return;
  $('ask').disabled = true;
  try {
    const t0 = Date.now();
    // Redact the letter and the question together so placeholders stay consistent and
    // personal data typed into the question never leaves the device either.
    const SEP = '\n\u241E\n';
    const joint = redact(state.last.letter + SEP + q);
    const [redLetter, redQ] = joint.text.split(SEP);
    const out = await state.engine.followUp(buildFollowUpPrompt(redLetter, redQ ?? q, $('lang').value));
    const { rehydrate } = await import('./core/redact.js');
    const src = out.inferenceSource || 'unknown';
    $('answer').hidden = false;
    $('answer').textContent = `${src === 'on_device' ? '🔒 on your device' : '☁️ cloud, redacted text'} — ${rehydrate(out.text, joint.map)}`;
    addLedger({ at: new Date().toISOString(), task: 'follow-up question', inferenceSource: src, leftDevice: src !== 'on_device', charsSent: redLetter.length + (redQ || '').length, redactions: Object.keys(joint.map).length, ms: Date.now() - t0 });
  } catch (e) {
    $('answer').hidden = false; $('answer').textContent = `Could not answer: ${e.message}`;
  } finally { $('ask').disabled = false; }
}

async function onPhoto(ev) {
  const file = ev.target.files[0];
  if (!file) return;
  const data = await new Promise((res) => { const r = new FileReader(); r.onloadend = () => res(String(r.result).split(',')[1]); r.readAsDataURL(file); });
  showRoute('🔒 Reading the photo with Gemini Nano on your device — the photo is never uploaded.', Route.ON_DEVICE_RAW);
  try {
    await state.engine.warmUp();
    const out = await state.engine.transcribe({ inlineData: { data, mimeType: file.type } });
    $('letter').value = out.text.trim();
    updateCount();
    addLedger({ at: new Date().toISOString(), task: 'read photo', inferenceSource: 'on_device', leftDevice: false, charsSent: 0, redactions: 0, ms: 0 });
    showRoute('Photo transcribed on your device. Check the text, then press Explain.', Route.ON_DEVICE_RAW);
  } catch (e) {
    showRoute(`Photo reading needs Chrome with Gemini Nano: ${e.message} You can paste the text instead.`, 'error');
  }
}

$('letter').addEventListener('input', updateCount);
$('explain').addEventListener('click', () => explain());
$('consent').addEventListener('change', (e) => { $('consentGo').disabled = !e.target.checked; });
$('consentGo').addEventListener('click', () => explain({ consent: true }));
$('ics').addEventListener('click', downloadIcs);
$('ask').addEventListener('click', ask);
$('photo').addEventListener('change', onPhoto);
$('sample').addEventListener('change', async (e) => {
  if (!e.target.value) return;
  $('letter').value = await (await fetch(e.target.value)).text();
  updateCount();
});
// Exposed for tests / debugging only.
window.__plainletter = { state, decideRoute };
boot();
