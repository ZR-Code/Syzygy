import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { startEnv } from '../../src/controller.mjs';
import { project } from './helpers.mjs';
import { checkStart } from '../../src/safety.mjs';

// A project set up for docker compose: its database host is "db".
function composeProject() {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'syz-env-'));
  writeFileSync(path.join(dir, '.env'), 'DATABASE_URL=postgres://u:p@db:5432/app\nPGHOST=db\nAPP_DB=postgres://u:p@db/app\n');
  return dir;
}
const check = (cwd, options) => checkStart({ env: startEnv({ PATH: process.env.PATH }, options), cwd, command: ['node', 'app.js'] });

test('without --postgres a .env pointing at another host is still refused', async () => {
  const cwd = composeProject();
  try {
    const { refusals } = await check(cwd, {});
    assert.match(refusals.join('\n'), /DATABASE_URL/);
    assert.match(refusals.join('\n'), /APP_DB/);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test('with --postgres the variables we override are judged as local, and only those', async () => {
  const cwd = composeProject();
  try {
    const named = await check(cwd, { postgres: true, pgEnv: 'APP_DB' });
    assert.deepEqual(named.refusals, []);
    const unnamed = await check(cwd, { postgres: true });
    assert.equal(unnamed.refusals.length, 1, unnamed.refusals.join('\n'));
    assert.match(unnamed.refusals[0], /APP_DB/);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

const SELF_PRODUCTION = `process.env.NODE_ENV = 'production'; require('node:http').createServer().listen(0);`;

test('`next start`, which turns production by itself, is refused', async () => {
  const app = project({ 'node_modules/next/dist/bin/next': SELF_PRODUCTION });
  try {
    await app.start(['node', 'node_modules/next/dist/bin/next', 'start']);
    const result = await app.advance('1d');
    assert.equal(result.exitCode, 2, result.message);
    assert.equal(result.targetReached, false);
    assert.match(result.message, /next dev/);
  } finally {
    await app.close();
  }
});

test('a production process that a job starts makes the advance fail', async () => {
  const app = project({
    'app.js': `require('node:http').createServer().listen(0);
setTimeout(() => require('node:child_process').spawn(process.execPath, ['-e', 'require("node:http").createServer().listen(0)'], { env: { ...process.env, NODE_ENV: 'production' }, stdio: 'ignore' }), 3600_000);`,
  });
  try {
    await app.start();
    const result = await app.advance('1d');
    assert.equal(result.exitCode, 2, result.message);
    assert.equal(result.ok, false);
  } finally {
    await app.close();
  }
});

test('an app that turns production is refused', async () => {
  const app = project({ 'app.js': SELF_PRODUCTION });
  try {
    await app.start();
    const result = await app.advance('1d');
    assert.equal(result.exitCode, 2, result.message);
    assert.match(result.message, /production/);
  } finally {
    await app.close();
  }
});

test('a child started with a cleaned env keeps the proxy', async () => {
  const app = project({
    'app.js': `const { execFileSync } = require('node:child_process');
require('node:fs').writeFileSync('env.txt', execFileSync('sh', ['-c', 'echo "$HTTP_PROXY|$https_proxy|$NO_PROXY"'], { env: { PATH: process.env.PATH } }).toString());
require('node:http').createServer().listen(0);`,
  });
  try {
    await app.start();
    for (let i = 0; i < 50 && !app.read('env.txt').trim(); i += 1) await new Promise((r) => setTimeout(r, 100));
    assert.match(app.read('env.txt'), /^http:\/\/127\.0\.0\.1:\d+\/?\|http:\/\/127\.0\.0\.1:\d+\/?\|localhost,127\.0\.0\.1,::1/);
  } finally {
    await app.close();
  }
});
