import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HOUR, LAYERS, project } from './helpers.mjs';

// Two processes that talk over HTTP, with jobs that wait on timers, files,
// child processes and worker threads.
const SERVER = `
const fs = require('node:fs');
const http = require('node:http');
const { execFile } = require('node:child_process');
const { Worker } = require('node:worker_threads');
const sleep = require('node:timers/promises').setTimeout;
const log = (line) => fs.appendFileSync('order.txt', Date.now() + ' ' + line + '\\n');
const worker = new Worker('const { parentPort } = require("node:worker_threads"); parentPort.on("message", (m) => setTimeout(() => parentPort.postMessage(m + "!"), 200));', { eval: true });
http.createServer(async (req, res) => {
  log('server-got');
  await sleep(500);
  await fs.promises.readFile(__filename);
  await new Promise((done) => execFile(process.execPath, ['-e', 'setTimeout(() => {}, 100)'], done));
  const answer = await new Promise((done) => { worker.once('message', done); worker.postMessage('ok'); });
  log('server-done');
  res.end(answer);
}).listen(0, function () { fs.writeFileSync('port', String(this.address().port)); });
`;

const APP = `
const fs = require('node:fs');
const { spawn } = require('node:child_process');
const sleep = require('node:timers/promises').setTimeout;
const log = (line) => fs.appendFileSync('order.txt', Date.now() + ' ' + line + '\\n');
spawn(process.execPath, ['server.js'], { stdio: 'inherit' });
const H = 3600000;
setTimeout(async () => { log('job1-start'); await sleep(10 * 60000); log('job1-end'); }, H);
setTimeout(() => log('job2'), H + 5 * 60000);
setInterval(async () => {
  log('call');
  const r = await fetch('http://127.0.0.1:' + fs.readFileSync('port', 'utf8'), { signal: undefined });
  log('reply-' + await r.text());
}, 6 * H);
`;

for (const layer of LAYERS) {
  test(`two processes stay in time order (${layer})`, async () => {
    const app = project({ 'app.js': APP, 'server.js': SERVER }, { layer });
    try {
      await app.start();
      const result = await app.advance('2d');
      assert.equal(result.exitCode, 0, `${result.message}\n${app.read('.syzygy/app.log')}`);
      const rows = app.lines('order.txt').map((line) => ({ at: Number(line.split(' ')[0]), what: line.split(' ')[1] }));
      const names = rows.map((r) => r.what);
      assert.deepEqual(names.slice(0, 3), ['job1-start', 'job2', 'job1-end']);
      const calls = names.slice(3);
      assert.equal(calls.length, 8 * 4, names.join());
      for (let i = 0; i < calls.length; i += 4) assert.deepEqual(calls.slice(i, i + 4), ['call', 'server-got', 'server-done', 'reply-ok!']);
      for (let i = 1; i < rows.length; i += 1) assert.ok(rows[i].at >= rows[i - 1].at, `time went back at ${i}`);
      const first = rows.find((r) => r.what === 'call').at;
      for (let i = 0; i < 8; i += 1) {
        const call = rows.filter((r) => r.what === 'call')[i].at;
        const reply = rows.filter((r) => r.what === 'reply-ok!')[i].at;
        assert.ok(Math.abs(call - first - i * 6 * HOUR) < 5000, `call ${i} at the wrong time`);
        assert.ok(reply - call < 10_000, `reply ${i} came ${reply - call} ms of app time later`);
      }
      assert.ok(result.clocks.length >= 2 && result.clocks.every((c) => c.ok), JSON.stringify(result.clocks));
    } finally {
      await app.close();
    }
  });
}

test('sockets that never answer, promises that never settle, and event streams', async () => {
  const app = project({
    'app.js': `
const net = require('node:net');
const http = require('node:http');
const sleep = require('node:timers/promises').setTimeout;
const silent = net.createServer(() => {}).listen(0);
const web = http.createServer((req, res) => {
  if (req.url === '/events') { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write('data: hi\\n\\n'); return; }
}).listen(0);
setTimeout(async () => {
  new Promise(() => {});
  net.connect(silent.address().port).write('anyone there?');
  const r = await fetch('http://127.0.0.1:' + web.address().port + '/events');
  r.body.getReader().read().then(() => console.log('got an event'));
  const slow = await fetch('http://127.0.0.1:' + web.address().port + '/never', { signal: AbortSignal.timeout(4000) }).catch((e) => e.name);
  console.log('gave up:', slow);
}, 3600000);
setTimeout(() => console.log('the next job ran'), 7200000);
`,
  });
  try {
    await app.start();
    const result = await app.advance('1d');
    assert.equal(result.exitCode, 0, result.message);
    const text = JSON.stringify(result.events);
    assert.match(text, /got an event/);
    assert.match(text, /the next job ran/);
    assert.match(text, /no longer waiting/);
  } finally {
    await app.close();
  }
});

test('a child with its own env, a worker, a process that exits, and pending work at exit', async () => {
  const app = project({
    'app.js': `
const fs = require('node:fs');
const { spawn, execFile, execFileSync } = require('node:child_process');
const { Worker } = require('node:worker_threads');
const H = 3600000;
new Worker('setInterval(() => require("node:fs").appendFileSync("worker.txt", new Date().toISOString() + "\\\\n"), ' + 6 * H + ')', { eval: true });
const short = spawn(process.execPath, ['-e', 'setTimeout(() => console.log("short child done at", new Date().toISOString().slice(0, 13)), ' + 2 * H + ')'], { stdio: 'inherit' });
setTimeout(() => {
  fs.writeFileSync('expected.txt', new Date().toISOString().slice(0, 13));
  execFile(process.execPath, ['-p', 'new Date().toISOString().slice(0, 13)'], { env: { PATH: process.env.PATH } }, (e, out) => fs.writeFileSync('child.txt', out.trim()));
  fs.writeFileSync('sync.txt', execFileSync(process.execPath, ['-p', 'new Date().toISOString().slice(0, 13)'], { env: {} }).toString().trim());
}, 30 * H);
require('node:http').createServer().listen(0);
`,
  });
  try {
    await app.start();
    const result = await app.advance('2d');
    assert.equal(result.exitCode, 0, `${result.message}\n${JSON.stringify(result.clocks)}`);
    assert.equal(app.lines('worker.txt').length, 8);
    assert.match(JSON.stringify(result.events), /short child done at/);
    assert.equal(app.read('child.txt'), app.read('expected.txt'), 'child with its own env is on the clock');
    assert.equal(app.read('sync.txt'), app.read('expected.txt'), 'execFileSync child is on the clock');
  } finally {
    await app.close();
  }
});
