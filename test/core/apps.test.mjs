import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { DEMO, LAYERS, project } from './helpers.mjs';
import { readFileSync } from 'node:fs';

const demoFiles = () => Object.fromEntries(['server.js', 'store.js', 'jobs.js', 'package.json'].map((f) => [f, readFileSync(path.join(DEMO, f), 'utf8')]));

for (const layer of LAYERS) {
  test(`the trial demo, started through npm (${layer})`, async () => {
    const app = project(demoFiles(), { layer, env: { PORT: '0' } });
    try {
      await app.start(['npm', 'run', 'dev']);
      const port = JSON.parse((await app.cli(['status', '--json'])).stdout).clients.flatMap((c) => c.listening)[0];
      const url = `http://127.0.0.1:${port}`;
      await fetch(`${url}/signup`, { method: 'POST', body: '{"email":"ada@example.com"}' });
      assert.equal((await (await fetch(`${url}/account`)).json()).trial, 'active');
      const result = await app.advance('14d');
      assert.equal(result.exitCode, 0, `${result.message} ${JSON.stringify(result.clocks)}`);
      const lines = result.events.filter((e) => e.kind === 'timer').map((e) => ({ vt: e.vt, text: e.lines.join() }));
      const reminders = lines.filter((l) => l.text.startsWith('reminder email'));
      assert.equal(reminders.length, 1);
      const nightly = lines.filter((l) => l.text.startsWith('nightly job'));
      assert.equal(nightly.length, 14);
      for (const l of nightly) assert.equal(new Date(l.vt).toISOString().slice(11, 16), '03:00');
      const account = await (await fetch(`${url}/account`)).json();
      assert.equal(account.trial, 'expired');
      assert.equal(Math.round((Date.parse(account.trialEndsAt) - Date.parse(account.reminderSentAt)) / 86_400_000), 2);

      const reset = await app.cli(['reset']);
      assert.match(reset.stdout, /NOT undone/);
      const status = JSON.parse((await app.cli(['status', '--json'])).stdout);
      assert.equal(status.offsetMs, 0);
    } finally {
      await app.close();
    }
  });
}

test('an ESM app with an --import hook and the user’s own NODE_OPTIONS, with syzygy in a folder with spaces', async () => {
  const spaced = mkdtempSync(path.join(os.tmpdir(), 'syz with space '));
  const repo = fileURLToPath(new URL('../../', import.meta.url));
  for (const dir of ['bin', 'src', 'package.json']) cpSync(path.join(repo, dir), path.join(spaced, dir), { recursive: true });
  const app = project({
    'app.mjs': `
import { setTimeout as sleep, setInterval as every } from 'node:timers/promises';
import { setTimeout as later } from 'node:timers';
import http from 'node:http';
http.createServer().listen(0);
later(() => console.log('named import from node:timers', globalThis.mine, globalThis.hooked), 3600000);
await sleep(2 * 3600000);
console.log('top-level await passed', new Date().getTime() > 0);
`,
    'my dir/mine.cjs': `globalThis.mine = 'user-require';`,
    'hook.mjs': `globalThis.hooked = 'user-import';`,
  }, { bin: path.join(spaced, 'bin', 'syzygy.mjs'), env: { NODE_OPTIONS: '--require "./my dir/mine.cjs"' } });
  try {
    await app.start(['node', '--import', './hook.mjs', 'app.mjs']);
    const result = await app.advance('3h');
    assert.equal(result.exitCode, 0, `${result.message}\n${app.read('.syzygy/app.log')}`);
    const text = JSON.stringify(result.events);
    assert.match(text, /named import from node:timers user-require user-import/);
    assert.match(text, /top-level await passed true/);
  } finally {
    await app.close();
    rmSync(spaced, { recursive: true, force: true });
  }
});

test('exec runs a command on the same clock', async () => {
  const app = project({ 'app.js': `require('http').createServer().listen(0);` });
  try {
    await app.start();
    await app.advance('10d');
    const out = await app.cli(['exec', '--', 'node', '-p', 'Date.now()']);
    assert.ok(Math.abs(Number(out.stdout) - Date.now() - 10 * 86_400_000) < 60_000, out.stdout + out.stderr);
  } finally {
    await app.close();
  }
});
