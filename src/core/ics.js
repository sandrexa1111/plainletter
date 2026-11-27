// Minimal RFC 5545 calendar export for deadlines (all-day events).

function esc(s) {
  return String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

// Fold lines longer than 75 octets (RFC 5545 §3.1).
export function fold(line) {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const parts = [];
  let cur = '';
  let curLen = 0;
  for (const ch of line) {
    const l = new TextEncoder().encode(ch).length;
    const limit = parts.length === 0 ? 75 : 74; // continuation lines start with a space
    if (curLen + l > limit) { parts.push(cur); cur = ''; curLen = 0; }
    cur += ch; curLen += l;
  }
  parts.push(cur);
  return parts.join('\r\n ');
}

/**
 * @param {{date:string, title:string, description?:string}[]} events ISO dates
 * @param {{ now?: Date, uidSeed?: string }} [opts]
 */
export function buildIcs(events, opts = {}) {
  const now = opts.now || new Date();
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Plainletter//Deadlines//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
  (events || []).forEach((ev, i) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ev.date || '')) return;
    const d = ev.date.replace(/-/g, '');
    const next = new Date(Date.UTC(+ev.date.slice(0, 4), +ev.date.slice(5, 7) - 1, +ev.date.slice(8, 10) + 1));
    const end = next.toISOString().slice(0, 10).replace(/-/g, '');
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${d}-${i}-${opts.uidSeed || 'plainletter'}@plainletter.app`);
    lines.push(`DTSTAMP:${stamp}`);
    lines.push(`DTSTART;VALUE=DATE:${d}`);
    lines.push(`DTEND;VALUE=DATE:${end}`);
    lines.push(fold(`SUMMARY:${esc(ev.title)}`));
    if (ev.description) lines.push(fold(`DESCRIPTION:${esc(ev.description)}`));
    // Reminder three days before.
    lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', fold(`DESCRIPTION:${esc(ev.title)}`), 'TRIGGER:-P3D', 'END:VALARM');
    lines.push('END:VEVENT');
  });
  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}
