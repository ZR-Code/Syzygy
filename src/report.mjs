// Everything printed goes through here; cookies, passwords and tokens are never shown.
import { splitRequest, header } from './http.mjs';
import { summarize } from './effect.mjs';

const SECRET = /password|passwd|pwd|token|secret|hash|cookie|session|key|authorization|csrf|credential/i;
const HIDDEN = '[hidden]';

export function redact(value) {
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, SECRET.test(k) && v !== null ? HIDDEN : redact(v)]));
  return value;
}

const redactPairs = (s) => s.replace(/([^?&=;\s]+)=([^&;\s]*)/g, (m, k, v) => (SECRET.test(k) ? `${k}=${HIDDEN}` : m));

export const safePath = (p) => redactPairs(p);

export function redactText(text) {
  try { return JSON.stringify(redact(JSON.parse(text))); } catch {}
  let out = text
    .replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, HIDDEN)
    .replace(/(<input[^>]*name=["'][^"']*(?:password|token|secret|csrf|key)[^"']*["'][^>]*value=["'])[^"']*/gi, `$1${HIDDEN}`)
    .replace(/(name="[^"]*(?:password|token|secret|csrf|key)[^"]*"\r\n(?:[^\r\n]+\r\n)*\r\n)[^\r\n]*/gi, `$1${HIDDEN}`);
  if (/^[^\s<{]+=[^\s]*$/.test(out)) out = redactPairs(out);
  return out.replace(/("[^"]*(?:password|token|secret|cookie|session|key)[^"]*"\s*:\s*")[^"]*/gi, `$1${HIDDEN}`);
}

const clip = (s, n) => (s.length > n ? s.slice(0, n) + '…' : s);

function text(buf) {
  const s = buf.toString('utf8');
  return /[\x00-\x08\x0e-\x1f]/.test(s) ? `<${buf.length} bytes of binary data>` : clip(redactText(s), 600);
}

export function describeRequest(raw) {
  const { method, url, headers, body } = splitRequest(Buffer.from(raw, 'base64'));
  const shown = headers.filter(([k]) => !/^(accept-encoding|connection|content-length|user-agent)$/i.test(k))
    .map(([k, v]) => `  ${k}: ${SECRET.test(k) ? HIDDEN : redactPairs(v)}`);
  return [`  ${method} ${safePath(url)}`, ...shown, ...(body.length ? ['', `  ${text(body)}`] : [])].join('\n');
}

export function describeResponse(r) {
  if (!r.status) return `no reply (${r.error})`;
  const location = header(r.headers, 'location');
  return `${r.status}${location ? ` -> ${safePath(location)}` : ''}  ${clip(text(Buffer.from(r.body, 'base64')).replace(/\s+/g, ' '), 240)}`;
}

export function listLines(actions, noop) {
  if (!actions.length && !noop.length) return 'nothing recorded yet';
  const lines = actions.map((a) => `${a.id}  ${a.method} ${safePath(a.path)}  ${a.response.status}  ${summarize(a.effect)}${a.stillChanging ? '  (still changing)' : ''}`);
  for (const n of noop) lines.push(`--  ${n.method} ${safePath(n.path)}  ${n.status}  changed nothing`);
  return lines.join('\n');
}

const codes = (runs) => [...new Set((runs ?? []).map((r) => r.replies.map((x) => x.status || 'none').join('+')))].join(', ');

export const statuses = (r) => ({ once: codes(r.once), inARow: codes(r.twice), sameMoment: codes(r.together) });

// The check result without raw requests and replies, safe to print.
export function publicResult(r) {
  const { once, twice, together, example, repaired, ...rest } = r;
  return { ...rest, path: safePath(r.path), status: statuses(r), example: example && { ...redact(example), table: example.table } };
}

const row = (o) => clip(JSON.stringify(redact(o)), 300);

export function exampleLines(x) {
  if (!x) return [];
  const lines = [];
  for (const r of x.rows) lines.push(`      new ${x.table} row ${row(r)}`);
  for (const u of x.updates) {
    const pick = (o) => Object.fromEntries(u.cols.map((c) => [c, o[c]]));
    lines.push(`      changed ${x.table} row ${row(pick(u.before))} -> ${row(pick(u.after))}`);
  }
  for (const r of x.deleted) lines.push(`      removed ${x.table} row ${row(r)}`);
  if (lines.length) lines.unshift(`    example, same moment, try ${x.try}:`);
  return lines;
}

export function checkLines(r) {
  const head = `${r.id}  ${r.method} ${safePath(r.path)}${r.finding ? `   [${r.finding}]` : ''}`;
  const lines = [head, `    ${r.verdict}${r.reason ? `: ${r.reason}` : ''}`];
  for (const n of r.notes ?? []) lines.push(`    note: ${n}`);
  const s = statuses(r);
  lines.push(`    status codes: once ${s.once || '-'} | twice in a row ${s.inARow || '-'} | same moment ${s.sameMoment || '-'}`);
  if (r.together) lines.push(`    ${r.wrong} of ${r.tries} tries at the same moment went wrong  (${(r.ms / 1000).toFixed(1)} s)`);
  lines.push(...exampleLines(r.example));
  return lines.join('\n');
}

export function showText(action, result) {
  const out = [`${action.id}  ${action.method} ${safePath(action.path)}`, '', 'Request:', describeRequest(action.request), '',
    `Recorded reply: ${describeResponse(action.response)}`, `Recorded change: ${summarize(action.effect)}`];
  if (!result) return [...out, '', `Not checked yet: syzygy check ${action.id}`].join('\n');
  const phases = [['Once', result.once], ['Twice in a row', result.twice], ['At the same moment', result.together]];
  out.push('', checkLines(result), '', 'Steps: the data is put back to just before the request before every run.');
  for (const [name, runs] of phases) {
    if (!runs?.length) continue;
    const shown = name === 'At the same moment' && result.example ? runs[result.example.try - 1] ?? runs[0] : runs[0];
    out.push('', `${name}:`);
    shown.replies.forEach((r, i) => out.push(`  reply ${i + 1}: ${describeResponse(r)}`));
    out.push(`  change: ${summarize(shown.effect)}`);
  }
  return out.join('\n');
}
