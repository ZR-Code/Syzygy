// What changed between two snapshots, row by row.

export function decodeRow(table, row) {
  if (table.fmt === 'lite') return JSON.parse(row);
  return row.split('\t').map((f) => {
    if (f === '\\N') return null;
    if (!f.includes('\\')) return f;
    const map = { b: '\b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v' };
    return f.replace(/\\(.)/g, (_, c) => map[c] ?? c);
  });
}

const asText = (v) => (v !== null && typeof v === 'object' ? JSON.stringify(v) : v);

function numberOf(table, i, v) {
  if (v === null) return null;
  if (table.fmt === 'lite') return typeof v === 'number' ? v : null;
  if (!table.num[i]) return null;
  const n = Number(String(v).replace(/[^0-9.eE+-]/g, ''));
  return Number.isFinite(n) ? n : null;
}

export function isTemporal(v) {
  if (typeof v === 'number' || (typeof v === 'string' && /^\d{10}(\d{3})?$/.test(v))) {
    const n = Number(v);
    return (n > 1.5e9 && n < 2.5e9) || (n > 1.5e12 && n < 2.5e12);
  }
  return typeof v === 'string' && /^(\d{4}-\d\d-\d\d([ T]\d\d:\d\d.*)?|\d\d:\d\d:\d\d.*)$/.test(v);
}

export const isIdColumn = (c) => /^(id|ID|__rowid|rowid)$|_id$|[a-z]Id$|[a-z]ID$/.test(c);

export function emptyNoise() {
  return { tables: new Set(), cols: new Set(), cells: new Set() };
}

function index(table) {
  const map = new Map();
  for (const row of table?.rows ?? []) {
    const values = decodeRow(table, row);
    let key = table.key.length ? JSON.stringify(table.key.map((i) => values[i])) : row;
    while (map.has(key)) key += '+'; // identical rows in a table without a primary key
    map.set(key, { row, values });
  }
  return map;
}

const object = (table, values) => Object.fromEntries(table.cols.map((c, i) => [c, asText(values[i])]));
const round = (n) => Math.round(n * 1e6) / 1e6;

function diffTable(name, before, after, noise) {
  const t = after ?? before;
  const a = index(before), b = index(after);
  // rows: the change of each number in each updated row; sums alone hide a transfer (-10 here, +10 there)
  const eff = { ins: 0, del: 0, upd: 0, touched: 0, sums: {}, rows: {}, insRows: [], delRows: [], updRows: [] };
  const noisyRows = noise?.tables.has(name);
  const keyless = !t.key.length;
  const addSum = (col, d) => { if (d) eff.sums[col] = round((eff.sums[col] ?? 0) + d); };
  for (const [key, { values }] of b) {
    const old = a.get(key);
    if (!old) {
      if (noisyRows) continue;
      eff.ins++;
      eff.insRows.push(object(t, values));
      if (keyless) t.cols.forEach((c, i) => addSum(c, numberOf(t, i, values[i]) ?? 0));
      continue;
    }
    if (old.row === b.get(key).row) continue;
    const cols = [];
    let real = false;
    t.cols.forEach((c, i) => {
      const x = old.values[i], y = values[i] === undefined ? null : values[i];
      if (asText(x) === asText(y)) return;
      if (noise?.cols.has(`${name}\0${c}`) || noise?.cells.has(`${name}\0${key}\0${c}`)) return;
      cols.push(c);
      const onlyTime = x !== null && y !== null && x !== undefined && isTemporal(x) && isTemporal(y);
      if (onlyTime || (x === null && isTemporal(y) && /^(updated|modified|last_?seen|last_?active)/i.test(c))) return;
      real = true;
      const p = numberOf(t, i, x ?? null), n = numberOf(t, i, y);
      if (n !== null && (p !== null || x === null) && !isIdColumn(c) && !isTemporal(y)) {
        addSum(c, n - (p ?? 0));
        if (round(n - (p ?? 0))) eff.rows[`${c}\0${key}`] = round(n - (p ?? 0));
      }
    });
    if (!cols.length) continue;
    real ? eff.upd++ : eff.touched++;
    eff.updRows.push({ key, cols, real, before: object(t, old.values), after: object(t, values) });
  }
  for (const [key, { values }] of a) {
    if (b.has(key) || noisyRows) continue;
    eff.del++;
    eff.delRows.push(object(t, values));
    if (keyless) t.cols.forEach((c, i) => addSum(c, -(numberOf(t, i, values[i]) ?? 0)));
  }
  for (const [c, d] of Object.entries(eff.sums)) if (!d) delete eff.sums[c];
  return eff.ins || eff.del || eff.upd || eff.touched ? eff : null;
}

export function diff(before, after, noise) {
  const out = {};
  const names = new Set([...Object.keys(before.tables), ...Object.keys(after.tables)]);
  for (const name of [...names].sort()) {
    if (name === 'sqlite_sequence') continue;
    const x = before.tables[name], y = after.tables[name];
    if (x?.hash === y?.hash) continue;
    const eff = diffTable(name, x, y, noise);
    if (eff) out[name] = eff;
  }
  return out;
}

export const differingTables = (a, b) =>
  [...new Set([...Object.keys(a.tables), ...Object.keys(b.tables)])].filter((n) => a.tables[n]?.hash !== b.tables[n]?.hash);

export function sameSnapshot(a, b, noise, sequences = true) {
  if (sequences && Object.keys(a.seqs).some((s) => a.seqs[s] !== b.seqs[s])) return false;
  const names = differingTables(a, b);
  if (!names.length) return true;
  if (!noise) return false;
  return names.every((n) => n === 'sqlite_sequence' || !diffTable(n, a.tables[n], b.tables[n], noise));
}

// Cells that changed without any request: from the effect seen while idle.
export function noiseFrom(idle, noise = emptyNoise()) {
  for (const [name, e] of Object.entries(idle)) {
    if (e.ins || e.del) noise.tables.add(name);
    const rowsPerColumn = {};
    for (const r of e.updRows) for (const c of r.cols) {
      noise.cells.add(`${name}\0${r.key}\0${c}`);
      rowsPerColumn[c] = (rowsPerColumn[c] ?? 0) + 1;
    }
    for (const [c, n] of Object.entries(rowsPerColumn)) if (n > 1) noise.cols.add(`${name}\0${c}`);
  }
  return noise;
}

export function summarize(effect) {
  const parts = [];
  for (const [name, e] of Object.entries(effect)) {
    if (e.ins) parts.push(`+${e.ins} ${name}`);
    if (e.del) parts.push(`-${e.del} ${name}`);
    if (e.upd) {
      const sums = Object.entries(e.sums).filter(() => !e.ins && !e.del).map(([c, d]) => `${c} ${d > 0 ? '+' : ''}${d}`);
      const cols = [...new Set(e.updRows.filter((r) => r.real).flatMap((r) => r.cols))];
      parts.push(`${e.upd} ${name} updated (${sums.length ? sums.join(', ') : cols.join(', ')})`);
    }
    if (e.touched) parts.push(`${e.touched} ${name} touched (time only)`);
  }
  return parts.join(', ') || 'no change';
}
