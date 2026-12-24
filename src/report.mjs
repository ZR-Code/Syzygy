// Turns results into the plain text people read.
import { formatDuration } from './duration.mjs';

export const DATA_WARNING = 'Jobs may change or delete data in your local database and files. Reset does not undo that.';

const pad = (n) => String(n).padStart(2, '0');

export function stamp(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function zone(ms = Date.now()) {
  const minutes = -new Date(ms).getTimezoneOffset();
  const off = `${minutes < 0 ? '-' : '+'}${pad(Math.floor(Math.abs(minutes) / 60))}:${pad(Math.abs(minutes) % 60)}`;
  return `${Intl.DateTimeFormat().resolvedOptions().timeZone ?? 'local time'} (UTC${off})`;
}

const n = (value) => value.toLocaleString('en-US');

// Long runs of the same job or line are shortened to their start and end.
export function collapse(rows, head = 16, tail = 3) {
  const key = (r) => (r.kind === 'log' ? 'log' : `${r.kind} ${r.name ?? ''}`);
  const total = new Map();
  for (const r of rows) total.set(key(r), (total.get(key(r)) ?? 0) + 1);
  const seen = new Map();
  const out = [];
  for (const r of rows) {
    const k = key(r);
    const i = seen.get(k) ?? 0;
    seen.set(k, i + 1);
    const count = total.get(k);
    if (r.kind === 'error' || count <= head + tail + 1 || i < head || i >= count - tail) out.push(r);
    else if (i === head) out.push({ kind: 'more', vt: r.vt, name: r.kind === 'log' ? 'output lines' : r.name, count: count - head - tail });
  }
  return out;
}

export function formatRow(r) {
  const when = stamp(r.vt);
  const gap = ' '.repeat(when.length + 4);
  switch (r.kind) {
    case 'timer': {
      const [first, ...rest] = r.lines ?? [];
      const head = `  ${when}  ${r.name}  ${r.failed ? 'FAILED' : 'ran'}${first ? `  | ${first}` : ''}`;
      return [head, ...rest.map((line) => `${gap}| ${line}`)].join('\n');
    }
    case 'log':
      return `  ${when}  output  | ${r.detail}`;
    case 'error':
      return `  ${when}  ERROR${r.name ? ` in ${r.name}` : ''}  | ${r.detail}`;
    case 'blocked':
      return `  ${when}  blocked outside connection to ${r.name} (${r.detail ?? 'connection'})`;
    case 'warn':
      return `  ${when}  note: ${r.detail}`;
    case 'process':
      return `  ${when}  process ${r.name ?? ''} ${r.detail}`;
    case 'more':
      return `  ${gap.slice(4)}  … ${n(r.count)} more from ${r.name}`;
    case 'clock':
      return `  ${when}  ${r.detail}`;
    default:
      return `  ${when}  ${r.name ?? r.kind}  ${r.detail ?? ''}`;
  }
}

function clockLine(clocks) {
  const wrong = clocks.filter((c) => !c.ok);
  if (wrong.length) {
    return `Clocks DISAGREE: ${wrong.map((c) => `${c.name}: ${c.offBy === null ? c.note : `off by ${formatDuration(Math.abs(c.offBy))}`}`).join('; ')}`;
  }
  const nodes = clocks.filter((c) => c.kind === 'node');
  const parts = [];
  if (nodes.length) parts.push(`app (${nodes.length} process${nodes.length > 1 ? 'es' : ''})`);
  for (const c of clocks) if (c.kind !== 'node') parts.push(c.name);
  return `Clocks agree: ${parts.join(', ')}`;
}

export function formatAdvance(result) {
  if (result.from === undefined) return result.message;
  const first = result.warnings?.includes(DATA_WARNING) ? [`Warning: ${DATA_WARNING}`] : [];
  const out = [...first, `Times in ${zone(result.from)}`];
  out.push(`Now: ${stamp(result.from).slice(0, 16)} -> ${stamp(result.to).slice(0, 16)} (+${formatDuration(Math.round((result.to - result.from) / 1000) * 1000)})`);
  // Runs that worked without printing are listed only when there are few.
  const printed = new Map();
  for (const r of result.events) if (r.kind === 'timer' && (r.lines?.length || r.failed)) printed.set(r.name, (printed.get(r.name) ?? 0) + 1);
  const silent = new Map(result.counts.map((c) => [c.name, { count: c.didSomething - (printed.get(c.name) ?? 0), first: c.first, last: c.last }]));
  const many = (name) => (silent.get(name)?.count ?? 0) > 16;
  const rows = result.events.filter((r) => r.kind !== 'clock' && !(r.kind === 'timer' && !r.lines?.length && !r.failed && many(r.name)));
  for (const row of collapse(rows)) out.push(formatRow(row));
  for (const [name, s] of silent) {
    if (s.count > 16) out.push(`Working quietly: ${name} ran ${n(s.count)} times with no output (database, files or network), ${stamp(s.first)} to ${stamp(s.last)}`);
  }
  const quiet = result.counts.map((c) => ({ name: c.name, count: c.runs - c.didSomething })).filter((c) => c.count > 0).sort((a, b) => b.count - a.count);
  for (const c of quiet.slice(0, 5)) out.push(`Quiet polling: ${c.name} ran ${n(c.count)} time${c.count === 1 ? '' : 's'} without doing anything`);
  if (quiet.length > 5) out.push(`Quiet polling: ${quiet.length - 5} other timers ran ${n(quiet.slice(5).reduce((a, c) => a + c.count, 0))} times`);
  for (const w of result.warnings ?? []) if (w !== DATA_WARNING) out.push(`Warning: ${w}`);
  if (result.clocks.length) out.push(clockLine(result.clocks));
  out.push(result.message);
  return out.join('\n');
}

export function formatStatus(s) {
  const out = [
    `Running: ${s.command.join(' ')}  (in ${s.projectDir})`,
    `App time: ${stamp(s.now)}  ${zone(s.now)}`,
    `Ahead of real time by: ${s.offsetMs ? formatDuration(Math.round(s.offsetMs / 1000) * 1000) : 'nothing'}`,
    `Clock method: ${s.libfaketime ? 'libfaketime' : 'JavaScript layer'}`,
    `Processes: ${s.clients.length ? '' : 'none connected yet'}`,
  ];
  for (const c of s.clients) {
    out.push(`  ${c.pid}${c.thread ? ` worker ${c.thread}` : ''}  ${c.script}${c.listening.length ? `  listening on ${c.listening.join(', ')}` : ''}${c.onClock ? '' : '  NOT ON THE CLOCK'}`);
  }
  if (s.postgres) out.push(`Postgres: managed, port ${s.postgres.port}`);
  return out.join('\n');
}
