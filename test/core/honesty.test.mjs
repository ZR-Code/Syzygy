import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import http from 'node:http';
import { test } from 'node:test';
import { BIN, HOUR, LAYERS, project } from './helpers.mjs';

// An advance must never read as a success when the app did not get there.
const DAY = 24 * HOUR;
const LISTEN = "require('node:http').createServer().listen(0);\n";
const notDone = (result) => {
  assert.equal(result.ok, false, result.message);
  assert.notEqual(result.exitCode, 0, result.message);
  assert.doesNotMatch(result.message, /Done:|clocks agree/);
};
const movedAbout = (result, ms) => assert.ok(Math.abs(result.to - result.from - ms) < 60_000, `moved ${(result.to - result.from) / HOUR} h: ${result.message}`);
const advanceApp = async (files, span, check, options = {}) => {
  const app = project(files, options);
  try {
    await app.start(options.command);
    await check(await app.advance(span), app);
  } finally {
    await app.close();
  }
};

for (const layer of LAYERS) {
  test(`the app exiting with code 0 during an advance is a failure, and time stops there (${layer})`, async () => {
    await advanceApp({ 'app.js': `${LISTEN}setTimeout(() => process.exit(0), ${DAY});` }, '14d', (result) => {
      notDone(result);
      assert.match(result.message, /exited with code 0.* at \d{4}-\d\d-\d\dT.*time stopped there/);
      assert.equal(result.targetReached, false);
      movedAbout(result, DAY);
      assert.equal(result.fired, 1, 'the run that ended the app is counted');
    }, { layer });
  });

  test(`an app that simply runs out of work during an advance is a failure too (${layer})`, async () => {
    await advanceApp({ 'app.js': `setTimeout(() => console.log('last thing'), ${DAY});` }, '14d', (result) => {
      notDone(result);
      movedAbout(result, DAY);
      assert.equal(result.fired, 1);
    }, { layer });
  });

  test(`the only app process exiting while a shell lives on (${layer})`, async () => {
    await advanceApp({ 'app.js': `${LISTEN}setTimeout(() => process.exit(0), ${DAY});` }, '14d', (result) => {
      notDone(result);
      movedAbout(result, DAY);
    }, { layer, command: ['sh', '-c', 'node app.js; sleep 30'] });
  });

  test(`a crash under node --watch, which waits for changes (${layer})`, async () => {
    await advanceApp({ 'app.js': `${LISTEN}setTimeout(() => process.exit(3), ${DAY});` }, '14d', (result) => {
      notDone(result);
      assert.match(result.message, /exited with code 3/);
      movedAbout(result, DAY);
    }, { layer, command: ['node', '--watch', 'app.js'] });
  });

  test(`one of two processes, or a worker, crashing during an advance (${layer})`, async () => {
    for (const app of [
      `require('node:child_process').spawn(process.execPath, ['other.js'], { stdio: 'ignore' });`,
      `new (require('node:worker_threads').Worker)(require('node:path').resolve('other.js')).on('error', () => {}).on('exit', () => {});`,
    ]) {
      await advanceApp({ 'app.js': `${LISTEN}${app}\nsetInterval(() => {}, ${HOUR});`, 'other.js': `setInterval(() => {}, ${HOUR}); setTimeout(() => process.exit(7), ${DAY});` }, '14d', (result) => {
        notDone(result);
        assert.match(result.message, /code 7/);
        movedAbout(result, DAY);
      }, { layer });
    }
  });

  test(`children that do their job and end are not failures (${layer})`, async () => {
    await advanceApp({
      'app.js': `${LISTEN}const { spawn } = require('node:child_process');
spawn(process.execPath, ['-e', 'setTimeout(() => {}, ${HOUR})'], { stdio: 'ignore' });
setTimeout(() => spawn(process.execPath, ['-e', 'process.exit(0)'], { stdio: 'ignore' }), ${DAY});
setTimeout(() => { const c = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' }); setTimeout(() => c.kill(), 1000); }, ${DAY});`,
    }, '2d', (result) => assert.equal(result.exitCode, 0, result.message), { layer });
  });

  test(`a job whose promise rejects unhandled, and an AbortSignal timeout used to sleep (${layer})`, async () => {
    await advanceApp({ 'app.js': `${LISTEN}setTimeout(async () => { await null; throw new Error('boom'); }, ${DAY});` }, '14d', (result) => {
      notDone(result);
      assert.ok(result.events.some((e) => e.kind === 'error' && e.detail.includes('boom')), result.message);
    }, { layer });
    await advanceApp({
      'app.js': `${LISTEN}setTimeout(() => {
  const signal = AbortSignal.timeout(${HOUR});
  signal.onabort = () => console.log('woke', signal.reason.name, Math.round((Date.now() - from) / 60000));
  const from = Date.now();
}, ${HOUR});`,
    }, '1d', (result) => {
      assert.equal(result.exitCode, 0, result.message);
      assert.match(JSON.stringify(result.events), /woke TimeoutError 60/);
    }, { layer });
  });
}

// ---- requests that are not answered ---------------------------------------

async function outside(handler) {
  const server = http.createServer(handler);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { port: server.address().port, close: () => { server.closeAllConnections(); server.close(); } };
}
const SHORT = { SYZYGY_SETTLE_MS: '8000' };
const WAYS = {
  fetch: (port) => `fetch('http://127.0.0.1:${port}/').then((r) => r.text()).then((t) => console.log('got', t));`,
  'node:http': (port) => `require('node:http').get('http://127.0.0.1:${port}/', (r) => { let t = ''; r.on('data', (d) => { t += d; }); r.on('end', () => console.log('got', t)); });`,
  'a reused keep-alive connection': (port) => `fetch('http://127.0.0.1:${port}/again').then((r) => r.text()).then((t) => console.log('got', t));`,
};

for (const [name, call] of Object.entries(WAYS)) {
  test(`an answer after 3 seconds is waited for: ${name}`, async () => {
    const server = await outside((req, res) => setTimeout(() => res.end('slow'), req.url === '/boot' ? 0 : 3000));
    const boot = name === 'a reused keep-alive connection' ? `fetch('http://127.0.0.1:${server.port}/boot').then((r) => r.text());\n` : '';
    try {
      await advanceApp({ 'app.js': `${LISTEN}${boot}setTimeout(() => { ${call(server.port)} }, ${HOUR});\nsetTimeout(() => console.log('later'), ${2 * HOUR});` }, '1d', (result) => {
        assert.equal(result.exitCode, 0, result.message);
        const lines = result.events.flatMap((e) => e.lines ?? [e.detail]).filter((l) => /^(got|later)/.test(l));
        assert.deepEqual(lines, ['got slow', 'later'], 'time moved before the answer');
      }, { env: SHORT });
    } finally {
      server.close();
    }
  });
}

const HANGS = {
  fetch: (port) => `fetch('http://127.0.0.1:${port}/').catch(() => {});`,
  'node:http': (port) => `require('node:http').get('http://127.0.0.1:${port}/').on('error', () => {});`,
  'node:http with headers sent and no end': (port) => `require('node:http').get('http://127.0.0.1:${port}/half', (r) => r.resume());`,
  http2: (port) => `const s = require('node:http2').connect('http://127.0.0.1:${port}'); s.on('error', () => {}); s.request({ ':path': '/' }).resume();`,
  'a new connection': (port) => `require('node:net').connect(${port}, '127.0.0.1').write('anyone there?');`,
};

for (const [name, call] of Object.entries(HANGS)) {
  test(`no answer at all is exit 4 naming the port and job, never Done: ${name}`, async () => {
    let server;
    if (name === 'http2') {
      const h2 = (await import('node:http2')).createServer();
      h2.on('stream', () => {});
      h2.on('session', (session) => session.on('error', () => {}));
      await new Promise((r) => h2.listen(0, '127.0.0.1', r));
      server = { port: h2.address().port, close: () => h2.close() };
    } else if (name === 'a new connection') {
      const silent = (await import('node:net')).createServer((socket) => socket.on('error', () => {}).resume());
      await new Promise((r) => silent.listen(0, '127.0.0.1', r));
      server = { port: silent.address().port, close: () => silent.close() };
    } else server = await outside((req, res) => { if (req.url === '/half') res.write('half'); });
    try {
      await advanceApp({ 'app.js': `${LISTEN}setTimeout(() => { ${call(server.port)} }, ${HOUR});` }, '1d', (result) => {
        notDone(result);
        assert.equal(result.exitCode, 4, result.message);
        assert.match(result.message, new RegExp(`job app\\.js:\\d+.*port ${server.port}`));
      }, { env: SHORT });
    } finally {
      server.close();
    }
  });
}

for (const how of ['', 'createConnection']) {
  test(`an answered HTTP/2 request costs no waiting ${how}`, async () => {
    const server = (await import('node:http2')).createServer();
    server.on('stream', (stream) => setTimeout(() => { stream.respond({ ':status': 200 }); stream.end('two'); }, 200));
    server.on('session', (session) => session.on('error', () => {}));
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const port = server.address().port;
    const options = how ? `, { createConnection: () => require('node:net').connect(${port}, '127.0.0.1') }` : '';
    try {
      await advanceApp({ 'app.js': `${LISTEN}setTimeout(() => {
  const session = require('node:http2').connect('http://127.0.0.1:${port}'${options});
  let text = '';
  session.request({ ':path': '/' }).on('data', (d) => { text += d; }).on('end', () => { console.log('got', text); session.close(); });
}, ${HOUR});` }, '1d', (result) => {
        assert.equal(result.exitCode, 0, result.message);
        assert.match(JSON.stringify(result.events), /got two/);
      }, { env: SHORT });
    } finally {
      server.close();
    }
  });
}

test('an unanswered unix socket opened during the advance is exit 4 too', { skip: process.platform === 'win32' }, async () => {
  const os = await import('node:os');
  const path = await import('node:path');
  const { mkdtempSync } = await import('node:fs');
  const file = path.join(mkdtempSync(path.join(os.tmpdir(), 'syz-u-')), 's');
  const silent = (await import('node:net')).createServer((socket) => socket.on('error', () => {}).resume());
  await new Promise((r) => silent.listen(file, r));
  try {
    await advanceApp({ 'app.js': `${LISTEN}setTimeout(() => require('node:net').connect(${JSON.stringify(file)}).write('?'), ${HOUR});` }, '1d', (result) => {
      notDone(result);
      assert.equal(result.exitCode, 4, result.message);
    }, { env: SHORT });
  } finally {
    silent.close();
  }
});

test('a request to the app itself that is never answered is exit 4, even while timers tick', async () => {
  await advanceApp({
    'app.js': `const server = require('node:http').createServer(() => {}).listen(0);
setInterval(() => {}, 10000);
setTimeout(() => fetch('http://127.0.0.1:' + server.address().port).catch(() => {}), ${HOUR});`,
  }, '2h', (result) => {
    notDone(result);
    assert.equal(result.exitCode, 4, result.message);
  }, { env: SHORT });
});

test('what was already waiting before the advance is given up, and the summary says so', async () => {
  const silent = await outside(() => {});
  const net = await import('node:net');
  const sink = net.createServer((socket) => socket.on('error', () => {}).resume());
  await new Promise((r) => sink.listen(0, '127.0.0.1', r));
  const app = project({
    'app.js': `const fs = require('node:fs');
require('node:net').createServer((socket) => socket.on('error', () => {}).on('data', () => {})).listen(0, function () { fs.writeFileSync('port', String(this.address().port)); });
fetch('http://127.0.0.1:${silent.port}/long-poll').catch(() => {});
const beat = require('node:net').connect(${sink.address().port}, '127.0.0.1');
setInterval(() => beat.write('beat'), 60000);
setTimeout(() => console.log('the job ran'), ${HOUR});`,
  }, { env: SHORT });
  let caller;
  try {
    await app.start();
    await new Promise((r) => setTimeout(r, 500));
    caller = net.connect(Number(app.read('port')), '127.0.0.1').on('error', () => {});
    caller.write('still waiting');
    await new Promise((r) => setTimeout(r, 300));
    const result = await app.advance('1d');
    assert.equal(result.exitCode, 0, result.message);
    assert.match(JSON.stringify(result.events), /the job ran/);
    const warnings = result.warnings.join('\n');
    assert.match(warnings, new RegExp(`port ${silent.port} that was open before`), warnings);
    assert.match(warnings, new RegExp(`port ${sink.address().port} that was open before`), warnings);
    assert.match(warnings, /a caller on port \d+ got no answer/, warnings);
    const text = await app.cli(['advance', '1h']);
    assert.match(text.stdout, /^Warning: .*no longer waiting/m, text.stdout);
  } finally {
    caller?.destroy();
    await app.close();
    silent.close();
    sink.close();
  }
});

// ---- confirmation, pacing, production --------------------------------------

test('the first advance always warns about data, and reset asks again (CLI and MCP)', async () => {
  const app = project({ 'app.js': `${LISTEN}setInterval(() => {}, ${HOUR});` });
  try {
    await app.start();
    const first = await app.cli(['advance', '1h', '--yes']);
    assert.match(first.stdout.split('\n')[0], /^Warning: Jobs may change or delete data/, first.stdout);
    const second = await app.cli(['advance', '1h']);
    assert.equal(second.code, 0, second.stdout);
    assert.doesNotMatch(second.stdout, /may change or delete/);
    assert.equal((await app.cli(['reset'])).code, 0);
    await new Promise((r) => setTimeout(r, 1500));
    assert.equal((await app.cli(['advance', '1h'])).code, 2, 'reset must clear the confirmation');

    const { runMcp } = await import('../../src/mcp.mjs');
    const { PassThrough } = await import('node:stream');
    const input = new PassThrough();
    const output = new PassThrough();
    let text = '';
    output.on('data', (d) => { text += d; });
    const running = runMcp({ projectDir: app.dir, input, output });
    const call = async (id, args) => {
      input.write(`${JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name: 'syzygy_advance', arguments: args } })}\n`);
      for (let i = 0; i < 600; i += 1) {
        const line = text.split('\n').find((l) => l.includes(`"id":${id}`));
        if (line) return JSON.parse(line).result.structuredContent;
        await new Promise((r) => setTimeout(r, 50));
      }
      throw new Error(`no answer: ${text}`);
    };
    assert.equal((await call(1, { time: '1h' })).needsConfirm, true);
    const confirmed = await call(2, { time: '1h', confirm_data_changes: true });
    assert.ok(confirmed.warnings.some((w) => /may change or delete/.test(w)), JSON.stringify(confirmed.warnings));
    const limited = await call(3, { time: '10d', max_callbacks: 5 });
    assert.equal(limited.exitCode, 4, limited.message);
    assert.match(limited.message, /limit of 5 timer callbacks/);
    assert.equal((await call(4, { time: '10d', max_minutes: 0.0001 })).exitCode, 4);
    input.end();
    await running;
  } finally {
    await app.close();
  }
});

test('running a fast timer less often is a warning in the summary', async () => {
  await advanceApp({ 'app.js': `${LISTEN}setInterval(() => {}, 100);` }, '1h', (result) => {
    assert.equal(result.exitCode, 0, result.message);
    assert.ok(result.warnings.some((w) => /repeats every 100 ms.*once per virtual second/.test(w)), JSON.stringify(result.warnings));
  });
});

const run = (app, args) => new Promise((resolve) => {
  execFile(process.execPath, [BIN, ...args], { cwd: app.dir, timeout: 30_000 }, (error, stdout, stderr) => {
    resolve({ code: error ? error.code ?? 1 : 0, text: stdout + stderr });
  });
});

for (const [name, files, command] of [
  ['a script that exports it', { 'start.js': "process.env.NODE_ENV = 'production'; require('./app.js');", 'app.js': LISTEN }, ['node', 'start.js']],
  ['an app that sets it after starting, like next start', { 'app.js': `setTimeout(() => { process.env.NODE_ENV = 'production'; ${LISTEN} }, 300);` }, ['node', 'app.js']],
  ['a child started with it', { 'app.js': `require('node:child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { env: { ...process.env, NODE_ENV: 'production' } });\n${LISTEN}` }, ['node', 'app.js']],
]) {
  test(`production seen in a running process stops the run: ${name}`, async () => {
    const app = project(files);
    try {
      const detached = await run(app, ['run', '--detach', '--', ...command]);
      assert.equal(detached.code, 2, detached.text);
      assert.match(detached.text, /refusing to run: NODE_ENV is "production"/);
      assert.doesNotMatch(detached.text, /Started/);
      assert.equal((await run(app, ['status'])).code, 1, 'nothing is left running');
      const front = await run(app, ['run', '--', ...command]);
      assert.equal(front.code, 2, front.text);
    } finally {
      await app.close();
    }
  });
}

test('a shell script in the start command is read for production and database settings', async () => {
  const app = project({ 'start.sh': '#!/bin/sh\n# NODE_ENV=production\nexport NODE_ENV=production\nexec node app.js\n', 'app.js': LISTEN });
  try {
    for (const command of [['sh', 'start.sh'], ['sh', '-c', 'bash ./start.sh']]) {
      const out = await run(app, ['run', '--', ...command]);
      assert.equal(out.code, 2, out.text);
      assert.match(out.text, /refusing to start: NODE_ENV=production is set in the script start\.sh/);
    }
  } finally {
    await app.close();
  }
});

test('a stop that arrives while Syzygy is already stopping is answered', async () => {
  // An app that ignores SIGTERM keeps the first stop busy while the second lands.
  const app = project({ 'app.js': "process.on('SIGTERM', () => {}); require('node:http').createServer().listen(0);" });
  try {
    await app.start();
    const began = Date.now();
    const [first, second] = await Promise.all([app.cli(['stop']), app.cli(['stop'])]);
    assert.ok(Date.now() - began < 30_000, 'neither stop hangs');
    assert.ok(first.code === 0 || second.code === 0, first.stderr + second.stderr);
  } finally {
    await app.close();
  }
});
