// libfaketime keeps one process-wide "don't fake" switch around some of its
// wrapped waits. These check that no thread ever reads real time because of it,
// and that shared memory never gets in the way of a child. Run it as root too:
// then one child really is another user.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LAYERS, project } from './helpers.mjs';

const HAMMER = `
const fs = require('node:fs');
const { execSync } = require('node:child_process');
const { Worker, isMainThread, workerData, parentPort, threadId } = require('node:worker_threads');

// Reads the clock over and over; "behind" means a sample from before the floor,
// or earlier than the one before it.
function hammer(floor, ms, pause) {
  const gate = new Int32Array(new SharedArrayBuffer(4));
  let samples = 0, behind = 0, worst = 0, last = floor;
  const end = performance.now() + ms;
  while (performance.now() < end) {
    for (let i = 0; i < 200; i += 1) {
      const t = i % 2 ? Date.now() : new Date().getTime();
      samples += 1;
      if (t < last - 20) { behind += 1; worst = Math.max(worst, last - t); }
      else last = t;
    }
    if (pause === 'wait') Atomics.wait(gate, 0, 0, 2);
    if (pause === 'exec') execSync('true');
  }
  return { samples, behind, worst };
}

// Holds a lock, so that another connection sleeps inside SQLite waiting for it:
// a native thread sitting in the C library's sleep.
function locked() {
  const { DatabaseSync } = require('node:sqlite');
  const holder = new DatabaseSync('lock.db');
  holder.exec('create table if not exists t(a); begin exclusive');
  return holder;
}

if (!isMainThread) {
  if (workerData.pause === 'block') {
    const { DatabaseSync } = require('node:sqlite');
    const other = new DatabaseSync('lock.db', { timeout: 700 });
    parentPort.postMessage('sleeping');
    try { other.exec('insert into t values (1)'); } catch {}
    parentPort.postMessage('woke');
  } else if (workerData.pause === 'idle') {
    // Sits in the event loop's poll with a server open while others read.
    require('node:net').createServer().listen(0);
    setTimeout(() => process.exit(0), 4000).ref();
  } else parentPort.postMessage(hammer(workerData.floor, workerData.ms, workerData.pause));
} else {
  require('node:http').createServer().listen(0);
  setTimeout(async () => {
    const floor = Date.now();
    const run = (pause, ms) => new Promise((done) => {
      const w = new Worker(__filename, { workerData: { floor, ms, pause } });
      if (pause === 'idle') done(null);
      else w.once('message', done);
    });
    await run('idle', 0);
    // main idle in its poll while workers read, with thread-pool work going on
    const pool = setImmediate(function read() { fs.stat(__filename, () => {}); });
    const busy = await Promise.all([run('none', 600), run('wait', 600), run('exec', 600), run('none', 600)]);
    // main reads while workers wait or sit in poll
    const sleepers = Promise.all([run('wait', 800), run('exec', 800)]);
    const mine = hammer(floor, 800, 'wait');
    // main reads while another thread sleeps inside a native library
    const holder = locked();
    const sleeper = new Worker(__filename, { workerData: { floor, ms: 0, pause: 'block' } });
    await new Promise((done) => sleeper.once('message', done));
    const during = hammer(floor, 400, 'none');
    holder.exec('rollback');
    const all = [...busy, mine, during, ...(await sleepers)];
    fs.writeFileSync('result.json', JSON.stringify(all));
  }, 86400000);
}
`;

for (const layer of LAYERS) {
  test(`no thread ever reads an earlier time (${layer})`, async (t) => {
    const app = project({ 'app.js': HAMMER }, { layer });
    // The machine's clock can itself be set back (a VM syncing its time). Measure
    // that here, against the monotonic clock, so that it is not held against us.
    let peak = -Infinity;
    let stepped = 0;
    const watch = setInterval(() => {
      const ahead = Date.now() - performance.now();
      stepped = Math.max(stepped, peak - ahead);
      peak = Math.max(peak, ahead);
    }, 2);
    try {
      await app.start();
      const result = await app.advance('2d');
      assert.equal(result.exitCode, 0, `${result.message}\n${app.read('.syzygy/app.log')}`);
      for (let i = 0; i < 100 && !app.read('result.json'); i += 1) await new Promise((r) => setTimeout(r, 100));
      const all = JSON.parse(app.read('result.json'));
      const samples = all.reduce((a, r) => a + r.samples, 0);
      t.diagnostic(`${samples} samples; the real clock went back by at most ${Math.round(stepped)} ms`);
      assert.ok(samples > 10_000, `${samples}`);
      assert.deepEqual(all.filter((r) => r.behind && r.worst > stepped + 20), [], 'some samples were behind');
    } finally {
      clearInterval(watch);
      await app.close();
    }
  });
}

// Rewriting the file in place lets a reader see old and new digits mixed, which
// can be a time far in the future. A file that is replaced cannot.
test('the clock file is replaced, never rewritten', async () => {
  const app = project({
    'app.js': `const fs = require('node:fs');
const file = process.env.SYZYGY_CLOCK;
const old = fs.openSync(file, 'r');
const read = () => { const b = Buffer.alloc(32); return b.toString('latin1', 0, fs.readSync(old, b, 0, 31, 0)); };
const before = read();
setTimeout(() => fs.writeFileSync('seen.json', JSON.stringify({ before, held: read(), now: fs.readFileSync(file, 'latin1') })), 86400000);
require('node:http').createServer().listen(0);`,
  });
  try {
    await app.start();
    const result = await app.advance('2d');
    assert.equal(result.exitCode, 0, result.message);
    const seen = JSON.parse(app.read('seen.json'));
    assert.equal(seen.held, seen.before, 'the file a reader had open was written over');
    assert.ok(parseFloat(seen.now) > 80_000, seen.now);
  } finally {
    await app.close();
  }
});

test('children and grandchildren never hang on shared memory and share the clock', async () => {
  const app = project({
    'app.js': `const { execFileSync } = require('node:child_process');
const options = process.getuid?.() === 0 ? { uid: 65534, gid: 65534 } : {};
setTimeout(() => {
  const year = execFileSync('sh', ['-c', 'sh -c "date +%Y-%m-%d"'], { timeout: 10000 }).toString().trim();
  console.log('child saw', year === new Date().toISOString().slice(0, 10), process.env.FAKETIME_SHARED === undefined);
  try { execFileSync('date', [], { ...options, cwd: '/', timeout: 10000 }); console.log('other-user child finished'); }
  catch (e) { console.log('other-user child failed', e.code ?? e.status); }
}, 86400000);
require('node:http').createServer().listen(0);`,
  });
  try {
    await app.start();
    const result = await app.advance('2d');
    const text = JSON.stringify(result.events);
    const status = JSON.parse((await app.cli(['status', '--json'])).stdout);
    // Without libfaketime a shell's date is on real time; only the hang matters then.
    assert.match(text, status.libfaketime ? /child saw true true/ : /child saw (true|false)/);
    assert.match(text, /other-user child finished/);
  } finally {
    await app.close();
  }
});
