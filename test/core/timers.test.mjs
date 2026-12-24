import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LAYERS, project } from './helpers.mjs';

const APP = `
const fs = require('node:fs');
const vm = require('node:vm');
const { promisify } = require('node:util');
const tp = require('node:timers/promises');
const H = 3600000;
const start = Date.now();
const hours = () => Math.round((Date.now() - start) / H * 100) / 100;
const log = (...a) => fs.appendFileSync('out.txt', a.join(' ') + '\\n');

// now, between advances
setTimeout(() => { log('A'); process.nextTick(() => log('A-tick')); Promise.resolve().then(() => log('A-micro')); }, 10);
setTimeout(() => log('B'), 10);
const cancelled = setTimeout(() => log('cancelled-ran'), 20);
clearTimeout(+cancelled);
setTimeout(() => log('overflow'), 2 ** 31 + 5);
setTimeout(function () { log('this', this.constructor.name, this.hasRef()); }, 5);
promisify(setTimeout)(15, 'val').then((v) => log('promisified', v));

// later, only reached by advancing
setTimeout(() => { log('V1'); process.nextTick(() => log('V1-tick')); Promise.resolve().then(() => log('V1-micro')); }, H);
setTimeout(() => log('V2'), H);
let n = 0;
setInterval(() => { n += 1; }, H);
setTimeout(() => log('count', n), 72 * H + 10);
const r = setTimeout(() => log('refreshed', hours()), 2 * H);
setTimeout(() => r.refresh(), H);
let k = 0;
const c = setInterval(() => { k += 1; if (k === 3) { clearInterval(c); log('cleared-interval', hours()); } }, H);
tp.setTimeout(5 * H, 'x').then((v) => log('promise-timeout', v, hours()));
(async () => { let m = 0; for await (const _ of tp.setInterval(10 * H)) { if (++m === 3) break; } log('async-iterator', hours()); })();
const abort = new AbortController();
tp.setTimeout(10 * H, 0, { signal: abort.signal }).catch((e) => log('aborted', e.name, e.code, hours()));
setTimeout(() => abort.abort(), H);
setTimeout(() => log('unref-ran'), 4 * H).unref();

setTimeout(() => {
  class Mine extends Date {}
  const now = new Date();
  log('date', now instanceof Date, now.constructor === Date, new Mine() instanceof Date, new Mine() instanceof Mine, Date.length, Date().includes(String(now.getFullYear())));
  const f = new Intl.DateTimeFormat('en-GB', { dateStyle: 'short' });
  log('intl', f.format() === f.format(now), f.formatToParts().length > 0);
  log('vm', Math.abs(vm.runInNewContext('Date.now()') - Date.now()) < 1000, Math.abs(vm.runInContext('new Date().getTime()', vm.createContext({})) - Date.now()) < 1000);
  log('mono', Math.round((performance.now() - p0) / H), Math.round(Number(process.hrtime.bigint() - h0) / 1e9 / 3600), process.hrtime(h1)[0] > 47 * 3600);
  log('timestamp', Math.round((performance.timeOrigin + performance.now() - Date.now()) / 1000));
}, 48 * H);
const p0 = performance.now();
const h0 = process.hrtime.bigint();
const h1 = process.hrtime();
`;

for (const layer of LAYERS) {
  test(`timer and date semantics (${layer})`, async () => {
    const app = project({ 'app.js': APP }, { layer });
    try {
      await app.start();
      await new Promise((r) => setTimeout(r, 300));
      const early = app.lines('out.txt');
      assert.ok(early.indexOf('A') < early.indexOf('A-tick') && early.indexOf('A-micro') < early.indexOf('B'), early.join());
      for (const line of ['this Timeout true', 'promisified val', 'overflow']) assert.ok(early.includes(line), `${line}: ${early}`);
      assert.ok(!early.includes('cancelled-ran'));

      const result = await app.advance('4d');
      assert.equal(result.exitCode, 0, result.message);
      const out = app.lines('out.txt');
      const at = (line) => out.indexOf(line);
      assert.ok(at('V1') < at('V1-tick') && at('V1-tick') < at('V1-micro') && at('V1-micro') < at('V2'), out.join());
      for (const line of [
        'count 72', 'refreshed 3', 'cleared-interval 3', 'promise-timeout x 5', 'async-iterator 30',
        'aborted AbortError ABORT_ERR 1', 'unref-ran', 'date true true true true 7 true', 'intl true true',
        'vm true true', 'mono 48 48 true', 'timestamp 0',
      ]) assert.ok(out.includes(line), `missing "${line}" in\n${out.join('\n')}`);
    } finally {
      await app.close();
    }
  });
}

test('a callback that throws is reported and fails the advance', async () => {
  const app = project({
    'app.js': `process.on('uncaughtException', () => {});
setTimeout(() => { throw new Error('boom in job'); }, 3600000);
setTimeout(() => console.log('later job ran'), 7200000);
require('http').createServer().listen(0);`,
  });
  try {
    await app.start();
    const result = await app.advance('1d');
    assert.equal(result.exitCode, 1, result.message);
    assert.match(result.message, /^FAILED/);
    assert.ok(result.events.some((e) => e.kind === 'error' && e.detail.includes('boom in job')));
    assert.match(JSON.stringify(result.events), /later job ran/);
  } finally {
    await app.close();
  }
});

test('a throwing callback with no handler crashes the app, as in Node, and says so', async () => {
  const app = project({ 'app.js': `setTimeout(() => { throw new Error('fatal job'); }, 3600000); require('http').createServer().listen(0);` });
  try {
    await app.start();
    const result = await app.advance('1d');
    assert.equal(result.exitCode, 1, result.message);
    assert.match(result.message, /error|exited/);
    assert.ok(result.events.some((e) => e.kind === 'error' && e.detail.includes('fatal job')), JSON.stringify(result.events));
  } finally {
    await app.close();
  }
});

test('a self-rescheduling 0 ms loop hits the limit and is named', async () => {
  const app = project({ 'app.js': `function spin() { setTimeout(spin, 0); }\nspin();` });
  try {
    await app.start(['node', 'app.js'], ['--max-callbacks', '4000']);
    const result = await app.advance('1d');
    assert.equal(result.exitCode, 4, result.message);
    assert.match(result.message, /limit of 4,000 .*app\.js:1/);
    assert.ok(result.events.some((e) => e.kind === 'warn' && /once per virtual second/.test(e.detail)));
  } finally {
    await app.close();
  }
});

test('advancing needs confirmation once; exit 2 without it', async () => {
  const app = project({ 'app.js': `require('http').createServer().listen(0);` });
  try {
    await app.start();
    const first = await app.cli(['advance', '1d']);
    assert.equal(first.code, 2);
    assert.match(first.stdout, /--yes/);
    assert.equal((await app.advance('1d')).exitCode, 0);
    assert.equal((await app.advance('1d', [])).exitCode, 0, 'not asked again');
  } finally {
    await app.close();
  }
});
