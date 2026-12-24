import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { BIN, project } from './helpers.mjs';

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const running = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

test('a Node process that never joined the clock: exit 3 and no success line', async () => {
  const app = project({
    'app.js': `require('node:child_process').spawn('sh', ['-c', 'env -u NODE_OPTIONS -u SYZYGY_SOCKET node -e "setInterval(() => {}, 1000)"'], { stdio: 'ignore' });
require('node:http').createServer().listen(0);`,
  });
  try {
    await app.start();
    await pause(500);
    const out = await app.cli(['advance', '1d', '--yes']);
    assert.equal(out.code, 3, out.stdout);
    assert.match(out.stdout.trim().split('\n').at(-1), /^FAILED: clocks disagree/);
    assert.doesNotMatch(out.stdout, /Done:|Clocks agree/);
  } finally {
    await app.close();
  }
});

test('a rejected job fails the advance even when the app has its own handler', async () => {
  const app = project({
    'app.js': `process.on('unhandledRejection', () => {});
setTimeout(async () => { throw new Error('rejected job'); }, 3600000);
require('node:http').createServer().listen(0);`,
  });
  try {
    await app.start();
    const result = await app.advance('1d');
    assert.equal(result.exitCode, 1, result.message);
    assert.ok(result.events.some((e) => e.kind === 'error' && e.detail.includes('rejected job')));
  } finally {
    await app.close();
  }
});

test('a day of one-second ticking is exact and quick', async () => {
  const app = project({
    'app.js': `let chain = 0, ticks = 0;
(function again() { setTimeout(() => { chain += 1; again(); }, 1000); })();
setInterval(() => { ticks += 1; }, 1000);
setTimeout(() => console.log('ticks', ticks, chain > 80000), 86400000 + 500);`,
  });
  try {
    await app.start();
    const started = Date.now();
    const result = await app.advance('1d 1s');
    assert.equal(result.exitCode, 0, result.message);
    assert.match(JSON.stringify(result.events), /ticks 86400 true/);
    assert.ok(result.fired > 170_000);
    assert.ok(Date.now() - started < 40_000, `took ${Date.now() - started} ms for ${result.fired} runs`);
  } finally {
    await app.close();
  }
});

test('two processes that both tick every second keep their order', async (t) => {
  const tick = (name) => `const fs = require('node:fs'); setInterval(() => fs.appendFileSync('ticks.txt', '${name} ' + Date.now() + '\\n'), 1000);`;
  const app = project({
    'app.js': `require('node:child_process').spawn(process.execPath, ['b.js'], { stdio: 'inherit' });\n${tick('a')}`,
    'b.js': tick('b'),
  });
  try {
    await app.start();
    await pause(500);
    const started = Date.now();
    const result = await app.advance('5m');
    t.diagnostic(`${result.fired} runs across two processes took ${Date.now() - started} ms`);
    assert.equal(result.exitCode, 0, result.message);
    const times = app.lines('ticks.txt').map((l) => Number(l.split(' ')[1]));
    assert.ok(times.length >= 600, `${times.length}`);
    for (let i = 1; i < times.length; i += 1) assert.ok(times[i] >= times[i - 1] - 50, `out of order at ${i}: ${times[i] - times[i - 1]}`);
  } finally {
    await app.close();
  }
});

test('Ctrl-C on a foreground run stops the whole process tree', async () => {
  const app = project({
    'app.js': `const fs = require('node:fs');
const child = require('node:child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
fs.writeFileSync('pids', process.pid + ' ' + child.pid);`,
  });
  const run = spawn(process.execPath, [BIN, 'run', '--', process.execPath, 'app.js'], { cwd: app.dir, stdio: 'ignore' });
  const exited = new Promise((r) => run.on('exit', r));
  try {
    for (let i = 0; i < 100 && !app.read('pids'); i += 1) await pause(100);
    const pids = app.read('pids').split(' ').map(Number);
    run.kill('SIGINT');
    assert.equal(await exited, 130);
    assert.deepEqual(pids.filter(running), []);
    assert.ok(!existsSync(path.join(app.dir, '.syzygy', 'state.json')));
  } finally {
    run.kill('SIGKILL');
    await app.close();
  }
});

test('a job that never settles stops the advance, is named, and exits 4', async () => {
  const app = project({
    'app.js': `setTimeout(() => require('node:child_process').execFile('sleep', ['60'], () => {}), 3600000);
setTimeout(() => console.log('must not run'), 7200000);
require('node:http').createServer().listen(0);`,
  }, { env: { SYZYGY_SETTLE_MS: '3000' } });
  try {
    await app.start();
    const result = await app.advance('1d');
    assert.equal(result.exitCode, 4, result.message);
    assert.match(result.message, /^FAILED: did not settle: .*app\.js:1.*child process/);
    assert.equal(result.targetReached, false);
    assert.doesNotMatch(JSON.stringify(result.events), /must not run/);
  } finally {
    await app.close();
  }
});

test('a limit given to advance says how far it got, and going again continues from there', async () => {
  const app = project({
    'app.js': `const fs = require('node:fs');
setInterval(() => fs.appendFileSync('ticks', Date.now() + '\\n'), 1000);`,
  });
  try {
    await app.start();
    const stopped = await app.advance('1h', ['--yes', '--max-callbacks', '1000']);
    assert.equal(stopped.exitCode, 4, stopped.message);
    assert.equal(stopped.targetReached, false);
    assert.match(stopped.message, /Got 1[67]m( \d+s)? of 1h\..*running the same advance again continues.*--max-callbacks N raises/s);
    const left = /`syzygy advance (\S+)` ends where/.exec(stopped.message)[1];
    const rest = await app.advance(left);
    assert.equal(rest.exitCode, 0, rest.message);
    assert.ok(Math.abs(rest.to - (stopped.from + 3_600_000)) < 2000, `${rest.to} ${stopped.from}`);

    // Every tick once, a second apart: nothing skipped, nothing run twice.
    const at = app.lines('ticks').map(Number).filter((t) => t > stopped.from + 1500 && t < rest.to);
    assert.ok(at.length > 3550, `${at.length}`);
    for (let i = 1; i < at.length; i += 1) assert.ok(at[i] - at[i - 1] > 500 && at[i] - at[i - 1] < 1500, `gap of ${at[i] - at[i - 1]} at ${i}`);

    const slow = await app.advance('30d', ['--max-minutes=0.02']);
    assert.equal(slow.exitCode, 4, slow.message);
    assert.match(slow.message, /after 0\.02 minutes of real time.*Got .* of 30d\..*--max-minutes N raises/s);
    assert.equal((await app.cli(['advance', '1h', '--max-minutes', 'soon'])).code, 1);
  } finally {
    await app.close();
  }
});
