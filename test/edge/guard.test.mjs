import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir, networkInterfaces } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const src = fileURLToPath(new URL('../../src/', import.meta.url));
const dir = mkdtempSync(path.join(tmpdir(), 'syz-guard-'));
process.on('exit', () => rmSync(dir, { recursive: true, force: true }));

const preload = path.join(dir, 'pre.cjs');
writeFileSync(preload, `
const fs = require('node:fs');
const { install } = require(${JSON.stringify(src + 'guard.cjs')});
const { SYZYGY_EVENTS, SYZYGY_ALLOW = '[]' } = process.env;
install({
  emit: (e) => fs.appendFileSync(SYZYGY_EVENTS, JSON.stringify(e) + '\\n'),
  allow: JSON.parse(SYZYGY_ALLOW),
  childEnv: () => ({ NODE_OPTIONS: '--require ' + __filename, SYZYGY_EVENTS, SYZYGY_ALLOW, SYZYGY_MARK: 'yes' }),
});
`);

// Helpers available inside every script.
const HELPERS = `
const net = require('net'), dns = require('dns'), tls = require('tls'), http = require('http'), https = require('https');
const dgram = require('dgram'), cp = require('child_process');
const kind = (e) => !e ? 'ok' : /Syzygy blocked/.test(e.message) && e.code === 'ENETUNREACH' ? 'blocked'
  : e.cause ? kind(e.cause) : e.errors ? kind(e.errors[0]) : (e.code || e.message);
const sock = (make) => new Promise((done) => {
  let s;
  try { s = make(); } catch (e) { return done('sync:' + kind(e)); }
  const t = setTimeout(() => { done('timeout'); s.destroy(); }, 1500);
  s.on('error', (e) => { clearTimeout(t); done(kind(e)); });
  s.on('connect', () => { clearTimeout(t); done('connected'); s.destroy(); });
});
const cbk = (fn) => new Promise((done) => fn((e) => done(kind(e))));
const prom = (p) => p.then(() => 'ok', kind);
`;

let n = 0;
async function run(body, { allow = [], esm = false, env = {} } = {}) {
  const events = path.join(dir, `events-${++n}`);
  const script = path.join(dir, `s${n}.${esm ? 'mjs' : 'cjs'}`);
  writeFileSync(script, esm ? body : `${HELPERS}\n(async () => {\n${body}\n})().then((r) => { console.log(JSON.stringify(r)); process.exit(0); });`);
  const child = spawn(process.execPath, [script], {
    env: { ...process.env, NODE_OPTIONS: `--require ${preload}`, SYZYGY_EVENTS: events, SYZYGY_ALLOW: JSON.stringify(allow), ...env },
  });
  let out = '';
  let err = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { err += d; });
  const code = await new Promise((done) => child.on('close', done));
  assert.equal(code, 0, err);
  return {
    result: JSON.parse(out.trim().split('\n').pop()),
    events: existsSync(events) ? readFileSync(events, 'utf8').trim().split('\n').map(JSON.parse) : [],
  };
}

const allSame = (result, expected) => assert.deepEqual(result, Object.fromEntries(Object.keys(result).map((k) => [k, expected])));
const ownIp = Object.values(networkInterfaces()).flat().find((i) => i.family === 'IPv4' && !i.internal)?.address;

test('every TCP call form and protocol is blocked for outside addresses', async () => {
  const { result, events } = await run(`
    const o = '93.184.216.34';
    const out = {
      netOptions: await sock(() => net.connect({ host: o, port: 80 })),
      netPortHost: await sock(() => net.createConnection(80, o)),
      socketOptions: await sock(() => new net.Socket().connect({ host: o, port: 80 })),
      socketPortHostCb: await sock(() => new net.Socket().connect(80, o, () => {})),
      stringPort: await sock(() => net.connect('80', o)),
      normalized: await sock(() => net.connect.call(null, { host: o, port: 80 }, () => {})),
      tls: await sock(() => tls.connect(443, o)),
      tlsOptions: await sock(() => tls.connect({ host: o, port: 443, servername: 'x.test' })),
      http: await sock(() => http.get('http://' + o + '/secret/path?token=abc').on('socket', () => {})),
      https: await sock(() => https.get({ host: o, path: '/' })),
      httpsCustomLookup: await sock(() => https.get({ host: 'localhost', lookup: (h, opts, cb) => opts.all ? cb(null, [{ address: o, family: 4 }]) : cb(null, o, 4) })),
      httpsCustomAgent: await sock(() => https.get({ host: 'api.example.com', agent: new https.Agent({ keepAlive: true }) })),
      lookupNoAutoSelect: await sock(() => net.connect({ host: 'localhost', port: 80, autoSelectFamily: false, lookup: (h, opts, cb) => cb(null, o, 4) })),
      autoSelect: await sock(() => net.connect({ host: 'example.com', port: 80, autoSelectFamily: true })),
      autoSelectCustom: await sock(() => net.connect({ host: 'x.localhost', port: 80, autoSelectFamily: true, lookup: (h, opts, cb) => cb(null, [{ address: o, family: 4 }, { address: '2606:4700::1', family: 6 }]) })),
      mapped: await sock(() => net.connect(80, '::ffff:8.8.8.8')),
      mappedHex: await sock(() => net.connect(80, '::ffff:808:808')),
      v6: await sock(() => net.connect(80, '2001:4860:4860::8888')),
      v6zone: await sock(() => net.connect(80, 'fe80::1%eth0')),
      decimal: await sock(() => net.connect(80, '134744072')),
      hex: await sock(() => net.connect(80, '0x08080808')),
      octal: await sock(() => net.connect(80, '010.010.010.010')),
      short: await sock(() => net.connect(80, '8.526344')),
      name: await sock(() => net.connect(80, 'example.com')),
      trailingDot: await sock(() => net.connect(80, 'example.com.')),
      lookalike: await sock(() => net.connect(80, 'localhost.example.com')),
      fetch: await prom(fetch('http://user:pw@example.com/private').catch((e) => { if (/credentials/.test(e.message)) return fetch('http://example.com/private'); throw e; })),
      fetchIp: await prom(fetch('https://93.184.216.34/')),
      h2: await new Promise((done) => require('http2').connect('https://example.com').on('error', (e) => done(kind(e)))),
    };
    if (globalThis.WebSocket) out.websocket = await new Promise((done) => { const w = new WebSocket('ws://example.com/x'); w.onerror = (e) => done(e.error ? kind(e.error) : 'error'); w.onopen = () => done('open'); });
    return out;
  `);
  const { websocket, ...rest } = result;
  allSame(rest, 'blocked');
  // The WebSocket error event hides the cause; the blocked list below shows it was stopped.
  assert.notEqual(websocket, 'open');
  assert.ok(events.length > 5, JSON.stringify(events));
  const text = JSON.stringify(events);
  assert.doesNotMatch(text, /secret|token|private|pw@|user:/);
  assert.ok(events.some((e) => e.name === 'example.com:80'), text);
  assert.ok(events.every((e) => e.kind === 'blocked' && /:\d+$|^[^/]+$/.test(e.name)), text);
});

test('loopback, unix sockets and local names still work', async () => {
  const sockPath = path.join(dir, 'u.sock');
  const { result, events } = await run(`
    const s = net.createServer((c) => c.end()); await new Promise((r) => s.listen(0, '0.0.0.0', r));
    const u = net.createServer((c) => c.end()); await new Promise((r) => u.listen(${JSON.stringify(sockPath)}, r));
    const p = s.address().port;
    return {
      v4: await sock(() => net.connect(p, '127.0.0.1')),
      noHost: await sock(() => net.connect(p)),
      localhost: await sock(() => net.connect(p, 'localhost')),
      zero: await sock(() => net.connect(p, '0.0.0.0')),
      mapped: await sock(() => net.connect(p, '::ffff:127.0.0.1')),
      decimal: await sock(() => net.connect(p, '2130706433')),
      short: await sock(() => net.connect(p, '127.1')),
      custom: await sock(() => net.connect({ port: p, host: 'app.localhost', lookup: (h, o, cb) => o.all ? cb(null, [{ address: '127.0.0.1', family: 4 }]) : cb(null, '127.0.0.1', 4) })),
      unix: await sock(() => net.connect(${JSON.stringify(sockPath)})),
      unixOptions: await sock(() => net.connect({ path: ${JSON.stringify(sockPath)} })),
    };
  `);
  allSame(result, 'connected');
  assert.deepEqual(events, []);
});

test('errors keep Node behaviour: async for blocked, sync only where Node throws', async () => {
  const { result } = await run(`
    let sync = true; const order = [];
    const s = net.connect(80, '8.8.8.8');
    s.write('hello', (e) => order.push('write:' + (e ? 'err' : 'ok')));
    await new Promise((r) => { s.on('error', (e) => order.push('error:' + sync + ':' + e.syscall)); s.on('close', (had) => { order.push('close:' + had); r(); }); sync = false; });
    await new Promise((r) => setImmediate(r));
    let bad; try { net.connect({ host: '8.8.8.8', port: 99999 }); } catch (e) { bad = e.code; }
    let none; try { new net.Socket().connect({}); } catch (e) { none = e.code; }
    return { order, bad, none };
  `);
  assert.ok(result.order.includes('error:false:connect'), JSON.stringify(result));
  assert.ok(result.order.includes('close:true'));
  assert.equal(result.bad, 'ERR_SOCKET_BAD_PORT');
  assert.equal(result.none, 'ERR_MISSING_ARGS');
});

test('outside names are never resolved', async () => {
  const { result, events } = await run(`
    const P = dns.promises, R = new dns.Resolver(), PR = new P.Resolver(), util = require('util');
    const out = {
      lookup: await cbk((cb) => dns.lookup('example.com', cb)),
      lookupOpts: await cbk((cb) => dns.lookup('example.com', { all: true }, cb)),
      promisified: await prom(util.promisify(dns.lookup)('example.com')),
      promises: await prom(P.lookup('example.com')),
      dnsPromisesModule: await prom(require('dns/promises').lookup('example.com')),
      resolve: await cbk((cb) => dns.resolve('secret-data.example.com', 'TXT', cb)),
      resolve4: await cbk((cb) => dns.resolve4('example.com', cb)),
      resolveMx: await cbk((cb) => dns.resolveMx('example.com', cb)),
      resolveAny: await cbk((cb) => dns.resolveAny('example.com', cb)),
      pResolve4: await prom(P.resolve4('example.com')),
      pResolveSrv: await prom(P.resolveSrv('_mongodb._tcp.cluster.example.com')),
      resolver: await cbk((cb) => R.resolve4('example.com', cb)),
      resolverPromise: await prom(PR.resolveTxt('example.com')),
      reverse: await cbk((cb) => dns.reverse('8.8.8.8', cb)),
      pReverse: await prom(P.reverse('8.8.8.8')),
      service: await cbk((cb) => dns.lookupService('8.8.8.8', 80, cb)),
      pService: await prom(P.lookupService('8.8.8.8', 80)),
    };
    dns.setServers(['127.0.0.1:9']);
    out.afterSetServers = await cbk((cb) => dns.resolve4('example.com', cb));
    P.setServers(['127.0.0.1:9']);
    out.afterSetServersP = await prom(P.resolve4('example.com'));
    out.promisifyShape = JSON.stringify(await util.promisify(dns.lookup)('localhost', { family: 4 }));
    out.ipLiteral = (await P.lookup('8.8.8.8')).address;
    out.names = [dns.lookup.name, dns.lookup.length, net.Socket.prototype.connect.name, cp.spawnSync.name];
    return out;
  `);
  const { promisifyShape, ipLiteral, names, ...rest } = result;
  allSame(rest, 'blocked');
  assert.equal(promisifyShape, '{"address":"127.0.0.1","family":4}');
  assert.equal(ipLiteral, '8.8.8.8');
  assert.deepEqual(names, ['lookup', 3, '', 'spawnSync']); // as in plain Node
  assert.ok(events.some((e) => e.name === 'example.com' && e.detail === 'DNS lookup'));
});

test('UDP to the outside is blocked, loopback passes', async () => {
  const { result } = await run(`
    const server = dgram.createSocket('udp4'); await new Promise((r) => server.bind(0, '127.0.0.1', r));
    let got = 0; server.on('message', () => got++);
    const port = server.address().port;
    const c = dgram.createSocket('udp4');
    const out = {
      send: await cbk((cb) => c.send('x', 53, '8.8.8.8', cb)),
      sendOffsets: await cbk((cb) => c.send(Buffer.from('xx'), 0, 1, 53, '8.8.8.8', cb)),
      name: await cbk((cb) => c.send('x', 53, 'example.com', cb)),
      multicast: await cbk((cb) => c.send('x', 5353, '224.0.0.251', cb)),
      connect: await cbk((cb) => dgram.createSocket('udp4').connect(53, '8.8.8.8', cb)),
    };
    c.send('x', 53, '8.8.8.8');                         // no callback, no listener: silent
    const custom = dgram.createSocket({ type: 'udp4', lookup: (h, o, cb) => cb(null, h === 'localhost' ? '8.8.8.8' : h, 4) });
    out.customLookup = await cbk((cb) => custom.send('x', 53, 'localhost', cb));
    await cbk((cb) => c.send('a', port, '127.0.0.1', cb));
    await cbk((cb) => c.send('b', port, cb));
    const conn = dgram.createSocket('udp4'); await new Promise((r) => conn.connect(port, r));
    await cbk((cb) => conn.send('c', cb));
    await new Promise((r) => setTimeout(r, 100));
    out.delivered = got;
    return out;
  `);
  const { delivered, customLookup, ...rest } = result;
  allSame(rest, 'blocked');
  assert.match(customLookup, /blocked|ENETUNREACH/);
  assert.equal(delivered, 3);
});

test('repeated attempts are counted, not flooded', async () => {
  const { events } = await run(`
    for (let i = 0; i < 250; i++) await sock(() => net.connect(80, '8.8.8.8'));
    return 1;
  `);
  assert.deepEqual(events.map((e) => [e.name, e.count]), [['8.8.8.8:80', 1], ['8.8.8.8:80', 10], ['8.8.8.8:80', 100]]);
});

test('process.binding connections are stopped too', async () => {
  const { result } = await run(`
    const { TCP, TCPConnectWrap, constants } = process.binding('tcp_wrap');
    const rc = new TCP(constants.SOCKET).connect(new TCPConnectWrap(), '8.8.8.8', 80);
    return require('util').getSystemErrorName(rc);
  `);
  assert.equal(result, 'ENETUNREACH');
});

test('allowlist by address and port, using this machine\'s own network address as "outside"', { skip: !ownIp }, async () => {
  const body = `
    const s = net.createServer((c) => c.end()); await new Promise((r) => s.listen(0, '0.0.0.0', r));
    return { port: s.address().port, r: await sock(() => net.connect(s.address().port, '${ownIp}')),
      other: await sock(() => net.connect(1, '${ownIp}')) };
  `;
  assert.equal((await run(body)).result.r, 'blocked');
  assert.equal((await run(body, { allow: [ownIp] })).result.r, 'connected');
  assert.equal((await run(body, { allow: [`${ownIp}:1`] })).result.r, 'blocked');
  assert.notEqual((await run(body, { allow: [`${ownIp}:1`] })).result.other, 'blocked');
});

test('an allowed name may be looked up, and its addresses used directly', async () => {
  // The container's own host name resolves to its own non-loopback address.
  const { hostname } = await import('node:os');
  const body = `
    const host = ${JSON.stringify(hostname())};
    let address;
    try { address = (await dns.promises.lookup(host, { family: 4 })).address; } catch (e) { return { lookup: kind(e) }; }
    const s = net.createServer((c) => c.end()); await new Promise((r) => s.listen(0, '0.0.0.0', r));
    return { lookup: 'ok', byIp: await sock(() => net.connect(s.address().port, address)), byName: await sock(() => net.connect(s.address().port, host)) };
  `;
  assert.equal((await run(body)).result.lookup, 'blocked');
  const { result } = await run(body, { allow: [hostname()] });
  assert.equal(result.lookup, 'ok');
  assert.equal(result.byIp, 'connected');
  assert.equal(result.byName, 'connected');
});

test('every way of starting a child keeps the guard, even with its own env', async () => {
  const probe = `
    const net = require('net');
    const s = net.connect(80, '8.8.8.8');
    s.on('error', (e) => { const r = (/Syzygy/.test(e.message) ? 'guarded' : e.code) + ',' + process.env.SYZYGY_MARK + ',' + (process.env.MINE || '') + ',' + (process.execArgv.join(' ')) ; process.send && process.env.VIA === 'ipc' ? process.send(r, () => process.exit()) : console.log(r); });
  `;
  writeFileSync(path.join(dir, 'probe.cjs'), probe);
  const { result } = await run(`
    const util = require('util');
    const file = ${JSON.stringify(path.join(dir, 'probe.cjs'))}, node = process.execPath;
    const env = { MINE: '1' };
    const text = (c) => new Promise((r) => { let o = ''; c.stdout.on('data', (d) => o += d); c.on('close', () => r(o.trim())); });
    const quoted = '"' + node + '" "' + file + '"';
    const out = {
      spawn: await text(cp.spawn(node, [file], { env })),
      spawnEmpty: await text(cp.spawn(node, [file], { env: {} })),
      execFile: await new Promise((r) => cp.execFile(node, [file], { env }, (e, o) => r(o.trim()))),
      exec: await new Promise((r) => cp.exec(quoted, { env }, (e, o) => r(o.trim()))),
      shell: await text(cp.spawn(quoted, { env, shell: true })),
      pExec: (await util.promisify(cp.exec)(quoted, { env })).stdout.trim(),
      pExecFile: (await util.promisify(cp.execFile)(node, [file], { env })).stdout.trim(),
      spawnSync: cp.spawnSync(node, [file], { env, encoding: 'utf8' }).stdout.trim(),
      execSync: cp.execSync(quoted, { env, encoding: 'utf8' }).trim(),
      execFileSync: cp.execFileSync(node, [file], { env, encoding: 'utf8' }).trim(),
      fork: await new Promise((r) => cp.fork(file, [], { env: { VIA: 'ipc', MINE: '1' } }).on('message', r)),
      ownOptions: await text(cp.spawn(node, [file], { env: { NODE_OPTIONS: '--stack-trace-limit=5', MINE: '1' } })),
    };
    delete process.env.NODE_OPTIONS;
    out.afterDelete = cp.execFileSync(node, [file], { encoding: 'utf8' }).trim();
    const { Worker, SHARE_ENV } = require('worker_threads');
    const code = "const s = require('net').connect(80, '8.8.8.8'); s.on('error', (e) => require('worker_threads').parentPort.postMessage(/Syzygy/.test(e.message) ? 'guarded' : e.code));";
    const worker = (o) => new Promise((r) => new Worker(code, { eval: true, ...o }).on('message', r));
    out.worker = await worker({});
    out.workerEnv = await worker({ env: {} });
    out.workerShare = await worker({ env: SHARE_ENV });
    out.workerNoArgv = await worker({ env: {}, execArgv: [] });
    return out;
  `);
  for (const [k, v] of Object.entries(result)) {
    if (k.startsWith('worker')) { if (k !== 'workerShare') assert.equal(v, 'guarded', k); continue; }
    assert.match(v, /^guarded,yes,/, `${k}: ${v}`);
    if (k !== 'spawnEmpty' && k !== 'afterDelete') assert.match(v, /^guarded,yes,1,/, k);
  }
});

test('cluster workers keep the guard with a custom env', async () => {
  const file = path.join(dir, 'cluster.cjs');
  writeFileSync(file, `
    const cluster = require('cluster');
    if (cluster.isPrimary) cluster.fork({ X: '1' }).on('message', (m) => { console.log(JSON.stringify(m)); process.exit(0); });
    else require('net').connect(80, '8.8.8.8').on('error', (e) => process.send(/Syzygy/.test(e.message)));
  `);
  const { result } = await run(`return cp.execFileSync(process.execPath, [${JSON.stringify(file)}], { encoding: 'utf8' }).trim();`);
  assert.equal(result, 'true');
});

test('process.execve keeps the guard', { skip: !process.execve }, async () => {
  const probe = path.join(dir, 'execve-probe.cjs');
  writeFileSync(probe, `require('net').connect(80, '8.8.8.8').on('error', (e) => console.log(JSON.stringify(/Syzygy/.test(e.message) + ':' + process.env.SYZYGY_MARK)));`);
  const { result } = await run(`process.execve(process.execPath, ['node', ${JSON.stringify(probe)}], {}); return 'not replaced';`);
  assert.equal(result, 'true:yes');
});

test('ESM named imports are guarded', async () => {
  const { result } = await run(`
    import { connect } from 'node:net';
    import { lookup } from 'node:dns/promises';
    import { execFileSync } from 'node:child_process';
    import { Worker } from 'node:worker_threads';
    const a = await new Promise((r) => connect(80, '8.8.8.8').on('error', (e) => r(e.code)));
    const b = await lookup('example.com').catch((e) => e.code);
    const c = execFileSync(process.execPath, ['-p', 'process.env.SYZYGY_MARK'], { env: {}, encoding: 'utf8' }).trim();
    const d = await new Promise((r) => new Worker('require("worker_threads").parentPort.postMessage(process.env.SYZYGY_MARK)', { eval: true, env: {} }).on('message', r));
    console.log(JSON.stringify([a, b, c, d]));
  `, { esm: true });
  assert.deepEqual(result, ['ENETUNREACH', 'ENETUNREACH', 'yes', 'yes']);
});

test('the documented ways around the block really are ways around it', async () => {
  const { result } = await run(`
    const s = net.createServer((c) => c.end()); await new Promise((r) => s.listen(0, '0.0.0.0', r));
    const url = 'http://${ownIp}:' + s.address().port + '/';
    s.removeAllListeners('connection'); s.on('connection', (c) => c.on('data', () => c.end('HTTP/1.1 200 OK\\r\\ncontent-length: 2\\r\\n\\r\\nhi')));
    const run = (cmd, args, o) => new Promise((r) => cp.execFile(cmd, args, o, (e, out) => r(e ? 'failed' : out.trim())));
    return {
      curlNoProxy: await run('curl', ['-s', '--noproxy', '*', url]),
      envI: await run('sh', ['-c', 'env -i "' + process.execPath + '" -e "require(\\'net\\').connect(' + s.address().port + ",'${ownIp}')" + '.on(\\'connect\\',()=>{console.log(\\'out\\');process.exit()})"']),
      pythonRaw: await run('python3', ['-c', 'import socket;socket.create_connection(("${ownIp}",' + s.address().port + '),2);print("out")']),
    };
  `);
  assert.deepEqual(result, { curlNoProxy: 'hi', envI: 'out', pythonRaw: 'out' });
});
