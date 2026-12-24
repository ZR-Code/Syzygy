// Compares the effect of sending once, twice in a row, and twice at the same moment.
import { isIdColumn, isTemporal } from './effect.mjs';

const SOFT = ['event', 'job', 'session', 'token', 'stat', 'attempt', 'metric', 'cache', 'analytic'];
const HARD = ['log', 'audit', 'history', 'queue', 'webhook', 'migration'];
// Counting tries or errors is not a second success.
const TRY_COUNTER = /attempt|retr(y|ies)|fail|error/i;
const FAILED = /fail|cancel|reject|error|declin|void|abandon|expire|denied|duplicate/i;

const column = (rowKey) => rowKey.slice(0, rowKey.indexOf('\0'));
const words = (name) => name.split(/[._\-\s]+|(?<=[a-z0-9])(?=[A-Z])/).map((w) =>
  w.toLowerCase().replace(/ies$/, 'y').replace(/([^su])s$/, '$1'));

// Tables like logs, sessions or queues never decide a verdict on their own.
export function isBookkeeping(name, effects = []) {
  const w = words(name);
  if (w.some((x) => HARD.includes(x)) || /rate_?limit/i.test(name)) return true;
  // "events", "jobs" and so on can be real business tables: a changing number there counts.
  return SOFT.includes(w.at(-1)) && !effects.some((e) => e[name] && !e[name].ins && !e[name].del && Object.keys(e[name].sums).length);
}

const NONE = { ins: 0, del: 0, upd: 0, touched: 0, sums: {}, rows: {}, insRows: [], delRows: [], updRows: [] };
const of = (effect, t) => effect[t] ?? NONE;
const ok = (reply) => reply.status > 0 && reply.status < 400;
const refused = (run) => !ok(run.replies[1]);
// What the reply says happened: the status, and where it redirects to.
const outcome = (r) => `${r.status} ${r.headers?.find(([k]) => k.toLowerCase() === 'location')?.[1] ?? ''}`;

function valuesByColumn(e) {
  const out = {};
  for (const r of e.insRows) for (const [c, v] of Object.entries(r)) (out[c] ??= []).push(v);
  for (const r of e.updRows) for (const c of r.cols) (out[c] ??= []).push(r.after[c]);
  for (const list of Object.values(out)) list.sort((a, b) => String(a).localeCompare(String(b)));
  return out;
}

// Columns whose values (ids, tokens, times) differ between identical runs.
export function unstableColumns(once) {
  const values = new Set(), sums = new Set(), rows = new Set();
  const tables = new Set(once.flatMap((r) => Object.keys(r.effect)));
  for (const t of tables) {
    const all = once.map((r) => valuesByColumn(of(r.effect, t)));
    for (const c of new Set(all.flatMap(Object.keys)))
      if (new Set(all.map((v) => JSON.stringify(v[c]))).size > 1) values.add(`${t}\0${c}`);
    for (const c of new Set(once.flatMap((r) => Object.keys(of(r.effect, t).sums))))
      if (new Set(once.map((r) => of(r.effect, t).sums[c] ?? 0)).size > 1) sums.add(`${t}\0${c}`);
    for (const k of new Set(once.flatMap((r) => Object.keys(of(r.effect, t).rows ?? {}))))
      if (new Set(once.map((r) => of(r.effect, t).rows?.[k] ?? 0)).size > 1) rows.add(`${t}\0${column(k)}`);
  }
  return { values, sums, rows };
}

export const sameCounts = (a, b) => a.ins === b.ins && a.del === b.del && a.upd === b.upd;

function sameEffect(t, a, b, unstable) {
  if (!sameCounts(a, b)) return false;
  const same = (x = {}, y = {}, skip) => [...new Set([...Object.keys(x), ...Object.keys(y)])]
    .every((k) => skip(k) || (x[k] ?? 0) === (y[k] ?? 0));
  return same(a.sums, b.sums, (c) => unstable.sums.has(`${t}\0${c}`))
    && same(a.rows, b.rows, (k) => unstable.rows.has(`${t}\0${column(k)}`));
}

// New rows that only record a failure (status "failed", "cancelled"...) are not a second success.
function failureRows(e, once) {
  return e.insRows.filter((row) => Object.entries(row).some(([c, v]) =>
    /status|state|result|outcome/i.test(c) && typeof v === 'string' && FAILED.test(v) && !once.insRows.some((r) => r[c] === v))).length;
}

function bigger(t, e, once, unstable) {
  if (e.ins - failureRows(e, once) > once.ins || e.del > once.del || e.upd > once.upd) return true;
  const further = (c, v, v1, shaky) =>
    !TRY_COUNTER.test(c) && !shaky.has(`${t}\0${c}`) && v !== v1 && (Math.abs(v) > Math.abs(v1) || v * v1 < 0);
  return Object.entries(once.sums).some(([c, v1]) => further(c, e.sums[c] ?? 0, v1, unstable.sums))
    || Object.entries(once.rows ?? {}).some(([k, v1]) => further(column(k), e.rows?.[k] ?? 0, v1, unstable.rows));
}

// Stable values that two rows share at the same moment but never share when sent in a row.
function duplicates(t, run, twice) {
  const rows = of(run.effect, t).insRows;
  if (rows.length < 2) return [];
  return Object.keys(rows[0]).filter((c) => {
    if (rows[0][c] === null || isTemporal(rows[0][c]) || new Set(rows.map((r) => r[c])).size === rows.length) return false;
    return twice.every((other) => {
      const o = of(other.effect, t).insRows;
      return o.length > 1 && new Set(o.map((r) => r[c])).size === o.length;
    });
  });
}

// Same number of rows as once, but a value that is always the same came out differently.
function otherValues(t, e, once, unstable) {
  const a = valuesByColumn(e), b = valuesByColumn(once);
  return Object.keys(b).filter((c) =>
    !unstable.values.has(`${t}\0${c}`) && !isIdColumn(c) && !b[c].some(isTemporal) && JSON.stringify(a[c]) !== JSON.stringify(b[c]));
}

export function judge({ once, twice, together }, noisyTables = new Set()) {
  const unstable = unstableColumns(once);
  const e1 = once[0].effect;
  const all = [...once, ...twice, ...together].map((r) => r.effect);
  const tables = [...new Set(all.flatMap(Object.keys))].sort();
  const judged = tables.filter((t) => !noisyTables.has(t) && !isBookkeeping(t, all));
  const guarded = (t) => twice.every((r) => sameEffect(t, of(r.effect, t), of(e1, t), unstable));
  const unchanged = (r) => judged.every((t) => sameEffect(t, of(r.effect, t), of(e1, t), unstable));
  const blocked = twice.every((r) => refused(r) || unchanged(r));
  const wrote = (e) => e.ins || e.del || e.upd;

  const bad = [], odd = [], notes = new Set();
  const outcomeOnce = outcome(once[0].replies[0]);
  const stableOutcome = once.every((r) => outcome(r.replies[0]) === outcomeOnce);
  const answered = together.filter((r) => r.replies.every((x) => x.status > 0));
  together.forEach((run, i) => {
    const worse = judged.filter((t) => guarded(t) && wrote(of(e1, t)) && bigger(t, of(run.effect, t), of(e1, t), unstable));
    if (worse.length) bad.push({ try: i, tables: worse });
    if (!run.replies.every((x) => x.status > 0)) return;
    const bothOk = run.replies.every(ok);
    let strange = false;
    // Over all tables together: two new rows but a counter that moved once matches neither.
    const matches = (other) => judged.every((t) => sameEffect(t, of(run.effect, t), of(other, t), unstable));
    if (!matches(e1) && !twice.some((r) => matches(r.effect))
        && (bothOk || judged.some((t) => bigger(t, of(run.effect, t), of(e1, t), unstable)))) {
      strange = true;
      notes.add('at the same moment the data ends up different from both once and twice in a row');
    }
    for (const t of judged) {
      const e = of(run.effect, t), one = of(e1, t);
      const likeOnce = sameEffect(t, e, one, unstable);
      if (likeOnce && !guarded(t) && bothOk && twice.every((r) => ok(r.replies[1]))) {
        strange = true;
        notes.add(`at the same moment both requests succeed but ${t} changes only once (lost update?)`);
      }
      for (const c of duplicates(t, run, twice)) {
        strange = true;
        notes.add(`at the same moment two new ${t} rows get the same ${c}, unlike in a row`);
      }
      if (likeOnce && guarded(t) && wrote(one)) for (const c of otherValues(t, e, one, unstable)) {
        strange = true;
        notes.add(`at the same moment ${t}.${c} ends up with a different value than after once`);
      }
    }
    const turnedAway = (r) => refused(r) || (stableOutcome && outcome(r.replies[1]) !== outcomeOnce);
    const accepted = (r) => ok(r) && (!stableOutcome || outcome(r) === outcomeOnce);
    if (once.every((r) => ok(r.replies[0])) && run.replies.every(accepted) && twice.every(turnedAway)) {
      strange = true;
      notes.add('at the same moment both requests are accepted, although in a row the second is refused');
    }
    if (strange) odd.push({ try: i });
  });

  const n = answered.length;
  const base = { blocked, unstable, judged, notes: [...notes], tries: n, bad: bad.length, wrong: 0, example: null };
  const example = (i, t) => ({ try: i + 1, table: t, rows: of(together[i].effect, t).insRows.slice(0, 4),
    updates: of(together[i].effect, t).updRows.slice(0, 3).map((r) => ({ before: r.before, after: r.after, cols: r.cols })),
    deleted: of(together[i].effect, t).delRows.slice(0, 3) });

  if (answered.length * 2 < together.length || !answered.length)
    return { ...base, verdict: "couldn't test", reason: 'the app often did not answer two requests sent at the same moment' };
  if (bad.length && blocked) {
    const extra = (name) => of(together[bad[0].try].effect, name).ins - of(e1, name).ins;
    const t = [...bad[0].tables].sort((a, b) => extra(b) - extra(a))[0]; // show new rows if there are any
    return { ...base, verdict: 'CONFIRMED', wrong: bad.length, example: example(bad[0].try, t),
      notes: base.notes.filter((n) => !n.includes('different from both')),
      reason: `repeating it in a row is refused or ignored, but two at the same moment both take effect (${[...new Set(bad.flatMap((b) => b.tables))].join(', ')})` };
  }

  const reasons = [];
  const takes = judged.filter((t) => twice.some((r) => !refused(r) && !sameEffect(t, of(r.effect, t), of(e1, t), unstable)));
  if (takes.length) reasons.push(`repeating it also takes effect; may be intended (${takes.join(', ')})`);
  const leaks = judged.filter((t) => !takes.includes(t) && !guarded(t));
  if (leaks.length) reasons.push(`the repeated request got an error but still changed data (${leaks.join(', ')})`);
  if (bad.length) notes.add(`at the same moment ${bad[0].tables.join(', ')} changes more than once would (${bad.length} of ${n} tries)`);
  if (once.every((r) => ok(r.replies[0])) && answered.every((r) => !r.replies.some(ok)))
    notes.add('both requests got an error every time they were sent at the same moment');
  // Changes in places that a single request never writes: worth a look, not proof.
  for (const run of together) for (const t of judged) {
    if (wrote(of(run.effect, t)) && !wrote(of(e1, t)) && twice.every((r) => !wrote(of(r.effect, t))))
      notes.add(`only at the same moment, ${t} also changes`);
  }
  const wrong = new Set([...odd, ...bad].map((x) => x.try)).size;
  if (reasons.length || notes.size) {
    const i = (bad[0] ?? odd[0])?.try ?? 0;
    const t = bad[0]?.tables[0] ?? takes[0] ?? judged.find((x) => wrote(of(together[i].effect, x))) ?? tables[0];
    return { ...base, verdict: 'REVIEW', notes: [...notes], wrong,
      reason: reasons.join('; ') || 'at the same moment the data ends up different', example: t ? example(i, t) : null };
  }
  return { ...base, verdict: `no problem found in ${n} tries` };
}
