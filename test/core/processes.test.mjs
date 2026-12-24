import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import net from 'node:net';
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

test('a server that speaks first, slowly, is waited for (SMTP, MySQL)', async () => {
  // Outside the app, and slower than the quiet time.
  const mail = net.createServer((socket) => {
    setTimeout(() => socket.write('220 hello\r\n'), 150);
    socket.on('data', () => setTimeout(() => socket.end('250 queued\r\n'), 150));
  });
  await new Promise((r) => mail.listen(0, '127.0.0.1', r));
  const app = project({
    'app.js': `const net = require('node:net');
setTimeout(() => {
  const due = Date.now();
  const socket = net.connect(${mail.address().port}, '127.0.0.1');
  socket.on('data', (d) => {
    if (String(d).startsWith('220')) socket.write('MAIL\\r\\n');
    else console.log('mail sent after', Math.round((Date.now() - due) / 60000), 'minutes');
  });
}, 3600000);
setTimeout(() => console.log('next day'), 86400000);`,
  });
  try {
    await app.start();
    const result = await app.advance('2d');
    assert.equal(result.exitCode, 0, result.message);
    assert.match(JSON.stringify(result.events), /mail sent after 0 minutes/);
  } finally {
    await app.close();
    mail.close();
  }
});

test('fetch on a kept-alive connection is finished before time moves on', async () => {
  const app = project({
    'app.js': `const http = require('node:http');
const server = http.createServer((req, res) => res.end(new Date().toISOString().slice(0, 10))).listen(0);
setInterval(async () => {
  const asked = new Date().toISOString().slice(0, 10);
  for (let i = 0; i < 2; i += 1) {
    const r = await fetch('http://127.0.0.1:' + server.address().port);
    console.log('answer', (await r.text()) === asked && new Date().toISOString().slice(0, 10) === asked);
  }
}, 86400000);`,
  });
  try {
    await app.start();
    const result = await app.advance('5d');
    assert.equal(result.exitCode, 0, result.message);
    const lines = result.events.flatMap((e) => e.lines ?? [e.detail]).filter((l) => /answer/.test(l));
    assert.deepEqual(lines, Array(10).fill('answer true'));
  } finally {
    await app.close();
  }
});

test('a streamed response is waited for to its end, in another process', async () => {
  const app = project({
    'app.js': `const fs = require('node:fs');
require('node:child_process').spawn(process.execPath, ['server.js'], { stdio: 'inherit' });
setInterval(async () => {
  const asked = new Date().toISOString().slice(0, 10);
  const r = await fetch('http://127.0.0.1:' + fs.readFileSync('port', 'utf8'));
  const body = await r.text();
  console.log('body', body, new Date().toISOString().slice(0, 10) === asked);
}, 86400000);`,
    'server.js': `const fs = require('node:fs');
const { execFile } = require('node:child_process');
require('node:http').createServer((req, res) => {
  res.flushHeaders();
  res.write('first ');
  execFile('sleep', ['0.2'], () => res.end('last'));
}).listen(0, function () { fs.writeFileSync('port', String(this.address().port)); });`,
  });
  try {
    await app.start();
    await new Promise((r) => setTimeout(r, 500));
    const result = await app.advance('4d');
    assert.equal(result.exitCode, 0, result.message);
    const lines = result.events.flatMap((e) => e.lines ?? [e.detail]).filter((l) => /^body/.test(l));
    assert.deepEqual(lines, Array(4).fill('body first last true'));
  } finally {
    await app.close();
  }
});

test('a timeout does not fire because of a jump while another process works on the reply', async () => {
  const app = project({
    'app.js': `const fs = require('node:fs');
require('node:child_process').spawn(process.execPath, ['server.js'], { stdio: 'inherit' });
setTimeout(async () => {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 5000);
  try {
    const r = await fetch('http://127.0.0.1:' + fs.readFileSync('port', 'utf8'), { signal: abort.signal });
    console.log('reply', await r.text());
  } catch (e) { console.log('gave up', e.name); }
  clearTimeout(timer);
}, 3600000);`,
    'server.js': `const fs = require('node:fs');
const { execFile } = require('node:child_process');
require('node:http').createServer((req, res) => execFile('sleep', ['0.4'], () => res.end('in time')))
  .listen(0, function () { fs.writeFileSync('port', String(this.address().port)); });`,
  });
  try {
    await app.start();
    await new Promise((r) => setTimeout(r, 500));
    const result = await app.advance('1d');
    assert.equal(result.exitCode, 0, result.message);
    assert.match(JSON.stringify(result.events), /reply in time/);
    assert.doesNotMatch(JSON.stringify(result.events), /gave up/);
  } finally {
    await app.close();
  }
});

// `node --watch` keeps a parent process that never runs app code and cannot join.
const JOB = `const fs = require('node:fs');
setInterval(() => fs.appendFileSync('jobs', Date.now() + '\\n'), 3600000);
require('node:http').createServer().listen(0);
`;
const hasTsx = spawnSync('tsx', ['--version']).status === 0;

for (const layer of LAYERS) {
  for (const [name, command, skip] of [
    ['node --watch', ['node', '--watch', 'app.js'], false],
    ['node --watch-path', ['node', '--watch-path=src', 'app.js'], false],
    ['tsx --watch', ['tsx', '--watch', 'app.js'], !hasTsx && 'tsx is not installed'],
  ]) {
    test(`${name}: the supervisor is not a stray (${layer})`, { skip }, async () => {
      const app = project({ 'app.js': JOB, 'src/other.js': '' }, { layer });
      try {
        await app.start(command);
        const result = await app.advance('1d');
        assert.equal(result.exitCode, 0, `${result.message}\n${app.read('.syzygy/app.log')}`);
        assert.equal(app.lines('jobs').length, 24);
      } finally {
        await app.close();
      }
    });
  }

  test(`--watch does not hide a process that runs off the clock (${layer})`, async () => {
    // off.js runs app code without the preload, has "--watch" among its own
    // arguments and even has a child on the clock. None of that makes it a supervisor.
    const app = project({
      'app.js': `const { spawn } = require('node:child_process');
spawn('sh', ['-c', 'O="$NODE_OPTIONS" S="$SYZYGY_SOCKET" env -u NODE_OPTIONS -u SYZYGY_SOCKET node off.js --watch'], { stdio: 'inherit' });
require('node:http').createServer().listen(0);`,
      'off.js': `require('node:child_process').spawn(process.execPath, ['child.js'], { stdio: 'inherit', env: { ...process.env, NODE_OPTIONS: process.env.O, SYZYGY_SOCKET: process.env.S } });
setInterval(() => {}, 1000);`,
      'child.js': `require('node:fs').writeFileSync('child', 'up'); setInterval(() => {}, 1000);`,
    }, { layer });
    try {
      await app.start();
      for (let i = 0; i < 100 && !app.read('child'); i += 1) await new Promise((r) => setTimeout(r, 100));
      const out = await app.cli(['advance', '1d', '--yes']);
      assert.equal(out.code, 3, out.stdout);
      assert.match(out.stdout, /not on the clock/);
      assert.doesNotMatch(out.stdout, /Done:|Clocks agree/);
    } finally {
      await app.close();
    }
  });

  test(`a --watch whose child is off the clock is still reported (${layer})`, async () => {
    const app = project({
      'app.js': `require('node:child_process').spawn('sh', ['-c', 'env -u NODE_OPTIONS -u SYZYGY_SOCKET node --watch off.js'], { stdio: 'ignore' });
require('node:http').createServer().listen(0);`,
      'off.js': `setInterval(() => {}, 1000);`,
    }, { layer });
    try {
      await app.start();
      await new Promise((r) => setTimeout(r, 1000));
      const out = await app.cli(['advance', '1d', '--yes']);
      assert.equal(out.code, 3, out.stdout);
    } finally {
      await app.close();
    }
  });
}
