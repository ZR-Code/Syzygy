import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { runMcp } from '../../src/mcp.mjs';

const BIN = fileURLToPath(new URL('../../bin/syzygy.mjs', import.meta.url));

function client(input, output) {
  const waiting = new Map();
  const all = [];
  createInterface({ input: output }).on('line', (line) => {
    const msg = JSON.parse(line); // anything but JSON on stdout is a bug
    all.push(msg);
    waiting.get(msg.id)?.(msg);
  });
  let id = 0;
  const rpc = (method, params) => new Promise((done) => {
    const n = ++id;
    waiting.set(n, done);
    input.write(`${JSON.stringify({ jsonrpc: '2.0', id: n, method, params })}\n`);
  });
  const tool = async (name, args) => (await rpc('tools/call', { name, arguments: args })).result;
  return { rpc, tool, all };
}

function stub() {
  const calls = [];
  const status = { command: ['node', 'x'], projectDir: '/p', now: 0, offsetMs: 0, libfaketime: true, clients: [{ pid: 1, thread: 0, script: 'x', listening: [], onClock: true }] };
  const advance = { ok: true, exitCode: 0, from: 1e12, to: 1e12 + 864e5, targetReached: true, fired: 2, counts: [], events: [], clocks: [{ name: 'app', kind: 'node', ok: true }], warnings: [], message: 'Done: 2 timer runs in 0.1 s, all clocks agree.' };
  const state = { confirmed: false, advance };
  const control = {
    calls,
    state,
    startDetached: async (a) => { calls.push(['start', a]); if (a.command[0] === 'refuse') throw new Error('syzygy run stopped with code 2:\nrefusing to start: NODE_ENV=production'); return status; },
    request: async (_, m) => {
      calls.push([m.cmd, m]);
      if (m.cmd === 'advance') {
        if (!state.confirmed && !m.yes) return { ok: false, exitCode: 2, needsConfirm: true, message: 'Confirm with --yes.' };
        state.confirmed = true;
        return state.advance;
      }
      if (m.cmd === 'status') return status;
      if (m.cmd === 'timeline') return { rows: [{ vt: 1, kind: 'log', detail: 'a' }, { vt: 2, kind: 'blocked', name: 'example.com:443', detail: 'connection' }] };
      return { ok: true, message: `${m.cmd} done` };
    },
  };
  return control;
}

test('protocol: negotiation, listing, errors, clean stdout', async () => {
  const input = new PassThrough();
  const output = new PassThrough();
  const finished = runMcp({ projectDir: '/p', input, output, control: stub() });
  const { rpc, all } = client(input, output);
  assert.equal((await rpc('initialize', { protocolVersion: '2025-03-26', capabilities: {} })).result.protocolVersion, '2025-03-26');
  assert.equal((await rpc('initialize', { protocolVersion: '1999-01-01' })).result.protocolVersion, '2025-11-25');
  input.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
  assert.deepEqual((await rpc('ping')).result, {});
  const { tools } = (await rpc('tools/list')).result;
  assert.deepEqual(tools.map((t) => t.name), ['syzygy_start', 'syzygy_advance', 'syzygy_status', 'syzygy_timeline', 'syzygy_reset', 'syzygy_stop']);
  assert.equal((await rpc('nope/x')).error.code, -32601);
  assert.equal((await rpc('tools/call', { name: 'syzygy_exec', arguments: { command: 'id' } })).error.code, -32602);
  input.write('{broken\n');
  await new Promise((r) => setImmediate(r));
  input.end();
  await finished;
  assert.ok(all.some((m) => m.error?.code === -32700));
  assert.equal(all.filter((m) => m.id !== null).length, 6); // the notification got no answer
});

test('tools against a stub: confirmation, allowlist shown, failures never read as success', async () => {
  const input = new PassThrough();
  const output = new PassThrough();
  const control = stub();
  runMcp({ projectDir: '/p', input, output, control });
  const { tool } = client(input, output);

  const started = await tool('syzygy_start', { command: 'npm run dev', allow: ['api.example.com:443'], postgres: true });
  assert.equal(started.isError, false);
  assert.match(started.content[0].text, /EXCEPT what this session allowed: api\.example\.com:443/);
  assert.deepEqual(control.calls[0][1], { projectDir: '/p', command: ['npm', 'run', 'dev'], options: { postgres: true, allow: ['api.example.com:443'] } });
  await tool('syzygy_start', { command: 'PORT=1 node a.js && echo' });
  assert.deepEqual(control.calls[1][1].command, ['sh', '-c', 'PORT=1 node a.js && echo']);
  const refused = await tool('syzygy_start', { command: ['refuse'] });
  assert.equal(refused.isError, true);
  assert.match(refused.content[0].text, /NODE_ENV=production/);

  const first = await tool('syzygy_advance', { time: '14d' });
  assert.equal(first.isError, true);
  assert.equal(first.structuredContent.needsConfirm, true);
  assert.match(first.content[0].text, /Nothing was run.*change or delete data.*confirm_data_changes: true/);
  assert.equal(control.calls.at(-1)[1].yes, false);
  const done = await tool('syzygy_advance', { time: '1d', confirm_data_changes: true });
  assert.equal(done.isError, false);
  assert.match(done.content[0].text, /Done: 2 timer runs/);
  assert.equal((await tool('syzygy_advance', { time: '1d' })).isError, false);
  assert.match((await tool('syzygy_advance', { time: 'soon' })).content[0].text, /not a time span/);

  const good = control.state.advance;
  const bad = [
    { ...good, ok: false, exitCode: 3, message: 'FAILED: clocks disagree: Postgres', clocks: [{ name: 'Postgres', kind: 'pg', ok: false, offBy: 9e6 }] },
    { ...good, ok: false, exitCode: 4, targetReached: false, message: 'FAILED: limit reached' },
    { ...good, clocks: [{ name: 'Postgres', kind: 'pg', ok: false, offBy: 9e6 }] }, // contradicts itself
  ];
  for (const advance of bad) {
    control.state.advance = advance;
    const r = await tool('syzygy_advance', { time: '1d' });
    assert.equal(r.isError, true);
    assert.equal(r.structuredContent.ok, false);
    assert.match(r.content[0].text, /^NOT COMPLETE/);
    assert.doesNotMatch(r.content[0].text, /Done:|Clocks agree|success/i);
  }
  const timeline = await tool('syzygy_timeline', { limit: 1 });
  assert.equal(timeline.structuredContent.rows.length, 1);
  assert.match(timeline.content[0].text, /blocked outside connection to example\.com:443/);
  assert.match((await tool('syzygy_status', {})).content[0].text, /Ahead of real time by: nothing/);
  assert.equal((await tool('syzygy_reset', {})).content[0].text, 'reset done');
  assert.equal((await tool('syzygy_stop', {})).isError, false);
  input.end();
});

test('end to end: `syzygy mcp` against the real controller, with a blocked connection', { timeout: 50_000 }, async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'syz-mcp-'));
  writeFileSync(path.join(dir, 'app.js'), `
    const net = require('net');
    setTimeout(() => {
      console.log('job ran in ' + new Date().getFullYear());
      net.connect(443, 'api.example.com').on('error', (e) => console.log('got ' + e.code));
    }, 3 * 86400000);
    require('http').createServer((q, s) => s.end()).listen(0);
  `);
  const child = spawn(process.execPath, [BIN, 'mcp'], { cwd: dir, stdio: ['pipe', 'pipe', 'pipe'] });
  const { rpc, tool } = client(child.stdin, child.stdout);
  let started = false;
  t.after(async () => {
    if (started) await tool('syzygy_stop', {}).catch(() => {});
    child.stdin.end();
    child.kill();
    rmSync(dir, { recursive: true, force: true });
  });
  assert.ok((await rpc('initialize', { protocolVersion: '2025-06-18' })).result);
  assert.equal((await tool('syzygy_status', {})).structuredContent.running, false);
  const start = await tool('syzygy_start', { command: ['node', 'app.js'] });
  started = !start.isError;
  assert.equal(start.isError, false, start.content[0].text);
  assert.equal((await tool('syzygy_advance', { time: '4d' })).isError, true);
  const advance = await tool('syzygy_advance', { time: '4d', confirm_data_changes: true });
  assert.equal(advance.isError, false, advance.content[0].text);
  assert.match(advance.content[0].text, /blocked outside connection to api\.example\.com:443/);
  assert.match(advance.content[0].text, /got ENETUNREACH/);
  const timeline = await tool('syzygy_timeline', {});
  assert.ok(timeline.structuredContent.rows.some((r) => r.kind === 'blocked'), timeline.content[0].text);
  assert.equal((await tool('syzygy_reset', {})).isError, false);
  assert.equal((await tool('syzygy_stop', {})).isError, false);
  started = false;
});
