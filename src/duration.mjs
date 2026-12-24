// Parses "14d", "36h", "90m", "30s", "1d12h", "1 week", "2 days 3 hours" into milliseconds.

const UNITS = {
  ms: 1, millisecond: 1, milliseconds: 1,
  s: 1000, sec: 1000, secs: 1000, second: 1000, seconds: 1000,
  m: 60_000, min: 60_000, mins: 60_000, minute: 60_000, minutes: 60_000,
  h: 3_600_000, hr: 3_600_000, hrs: 3_600_000, hour: 3_600_000, hours: 3_600_000,
  d: 86_400_000, day: 86_400_000, days: 86_400_000,
  w: 604_800_000, wk: 604_800_000, wks: 604_800_000, week: 604_800_000, weeks: 604_800_000,
};

export function parseDuration(input) {
  const text = String(input ?? '').trim().toLowerCase().replace(/\band\b|,/g, ' ');
  const part = /\s*(\d+(?:\.\d+)?)\s*([a-z]+)\s*/y;
  let total = 0;
  let at = 0;
  while (at < text.length) {
    part.lastIndex = at;
    const m = part.exec(text);
    if (!m || !Object.hasOwn(UNITS, m[2])) throw badDuration(input);
    total += Number(m[1]) * UNITS[m[2]];
    at = part.lastIndex;
  }
  total = Math.round(total);
  if (!(total > 0) || total > 100 * 365 * UNITS.d) throw badDuration(input);
  return total;
}

function badDuration(input) {
  return new Error(`not a time span: "${input}" (examples: 14d, 36h, 90m, 30s, 1d12h, "1 week")`);
}

export function formatDuration(ms) {
  const parts = [];
  let rest = Math.round(ms);
  for (const [unit, size] of [['d', 86_400_000], ['h', 3_600_000], ['m', 60_000], ['s', 1000], ['ms', 1]]) {
    const n = Math.floor(rest / size);
    if (n) parts.push(`${n}${unit}`);
    rest -= n * size;
  }
  return parts.join(' ') || '0s';
}
