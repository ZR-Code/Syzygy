// Gaps an outside review reproduced. Each test failed before its fix.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import dgram from 'node:dgram';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir, networkInterfaces } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import scan from '../../src/scan.cjs';
import programs from '../../src/programs.cjs';
import { checkStart } from '../../src/safety.mjs';
import { findFaketime, faketimeEnv, clockLine } from '../../src/faketime.mjs';

const { scanEnv } = scan;
const src = fileURLToPath(new URL('../../src/', import.meta.url));
const BIN = fileURLToPath(new URL('../../bin/syzygy.mjs', import.meta.url));
const dir = mkdtempSync(path.join(tmpdir(), 'syz-gaps-'));
process.on('exit', () => rmSync(dir, { recursive: true, force: true }));
const ownIp = Object.values(networkInterfaces()).flat().find((i) => i.family === 'IPv4' && !i.internal)?.address;
const run = (cmd, args, options = {}) => new Promise((done) => execFile(cmd, args, { timeout: 30_000, ...options },
  (e, out, err) => done({ code: e ? e.code ?? e.signal : 0, out, err })));
const has = (program) => { try { execFileSync('which', [program]); return true; } catch { return false; } };

const preload = path.join(dir, 'pre.cjs');
writeFileSync(preload, `
const fs = require('node:fs');
require(${JSON.stringify(src + 'guard.cjs')}).install({
  emit: (e) => fs.appendFileSync(process.env.SYZYGY_EVENTS, JSON.stringify(e) + '\\n'),
  allow: JSON.parse(process.env.SYZYGY_ALLOW || '[]'),
  childEnv: () => ({ NODE_OPTIONS: '--require ' + __filename }),
});`);
let n = 0;
async function guarded(body, allow = []) {
  const events = path.join(dir, `events-${++n}`);
  const script = path.join(dir, `s${n}.cjs`);
  writeFileSync(script, `(async () => {${body}})().then((r) => { console.log(JSON.stringify(r)); process.exit(0); });`);
  const r = await run(process.execPath, [script], { env: { ...process.env, NODE_OPTIONS: `--require ${preload}`, SYZYGY_EVENTS: events, SYZYGY_ALLOW: JSON.stringify(allow) } });
  assert.equal(r.code, 0, r.err);
  return { result: JSON.parse(r.out.trim().split('\n').pop()), events: existsSync(events) ? readFileSync(events, 'utf8').trim().split('\n').map(JSON.parse) : [] };
}

// ---- 1: DNS
test('resolver queries never reach a server the app chose; local names need no query', { skip: !ownIp }, async (t) => {
  const seen = [];
  const server = dgram.createSocket('udp4');
  server.on('message', (m) => seen.push(m.toString('latin1').replace(/[^a-z0-9-]+/g, '.')));
  await new Promise((r) => server.bind(0, ownIp, r));
  t.after(() => server.close());
  const body = `
    const dns = require('dns'), P = dns.promises;
    const where = ${JSON.stringify(`${ownIp}:`)} + ${server.address().port};
    const R = new dns.Resolver({ timeout: 300, tries: 1 }), PR = new P.Resolver({ timeout: 300, tries: 1 });
    R.setServers([where]); PR.setServers([where]);
    const q = (fn) => new Promise((done) => fn((e, a) => done(e ? e.code : a)));
    const p = (x) => x.then((a) => a, (e) => e.code);
    const out = {
      a: await q((cb) => R.resolve4('exfil-abc.localhost', cb)),
      aaaa: await p(PR.resolve6('exfil-abc.localhost')),
      any: await p(PR.resolve('exfil-abc.localhost', 'A')),
      txt: await q((cb) => R.resolveTxt('exfil-abc.localhost', cb)),
      reverse: await p(PR.reverse('127.0.0.9')),
      allowedName: await q((cb) => R.resolve4('api.example.com', cb)),
      allowedReverse: await p(PR.reverse('93.184.216.34')),
    };
    const O = new dns.Resolver({ timeout: 300, tries: 1 });
    O.setServers.call(O, [where]);
    out.lateServers = await q((cb) => O.resolveMx('api.example.com', cb));
    dns.setServers([where]); P.setServers([where]);
    out.global = await q((cb) => dns.resolve4('api.example.com', cb));
    out.globalP = await p(P.resolveTxt('api.example.com'));
    out.globalLocal = await q((cb) => dns.resolve4('x.localhost', cb));
    // A new resolver reads the system's servers again: an allowed host still resolves there.
    out.system = await p(new P.Resolver({ timeout: 500, tries: 1 }).resolve4('api.example.com'));
    out.lookup = (await p(P.lookup('exfil-abc.localhost'))).address;
    out.lookupCb = await q((cb) => dns.lookup('exfil-abc.localhost', cb));
    await new Promise((r) => setTimeout(r, 200));
    return out;`;
  const { result, events } = await guarded(body, ['api.example.com', '93.184.216.34']);
  assert.deepEqual(seen, [], 'queries reached the outside server');
  assert.deepEqual(result.a, ['127.0.0.1']);
  assert.deepEqual(result.aaaa, ['::1']);
  assert.deepEqual(result.any, ['127.0.0.1']);
  assert.equal(result.txt, 'ENODATA');
  assert.deepEqual(result.reverse, ['localhost']);
  assert.deepEqual(result.globalLocal, ['127.0.0.1']);
  assert.equal(result.lookup, '127.0.0.1');
  for (const k of ['allowedName', 'allowedReverse', 'lateServers', 'global', 'globalP']) assert.equal(result[k], 'ENETUNREACH', k);
  assert.notEqual(result.system, 'ENETUNREACH');
  assert.ok(events.some((e) => e.name === `${ownIp}:${server.address().port}` && /DNS server/.test(e.detail)), JSON.stringify(events));
});

// ---- 2: database addresses under other names
test('a bare outside host under a database-like name is refused', () => {
  const refused = {
    DB_ADDR: '8.8.8.8', DATABASE_ADDRESS: 'db.example.com:5432', POSTGRES_ENDPOINT: 'x.rds.amazonaws.com', PRISMA_DB: 'db.example.com',
    DB_URL: 'db.example.com:5432', DATABASE_URI: '10.1.2.3', DB_DSN: 'sql.internal:1433', REDIS: 'cache.example.com:6379', DB: '10.0.0.5',
    DB_READ_HOST: 'replica', DB_HOST_2: 'db2', MYSQLHOST: 'mysql', MONGO_SERVERS: 'm1.example.com,m2.example.com', PG_IP: '192.168.1.5',
    DB_ENDPOINT: 'https://ep.neon.tech/x', REDIS_ADDR: '[2001:db8::1]:6379', dbHost: 'db.example.com', SHADOW_DATABASE: 'db.example.com:5432',
    MONGO_URL: 'cluster.example.com', SQL_SERVER: 'tcp://sql.example.com:1433', APP_DATABASE_ENDPOINT_PRIMARY_URL: 'h.example.com',
  };
  for (const [name, value] of Object.entries(refused)) {
    assert.ok(scanEnv({ [name]: value }).remoteDbs.length, `${name}=${value} was accepted`);
  }
  const passed = {
    DB_NAME: 'app.prod', DB_USER: 'john.doe', DB_CLIENT: 'pg', POSTGRES_DB: 'my.db', MYSQL_DATABASE: 'shop.v2', PGDATABASE: 'my.app',
    DB_DATABASE: 'database.sqlite', DB_FILENAME: 'data/db.sqlite', DATABASE_URL: 'file:./dev.db', DB_URL: 'dev.db', DATABASE: 'data.sqlite3',
    DB_SSL: 'require', PGSSLMODE: 'verify-full', DB_POOL: '10', DB_POOL_URL: '5', USE_REDIS: 'true', REDIS_DB: '0', DB: 'postgres',
    DATABASE_URI: 'sqlite:db.sqlite', DB_DSN: ':memory:', DB_HOST: 'localhost', REDIS_URL: 'localhost:6379', DB_ADDR: '127.0.0.1:5432',
    POSTGRES_ENDPOINT: 'db.localhost:5432', PRISMA_DB: './prisma/dev.db', DB_PASSWORD: 'p4ss.word', DB_PORT: '5432', POSTGRES_VERSION: '16.4',
    DB_DIALECT: 'mysql', DB_CONNECTION: 'mysql', DB_PATH: 'var.data', DB_HOSTNAME: '/var/run/postgresql', DB_SERVER: '(local)', DB_IP: '0.0.0.0',
    DBUS_SESSION_BUS_ADDRESS: 'unix:path=/run/user/1000/bus', HOST: 'example.com', API_URL: 'api.example.com', DB_LOG_HOST: 'false',
  };
  for (const [name, value] of Object.entries(passed)) assert.deepEqual(scanEnv({ [name]: value }).remoteDbs, [], `${name}=${value} was refused`);
  assert.deepEqual(scanEnv({ DB_ADDR: 'db.example.com:5432' }).remoteDbs, [{ variable: 'DB_ADDR', host: 'db.example.com' }]);
});

// ---- 3: env files named by wrappers
test('env files handed to wrappers are read, and the unreadable ones are mentioned', () => {
  const cwd = mkdtempSync(path.join(dir, 'proj-'));
  writeFileSync(path.join(cwd, '.env.prod'), 'DATABASE_URL=postgres://u:p@db.example.com/x\n');
  writeFileSync(path.join(cwd, 'base.staging.local'), 'DB_HOST=db.example.com\n');
  writeFileSync(path.join(cwd, 'package.json'), JSON.stringify({ scripts: { dev: 'dotenv -e .env.prod -- node x' } }));
  const check = (command, env = {}) => checkStart({ env, cwd, command });
  const commands = [
    'dotenv -e .env.prod -- node x', 'dotenv -e=.env.prod node x', 'npx dotenv -o -e .env.prod -- node x',
    'dotenv -e base -c staging -- node x', 'env-cmd -f .env.prod node x', 'env-cmd --file=.env.prod -- node x',
    'dotenvx run -f .env.prod -- node x', 'dotenvx run --env-file=.env.prod -- node x', 'dotenv -f .env.prod run -- node x',
    'DOTENV_CONFIG_PATH=.env.prod node -r dotenv/config x', 'node -r dotenv/config x dotenv_config_path=.env.prod',
    'npm run dev', 'sh -c "dotenv -e .env.prod -- node x"',
  ];
  for (const command of commands) assert.match(check(command).refusals.join(), /DATABASE_URL|DB_HOST/, command);
  assert.match(check(['node', '-r', 'dotenv/config', 'x'], { DOTENV_CONFIG_PATH: '.env.prod' }).refusals.join(), /DATABASE_URL in \.env\.prod/);
  // A real value wins, unless the wrapper is told to override it (env-cmd does by default).
  const local = { DATABASE_URL: 'postgres://localhost/x' };
  assert.deepEqual(check('dotenv -e .env.prod -- node x', local).refusals, []);
  for (const command of ['dotenv -o -e .env.prod -- node x', 'env-cmd -f .env.prod node x', 'dotenvx run --overload -f .env.prod -- node x']) {
    assert.match(check(command, local).refusals.join(), /DATABASE_URL in \.env\.prod/, command);
  }
  assert.match(check('dotenv -e .env.gone -- node x').warnings.join(), /\.env\.gone.*could not be read/);
  assert.match(check('env-cmd -e production node x').warnings.join(), /does not understand "env-cmd -e"/);
  assert.match(check('dotenvx run --convention=flow -- node x').warnings.join(), /does not understand "dotenvx --convention"/);
  assert.deepEqual(check('npm install dotenv && node x'), { refusals: [], warnings: [] });
});

// ---- 4: programs that can't run under libfaketime
const lib = await findFaketime(process.env);
function faked() {
  const clock = path.join(dir, `clock-${++n}`);
  writeFileSync(clock, clockLine(30 * 86_400_000));
  return { ...process.env, ...faketimeEnv(lib, clock, process.env) };
}
const PY = 'import time,sys; time.sleep(0.05); print(int(time.time()))';
const offReal = (out) => Math.abs(Number(out.trim()) - Date.now() / 1000);

test('Python keeps working under the clock environment, started any way', { skip: !lib || !has('python3') }, async () => {
  const script = path.join(dir, 'job.py');
  writeFileSync(script, `#!/usr/bin/env python3\n${PY}\n`, { mode: 0o755 });
  const sh = path.join(dir, 'start.sh');
  writeFileSync(sh, `#!/bin/sh\nexec python3 ${script}\n`, { mode: 0o755 });
  const real = execFileSync('which', ['python3'], { encoding: 'utf8' }).trim();
  for (const [cmd, args] of [['python3', ['-c', PY]], [real, [script]], [script, []], [sh, []], ['sh', ['-c', `python3 -c '${PY}'`]]]) {
    const r = await run(cmd, args, { env: faked() });
    assert.equal(r.code, 0, `${cmd}: ${r.err}`);
    // It either runs on the clock, or says it runs on real time. Never a crash.
    if (offReal(r.out) < 3600) assert.match(r.err, /runs on real time/, cmd);
  }
  // Its own children are on the clock again, and a sitecustomize of the project's still runs.
  writeFileSync(path.join(dir, 'sitecustomize.py'), 'import builtins; builtins.MINE = 1\n');
  const r = await run('python3', ['-c', 'import subprocess, time; time.sleep(0.01); print(MINE, subprocess.check_output(["date", "+%s"]).decode().strip())'],
    { env: { ...faked(), PYTHONPATH: `${faked().PYTHONPATH}:${dir}` } });
  assert.equal(r.code, 0, r.err);
  assert.ok(offReal(r.out.split(' ')[1]) > 86_400, r.out);
});

test('Python started by guarded Node works, also with a fresh env and with -I', { skip: !lib || !has('python3') }, async () => {
  const clock = path.join(dir, 'clock-node');
  writeFileSync(clock, clockLine(30 * 86_400_000));
  const env = faketimeEnv(lib, clock, {});
  delete env.PYTHONPATH; // the guard adds it
  const wrapper = path.join(dir, 'pre-clock.cjs');
  writeFileSync(wrapper, `require(${JSON.stringify(src + 'guard.cjs')}).install({ childEnv: () => (${JSON.stringify(env)}) });`);
  const script = path.join(dir, 'parent.cjs');
  writeFileSync(script, `
    const cp = require('child_process');
    const PY = ${JSON.stringify(PY)};
    console.log(JSON.stringify({
      plain: cp.execFileSync('python3', ['-c', PY], { env: {PATH: process.env.PATH}, encoding: 'utf8' }),
      isolated: cp.execFileSync('python3', ['-I', '-c', PY], { encoding: 'utf8' }),
      shell: cp.execSync("python3 -c '" + PY + "'", { encoding: 'utf8' }),
    }));`);
  const r = await run(process.execPath, ['--require', wrapper, script]);
  assert.equal(r.code, 0, r.err);
  for (const [k, v] of Object.entries(JSON.parse(r.out))) assert.match(v, /^\d+\s*$/, k);
});

test('other common programs work under the clock environment', { skip: !lib }, async () => {
  const programs = {
    perl: ['-e', 'sleep 1; select(undef,undef,undef,0.05); print time'], ruby: ['-e', 'sleep 0.05; Thread.new{sleep 0.05}.join(1); puts Time.now'],
    bash: ['-c', 'sleep 0.05; read -t 0.05 x < /dev/zero; echo $SECONDS'], sleep: ['0.05'], date: [],
    git: ['-C', dir, 'init', '-q', 'repo'], curl: ['--version'],
  };
  for (const [cmd, args] of Object.entries(programs)) {
    if (!has(cmd)) continue;
    const r = await run(cmd, args, { env: faked() });
    assert.equal(r.code, 0, `${cmd}: ${r.err}`);
  }
});

test('a Python that had to leave the clock makes the advance report it (exit 3)', { skip: !lib || !has('python3'), timeout: 60_000 }, async (t) => {
  const cwd = mkdtempSync(path.join(dir, 'pyapp-'));
  writeFileSync(path.join(cwd, 'app.js'), `
    const c = require('child_process').spawn('python3', ['-c', 'import time\\nwhile True: time.sleep(0.2)'], { stdio: 'inherit' });
    c.on('exit', (code) => console.log('python ended', code));
    require('http').createServer((q, s) => s.end()).listen(0);`);
  t.after(() => run(process.execPath, [BIN, 'stop'], { cwd }));
  const start = await run(process.execPath, [BIN, 'run', '--detach', '--', 'node', 'app.js'], { cwd });
  assert.equal(start.code, 0, start.err);
  await new Promise((r) => setTimeout(r, 800));
  const advance = await run(process.execPath, [BIN, 'advance', '1d', '--yes'], { cwd });
  assert.equal(advance.code, 3, advance.out + advance.err);
  assert.match(advance.out, /python[\d.]* \(pid \d+\).*not on the clock/);
  assert.doesNotMatch(readFileSync(path.join(cwd, '.syzygy', 'app.log'), 'utf8'), /python ended|Errno/);
});

// ---- 9: short-lived programs that ran on real time are not forgotten
const cc = (name, code, args = []) => {
  const file = path.join(dir, name);
  writeFileSync(`${file}.c`, code);
  execFileSync('gcc', [...args, '-o', file, `${file}.c`], { stdio: 'ignore' });
  return file;
};
const HELPER = '#include <unistd.h>\nint main(int c, char **v) { if (c > 1) pause(); return 0; }';
let helper = null;
try { helper = cc('helper', HELPER, ['-static']); } catch { /* no static libc */ }

test('a program that ran on real time during an advance is named, also after it has exited', { skip: !lib || !has('python3') || !helper, timeout: 120_000 }, async (t) => {
  const cwd = mkdtempSync(path.join(dir, 'oneshot-'));
  writeFileSync(path.join(cwd, 'job.py'), '#!/usr/bin/env python3\nimport time\ntime.sleep(0.1)\n', { mode: 0o755 });
  writeFileSync(path.join(cwd, 'case'), 'none');
  writeFileSync(path.join(cwd, 'app.js'), `
    const cp = require('child_process'), fs = require('fs');
    const PY = 'import datetime,time; time.sleep(0.5); print(datetime.datetime.now())';
    const H = ${JSON.stringify(helper)};
    const cases = {
      none: () => cp.spawn('date'),
      python: () => cp.spawn('python3', ['-c', PY]),
      isolated: () => cp.spawn('python3', ['-I', '-c', PY]),
      shebang: () => cp.spawn('./job.py'),
      shell: () => cp.exec("python3 -c '" + PY + "'"),
      sync: () => (cp.execFileSync('python3', ['-I', '-c', 'pass']), null),
      static: () => cp.spawn(H),
      shellStatic: () => cp.exec(H),
      staying: () => { cp.spawn(H, ['stay'], { stdio: 'ignore', detached: true }).unref(); return null; },
    };
    cp.execFileSync('python3', ['-c', 'pass']); // before any advance: not part of one
    setInterval(() => {
      const c = cases[fs.readFileSync('case', 'utf8')]();
      if (c) c.on('exit', (code) => { if (code) console.log('failed', code); });
    }, 3600_000);
    require('http').createServer((q, s) => s.end()).listen(0);`);
  t.after(() => run(process.execPath, [BIN, 'stop'], { cwd }));
  t.after(() => run('pkill', ['-f', `${helper} stay`]));
  const start = await run(process.execPath, [BIN, 'run', '--detach', '--', 'node', 'app.js'], { cwd });
  assert.equal(start.code, 0, start.err);
  await new Promise((r) => setTimeout(r, 800));
  const advance = async (name) => {
    writeFileSync(path.join(cwd, 'case'), name);
    const r = await run(process.execPath, [BIN, 'advance', '1h', '--yes'], { cwd });
    return { code: r.code, text: r.out + r.err };
  };
  const clean = await advance('none');
  assert.equal(clean.code, 0, clean.text);
  assert.doesNotMatch(clean.text, /real time during/);
  const named = {
    python: /python[\d.]* -c \(pid \d+\) ran on real time/, isolated: /python[\d.]* -c \(pid \d+\) ran on real time/,
    shebang: /python[\d.]* job\.py \(pid \d+\) ran on real time/, shell: /python[\d.]* -c \(pid \d+\) ran on real time/,
    sync: /python[\d.]* -c \(pid \d+\) ran on real time/,
  };
  for (const [name, expected] of Object.entries(named)) {
    const r = await advance(name);
    assert.equal(r.code, 3, `${name}: ${r.text}`);
    assert.match(r.text, expected, name);
    assert.doesNotMatch(r.text, /all clocks agree/, name);
  }
  for (const name of ['static', 'shellStatic']) {
    const r = await advance(name);
    assert.equal(r.code, 0, `${name}: ${r.text}`);
    assert.match(r.text, /real time during the advance: helper \(statically linked/, name);
  }
  const staying = await advance('staying');
  assert.equal(staying.code, 3, staying.text);
  assert.match(staying.text, /helper \(pid \d+\).*not on the clock/);
  assert.doesNotMatch(readFileSync(path.join(cwd, '.syzygy', 'app.log'), 'utf8'), /failed|Errno/);
});

test('without libfaketime, what Node starts is written down, with a shell and a fresh env too', { skip: !has('python3') }, async () => {
  const clock = path.join(dir, 'clock-nolib');
  const wrapper = path.join(dir, 'pre-nolib.cjs');
  writeFileSync(wrapper, `require(${JSON.stringify(src + 'guard.cjs')}).install({ childEnv: () => (${JSON.stringify({ SYZYGY_CLOCK: clock })}) });`);
  const script = path.join(dir, 'nolib.cjs');
  writeFileSync(script, `
    const cp = require('child_process'), env = { PATH: process.env.PATH };
    cp.execSync("python3 -c 'pass'", { env });
    cp.spawnSync('date', { env });
    cp.spawnSync('git', ['--version'], { env });
    cp.spawnSync('no-such-program', { env });`);
  const r = await run(process.execPath, ['--require', wrapper, script]);
  assert.equal(r.code, 0, r.err);
  const rows = readFileSync(`${clock}.realtime`, 'utf8').trim().split('\n').map((l) => l.split('\t').slice(1).join(' '));
  assert.deepEqual(rows.sort(), ['nolib date', 'nolib git', 'python python3 -c'].filter((x) => !x.endsWith('git') || has('git')));
});

test('which programs cannot follow the clock is read from the file', { skip: !helper }, () => {
  const { cannotFollow } = programs;
  assert.equal(cannotFollow(helper), 'static');
  assert.equal(cannotFollow(process.execPath), '');
  // A Go program built with cgo loads the library and then reads the time past it.
  const go = cc('gocgo', `__asm__(".section .note.go.buildid,\\"a\\",%note\\n.balign 4\\n.long 4,4,4\\n.ascii \\"Go\\\\0\\\\0\\"\\n.ascii \\"abcd\\"\\n.previous");\nint main() { return 0; }`);
  assert.equal(cannotFollow(go), 'go');
  if (process.getuid() !== 0 && existsSync('/usr/bin/passwd')) assert.equal(cannotFollow('/usr/bin/passwd'), 'setuid');
});

// ---- 5: --allow
test('a malformed --allow value refuses the start, from the command line and from MCP', { timeout: 60_000 }, async () => {
  const cwd = mkdtempSync(path.join(dir, 'allow-'));
  writeFileSync(path.join(cwd, 'app.js'), 'setInterval(() => {}, 1000)');
  for (const bad of ['http://1.2.3.4:9000', '1.2.3.4:', '1.2.3.4:abc', 'a:1:2', '', 'host:0', 'host:70000', '[nope]:1', '*.example.com']) {
    const r = await run(process.execPath, [BIN, 'run', '--allow', bad, '--', 'node', '-e', 'console.log("STARTED")'], { cwd });
    assert.equal(r.code, 2, `${JSON.stringify(bad)} started: ${r.out}${r.err}`);
    assert.match(r.err, /--allow .* is not "host" or "host:port"/);
    assert.doesNotMatch(r.out, /STARTED/);
  }
  for (const good of ['api.example.com', 'api.example.com:443', '10.0.0.5:5432', '::1', '[2001:db8::1]:443', '2001:db8::1', 'my_host']) {
    assert.doesNotThrow(() => scan.parseAllow(good), good);
  }
  assert.throws(() => scan.parseAllow('http://user:hunter2@x.test'), (e) => !e.message.includes('hunter2'));
  const { PassThrough } = await import('node:stream');
  const { runMcp } = await import('../../src/mcp.mjs');
  const input = new PassThrough();
  const output = new PassThrough();
  let started = 0;
  runMcp({ projectDir: cwd, input, output, control: { startDetached: async () => { started++; return { command: [], clients: [] }; } } });
  const reply = new Promise((r) => output.once('data', (d) => r(JSON.parse(d))));
  input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'syzygy_start', arguments: { command: 'node app.js', allow: ['1.2.3.4:'] } } })}\n`);
  const { result } = await reply;
  input.end();
  assert.equal(result.isError, true);
  assert.match(result.content[0].text, /--allow "1\.2\.3\.4:" is not/);
  assert.equal(started, 0);
});

// ---- 7: clients that give up on 'close' still learn why
test('the blocked error reaches a client before its socket closes', async () => {
  const { result } = await guarded(`
    const http = require('http'), net = require('net');
    const watch = (url) => new Promise((done) => {
      const order = [];
      const req = http.request(url);
      req.on('socket', (s) => {
        s.on('error', () => order.push('socket error'));
        s.on('close', (had) => { order.push('socket close ' + had); setTimeout(done, 20, order); });
      });
      req.on('error', () => order.push('request error'));
      req.end();
    });
    const real = await watch('http://127.0.0.1:1/x'); // refused by the system, not by us
    const order = await watch('http://api.example.com/x');
    // got 11 deals with the request's error a moment later, and takes a failing end() as the answer
    const got = await new Promise((done) => {
      const req = http.request('http://api.example.com/x');
      req.once('error', async (e) => { await null; done(e.message); });
      req.end((e) => { if (e) done(e.message); });
    });
    return { real, order, got };`);
  assert.deepEqual(result.order, result.real);
  assert.match(result.got, /Syzygy blocked/);
});

// ---- 6: the password stays out of the process list (needs Docker)
let docker = true;
try { execFileSync('docker', ['version'], { stdio: 'ignore' }); } catch { docker = false; }
// by project, so that the containers of tests running alongside are not counted
const projectOf = (cwd) => createHash('sha256').update(realpathSync(cwd)).digest('hex').slice(0, 16);
const pgContainers = (cwd) => execFileSync('docker', ['ps', '-aq', '--filter', `label=syzygy.project=${projectOf(cwd)}`], { encoding: 'utf8' }).split('\n').filter(Boolean);
const argvOfAll = () => execFileSync('ps', ['-eo', 'args'], { encoding: 'utf8' });
const gone = async (cwd, ids, seconds = 45) => {
  for (let i = 0; i < seconds * 4; i++) {
    const left = pgContainers(cwd).filter((id) => ids.includes(id));
    if (!left.length) return [];
    await new Promise((r) => setTimeout(r, 250));
  }
  return pgContainers(cwd).filter((id) => ids.includes(id));
};
function pgProject() {
  const cwd = mkdtempSync(path.join(dir, 'pg-'));
  writeFileSync(path.join(cwd, 'app.js'), 'console.log("APP UP", Boolean(process.env.PGPASSWORD === "s3cret-pw")); require("http").createServer((q, s) => s.end()).listen(0);');
  return cwd;
}
const until = async (ok, seconds = 90) => {
  for (let i = 0; i < seconds * 20; i++) {
    const value = ok();
    if (value) return value;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('timed out waiting');
};

test('--pg-password and SYZYGY_PG_PASSWORD never show in the process list', { skip: !docker, timeout: 240_000 }, async (t) => {
  for (const [args, env] of [[['--pg-password', 's3cret-pw'], {}], [[], { SYZYGY_PG_PASSWORD: 's3cret-pw' }]]) {
    const cwd = pgProject();
    t.after(() => run(process.execPath, [BIN, 'stop'], { cwd }));
    const start = await run(process.execPath, [BIN, 'run', '--detach', '--postgres', ...args, '--', 'node', 'app.js'], { cwd, env: { ...process.env, ...env }, timeout: 120_000 });
    assert.equal(start.code, 0, start.err);
    assert.doesNotMatch(argvOfAll(), /s3cret-pw/);
    assert.match(readFileSync(path.join(cwd, '.syzygy', 'app.log'), 'utf8'), /APP UP true/);
    await run(process.execPath, [BIN, 'stop'], { cwd });
  }
  assert.match((await run(process.execPath, [BIN, 'help'])).out, /SYZYGY_PG_PASSWORD/);
});

// ---- 8: no orphaned containers
test('killed at any moment of startup, no Postgres container stays behind', { skip: !docker, timeout: 400_000 }, async (t) => {
  const mod = src + 'postgres.mjs';
  const code = (cwd) => `import { startPostgres } from ${JSON.stringify(mod)};
    await startPostgres({ projectDir: ${JSON.stringify(cwd)} }); console.log('UP'); setInterval(() => {}, 1000);`;
  // The image is built first, so every kill below lands in the container's own startup.
  const first = await run(process.execPath, ['--input-type=module', '-e', `import { startPostgres } from ${JSON.stringify(mod)};
    await (await startPostgres({ projectDir: ${JSON.stringify(dir)} })).stop();`], { timeout: 300_000 });
  assert.equal(first.code, 0, first.err);
  // ms after the container appears; -1 kills as soon as `docker run` is seen
  for (const delay of [-1, 0, 150, 400, 900, 2000]) {
    const cwd = pgProject();
    const child = spawn(process.execPath, ['--input-type=module', '-e', code(cwd)], { detached: true, stdio: 'ignore' });
    if (delay < 0) await until(() => argvOfAll().includes(`syzygy.project=${projectOf(cwd)}`));
    else await until(() => pgContainers(cwd).length);
    if (delay > 0) await new Promise((r) => setTimeout(r, delay));
    // the whole group, as `timeout` does
    try { process.kill(-child.pid, delay % 300 === 0 ? 'SIGKILL' : 'SIGTERM'); } catch { /* gone */ }
    await new Promise((r) => setTimeout(r, 1500));
    const made = pgContainers(cwd);
    const running = () => made.filter((id) => pgContainers(cwd).includes(id)
      && execFileSync('docker', ['inspect', '--format', '{{.State.Running}}', id], { encoding: 'utf8' }).trim() === 'true');
    const left = await gone(cwd, made);
    // One never started (killed between create and start) is inert, and the next run removes it.
    const up = left.length ? running() : [];
    for (const id of left) execFileSync('docker', ['rm', '-f', '-v', id]);
    t.diagnostic(`killed at ${delay}: ${made.length} still there 1.5 s later, ${left.length - up.length} never started`);
    assert.deepEqual(up, [], `still running after a kill at ${delay}`);
  }
});

test('Ctrl-C (SIGINT to the group) stops a --postgres run and removes its container', { skip: !docker, timeout: 240_000 }, async (t) => {
  for (const moment of ['after the app is up', 'during startup']) {
    const cwd = pgProject();
    let out = '';
    const child = spawn(process.execPath, [BIN, 'run', '--postgres', '--', 'node', 'app.js'], { cwd, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    const exited = new Promise((r) => child.on('exit', (code, signal) => r(signal || code)));
    t.after(() => { try { process.kill(-child.pid, 'SIGKILL'); } catch { /* gone */ } });
    if (moment === 'during startup') await until(() => pgContainers(cwd).length);
    else await until(() => /APP UP/.test(out));
    const made = pgContainers(cwd);
    assert.equal(made.length, 1);
    process.kill(-child.pid, 'SIGINT');
    await exited;
    assert.deepEqual(await gone(cwd, made), [], `${moment}: ${out}`);
    assert.ok(!existsSync(path.join(cwd, '.syzygy', 'state.json')), moment);
  }
});
