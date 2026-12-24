// Replays one recorded action: idle, once, twice in a row, twice at the same moment.
import { exec } from 'node:child_process';
import net from 'node:net';
import { promisify } from 'node:util';
import { send, sendTogether } from './http.mjs';
import { diff, noiseFrom, emptyNoise } from './effect.mjs';
import { settle } from './settle.mjs';
import { findRepair, applyRepair } from './repair.mjs';
import { judge, sameCounts, isBookkeeping } from './verdict.mjs';
import { packResponse } from './store.mjs';
import { sleep, looksProduction, UserError } from './util.mjs';

const run = promisify(exec);

async function waitForPort(target) {
  for (let i = 0; i < 150; i++) {
    const up = await new Promise((resolve) => {
      const s = net.connect(target.port, target.host, () => { s.destroy(); resolve(true); });
      s.on('error', () => resolve(false));
    });
    if (up) return;
    await sleep(100);
  }
  throw new UserError('the app did not come back after --reset-cmd');
}

export function makeRunner({ store, db, target, action, resetCmd }) {
  const before = store.loadSnapshot(action.before);
  const raw = Buffer.from(action.request, 'base64');
  const noise = emptyNoise();
  let repair = null;

  async function reply(r) {
    if (r.status && looksProduction(r)) throw new UserError('refusing: the app says it runs in production');
    return packResponse(r);
  }

  // Data back to just before the action; returns the request to send and the data as it is now.
  async function fresh() {
    let base = await db.restore(before, store.root, noise);
    if (resetCmd) {
      await run(resetCmd);
      await waitForPort(target);
      base = (await settle(db, noise)).snap;
    }
    if (!repair) return { raw, base };
    const replies = new Map();
    for (const { get } of repair)
      if (!replies.has(get.id)) replies.set(get.id, await send(target, Buffer.from(get.request, 'base64')));
    base = (await settle(db, noise)).snap;
    return { raw: applyRepair(raw, repair, replies), base };
  }

  let stillChanging = false;
  async function finish(base, replies) {
    const s = await settle(db, noise);
    stillChanging ||= s.stillChanging;
    return { replies: await Promise.all(replies.map(reply)), effect: diff(base, s.snap, noise) };
  }

  return {
    before, noise,
    stillChanging: () => stillChanging,
    // Looks for the pages that handed out the tokens in this request; true if there are any.
    repairFromEarlierPages() {
      const found = findRepair(raw, store.gets().filter((g) => g.n <= action.seq));
      if (found.length) repair = found;
      return found.length > 0;
    },
    async idle(ms) {
      const { base } = await fresh();
      await sleep(ms);
      noiseFrom(diff(base, await db.snapshot()), noise);
    },
    async once() {
      const f = await fresh();
      return finish(f.base, [await send(target, f.raw)]);
    },
    async inARow() {
      const f = await fresh();
      const first = await send(target, f.raw);
      await settle(db, noise);
      return finish(f.base, [first, await send(target, f.raw)]);
    },
    async together(i) {
      const f = await fresh();
      return finish(f.base, await sendTogether(target, [f.raw, f.raw], { swap: i % 2 === 1 }));
    },
  };
}

// Why a single replay does not look like what was recorded (null when it does).
function mismatch(action, expected, once) {
  const names = [...new Set([expected, ...once.map((r) => r.effect)].flatMap(Object.keys))];
  const business = names.filter((t) => !isBookkeeping(t, [expected]));
  const tables = business.length ? business : names;
  const counts = (e, t) => e[t] ?? { ins: 0, del: 0, upd: 0 };
  for (const r of once) {
    const got = r.replies[0];
    if (!got.status) return { reason: `no reply from the app (${got.error})` };
    if (Math.floor(got.status / 100) !== Math.floor(action.response.status / 100))
      return { status: got.status, reason: `replaying it once gives status ${got.status}, recorded was ${action.response.status}` };
    const off = tables.find((t) => !sameCounts(counts(r.effect, t), counts(expected, t)));
    if (off) return { status: got.status, reason: `replaying it once changes ${off} differently from what was recorded` };
  }
  return null;
}

export async function checkAction({ store, db, target, action, tries = 20, quick = false, resetCmd, progress = () => {} }) {
  const started = Date.now();
  const runner = makeRunner({ store, db, target, action, resetCmd });
  const { noise, before } = runner;

  await runner.idle(Math.min(5000, Math.max(1200, 2 * (action.ms ?? 0))));
  const after = store.loadSnapshot(action.after);
  const expected = diff(before, after, noise);
  const notes = [];
  for (const t of Object.keys(diff(before, after)))
    if (noise.tables.has(t)) notes.push(`${t} gets rows by itself, so added or removed rows there are not judged`);

  const result = (extra) => ({ id: action.id, method: action.method, path: action.path, ms: Date.now() - started, ...extra });
  const couldNot = (reason, extra = {}) => result({ verdict: "couldn't test", reason, notes, ...extra });
  if (!Object.keys(expected).length) return couldNot('every change it made also happens by itself while idle');
  // Rows it added or removed in a table that also does that by itself cannot be told apart.
  const recorded = diff(before, after);
  const business = (e) => Object.keys(e).filter((t) => !isBookkeeping(t, [e]));
  const hidden = business(recorded).filter((t) => noise.tables.has(t) && (recorded[t].ins || recorded[t].del));
  if (hidden.length && business(expected).every((t) => noise.tables.has(t) && !expected[t].upd))
    return couldNot(`the tables it changes (${hidden.join(', ')}) also get rows by themselves while idle`);

  const onceRuns = async () => [await runner.once(), await runner.once(), await runner.once()];
  let once = await onceRuns();
  let repaired = false;
  let why = mismatch(action, expected, once);
  if (why && [400, 401, 403, 419, 422].includes(why.status)) {
    if (runner.repairFromEarlierPages()) {
      once = await onceRuns();
      why = mismatch(action, expected, once);
      repaired = !why;
      if (repaired) notes.push('a fresh token was fetched from an earlier page before each replay');
    }
  }
  if (why) return couldNot(why.reason, { once });

  progress('once done');
  const twice = [await runner.inARow(), await runner.inARow(), await runner.inARow()];
  const together = [];
  for (let i = 0; i < tries; i++) {
    together.push(await runner.together(i));
    if (quick && judge({ once, twice, together }, noise.tables).verdict === 'CONFIRMED') break;
  }
  let verdict = judge({ once, twice, together }, noise.tables);
  if (verdict.verdict === 'CONFIRMED') {
    // Look longer for slow background jobs before saying so.
    await runner.idle(2000);
    verdict = judge({ once, twice, together }, noise.tables);
  }
  if (runner.stillChanging()) notes.push('the data was still changing after 5 s in some runs');
  const { unstable, judged, blocked, ...rest } = verdict;
  return result({ ...rest, repaired, notes: [...notes, ...verdict.notes], once, twice, together });
}
